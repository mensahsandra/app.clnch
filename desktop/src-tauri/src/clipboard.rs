//! Background clipboard watcher.
//!
//! Polls the OS clipboard on a dedicated thread. Change detection uses a SHA-256
//! hash of the payload so we never keep a second copy of the previous contents
//! just to compare, and we never log the clipboard text.
//!
//! Flow:
//! 1. Frontend (or tray) can pause/resume via `set_clipboard_monitoring`.
//! 2. On a real change, emit `clipboard-changed` to the React window.
//! 3. The first successful read after start is treated as baseline — we do not
//!    interrupt the user with whatever was already on the clipboard at launch.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use arboard::Clipboard;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};

const POLL_INTERVAL: Duration = Duration::from_millis(450);
const EVENT_NAME: &str = "clipboard-changed";

#[derive(Clone, Default)]
pub struct ClipboardMonitor {
    enabled: Arc<AtomicBool>,
}

impl ClipboardMonitor {
    pub fn new() -> Self {
        Self {
            enabled: Arc::new(AtomicBool::new(true)),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::SeqCst)
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::SeqCst);
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardPayload {
    /// `"text"` or `"image"`. Image bytes are never sent to the frontend.
    pub kind: String,
    /// Present only for text clipboard items.
    pub text: Option<String>,
    /// True when the clipboard currently holds an image (no raw bytes).
    pub has_image: bool,
    pub char_count: usize,
    /// Milliseconds since epoch. Stored as u64 because serde_json cannot emit u128.
    pub captured_at_ms: u64,
}

fn hash_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Read the current clipboard without emitting. Used by the "Capture now" action.
pub fn read_current() -> Result<ClipboardPayload, String> {
    let mut clipboard = Clipboard::new().map_err(|e| format!("clipboard unavailable: {e}"))?;

    if let Ok(text) = clipboard.get_text() {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return Ok(ClipboardPayload {
                kind: "text".into(),
                char_count: text.chars().count(),
                text: Some(text),
                has_image: false,
                captured_at_ms: now_ms(),
            });
        }
    }

    if clipboard.get_image().is_ok() {
        return Ok(ClipboardPayload {
            kind: "image".into(),
            text: None,
            has_image: true,
            char_count: 0,
            captured_at_ms: now_ms(),
        });
    }

    Err("clipboard is empty".into())
}

pub fn start_watcher(app: AppHandle, monitor: ClipboardMonitor) {
    thread::Builder::new()
        .name("clnch-clipboard".into())
        .spawn(move || {
            let mut clipboard = match Clipboard::new() {
                Ok(cb) => cb,
                Err(_) => {
                    eprintln!("clnch: clipboard watcher could not open the system clipboard");
                    return;
                }
            };

            // Baseline so launch does not fire a capture prompt.
            let mut last_hash = current_hash(&mut clipboard);
            let mut baseline_ready = last_hash.is_some();

            loop {
                thread::sleep(POLL_INTERVAL);

                if !monitor.is_enabled() {
                    // While paused, keep the baseline current so resume does not
                    // immediately prompt for content copied during the pause.
                    last_hash = current_hash(&mut clipboard);
                    baseline_ready = last_hash.is_some();
                    continue;
                }

                let snapshot = match snapshot_clipboard(&mut clipboard) {
                    Some(s) => s,
                    None => continue,
                };

                if !baseline_ready {
                    last_hash = Some(snapshot.hash);
                    baseline_ready = true;
                    continue;
                }

                if last_hash.as_deref() == Some(snapshot.hash.as_str()) {
                    continue;
                }

                last_hash = Some(snapshot.hash);
                // Intentionally omit contents from logs.
                log::debug!("clipboard changed ({})", snapshot.payload.kind);

                let emit_result = if let Some(window) = app.get_webview_window("main") {
                    window.emit(EVENT_NAME, snapshot.payload)
                } else {
                    app.emit(EVENT_NAME, snapshot.payload)
                };
                if emit_result.is_err() {
                    // Do not log clipboard contents.
                    eprintln!("clnch: failed to emit clipboard-changed event");
                }
            }
        })
        .expect("failed to spawn clipboard watcher thread");
}

struct Snapshot {
    hash: String,
    payload: ClipboardPayload,
}

fn current_hash(clipboard: &mut Clipboard) -> Option<String> {
    snapshot_clipboard(clipboard).map(|s| s.hash)
}

fn snapshot_clipboard(clipboard: &mut Clipboard) -> Option<Snapshot> {
    if let Ok(text) = clipboard.get_text() {
        if !text.is_empty() {
            let hash = hash_bytes(text.as_bytes());
            return Some(Snapshot {
                hash,
                payload: ClipboardPayload {
                    kind: "text".into(),
                    char_count: text.chars().count(),
                    text: Some(text),
                    has_image: false,
                    captured_at_ms: now_ms(),
                },
            });
        }
    }

    if let Ok(image) = clipboard.get_image() {
        // Hash dimensions + a prefix of the pixel buffer. Enough to detect change
        // without hashing megabytes on every poll, and without sending bytes out.
        let mut hasher = Sha256::new();
        hasher.update(image.width.to_le_bytes());
        hasher.update(image.height.to_le_bytes());
        let prefix = image.bytes.len().min(4096);
        hasher.update(&image.bytes[..prefix]);
        hasher.update(image.bytes.len().to_le_bytes());
        return Some(Snapshot {
            hash: hex::encode(hasher.finalize()),
            payload: ClipboardPayload {
                kind: "image".into(),
                text: None,
                has_image: true,
                char_count: 0,
                captured_at_ms: now_ms(),
            },
        });
    }

    None
}

#[tauri::command]
pub fn set_clipboard_monitoring(
    enabled: bool,
    monitor: State<ClipboardMonitor>,
    app: AppHandle,
) -> Result<bool, String> {
    monitor.set_enabled(enabled);
    let _ = app.emit("clipboard-monitoring", enabled);
    Ok(enabled)
}

#[tauri::command]
pub fn clipboard_monitoring_enabled(monitor: State<ClipboardMonitor>) -> bool {
    monitor.is_enabled()
}

#[tauri::command]
pub fn read_clipboard() -> Result<ClipboardPayload, String> {
    read_current()
}
