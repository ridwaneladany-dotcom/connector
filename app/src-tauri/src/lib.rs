//! Cœur de Connector.
//! Phase 1 : uniquement la coquille (fenêtres, barre des tâches, navigation).
//! La logique métier (réseau, décodage, caméra virtuelle, audio, enregistrement) arrive en Phase 2+.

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
        .invoke_handler(tauri::generate_handler![open_main, quit_app])
        .setup(|app| {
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
