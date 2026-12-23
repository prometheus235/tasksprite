#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use std::{sync::Mutex, thread, time::Duration};
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

// Must match the popup window in tauri.conf.json.
const POPUP_WIDTH: f64 = 420.0;
const POPUP_HEIGHT: f64 = 460.0;

#[derive(Clone, Serialize, Deserialize)]
struct PopupItem {
    key: String,
    title: String,
    message: String,
    image: Option<String>,
}

#[derive(Default)]
struct Popups(Mutex<Vec<PopupItem>>);

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn hide_popup(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("popup") {
        let _ = window.hide();
    }
}

/// Bottom-right corner of the primary screen, clear of the taskbar or dock.
fn place_popup(app: &AppHandle) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("popup") else { return Ok(()) };
    let Some(monitor) = window.primary_monitor()? else { return Ok(()) };
    let area = monitor.work_area();
    // Use the known size: right after show() the window can still report a tiny one.
    let scale = monitor.scale_factor();
    let size = PhysicalSize::new((POPUP_WIDTH * scale) as u32, (POPUP_HEIGHT * scale) as u32);
    let margin = (16.0 * scale) as i32;
    window.set_position(PhysicalPosition::new(
        area.position.x + area.size.width as i32 - size.width as i32 - margin,
        area.position.y + area.size.height as i32 - size.height as i32 - margin,
    ))
}

#[tauri::command]
fn show_popup(app: AppHandle, popups: State<Popups>, item: PopupItem) -> Result<(), String> {
    {
        let mut queue = popups.0.lock().map_err(|error| error.to_string())?;
        queue.retain(|queued| queued.key != item.key);
        queue.push(item);
    }
    let window = app.get_webview_window("popup").ok_or("The popup window is missing.")?;
    window.show().map_err(|error| error.to_string())?;
    let _ = place_popup(&app);
    app.emit_to("popup", "popups-changed", ()).map_err(|error| error.to_string())
}

#[tauri::command]
fn get_popups(popups: State<Popups>) -> Vec<PopupItem> {
    popups.0.lock().map(|queue| queue.clone()).unwrap_or_default()
}

#[tauri::command]
fn dismiss_popup(app: AppHandle, popups: State<Popups>) {
    let Ok(mut queue) = popups.0.lock() else { return };
    if !queue.is_empty() {
        queue.remove(0);
    }
    if queue.is_empty() {
        hide_popup(&app);
    }
    drop(queue);
    let _ = app.emit_to("popup", "popups-changed", ());
}

#[tauri::command]
fn open_main(app: AppHandle) {
    show_main(&app);
}

/// Saves a backup to Downloads, never overwriting an earlier file.
#[tauri::command]
fn save_backup(app: AppHandle, name: String, contents: String) -> Result<String, String> {
    let folder = app.path().download_dir().map_err(|error| error.to_string())?;
    let stem: String = name
        .trim_end_matches(".json")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();
    let mut path = folder.join(format!("{stem}.json"));
    let mut copy = 2;
    while path.exists() {
        path = folder.join(format!("{stem}-{copy}.json"));
        copy += 1;
    }
    std::fs::write(&path, contents).map_err(|error| error.to_string())?;
    Ok(path.display().to_string())
}

fn main() {
    tauri::Builder::default()
        // Opening TaskSprite again shows the running copy, so reminders are never sent twice.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .manage(Popups::default())
        .invoke_handler(tauri::generate_handler![show_popup, get_popups, dismiss_popup, open_main, save_backup])
        .setup(|app| {
            let handle = app.handle();
            let open = MenuItem::with_id(handle, "open", "Open TaskSprite", true, None::<&str>)?;
            let enabled = handle.autolaunch().is_enabled().unwrap_or(false);
            let startup = CheckMenuItem::with_id(handle, "startup", "Start when I log in", true, enabled, None::<&str>)?;
            let quit = MenuItem::with_id(handle, "quit", "Quit (stops reminders)", true, None::<&str>)?;
            let menu = Menu::with_items(handle, &[&open, &startup, &quit])?;
            let startup_item = startup.clone();
            TrayIconBuilder::new()
                .icon(app.default_window_icon().cloned().ok_or("The app icon is missing.")?)
                .tooltip("TaskSprite")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "open" => show_main(app),
                    "startup" => {
                        let launcher = app.autolaunch();
                        let was_on = launcher.is_enabled().unwrap_or(false);
                        let _ = if was_on { launcher.disable() } else { launcher.enable() };
                        let _ = startup_item.set_checked(launcher.is_enabled().unwrap_or(false));
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            // Timers in a hidden webview are slowed down, so the reminder check is also driven from here.
            let ticker = handle.clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(20));
                let _ = ticker.emit_to("main", "tick", ());
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                if window.label() == "popup" {
                    if let Ok(mut queue) = window.state::<Popups>().0.lock() {
                        queue.clear();
                    }
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("TaskSprite could not start")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_main(_app);
            }
        });
}
