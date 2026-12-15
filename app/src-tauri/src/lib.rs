//! Cœur de Connector : fenêtres, barre des tâches, raccourcis, et serveur local intégré (iPhone + prises).

mod update;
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
#[derive(serde::Serialize, Clone)]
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

/// Zoom au double-clic gauche, partout sur le PC, pendant une prise (remplace Ctrl+W, qui volait
/// le raccourci « fermer l'onglet » aux autres applis). On observe le bouton gauche toutes les 8 ms :
/// deux appuis rapprochés (délai de double-clic de Windows, moins de 8 px d'écart) = un double-clic.
/// 0.3.0 : on note aussi la trajectoire de la souris (~20 fois/s) et l'heure exacte de chaque
/// double-clic, sur l'horloge de la prise : le zoom de la vidéo finale suit la souris en douceur,
/// et rien ne dépend des minuteurs de l'interface (ralentis par Windows quand la fenêtre est réduite).
static DBLCLICK_ON: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
#[derive(Default)]
struct PointerLog { cursor: Vec<[f32; 3]>, clicks: Vec<[f32; 3]> }
static POINTER: Mutex<PointerLog> = Mutex::new(PointerLog { cursor: Vec::new(), clicks: Vec::new() });

#[derive(serde::Serialize, Clone)]
struct DblClick { x: f64, y: f64, t: f64 }

/// `origin_ms` : heure (ms depuis 1970) du début de la prise ; les temps notés sont relatifs à elle.
#[tauri::command]
fn dblclick_watch(app: AppHandle, enabled: bool, origin_ms: Option<f64>) {
    use std::sync::atomic::Ordering::SeqCst;
    if !enabled { DBLCLICK_ON.store(false, SeqCst); return; }
    if DBLCLICK_ON.swap(true, SeqCst) { return; } // déjà actif
    *POINTER.lock().unwrap() = PointerLog::default();
    let origin = origin_ms.unwrap_or(now_ms() as f64);
    // écrans (position et taille en pixels physiques), lus une fois
    let screens: Vec<(i32, i32, i32, i32)> = app.available_monitors().unwrap_or_default().iter()
        .map(|m| (m.position().x, m.position().y, m.size().width as i32, m.size().height as i32)).collect();
    std::thread::spawn(move || {
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, GetDoubleClickTime, VK_LBUTTON};
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let rel = |p: POINT| -> (f32, f32) {
            let (x, y, w, h) = screens.iter().copied().find(|&(x, y, w, h)| p.x >= x && p.x < x + w && p.y >= y && p.y < y + h)
                .or(screens.first().copied()).unwrap_or((0, 0, 1920, 1080));
            (((p.x - x) as f32 / w.max(1) as f32).clamp(0.0, 1.0), ((p.y - y) as f32 / h.max(1) as f32).clamp(0.0, 1.0))
        };
        let t_now = || ((now_ms() as f64 - origin) / 1000.0) as f32;
        let delay = std::time::Duration::from_millis(unsafe { GetDoubleClickTime() } as u64);
        let (mut was_down, mut last): (bool, Option<(std::time::Instant, POINT)>) = (true, None);
        let (mut last_pos, mut last_sample, mut tick) = ((-1.0f32, -1.0f32), -10.0f32, 0u32);
        while DBLCLICK_ON.load(SeqCst) {
            let mut p = POINT::default();
            unsafe { let _ = GetCursorPos(&mut p); }
            // trajectoire : toutes les ~48 ms si la souris a bougé, et au moins une fois par seconde
            tick += 1;
            if tick % 6 == 0 {
                let (x, y) = rel(p);
                let t = t_now();
                let moved = (x - last_pos.0).abs() > 0.0005 || (y - last_pos.1).abs() > 0.0005;
                if moved || t - last_sample >= 1.0 {
                    POINTER.lock().unwrap().cursor.push([(t * 1000.0).round() / 1000.0, (x * 10000.0).round() / 10000.0, (y * 10000.0).round() / 10000.0]);
                    last_pos = (x, y); last_sample = t;
                }
            }
            let down = unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) } as u16 & 0x8000 != 0;
            if down && !was_down {
                let now = std::time::Instant::now();
                match last {
                    Some((t, q)) if now - t <= delay && (p.x - q.x).abs() < 8 && (p.y - q.y).abs() < 8 => {
                        last = None;
                        // double-clic dans Connector lui-même (boutons du Studio) : pas de zoom
                        let own = app.webview_windows().values().any(|w| w.is_focused().unwrap_or(false));
                        if !own {
                            let (x, y) = rel(p);
                            let t = t_now();
                            POINTER.lock().unwrap().clicks.push([t, x, y]);
                            let _ = app.emit("global-dblclick", DblClick { x: x as f64, y: y as f64, t: t as f64 });
                        }
                    }
                    _ => last = Some((now, p)),
                }
            }
            was_down = down;
            std::thread::sleep(std::time::Duration::from_millis(8));
        }
    });
}

