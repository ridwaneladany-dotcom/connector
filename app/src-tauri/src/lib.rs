//! Cœur de Connector : fenêtres, barre des tâches, raccourcis, et serveur local intégré (iPhone + prises).

mod server;
mod webcam;
use std::sync::{Arc, Mutex};

use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, WebviewWindow, WindowEvent,
};

/// Affiche la fenêtre principale et lui demande d'aller sur `path` (ex. "/studio").
#[tauri::command]
fn open_main(app: AppHandle, path: Option<String>) {
    if let Some(tray) = app.get_webview_window("tray") {
        let _ = tray.hide();
    }
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.show();
        let _ = main.unminimize();
        let _ = main.set_focus();
        if let Some(p) = path {
            let _ = main.emit("navigate", p);
        }
    }
}

/// Position du curseur, relative à l'écran sur lequel il se trouve (0..1), pour le zoom au clic global.
#[derive(serde::Serialize)]
struct CursorRel { x: f64, y: f64, monitor: String }

#[tauri::command]
fn cursor_rel(app: AppHandle) -> Option<CursorRel> {
    let pos = app.cursor_position().ok()?;
    let main = app.get_webview_window("main")?;
    let m = main.monitor_from_point(pos.x, pos.y).ok().flatten()?;
    let (mp, ms) = (m.position(), m.size());
    Some(CursorRel {
        x: ((pos.x - mp.x as f64) / ms.width as f64).clamp(0.0, 1.0),
        y: ((pos.y - mp.y as f64) / ms.height as f64).clamp(0.0, 1.0),
        monitor: m.name().cloned().unwrap_or_default(),
    })
}

/// Adresses IP du PC, dossier des prises, état du serveur intégré.
#[tauri::command]
fn server_info(state: tauri::State<Arc<Mutex<server::ServerInfo>>>) -> server::ServerInfo {
    state.lock().unwrap().clone()
}

/// État de la webcam (caméra virtuelle créée ? utilisée par une app d'appel ? images envoyées)
#[tauri::command]
fn webcam_status(state: tauri::State<Arc<webcam::Webcam>>) -> webcam::WebcamStatus {
    state.status.lock().unwrap().clone()
}

/// Active / coupe l'envoi de l'image de l'iPhone à « Connector Camera » (coupée = image d'attente).
#[tauri::command]
fn webcam_enable(state: tauri::State<Arc<webcam::Webcam>>, enabled: bool) {
    state.enabled.store(enabled, std::sync::atomic::Ordering::Relaxed);
}

/// Quitte vraiment l'application (la fermeture de la fenêtre ne fait que la masquer).
#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

/// Place le panneau de la barre des tâches au-dessus de l'icône (coin bas-droit de l'écran).
fn toggle_tray_panel(app: &AppHandle, click: PhysicalPosition<f64>) {
    let Some(panel) = app.get_webview_window("tray") else { return };
    if panel.is_visible().unwrap_or(false) {
        let _ = panel.hide();
        return;
    }
    position_panel(&panel, click);
    let _ = panel.show();
    let _ = panel.set_focus();
}

fn position_panel(panel: &WebviewWindow, click: PhysicalPosition<f64>) {
    let size = panel.outer_size().unwrap_or_default();
    let monitor = panel
        .monitor_from_point(click.x, click.y)
        .ok()
        .flatten()
        .or_else(|| panel.primary_monitor().ok().flatten());
    let Some(m) = monitor else { return };
    let area = m.work_area();
    let margin = (12.0 * m.scale_factor()) as i32;
    let right = area.position.x + area.size.width as i32;
    let bottom = area.position.y + area.size.height as i32;
    let x = (click.x as i32 - size.width as i32 / 2)
        .min(right - size.width as i32 - margin)
        .max(area.position.x + margin);
    let y = bottom - size.height as i32 - margin;
    let _ = panel.set_position(PhysicalPosition::new(x, y));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![open_main, quit_app, cursor_rel, server_info, webcam_status, webcam_enable])
        .setup(|app| {
            // Serveur local : iPhone (HTTPS), interface (HTTP localhost), installation du certificat
            let recordings = app.path().video_dir().unwrap_or_else(|_| std::env::temp_dir()).join("Connector");
            let data_dir = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("Connector"));
            let info = Arc::new(Mutex::new(server::ServerInfo {
                ips: vec![], recordings: recordings.to_string_lossy().to_string(),
                https_port: server::HTTPS_PORT, setup_port: server::SETUP_PORT, error: None,
            }));
            app.manage(info.clone());
            tauri::async_runtime::spawn(server::run(server::Config { recordings, data_dir }, info));
            // Webcam : caméra virtuelle + envoi des images de l'iPhone
            let cam = webcam::Webcam::new();
            app.manage(cam.clone());
            webcam::create_virtual_camera(cam.clone());
            webcam::start_feed(cam);

            // Icône + menu (clic droit) de la barre des tâches
            let open = MenuItem::with_id(app, "open", "Ouvrir Connector", true, None::<&str>)?;
            let studio = MenuItem::with_id(app, "studio", "Ouvrir le Studio", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &studio, &quit])?;

            TrayIconBuilder::with_id("connector")
                .icon(app.default_window_icon().cloned().expect("icône manquante"))
                .tooltip("Connector")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => open_main(app.clone(), None),
                    "studio" => open_main(app.clone(), Some("/studio".into())),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        position,
                        ..
                    } = event
                    {
                        toggle_tray_panel(tray.app_handle(), position);
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            // Fermer la fenêtre principale = la masquer : la webcam continue de tourner (F2.6)
            ("main", WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                let _ = window.hide();
            }
            // Le panneau de la barre des tâches se ferme dès qu'il perd le focus
            ("tray", WindowEvent::Focused(false)) => {
                let _ = window.hide();
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("erreur au lancement de Connector");
}
