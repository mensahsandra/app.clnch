//! Dockable always-on-top window helpers.
//!
//! Coordinate system
//! -----------------
//! Tauri reports monitor geometry (`position`, `size`, `work_area`) in
//! **physical pixels**. Layout constants in this file are authored in
//! **logical pixels** so the peek strip and expanded sidebar stay the same
//! apparent size on HiDPI displays. Convert with:
//!
//! ```text
//! physical = round(logical * scale_factor)
//! ```
//!
//! Docking uses the monitor **work area** (excludes taskbars/docks) when
//! available, falling back to the full monitor rect.
//!
//! Snapping math
//! -------------
//! After a free drag, take the window centre `(cx, cy)` and measure the
//! distance to each work-area edge:
//!
//! ```text
//! d_left   = cx - work.x
//! d_right  = (work.x + work.width)  - cx
//! d_top    = cy - work.y
//! d_bottom = (work.y + work.height) - cy
//! ```
//!
//! The nearest edge is the minimum of those four distances. Ties prefer
//! left/right over top/bottom so a sidebar stays a sidebar when the user
//! releases near a corner.

use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
};

/// Thin collapsed strip, logical px.
pub const PEEK_LOGICAL: f64 = 12.0;
/// Expanded sidebar width when docked left/right, logical px.
pub const EXPANDED_WIDTH_LOGICAL: f64 = 360.0;
/// Expanded bar height when docked top/bottom, logical px.
pub const EXPANDED_HEIGHT_LOGICAL: f64 = 320.0;
/// Extra logical pixels added while a ReasonCard is visible so the card can
/// sit inward from the docked edge without clipping.
pub const REASON_CARD_EXTRA_LOGICAL: f64 = 28.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DockEdge {
    Left,
    Right,
    Top,
    Bottom,
}