/// Trajectoire de la souris et double-clics de la dernière prise : { cursor: [[t,x,y]…], clicks: [[t,x,y]…] }.
#[tauri::command]
fn pointer_log() -> serde_json::Value {
    let p = POINTER.lock().unwrap();
    serde_json::json!({ "cursor": p.cursor, "clicks": p.clicks })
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

/// Exclut (ou non) les fenêtres de Connector des captures d'écran (PRD F4.12). Le prompteur l'est toujours.
#[tauri::command]
fn set_capture_exclusion(app: AppHandle, enabled: bool) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE};
    for (label, exclude) in [("main", enabled), ("tray", enabled), ("prompteur", true)] {
        if let Some(w) = app.get_webview_window(label) {
            if let Ok(h) = w.hwnd() {
                unsafe { let _ = SetWindowDisplayAffinity(HWND(h.0 as _), if exclude { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE }); }
            }
        }
    }
}

/// Espace libre (octets) sur le disque du dossier donné (PRD F4.10).
#[tauri::command]
fn disk_free(path: String) -> u64 {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let mut avail = 0u64;
    let p = HSTRING::from(path.as_str());
    unsafe { let _ = GetDiskFreeSpaceExW(&p, Some(&mut avail), None, None); }
    avail
}

/// Mémoire du PC. Quand `commitFreeMb` tombe à zéro, Windows refuse toute allocation et la fenêtre
/// de Connector plante (c'est ce qui a coupé une prise de 13 min le 26/11/2026).
#[tauri::command]
fn memory_status() -> serde_json::Value {
    use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    unsafe { let _ = GlobalMemoryStatusEx(&mut m); }
    let mb = |b: u64| b / (1024 * 1024);
    serde_json::json!({
        "load": m.dwMemoryLoad, "physFreeMb": mb(m.ullAvailPhys),
        "commitFreeMb": mb(m.ullAvailPageFile), "commitTotalMb": mb(m.ullTotalPageFile),
    })
}

/// Dernier signal de vie de l'interface principale (ms). Sert à savoir si elle a planté.
static HEARTBEAT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
fn now_ms() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }
#[tauri::command]
fn heartbeat() { HEARTBEAT.store(now_ms(), std::sync::atomic::Ordering::Relaxed); }

/// Connector relancé alors qu'il tourne déjà (souvent masqué dans la barre des tâches) : on réaffiche
/// la fenêtre. Si l'interface ne répond plus (plantage de WebView2), on la recharge.
fn on_second_instance(app: &AppHandle) {
    let Some(main) = app.get_webview_window("main") else { return };
    let last = HEARTBEAT.load(std::sync::atomic::Ordering::Relaxed);
    if last > 0 && now_ms().saturating_sub(last) > 6000 {
        if let Some(h) = server::HUB.get() { h.log("interface sans réponse : rechargement"); }
        let _ = main.reload();
    }
    open_main(app.clone(), None);
}

/// Change le dossier des prises (mémorisé dans config.json).
#[tauri::command]
fn set_recordings_dir(app: AppHandle, state: tauri::State<Arc<Mutex<server::ServerInfo>>>, path: String) -> Result<(), String> {
    let p = std::path::PathBuf::from(&path);
    std::fs::create_dir_all(&p).map_err(|e| e.to_string())?;
    if let Some(h) = server::HUB.get() { h.set_rec_dir(p.clone()); }
    state.lock().unwrap().recordings = path.clone();
    let cfg = app.path().app_data_dir().map_err(|e| e.to_string())?.join("config.json");
    std::fs::write(cfg, serde_json::json!({ "recordings": path }).to_string()).map_err(|e| e.to_string())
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
        // toujours en premier : une 2e instance se ferme aussitôt et réveille la première
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| on_second_instance(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .invoke_handler(tauri::generate_handler![open_main, quit_app, cursor_rel, server_info, webcam_status, webcam_enable, set_capture_exclusion, disk_free, memory_status, heartbeat, dblclick_watch, pointer_log, set_recordings_dir, update::check_update, update::install_update])
        .setup(|app| {
            // Serveur local : iPhone (HTTPS), interface (HTTP localhost), installation du certificat
            // dossier des prises : Vidéos\Connector (en développement : variable CONNECTOR_RECORDINGS)
            let saved = app.path().app_data_dir().ok()
                .and_then(|d| std::fs::read_to_string(d.join("config.json")).ok())
                .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
                .and_then(|v| v.get("recordings").and_then(|x| x.as_str()).map(std::path::PathBuf::from));
            let recordings = std::env::var("CONNECTOR_RECORDINGS").map(std::path::PathBuf::from).ok().or(saved)
                .unwrap_or_else(|| app.path().video_dir().unwrap_or_else(|_| std::env::temp_dir()).join("Connector"));
            // lancé avec Windows : on démarre réduit dans la barre des tâches
            if std::env::args().any(|a| a == "--minimized") {
                if let Some(w) = app.get_webview_window("main") { let _ = w.hide(); }
            }
            // Connector masqué des captures par défaut ; le prompteur toujours
            set_capture_exclusion(app.handle().clone(), true);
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
            ("prompteur", WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                let _ = window.hide();
            }
            ("tray", WindowEvent::Focused(false)) => {
                let _ = window.hide();
            }
            _ => {}
        })
        .run(tauri::generate_context!())
        .expect("erreur au lancement de Connector");
}
