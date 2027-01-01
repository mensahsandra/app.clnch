//! Screen capture, OCR, and accessibility reads.
//!
//! Capture runs only after the user starts it. Pixels stay on this machine.
//! Text is preferred over images: accessibility APIs first, then local OCR.
//! Nothing in this module saves to disk except a short-lived OCR temp file
//! that is deleted immediately after Tesseract returns.

use std::fs;
use std::io::Cursor;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use image::{DynamicImage, ImageFormat, RgbaImage};
use serde::{Deserialize, Serialize};
use tauri::State;

const MAX_OCR_CHARS: usize = 24_000;
const THUMB_MAX_WIDTH: u32 = 280;

#[derive(Clone, Default)]
pub struct ScreenSession {
    pub active: Arc<AtomicBool>,
    pub stop: Arc<AtomicBool>,
}

impl ScreenSession {
    pub fn new() -> Self {
        Self {
            active: Arc::new(AtomicBool::new(false)),
            stop: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn begin(&self) {
        self.stop.store(false, Ordering::SeqCst);
        self.active.store(true, Ordering::SeqCst);
    }

    pub fn request_stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
    }

    pub fn end(&self) {
        self.active.store(false, Ordering::SeqCst);
        self.stop.store(true, Ordering::SeqCst);
    }

    pub fn is_active(&self) -> bool {
        self.active.load(Ordering::SeqCst)
    }

    pub fn should_stop(&self) -> bool {
        self.stop.load(Ordering::SeqCst) || !self.is_active()
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedField {
    pub id: String,
    pub label: String,
    pub role: String,
    pub kind: String,
    pub value: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenCapture {
    pub text: String,
    pub text_source: String,
    pub thumbnail_data_url: Option<String>,
    pub window_title: String,
    pub app_name: String,
    pub url: Option<String>,
    pub captured_at_ms: u64,
    pub fields: Vec<DetectedField>,
    pub permissions: PermissionStatus,
    pub notes: Vec<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionStatus {
    pub os: String,
    pub screen_capture: String,
    pub accessibility: String,
    pub ocr: String,
    pub input_simulation: String,
    pub details: Vec<String>,
}

#[derive(Deserialize)]
struct A11yDump {
    ok: bool,
    #[serde(default)]
    error: Option<String>,
    #[serde(default, rename = "appName")]
    app_name: Option<String>,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    url: Option<String>,
    #[serde(default)]
    text: Option<String>,
    #[serde(default)]
    fields: Vec<DetectedField>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn permission_status() -> PermissionStatus {
    let mut details = Vec::new();
    let ocr = if tesseract_available() {
        "available"
    } else {
        details.push("Install Tesseract OCR so CLNCH can read screenshots locally.".into());
        "missing"
    };

    #[cfg(target_os = "linux")]
    {
        let session = std::env::var("XDG_SESSION_TYPE").unwrap_or_default();
        if session.eq_ignore_ascii_case("wayland") {
            details.push(
                "Wayland compositors often block window capture and synthetic scroll. Prefer an X11 session, or grant the screenshot portal when asked.".into(),
            );
        }
        details.push("Linux uses xcap for X11 window pixels, AT-SPI for text, and Tesseract as OCR fallback.".into());
        return PermissionStatus {
            os: "linux".into(),
            screen_capture: if std::env::var("DISPLAY").is_ok() || std::env::var("WAYLAND_DISPLAY").is_ok() {
                "available".into()
            } else {
                "unavailable".into()
            },
            accessibility: if a11y_available() { "available".into() } else { "limited".into() },
            ocr: ocr.into(),
            input_simulation: "guarded".into(),
            details,
        };
    }

    #[cfg(target_os = "macos")]
    {
        details.push("macOS needs Screen Recording for pixels and Accessibility for reading or filling fields.".into());
        details.push("Grant both in System Settings → Privacy & Security. CLNCH never captures until you start a capture.".into());
        return PermissionStatus {
            os: "macos".into(),
            screen_capture: "needs-user-grant".into(),
            accessibility: "needs-user-grant".into(),
            ocr: "platform-or-tesseract".into(),
            input_simulation: "needs-user-grant".into(),
            details,
        };
    }

    #[cfg(target_os = "windows")]
    {
        details.push("Windows UI Automation reads fields without extra prompts for most desktop apps.".into());
        details.push("Some elevated windows cannot be read. CLNCH still refuses password and payment fields.".into());
        return PermissionStatus {
            os: "windows".into(),
            screen_capture: "available".into(),
            accessibility: "available".into(),
            ocr: ocr.into(),
            input_simulation: "guarded".into(),
            details,
        };
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    PermissionStatus {
        os: os_name().into(),
        screen_capture: "unsupported".into(),
        accessibility: "unsupported".into(),
        ocr: ocr.into(),
        input_simulation: "unsupported".into(),
        details,
    }
}

fn tesseract_available() -> bool {
    Command::new("tesseract")
        .arg("--version")
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false)
}

fn a11y_available() -> bool {
    #[cfg(target_os = "linux")]
    {
        return Command::new("python3")
            .args(["-c", "import gi; gi.require_version('Atspi','2.0')"])
            .output()
            .map(|out| out.status.success())
            .unwrap_or(false);
    }
    #[cfg(not(target_os = "linux"))]
    {
        false
    }
}

fn helper_script() -> PathBuf {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    manifest.join("helpers").join("linux_a11y.py")
}

fn read_accessibility() -> Option<A11yDump> {
    #[cfg(target_os = "linux")]
    {
        let script = helper_script();
        if !script.exists() {
            return None;
        }
        let output = Command::new("python3").arg(script).output().ok()?;
        if !output.status.success() && output.stdout.is_empty() {
            return None;
        }
        serde_json::from_slice::<A11yDump>(&output.stdout).ok()
    }
    #[cfg(not(target_os = "linux"))]
    {
        None
    }
}

fn is_clnch_window(title: &str, app_name: &str) -> bool {
    let app = app_name.trim().to_lowercase();
    let title = title.trim().to_lowercase();
    app == "clnch" || app == "clnch-desktop" || title == "clnch"
}

fn is_shell_window(title: &str, app_name: &str) -> bool {
    let hay = format!("{title} {app_name}").to_lowercase();
    [
        "plank",
        "xfce4-panel",
        "xfdesktop",
        "xfwm4",
        "desktop",
        "polybar",
        "gnome-shell",
    ]
    .iter()
    .any(|marker| hay.contains(marker))
}

#[cfg(target_os = "linux")]
fn linux_active_window_id() -> Option<u32> {
    let output = Command::new("xdotool").arg("getactivewindow").output().ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout).trim().parse().ok()
}

fn pick_target_window() -> Result<xcap::Window, String> {
    let windows = xcap::Window::all().map_err(|e| format!("Could not list windows: {e}"))?;

    #[cfg(target_os = "linux")]
    if let Some(active_id) = linux_active_window_id() {
        for window in &windows {
            if window.id().ok() == Some(active_id) {
                let title = window.title().unwrap_or_default();
                let app = window.app_name().unwrap_or_default();
                if !is_clnch_window(&title, &app) {
                    return Ok(window.clone());
                }
            }
        }
    }

    let mut fallback: Option<(u32, xcap::Window)> = None;
    for window in windows {
        let title = window.title().unwrap_or_default();
        let app = window.app_name().unwrap_or_default();
        if is_clnch_window(&title, &app) || is_shell_window(&title, &app) {
            continue;
        }
        if window.is_minimized().unwrap_or(false) {
            continue;
        }
        let width = window.width().unwrap_or(0);
        let height = window.height().unwrap_or(0);
        if width < 160 || height < 120 {
            continue;
        }
        if window.is_focused().unwrap_or(false) {
            return Ok(window);
        }
        let area = width.saturating_mul(height);
        if fallback.as_ref().map(|(best, _)| area > *best).unwrap_or(true) {
            fallback = Some((area, window));
        }
    }
    fallback
        .map(|(_, window)| window)
        .ok_or_else(|| "No readable window is available. Focus the post or page, then capture again.".into())
}

fn encode_png(image: &RgbaImage) -> Result<Vec<u8>, String> {
    let mut buf = Vec::new();
    DynamicImage::ImageRgba8(image.clone())
        .write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
        .map_err(|e| format!("Could not encode screenshot: {e}"))?;
    Ok(buf)
}

fn thumbnail_data_url(image: &RgbaImage) -> Option<String> {
    let dyn_img = DynamicImage::ImageRgba8(image.clone());
    let thumb = if image.width() > THUMB_MAX_WIDTH {
        dyn_img.thumbnail(THUMB_MAX_WIDTH, THUMB_MAX_WIDTH.saturating_mul(4))
    } else {
        dyn_img
    };
    let mut buf = Vec::new();
    thumb
        .write_to(&mut Cursor::new(&mut buf), ImageFormat::Png)
        .ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(buf)
    ))
}

fn ocr_png(png: &[u8]) -> Result<String, String> {
    if !tesseract_available() {
        return Err("Tesseract is not installed. On Debian/Ubuntu: sudo apt install tesseract-ocr".into());
    }
    let path = std::env::temp_dir().join(format!("clnch-ocr-{}.png", now_ms()));
    fs::write(&path, png).map_err(|e| format!("Could not write OCR temp image: {e}"))?;
    let output = Command::new("tesseract")
        .args([path.to_str().unwrap_or(""), "stdout", "-l", "eng", "--psm", "6"])
        .output();
    let _ = fs::remove_file(&path);
    let output = output.map_err(|e| format!("Could not run Tesseract: {e}"))?;
    if !output.status.success() {
        return Err("Tesseract could not read this screenshot.".into());
    }
    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    Ok(text.chars().take(MAX_OCR_CHARS).collect())
}

fn capture_window_image(window: &xcap::Window) -> Result<RgbaImage, String> {
    window
        .capture_image()
        .map_err(|e| format!("Could not capture the active window: {e}"))
}

pub fn capture_once() -> Result<ScreenCapture, String> {
    let permissions = permission_status();
    let mut notes = Vec::new();
    let a11y = read_accessibility();
    let window = pick_target_window()?;
    let window_title = window.title().unwrap_or_else(|_| "Untitled window".into());
    let app_name = window.app_name().unwrap_or_else(|_| "Unknown app".into());

    let image = capture_window_image(&window).ok();
    let thumbnail = image.as_ref().and_then(thumbnail_data_url);

    let mut text = String::new();
    let mut text_source = "none".to_string();
    let mut url = None;
    let mut fields = Vec::new();
    let mut title = window_title.clone();
    let mut app = app_name.clone();

    if let Some(dump) = a11y {
        if dump.ok {
            if let Some(value) = dump.text.filter(|t| t.trim().len() >= 8) {
                text = value;
                text_source = "accessibility".into();
            }
            url = dump.url.filter(|u| !u.trim().is_empty());
            fields = dump.fields;
            if let Some(t) = dump.title.filter(|t| !t.trim().is_empty()) {
                title = t;
            }
            if let Some(a) = dump.app_name.filter(|a| !a.trim().is_empty()) {
                app = a;
            }
        } else if let Some(err) = dump.error {
            notes.push(format!("Accessibility read skipped: {err}"));
        }
    } else {
        notes.push("Accessibility text was unavailable, so CLNCH used a local screenshot + OCR.".into());
    }

    let a11y_matches_window = title.eq_ignore_ascii_case(&window_title)
        || window_title.to_lowercase().contains(&title.to_lowercase())
        || title.to_lowercase().contains(&window_title.to_lowercase());
    if text_source == "accessibility" && !title.is_empty() && !window_title.is_empty() && !a11y_matches_window {
        notes.push("Accessibility text belonged to a different window, so CLNCH used OCR of the active window.".into());
        text.clear();
        text_source = "none".into();
        title = window_title.clone();
        app = app_name.clone();
    }

    if text.trim().len() < 8 {
        if let Some(img) = image.as_ref() {
            let png = encode_png(img)?;
            match ocr_png(&png) {
                Ok(ocr) if !ocr.trim().is_empty() => {
                    text = ocr;
                    text_source = "ocr".into();
                }
                Ok(_) => notes.push("OCR returned no text for this window.".into()),
                Err(err) => notes.push(err),
            }
        } else {
            notes.push("The window screenshot failed, and accessibility text was empty.".into());
        }
    }

    if text.trim().is_empty() {
        return Err(notes
            .last()
            .cloned()
            .unwrap_or_else(|| "No text could be read from the current window.".into()));
    }

    Ok(ScreenCapture {
        text: text.chars().take(MAX_OCR_CHARS).collect(),
        text_source,
        thumbnail_data_url: thumbnail,
        window_title: title,
        app_name: app,
        url,
        captured_at_ms: now_ms(),
        fields,
        permissions,
        notes,
    })
}

/// Normalize a line for overlap matching.
#[cfg_attr(not(test), allow(dead_code))]
pub fn normalize_line(line: &str) -> String {
    line.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// Stitch overlapping OCR/accessibility chunks from a scroll capture.
#[cfg_attr(not(test), allow(dead_code))]
pub fn stitch_text_chunks(chunks: &[String]) -> String {
    let mut lines: Vec<String> = Vec::new();
    for chunk in chunks {
        let incoming: Vec<String> = chunk
            .lines()
            .map(|line| line.trim().to_string())
            .filter(|line| !line.is_empty())
            .collect();
        if lines.is_empty() {
            lines = incoming;
            continue;
        }
        let overlap = overlap_len(&lines, &incoming);
        lines.extend(incoming.into_iter().skip(overlap));
    }
    lines.join("\n")
}

#[cfg_attr(not(test), allow(dead_code))]
fn overlap_len(existing: &[String], incoming: &[String]) -> usize {
    let max = existing.len().min(incoming.len()).min(24);
    for size in (1..=max).rev() {
        let tail = &existing[existing.len() - size..];
        let head = &incoming[..size];
        if tail
            .iter()
            .zip(head.iter())
            .all(|(a, b)| normalize_line(a) == normalize_line(b))
        {
            return size;
        }
    }
    0
}

#[cfg_attr(not(test), allow(dead_code))]
pub fn new_unique_chars(previous: &str, next: &str) -> usize {
    let prev: std::collections::HashSet<String> = previous.lines().map(normalize_line).collect();
    next.lines()
        .map(normalize_line)
        .filter(|line| !line.is_empty() && !prev.contains(line))
        .map(|line| line.len())
        .sum()
}

#[tauri::command]
pub fn screen_permissions() -> PermissionStatus {
    permission_status()
}

#[tauri::command]
pub fn start_screen_session(session: State<ScreenSession>) -> Result<bool, String> {
    session.begin();
    Ok(true)
}

#[tauri::command]
pub fn stop_screen_session(session: State<ScreenSession>) -> Result<bool, String> {
    session.request_stop();
    session.end();
    Ok(true)
}

#[tauri::command]
pub fn screen_session_active(session: State<ScreenSession>) -> bool {
    session.is_active()
}

#[tauri::command]
pub fn capture_screen_frame(session: State<ScreenSession>) -> Result<ScreenCapture, String> {
    if !session.is_active() {
        return Err("Start a capture before reading the screen.".into());
    }
    if session.should_stop() {
        return Err("Capture stopped.".into());
    }
    capture_once()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stitch_dedupes_overlapping_scroll_chunks() {
        let a = "Alpha post\nLine two\nShared ending".to_string();
        let b = "Shared ending\nLine four\nLine five".to_string();
        let stitched = stitch_text_chunks(&[a, b]);
        assert_eq!(stitched, "Alpha post\nLine two\nShared ending\nLine four\nLine five");
    }

    #[test]
    fn stitch_keeps_unique_chunks_when_there_is_no_overlap() {
        let stitched = stitch_text_chunks(&["One".into(), "Two".into()]);
        assert_eq!(stitched, "One\nTwo");
    }

    #[test]
    fn new_unique_chars_is_zero_when_the_page_did_not_move() {
        let text = "Same line\nAnother line";
        assert_eq!(new_unique_chars(text, text), 0);
    }

    #[test]
    fn live_linux_capture_reads_active_window_text() {
        if std::env::var("CLNCH_LIVE_CAPTURE").ok().as_deref() != Some("1") {
            return;
        }
        let capture = capture_once().expect("live capture should read the active window");
        assert!(
            capture.text.contains("CLNCH_CAPTURE_TOKEN_climate_fellowship_2027")
                || capture.text.to_lowercase().contains("climate fellowship"),
            "capture missed the known window text. source={} title={} text={:?} notes={:?}",
            capture.text_source,
            capture.window_title,
            capture.text,
            capture.notes
        );
        println!(
            "live capture source={} title={} chars={}",
            capture.text_source,
            capture.window_title,
            capture.text.len()
        );
        println!("{}", capture.text.chars().take(400).collect::<String>());
    }
}