impl DockEdge {
    pub fn parse(value: &str) -> Result<Self, String> {
        match value {
            "left" => Ok(Self::Left),
            "right" => Ok(Self::Right),
            "top" => Ok(Self::Top),
            "bottom" => Ok(Self::Bottom),
            other => Err(format!("unknown dock edge: {other}")),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Left => "left",
            Self::Right => "right",
            Self::Top => "top",
            Self::Bottom => "bottom",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DockResult {
    pub edge: String,
    pub expanded: bool,
    pub scale_factor: f64,
}

#[derive(Default)]
pub struct DragSession {
    pub active: bool,
    pub offset_x: i32,
    pub offset_y: i32,
}

fn logical_to_physical(logical: f64, scale: f64) -> u32 {
    (logical * scale).round().max(1.0) as u32
}

fn main_window(app: &AppHandle) -> Result<WebviewWindow, String> {
    app.get_webview_window("main")
        .ok_or_else(|| "main window missing".to_string())
}

struct WorkArea {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
}

fn current_work_area(window: &WebviewWindow) -> Result<WorkArea, String> {
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .or_else(|| window.primary_monitor().ok().flatten())
        .ok_or_else(|| "no monitor detected".to_string())?;

    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    // work_area is physical pixels and already excludes OS taskbars/docks.
    if work.size.width > 0 && work.size.height > 0 {
        Ok(WorkArea {
            x: work.position.x,
            y: work.position.y,
            width: work.size.width,
            height: work.size.height,
            scale,
        })
    } else {
        let pos = monitor.position();
        let size = monitor.size();
        Ok(WorkArea {
            x: pos.x,
            y: pos.y,
            width: size.width,
            height: size.height,
            scale,
        })
    }
}

/// Move and resize the Tauri window so it sits flush on `edge`.
pub fn dock_window_inner(
    window: &WebviewWindow,
    edge: DockEdge,
    expanded: bool,
    reason_card_visible: bool,
) -> Result<DockResult, String> {
    let work = current_work_area(window)?;
    let peek = logical_to_physical(PEEK_LOGICAL, work.scale);
    let extra = if reason_card_visible && expanded {
        logical_to_physical(REASON_CARD_EXTRA_LOGICAL, work.scale)
    } else {
        0
    };

    let (width, height, x, y) = match edge {
        DockEdge::Left | DockEdge::Right => {
            let width = if expanded {
                logical_to_physical(EXPANDED_WIDTH_LOGICAL, work.scale) + extra
            } else {
                peek
            };
            let height = work.height;
            let x = match edge {
                DockEdge::Left => work.x,
                DockEdge::Right => work.x + work.width as i32 - width as i32,
                _ => unreachable!(),
            };
            (width, height, x, work.y)
        }
        DockEdge::Top | DockEdge::Bottom => {
            let height = if expanded {
                logical_to_physical(EXPANDED_HEIGHT_LOGICAL, work.scale) + extra
            } else {
                peek
            };
            let width = work.width;
            let y = match edge {
                DockEdge::Top => work.y,
                DockEdge::Bottom => work.y + work.height as i32 - height as i32,
                _ => unreachable!(),
            };
            (width, height, work.x, y)
        }
    };

    window
        .set_size(PhysicalSize::new(width, height))
        .map_err(|e| e.to_string())?;
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    window
        .set_always_on_top(true)
        .map_err(|e| e.to_string())?;

    Ok(DockResult {
        edge: edge.as_str().to_string(),
        expanded,
        scale_factor: work.scale,
    })
}

/// Pick the work-area edge closest to the window centre.
pub fn nearest_edge(window: &WebviewWindow) -> Result<DockEdge, String> {
    let work = current_work_area(window)?;
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;

    let cx = pos.x + (size.width as i32) / 2;
    let cy = pos.y + (size.height as i32) / 2;

    let d_left = (cx - work.x).abs();
    let d_right = (work.x + work.width as i32 - cx).abs();
    let d_top = (cy - work.y).abs();
    let d_bottom = (work.y + work.height as i32 - cy).abs();

    // Prefer vertical edges on a tie so a corner drop stays a sidebar.
    let mut best = DockEdge::Left;
    let mut best_d = d_left;
    if d_right < best_d {
        best = DockEdge::Right;
        best_d = d_right;
    }
    if d_top < best_d {
        best = DockEdge::Top;
        best_d = d_top;
    }
    if d_bottom < best_d {
        best = DockEdge::Bottom;
    }
    Ok(best)
}

#[tauri::command]
pub fn dock_window(
    app: AppHandle,
    edge: String,
    expanded: bool,
    reason_card_visible: Option<bool>,
) -> Result<DockResult, String> {
    let window = main_window(&app)?;
    let edge = DockEdge::parse(&edge)?;
    dock_window_inner(
        &window,
        edge,
        expanded,
        reason_card_visible.unwrap_or(false),
    )
}

#[tauri::command]
pub fn begin_window_drag(
    app: AppHandle,
    drag: tauri::State<std::sync::Mutex<DragSession>>,
) -> Result<(), String> {
    let window = main_window(&app)?;
    let cursor = window.cursor_position().map_err(|e| e.to_string())?;
    let origin = window.outer_position().map_err(|e| e.to_string())?;
    let mut session = drag.lock().map_err(|e| e.to_string())?;
    session.active = true;
    session.offset_x = cursor.x.round() as i32 - origin.x;
    session.offset_y = cursor.y.round() as i32 - origin.y;
    Ok(())
}

#[tauri::command]
pub fn update_window_drag(
    app: AppHandle,
    drag: tauri::State<std::sync::Mutex<DragSession>>,
) -> Result<(), String> {
    let session = drag.lock().map_err(|e| e.to_string())?;
    if !session.active {
        return Ok(());
    }
    let offset_x = session.offset_x;
    let offset_y = session.offset_y;
    drop(session);

    let window = main_window(&app)?;
    let cursor = window.cursor_position().map_err(|e| e.to_string())?;
    window
        .set_position(PhysicalPosition::new(
            cursor.x.round() as i32 - offset_x,
            cursor.y.round() as i32 - offset_y,
        ))
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn end_window_drag(
    app: AppHandle,
    expanded: bool,
    reason_card_visible: Option<bool>,
    drag: tauri::State<std::sync::Mutex<DragSession>>,
) -> Result<DockResult, String> {
    {
        let mut session = drag.lock().map_err(|e| e.to_string())?;
        session.active = false;
    }
    let window = main_window(&app)?;
    let edge = nearest_edge(&window)?;
    let result = dock_window_inner(
        &window,
        edge,
        expanded,
        reason_card_visible.unwrap_or(false),
    )?;
    let _ = app.emit("sidebar-edge-changed", result.edge.clone());
    Ok(result)
}

#[tauri::command]
pub fn toggle_main_window(app: AppHandle) -> Result<bool, String> {
    let window = main_window(&app)?;
    let visible = window.is_visible().map_err(|e| e.to_string())?;
    if visible {
        window.hide().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.show().map_err(|e| e.to_string())?;
        window.set_always_on_top(true).map_err(|e| e.to_string())?;
        Ok(true)
    }
}
