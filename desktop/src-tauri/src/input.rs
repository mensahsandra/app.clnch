//! Guarded scroll and fill.
//!
//! Input simulation runs only while the user has an active capture or fill
//! session. This module never clicks links or buttons, never presses Enter,
//! never submits a form, and never types into password, payment, or ID fields.

use arboard::Clipboard;
use enigo::{Axis, Enigo, Mouse, Settings};
use serde::Serialize;
use tauri::State;

use crate::screen::ScreenSession;

const REFUSED_FIELD_MARKERS: &[&str] = &[
    "password",
    "passwd",
    "passcode",
    "otp",
    "one-time",
    "cvv",
    "cvc",
    "card number",
    "credit card",
    "debit card",
    "iban",
    "routing number",
    "account number",
    "ssn",
    "social security",
    "passport",
    "national id",
    "pin code",
    "security code",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FillResult {
    pub filled: bool,
    pub method: String,
    pub instruction: String,
    pub refused: bool,
    pub reason: Option<String>,
}

pub fn field_is_refused(label: &str, kind: &str) -> bool {
    let hay = format!("{label} {kind}").to_lowercase();
    if kind.eq_ignore_ascii_case("password") {
        return true;
    }
    REFUSED_FIELD_MARKERS.iter().any(|marker| hay.contains(marker))
}

fn require_active(session: &ScreenSession) -> Result<(), String> {
    if !session.is_active() {
        return Err("Screen input is allowed only while you have an active capture or fill session.".into());
    }
    if session.should_stop() {
        return Err("The session was stopped.".into());
    }
    Ok(())
}

fn user_took_over(session_origin: Option<(i32, i32)>) -> bool {
    let Ok(enigo) = Enigo::new(&Settings::default()) else {
        return false;
    };
    if let (Some((ox, oy)), Ok((x, y))) = (session_origin, enigo.location()) {
        let dx = (x - ox).abs();
        let dy = (y - oy).abs();
        if dx > 18 || dy > 18 {
            return true;
        }
    }
    false
}

#[tauri::command]
pub fn scroll_capture_target(
    session: State<ScreenSession>,
    origin_x: Option<i32>,
    origin_y: Option<i32>,
) -> Result<bool, String> {
    require_active(&session)?;
    let origin = match (origin_x, origin_y) {
        (Some(x), Some(y)) => Some((x, y)),
        _ => None,
    };
    if user_took_over(origin) {
        session.request_stop();
        return Err("Stopped because the mouse moved. CLNCH does not keep scrolling after you take over.".into());
    }

    let mut enigo = Enigo::new(&Settings::default())
        .map_err(|e| format!("Could not start guarded scroll: {e}"))?;
    enigo
        .scroll(4, Axis::Vertical)
        .map_err(|e| format!("Scroll failed: {e}"))?;
    Ok(true)
}

#[tauri::command]
pub fn pointer_location() -> Result<(i32, i32), String> {
    let enigo = Enigo::new(&Settings::default())
        .map_err(|e| format!("Could not read pointer location: {e}"))?;
    enigo
        .location()
        .map_err(|e| format!("Could not read pointer location: {e}"))
}

/// Copy an accepted value to the clipboard. Does not paste, type, click, or submit.
#[tauri::command]
pub fn prepare_field_fill(
    session: State<ScreenSession>,
    accepted: bool,
    label: String,
    kind: String,
    value: String,
) -> Result<FillResult, String> {
    require_active(&session)?;
    if !accepted {
        return Ok(FillResult {
            filled: false,
            method: "none".into(),
            instruction: "Nothing was filled. Accept the draft first.".into(),
            refused: false,
            reason: Some("accept-required".into()),
        });
    }
    if field_is_refused(&label, &kind) {
        return Ok(FillResult {
            filled: false,
            method: "none".into(),
            instruction: "CLNCH will not fill password, payment, or ID fields.".into(),
            refused: true,
            reason: Some("refused-sensitive-field".into()),
        });
    }
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err("Cannot fill an empty value.".into());
    }

    let mut clipboard = Clipboard::new().map_err(|e| format!("clipboard unavailable: {e}"))?;
    clipboard
        .set_text(trimmed.to_string())
        .map_err(|e| format!("Could not copy the accepted value: {e}"))?;

    Ok(FillResult {
        filled: true,
        method: "clipboard".into(),
        instruction: format!(
            "Copied the accepted value for “{label}”. Focus that field and paste with Ctrl+V / Cmd+V. CLNCH will not press Enter or submit."
        ),
        refused: false,
        reason: None,
    })
}

#[tauri::command]
pub fn refuse_submit() -> FillResult {
    FillResult {
        filled: false,
        method: "none".into(),
        instruction: "CLNCH never submits forms or presses Enter.".into(),
        refused: true,
        reason: Some("never-submit".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_password_and_payment_fields() {
        assert!(field_is_refused("Password", "password"));
        assert!(field_is_refused("Card number", "text"));
        assert!(field_is_refused("CVV", "text"));
        assert!(field_is_refused("Social security number", "text"));
        assert!(!field_is_refused("Full name", "text"));
        assert!(!field_is_refused("Why this role?", "textarea"));
    }
}
