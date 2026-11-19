// Mises à jour de Connector (revue n°7).
//
// Tout reste local : chaque nouvelle version est déposée dans le dossier `Installeur/` du projet
// (`npm run publier`), avec un `latest.json` { version, file, notes, date }. L'app compare ce numéro
// au sien ; si c'est plus récent, elle propose « Mettre à jour » : l'installeur se lance en mode
// passif (barre de progression, aucune question), ferme Connector, remplace les fichiers et relance l'app.
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Serialize, Clone)]
pub struct UpdateInfo {
    pub current: String,
    pub available: Option<String>,
    pub notes: String,
    pub date: String,
    pub folder: String,
}

/// Dossier des versions : réglage `updates` de config.json, sinon `Installeur/` à la racine du projet.
fn folder(app: &AppHandle) -> PathBuf {
    let saved = app.path().app_data_dir().ok()
        .and_then(|d| std::fs::read_to_string(d.join("config.json")).ok())
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get("updates").and_then(|x| x.as_str()).map(PathBuf::from));
    let p = saved.unwrap_or_else(|| PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "\\..\\..\\Installeur")));
    // chemin lisible : sans « ..\..\ » ni préfixe \\?\
    std::fs::canonicalize(&p).map(|c| PathBuf::from(c.to_string_lossy().trim_start_matches(r"\\?\").to_string())).unwrap_or(p)
}

/// "0.10.2" > "0.9.7" (comparaison nombre par nombre).
pub fn newer(candidate: &str, current: &str) -> bool {
    let parse = |v: &str| v.trim().trim_start_matches('v').split(['.', '-', '+']).take(3).map(|x| x.parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    parse(candidate) > parse(current)
}

fn read_latest(app: &AppHandle) -> Option<(serde_json::Value, PathBuf)> {
    let dir = folder(app);
    let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(dir.join("latest.json")).ok()?).ok()?;
    Some((v, dir))
}

#[tauri::command]
pub fn check_update(app: AppHandle) -> UpdateInfo {
    let current = app.package_info().version.to_string();
    let dir = folder(&app);
    let mut info = UpdateInfo { current: current.clone(), available: None, notes: String::new(), date: String::new(), folder: dir.to_string_lossy().to_string() };
    if let Some((v, dir)) = read_latest(&app) {
        let ver = v["version"].as_str().unwrap_or_default().to_string();
        let file = v["file"].as_str().unwrap_or_default();
        if newer(&ver, &current) && !file.is_empty() && dir.join(file).is_file() {
            info.available = Some(ver);
            info.notes = v["notes"].as_str().unwrap_or_default().to_string();
            info.date = v["date"].as_str().unwrap_or_default().to_string();
        }
    }
    info
}

/// Lance l'installeur de la nouvelle version (Windows demande l'accord administrateur), puis quitte.
#[tauri::command]
pub fn install_update(app: AppHandle) -> Result<(), String> {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let (v, dir) = read_latest(&app).ok_or("Aucune nouvelle version trouvée")?;
    let file = dir.join(v["file"].as_str().ok_or("latest.json incomplet")?);
    if !file.is_file() { return Err(format!("Installeur introuvable : {}", file.display())); }
    // /P : installation passive (barre de progression, aucune question) · /R : relance Connector à la fin
    let path = HSTRING::from(file.as_os_str());
    let params = HSTRING::from("/P /R");
    let verb = HSTRING::from("runas");
    let mut sei = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: PCWSTR(verb.as_ptr()),
        lpFile: PCWSTR(path.as_ptr()),
        lpParameters: PCWSTR(params.as_ptr()),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    // échoue si l'utilisateur refuse la demande d'autorisation de Windows : Connector reste alors ouvert
    unsafe { ShellExecuteExW(&mut sei) }.map_err(|_| "Mise à jour annulée (autorisation refusée)".to_string())?;
    if let Some(h) = server::HUB.get() { h.log(&format!("MISE À JOUR vers {}", v["version"].as_str().unwrap_or("?"))); }
    // on se ferme proprement (libère la caméra virtuelle) pour que l'installeur remplace les fichiers
    let a = app.clone();
    std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(600)); a.exit(0); });
    Ok(())
}

use crate::server;

#[cfg(test)]
mod tests {
    use super::newer;
    #[test]
    fn comparaison_des_versions() {
        assert!(newer("0.2.0", "0.1.0"));
        assert!(newer("0.10.0", "0.9.9"));
        assert!(newer("1.0.0", "0.99.99"));
        assert!(!newer("0.1.0", "0.1.0"));
        assert!(!newer("0.1.0", "0.2.0"));
        assert!(newer("v0.2.1", "0.2.0"));
    }
}
