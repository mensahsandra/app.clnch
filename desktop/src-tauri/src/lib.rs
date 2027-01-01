mod clipboard;
mod input;
mod screen;
mod window;

use std::sync::Mutex;

use clipboard::ClipboardMonitor;
use screen::ScreenSession;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use window::DragSession;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let monitor = ClipboardMonitor::new();
    let screen_session = ScreenSession::new();

    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(monitor.clone())
        .manage(screen_session)
        .manage(Mutex::new(DragSession::default()))
        .invoke_handler(tauri::generate_handler![
            clipboard::set_clipboard_monitoring,
            clipboard::clipboard_monitoring_enabled,
            clipboard::read_clipboard,
            window::dock_window,
            window::begin_window_drag,
            window::update_window_drag,
            window::end_window_drag,
            window::toggle_main_window,
            screen::screen_permissions,
            screen::start_screen_session,
            screen::stop_screen_session,
            screen::screen_session_active,
            screen::capture_screen_frame,
            input::scroll_capture_target,
            input::pointer_location,
            input::prepare_field_fill,
            input::refuse_submit,
        ])
        .setup(move |app| {
            clipboard::start_watcher(app.handle().clone(), monitor.clone());

            // Ctrl+Shift+Space on Windows/Linux, Cmd+Shift+Space on macOS.
            #[cfg(target_os = "macos")]
            let shortcut = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Space);
            #[cfg(not(target_os = "macos"))]
            let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space);

            let handle = app.handle().clone();
            app.global_shortcut()
                .on_shortcut(shortcut, move |_app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = handle.emit("toggle-sidebar", ());
                    }
                })?;

            // Ctrl+Shift+C / Cmd+Shift+C starts an explicit screen capture.
            #[cfg(target_os = "macos")]
            let capture_shortcut = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::KeyC);
            #[cfg(not(target_os = "macos"))]
            let capture_shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyC);

            let capture_handle = app.handle().clone();
            app.global_shortcut()
                .on_shortcut(capture_shortcut, move |_app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        let _ = capture_handle.emit("capture-this", ());
                    }
                })?;

            setup_tray(app)?;

            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_always_on_top(true);
                let _ = win.set_skip_taskbar(true);
                // Default dock: right edge, collapsed peek. Frontend restores
                // the persisted edge/expanded preference immediately after load.
                let _ = window::dock_window_inner(&win, window::DockEdge::Right, false, false);
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running CLNCH desktop");
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", "Show sidebar", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "Hide sidebar", true, None::<&str>)?;
    let pause = MenuItem::with_id(app, "pause", "Pause clipboard monitoring", true, None::<&str>)?;
    let resume = MenuItem::with_id(app, "resume", "Resume clipboard monitoring", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit CLNCH", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &hide, &pause, &resume, &quit])?;

    let _tray = TrayIconBuilder::new()
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .tooltip("CLNCH — honest memory")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_always_on_top(true);
                    let _ = app.emit("toggle-sidebar-force-expand", ());
                }
            }
            "hide" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }
            "pause" => {
                if let Some(monitor) = app.try_state::<ClipboardMonitor>() {
                    monitor.set_enabled(false);
                    let _ = app.emit("clipboard-monitoring", false);
                }
            }
            "resume" => {
                if let Some(monitor) = app.try_state::<ClipboardMonitor>() {
                    monitor.set_enabled(true);
                    let _ = app.emit("clipboard-monitoring", true);
                }
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                    let _ = app.emit("toggle-sidebar", ());
                }
            }
        })
        .build(app)?;

    Ok(())
}
