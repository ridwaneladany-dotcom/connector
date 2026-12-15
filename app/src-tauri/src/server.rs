//! Serveur local intégré à Connector (remplace le relais Node de la Phase 0).
//!
//! - HTTPS :8443 (réseau local)  : page iPhone, WebSocket du téléphone, envoi de fichiers
//! - HTTP  127.0.0.1:8080        : WebSocket et API pour l'interface de l'app
//! - HTTP  :8081 (réseau local)  : page d'installation du certificat (profil iOS)
//!
//! Le flux vidéo de l'iPhone est relayé tel quel vers l'interface (qui le décode et l'enregistre).
//! Aucune erreur ne doit arrêter le serveur : chaque requête renvoie une erreur propre.

use axum::{
    body::Body,
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Query, State,
    },
    http::{header, HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Router,
};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt},
    sync::{broadcast, mpsc},
};
use tower_http::cors::CorsLayer;

pub const HTTPS_PORT: u16 = 8443;
pub const LOCAL_PORT: u16 = 8080;
pub const SETUP_PORT: u16 = 8081;

const PHONE_HTML: &str = include_str!("../../../phone/index.html");
const PHONE_JS: &str = include_str!("../../../phone/phone.js");
const LOGO_SVG: &str = include_str!("../../../assets/brand/logo.svg");

#[derive(Clone)]
pub enum Out {
    Bin(axum::body::Bytes),
    Text(String),
}

/// Accès au hub pour les autres modules (webcam).
pub static HUB: std::sync::OnceLock<Arc<Hub>> = std::sync::OnceLock::new();

pub struct Hub {
    phone: Mutex<Option<mpsc::UnboundedSender<String>>>,
    phone_gen: Mutex<u64>,
    viewers: broadcast::Sender<Out>,
    last_config: Mutex<Option<String>>,
    recordings: Mutex<PathBuf>,
    log_file: PathBuf,
    expected: Mutex<HashMap<PathBuf, u64>>,
    ca_pem: String,
}

pub struct Config {
    pub recordings: PathBuf,
    pub data_dir: PathBuf,
}

#[derive(serde::Serialize, Clone)]
pub struct ServerInfo {
    pub ips: Vec<String>,
    pub recordings: String,
    pub https_port: u16,
    pub setup_port: u16,
    pub error: Option<String>,
}

/// 0.3.0 : le dossier Connector (Vidéos\Connector) ne contient plus que deux dossiers clairs :
///   « Vidéos finales » : les vidéos exportées, nommées « date – titre.mp4 » (+ chapitres YouTube en .txt) ;
///   « Prises (fichiers bruts) » : les pistes séparées de chaque prise (caméra, écran, micro), pour le montage.
pub const FINAL_DIR: &str = "Vidéos finales";
pub const RAW_DIR: &str = "Prises (fichiers bruts)";

/// Range les anciennes prises (prise-… et _corbeille à la racine) dans le dossier des fichiers bruts.
/// Déplacement sur le même disque : instantané, rien n'est copié ni perdu.
fn organize(root: &std::path::Path, hub: &Hub) {
    let raw = root.join(RAW_DIR);
    let _ = std::fs::create_dir_all(&raw);
    let _ = std::fs::create_dir_all(root.join(FINAL_DIR));
    let Ok(rd) = std::fs::read_dir(root) else { return };
    let mut moved = 0;
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !e.path().is_dir() || !(name.starts_with("prise-") || name == "_corbeille") { continue; }
        let dest = raw.join(&name);
        if name == "_corbeille" && dest.exists() {
            for x in std::fs::read_dir(e.path()).into_iter().flatten().flatten() { let _ = std::fs::rename(x.path(), dest.join(x.file_name())); }
            let _ = std::fs::remove_dir(e.path());
            continue;
        }
        match std::fs::rename(e.path(), &dest) {
            Ok(_) => moved += 1,
            Err(err) => hub.log(&format!("rangement de {name} impossible : {err}")),
        }
    }
    if moved > 0 { hub.log(&format!("{moved} prise(s) rangée(s) dans « {RAW_DIR} »")); }
    // une seule fois : les vidéos déjà exportées apparaissent aussi dans « Vidéos finales »
    let mark = raw.join(".finales-0.3.0");
    if mark.exists() { return; }
    let mut n = 0;
    for e in std::fs::read_dir(&raw).into_iter().flatten().flatten() {
        let id = e.file_name().to_string_lossy().to_string();
        if !id.starts_with("prise-") { continue; }
        let meta: serde_json::Value = std::fs::read_to_string(e.path().join("take.json")).ok().and_then(|x| serde_json::from_str(&x).ok()).unwrap_or_default();
        let title = meta["title"].as_str().unwrap_or(&id).to_string();
        for f in std::fs::read_dir(e.path()).into_iter().flatten().flatten() {
            let file = f.file_name().to_string_lossy().to_string();
            if !file.starts_with("export-") || !file.ends_with(".mp4") { continue; }
            let suffix = if file.contains("9x16") { " (vertical)" } else if file.contains("1x1") { " (carré)" } else { "" };
            let name = final_name(&title, &id, suffix);
            if publish_file(&f.path(), &root.join(FINAL_DIR), &name).is_ok() { n += 1; }
        }
    }
    let _ = std::fs::write(&mark, "");
    if n > 0 { hub.log(&format!("{n} vidéo(s) déjà exportée(s) ajoutée(s) à « {FINAL_DIR} »")); }
}

/// Nom lisible d'une vidéo finale : le titre, précédé de la date s'il ne la contient pas déjà.
fn final_name(title: &str, id: &str, suffix: &str) -> String {
    let date = id.strip_prefix("prise-").and_then(|x| x.get(..10)).unwrap_or("");
    if title.starts_with("Prise du") || date.is_empty() { format!("{title}{suffix}") } else { format!("{date} – {title}{suffix}") }
}

/// Place une vidéo dans « Vidéos finales » : lien vers le même fichier (aucun espace disque en plus),
/// ou copie si le lien est impossible (autre disque).
fn publish_file(src: &std::path::Path, dir: &std::path::Path, name: &str) -> std::io::Result<PathBuf> {
    std::fs::create_dir_all(dir)?;
    let dest = dir.join(format!("{}.mp4", file_name_safe(name)));
    let _ = std::fs::remove_file(&dest);
    if std::fs::hard_link(src, &dest).is_err() { std::fs::copy(src, &dest)?; }
    Ok(dest)
}

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn local_ips() -> Vec<IpAddr> {
    if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| !i.is_loopback())
        .map(|i| i.ip())
        .filter(|ip| ip.is_ipv4())
        .collect()
}

impl Hub {
    /// Dossier des fichiers bruts des prises (une prise = un sous-dossier prise-…).
    pub fn rec_dir(&self) -> PathBuf { self.recordings.lock().unwrap().join(RAW_DIR) }
    /// Dossier des vidéos terminées, celles qu'on publie.
    pub fn final_dir(&self) -> PathBuf { self.recordings.lock().unwrap().join(FINAL_DIR) }
    pub fn set_rec_dir(&self, p: PathBuf) { let _ = std::fs::create_dir_all(&p); organize(&p, self); *self.recordings.lock().unwrap() = p; }
    pub fn subscribe(&self) -> broadcast::Receiver<Out> { self.viewers.subscribe() }
    pub fn send_to_phone(&self, text: &str) {
        if let Some(p) = self.phone.lock().unwrap().as_ref() { let _ = p.send(text.to_string()); }
    }
    pub fn log(&self, msg: &str) {
        let line = format!("{} SERVEUR {}\n", now_ms(), msg);
        let _ = std::fs::OpenOptions::new().create(true).append(true).open(&self.log_file).and_then(|mut f| std::io::Write::write_all(&mut f, line.as_bytes()));
    }
}

// ---------------------------------------------------------------------------------------------
// Certificats : autorité locale (déjà installée sur l'iPhone) + certificat serveur ré-signé au
// démarrage avec les adresses IP actuelles du PC (iOS : SAN obligatoire, validité ≤ 825 jours).
// ---------------------------------------------------------------------------------------------
fn civil(days_since_epoch: i64) -> (i32, u8, u8) {
    // algorithme de H. Hinnant (jours depuis 1970-01-01 → date)
    let z = days_since_epoch + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    ((y + if m <= 2 { 1 } else { 0 }) as i32, m as u8, d as u8)
}

fn ensure_certs(dir: &Path) -> Result<(String, String, String), String> {
    use rcgen::*;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let (ca_crt, ca_key) = (dir.join("ca.crt"), dir.join("ca.key"));
    let today = (now_ms() / 86_400_000) as i64;
    if !ca_crt.exists() || !ca_key.exists() {
        let mut p = CertificateParams::default();
        p.distinguished_name.push(DnType::CommonName, "Connector Local CA");
        p.distinguished_name.push(DnType::OrganizationName, "Connector");
        p.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
        p.key_usages = vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::CrlSign];
        let (y, m, d) = civil(today - 1);
        p.not_before = date_time_ymd(y, m, d);
        let (y, m, d) = civil(today + 3650);
        p.not_after = date_time_ymd(y, m, d);
        let key = KeyPair::generate().map_err(|e| e.to_string())?;
        let cert = p.self_signed(&key).map_err(|e| e.to_string())?;
        std::fs::write(&ca_crt, cert.pem()).map_err(|e| e.to_string())?;
        std::fs::write(&ca_key, key.serialize_pem()).map_err(|e| e.to_string())?;
    }
    let ca_pem = std::fs::read_to_string(&ca_crt).map_err(|e| e.to_string())?;
    let ca_kp = KeyPair::from_pem(&std::fs::read_to_string(&ca_key).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let ca_params = CertificateParams::from_ca_cert_pem(&ca_pem).map_err(|e| e.to_string())?;
    let ca_cert = ca_params.self_signed(&ca_kp).map_err(|e| e.to_string())?;

    let mut p = CertificateParams::new(vec!["localhost".to_string()]).map_err(|e| e.to_string())?;
    p.distinguished_name.push(DnType::CommonName, "Connector PC");
    p.subject_alt_names.push(SanType::IpAddress("127.0.0.1".parse().unwrap()));
    for ip in local_ips() {
        p.subject_alt_names.push(SanType::IpAddress(ip));
    }
    p.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
    p.key_usages = vec![KeyUsagePurpose::DigitalSignature, KeyUsagePurpose::KeyEncipherment];
    let (y, m, d) = civil(today - 1);
    p.not_before = date_time_ymd(y, m, d);
    let (y, m, d) = civil(today + 790);
    p.not_after = date_time_ymd(y, m, d);
    let key = KeyPair::generate().map_err(|e| e.to_string())?;
    let cert = p.signed_by(&key, &ca_cert, &ca_kp).map_err(|e| e.to_string())?;
    Ok((cert.pem(), key.serialize_pem(), ca_pem))
}

fn mobileconfig(ca_pem: &str) -> String {
    let der64: String = ca_pem.lines().filter(|l| !l.starts_with("-----")).collect();
    format!(r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>PayloadContent</key><array><dict>
    <key>PayloadCertificateFileName</key><string>connector-local-ca.cer</string>
    <key>PayloadContent</key><data>{der64}</data>
    <key>PayloadDescription</key><string>Autorité locale de Connector : permet à l'iPhone de se connecter au PC en HTTPS.</string>
    <key>PayloadDisplayName</key><string>Connector Local CA</string>
    <key>PayloadIdentifier</key><string>app.connector.local.ca.cert</string>
    <key>PayloadType</key><string>com.apple.security.root</string>
    <key>PayloadUUID</key><string>5E2B9C1A-7F3D-4B8E-A6C2-1D9F0E7B3A54</string>
    <key>PayloadVersion</key><integer>1</integer>
  </dict></array>
  <key>PayloadDisplayName</key><string>Connector</string>
  <key>PayloadDescription</key><string>Connector par Ridwane Ladany — certificat pour relier cet iPhone à Connector sur ton PC.</string>
  <key>PayloadIdentifier</key><string>app.connector.local.ca</string>
  <key>PayloadOrganization</key><string>Ridwane Ladany</string>
  <key>PayloadRemovalDisallowed</key><false/>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>8A41D6E2-3C9B-4F75-B0E8-6D2A1C4F9B37</string>
  <key>PayloadVersion</key><integer>1</integer>
</dict></plist>"#)
}

fn setup_page(host: &str) -> String {
    format!(r#"<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connector — Installation</title>
<style>body{{margin:0;background:#000;color:#FCFCFD;font:16px/1.5 -apple-system,system-ui,sans-serif;padding:28px 20px}}h1{{font-size:24px;letter-spacing:-.02em;margin:14px 0 18px}}
img{{width:52px;height:52px;border-radius:23%;box-shadow:0 0 0 1px #3A3A42}}.s{{display:flex;gap:12px;margin:0 0 16px}}.s b{{flex:none;width:26px;height:26px;border-radius:50%;background:rgba(0,82,255,.2);color:#5C8DFF;display:grid;place-items:center;font-size:13px}}
a.btn{{display:block;text-align:center;background:#0052FF;color:#fff;text-decoration:none;font-weight:600;font-size:17px;padding:15px;border-radius:14px;margin:8px 0 26px}}a.sec{{background:#1C1C1F}}.m{{color:#A8A8B3;font-size:14px}}</style></head>
<body><img src="/logo.svg" alt=""><h1>Relier ton iPhone à Connector</h1>
<div class="s"><b>1</b><div>Touche le bouton ci-dessous, puis <strong>Autoriser</strong>.</div></div>
<a class="btn" href="/connector.mobileconfig">Télécharger le profil Connector</a>
<div class="s"><b>2</b><div>Ouvre <strong>Réglages</strong> → en haut « Profil téléchargé » (ou Général → VPN et gestion de l'appareil) → <strong>Installer</strong>.</div></div>
<div class="s"><b>3</b><div>Réglages → Général → Informations → tout en bas <strong>Réglages des certificats</strong> → active « Connector Local CA ».</div></div>
<div class="s"><b>4</b><div>Reviens ici et ouvre la caméra :</div></div>
<a class="btn sec" href="https://{host}:{HTTPS_PORT}/">Ouvrir Connector</a>
<p class="m">Le profil ne contient qu'un certificat. Tu peux le supprimer quand tu veux depuis Réglages → Général → VPN et gestion de l'appareil.</p></body></html>"#)
}

// ---------------------------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------------------------
pub async fn run(cfg: Config, info: Arc<Mutex<ServerInfo>>) {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let _ = std::fs::create_dir_all(&cfg.recordings);
    let log_file = cfg.data_dir.join("connector.log");
    let certs = match ensure_certs(&cfg.data_dir.join("certs")) {
        Ok(c) => c,
        Err(e) => {
            info.lock().unwrap().error = Some(format!("certificats : {e}"));
            return;
        }
    };
    let (viewers, _) = broadcast::channel::<Out>(2048);
    let hub = Arc::new(Hub {
        phone: Mutex::new(None),
        phone_gen: Mutex::new(0),
        viewers,
        last_config: Mutex::new(None),
        recordings: Mutex::new(cfg.recordings.clone()),
        log_file,
        expected: Mutex::new(HashMap::new()),
        ca_pem: certs.2.clone(),
    });
    hub.log("démarrage");
    organize(&cfg.recordings, &hub);
    let _ = HUB.set(hub.clone());

    let app = Router::new()
        .route("/", get(|| async { Html(PHONE_HTML) }))
        .route("/index.html", get(|| async { Html(PHONE_HTML) }))
        .route("/phone.js", get(|| async { ([(header::CONTENT_TYPE, "text/javascript; charset=utf-8"), (header::CACHE_CONTROL, "no-store")], PHONE_JS) }))
        .route("/logo.svg", get(|| async { ([(header::CONTENT_TYPE, "image/svg+xml")], LOGO_SVG) }))
        .route("/ca.crt", get(ca_crt))
        .route("/ws", get(ws_handler))
        .route("/api/upload", post(api_upload))
        .route("/api/take", post(api_take_write).delete(api_take_delete))
        .route("/api/publish", post(api_publish))
        .route("/api/takes", get(api_takes))
        .route("/api/file", get(api_file))
        .route("/api/log", post(api_log))
        .layer(CorsLayer::permissive())
        .with_state(hub.clone());

    // HTTP local (interface de l'app)
    let local = app.clone();
    tokio::spawn(async move {
        match tokio::net::TcpListener::bind(("127.0.0.1", LOCAL_PORT)).await {
            Ok(l) => { let _ = axum::serve(l, local).await; }
            Err(e) => eprintln!("port {LOCAL_PORT} indisponible : {e}"),
        }
    });

    // Page d'installation du certificat (HTTP, réseau local)
    let ca = hub.ca_pem.clone();
    let setup = Router::new()
        .route("/", get(|headers: HeaderMap| async move {
            let host = headers.get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("").split(':').next().unwrap_or("").to_string();
            Html(setup_page(&host))
        }))
        .route("/logo.svg", get(|| async { ([(header::CONTENT_TYPE, "image/svg+xml")], LOGO_SVG) }))
        .route("/connector.mobileconfig", get(move || {
            let body = mobileconfig(&ca);
            async move {
                ([(header::CONTENT_TYPE, "application/x-apple-aspen-config"), (header::CONTENT_DISPOSITION, "attachment; filename=\"connector.mobileconfig\"")], body)
            }
        }));
    tokio::spawn(async move {
        if let Ok(l) = tokio::net::TcpListener::bind(("0.0.0.0", SETUP_PORT)).await {
            let _ = axum::serve(l, setup).await;
        }
    });

    {
        let mut i = info.lock().unwrap();
        i.ips = local_ips().iter().map(|ip| ip.to_string()).collect();
        i.recordings = cfg.recordings.to_string_lossy().to_string();
    }

    // HTTPS (iPhone)
    match axum_server::tls_rustls::RustlsConfig::from_pem(certs.0.into_bytes(), certs.1.into_bytes()).await {
        Ok(tls) => {
            let addr = SocketAddr::from(([0, 0, 0, 0], HTTPS_PORT));
            if let Err(e) = axum_server::bind_rustls(addr, tls).serve(app.into_make_service()).await {
                info.lock().unwrap().error = Some(format!("HTTPS : {e}"));
            }
        }
        Err(e) => info.lock().unwrap().error = Some(format!("TLS : {e}")),
    }
}

async fn ca_crt(State(hub): State<Arc<Hub>>) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, "application/x-x509-ca-cert")], hub.ca_pem.clone())
}

// ---------------------------------------------------------------------------------------------
// WebSocket : relais iPhone ↔ interface
// ---------------------------------------------------------------------------------------------
#[derive(Deserialize)]
struct WsQuery { role: Option<String> }

async fn ws_handler(ws: WebSocketUpgrade, Query(q): Query<WsQuery>, State(hub): State<Arc<Hub>>) -> Response {
    let phone = q.role.as_deref() != Some("viewer");
    ws.max_message_size(16 * 1024 * 1024).on_upgrade(move |s| async move {
        if phone { phone_session(s, hub).await } else { viewer_session(s, hub).await }
    })
}

fn pong(text: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    if v.get("t")?.as_str()? != "ping" { return None; }
    Some(serde_json::json!({ "t": "pong", "c": v.get("c"), "s": now_ms() as u64 }).to_string())
}

async fn phone_session(socket: WebSocket, hub: Arc<Hub>) {
    let (mut tx, mut rx) = socket.split();
    let (to_phone, mut from_hub) = mpsc::unbounded_channel::<String>();
    let my_gen = { let mut g = hub.phone_gen.lock().unwrap(); *g += 1; *g };
    *hub.phone.lock().unwrap() = Some(to_phone.clone());
    hub.log("iPhone connecté");
    let _ = hub.viewers.send(Out::Text(r#"{"t":"phone","connected":true}"#.into()));
    let writer = tokio::spawn(async move {
        while let Some(t) = from_hub.recv().await {
            if tx.send(Message::Text(t.into())).await.is_err() { break; }
        }
    });
    while let Some(Ok(msg)) = rx.next().await {
        match msg {
            Message::Binary(b) => { let _ = hub.viewers.send(Out::Bin(b)); }
            Message::Text(t) => {
                let t = t.to_string();
                if let Some(p) = pong(&t) { let _ = to_phone.send(p); continue; }
                if t.contains(r#""t":"config""#) { *hub.last_config.lock().unwrap() = Some(t.clone()); }
                let _ = hub.viewers.send(Out::Text(t));
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    writer.abort();
    if *hub.phone_gen.lock().unwrap() == my_gen {
        *hub.phone.lock().unwrap() = None;
        hub.log("iPhone déconnecté");
        let _ = hub.viewers.send(Out::Text(r#"{"t":"phone","connected":false}"#.into()));
    }
}

async fn viewer_session(socket: WebSocket, hub: Arc<Hub>) {
    let (mut tx, mut rx) = socket.split();
    let mut sub = hub.viewers.subscribe();
    let (to_self, mut own) = mpsc::unbounded_channel::<String>();
    if let Some(c) = hub.last_config.lock().unwrap().clone() { let _ = to_self.send(c); }
    let phone_now = hub.phone.lock().unwrap().clone();
    if let Some(p) = phone_now {
        let _ = to_self.send(r#"{"t":"phone","connected":true}"#.into());
        let _ = p.send(r#"{"t":"keyframe"}"#.into());
    }
    let writer = tokio::spawn(async move {
        loop {
            tokio::select! {
                m = sub.recv() => match m {
                    Ok(Out::Bin(b)) => { if tx.send(Message::Binary(b)).await.is_err() { break; } }
                    Ok(Out::Text(t)) => { if tx.send(Message::Text(t.into())).await.is_err() { break; } }
                    Err(broadcast::error::RecvError::Lagged(_)) => continue, // trop lent : on saute des images
                    Err(_) => break,
                },
                t = own.recv() => match t {
                    Some(t) => { if tx.send(Message::Text(t.into())).await.is_err() { break; } }
                    None => break,
                },
            }
        }
    });
    while let Some(Ok(msg)) = rx.next().await {
        if let Message::Text(t) = msg {
            let t = t.to_string();
            if let Some(p) = pong(&t) { let _ = to_self.send(p); continue; }
            let phone = hub.phone.lock().unwrap().clone();
            if let Some(p) = phone { let _ = p.send(t); }
        } else if let Message::Close(_) = msg { break; }
    }
    writer.abort();
}

// ---------------------------------------------------------------------------------------------
// API des prises : recordings/<ID>/{camera.mp4, ecran.mp4|webm, micro.webm, take.json}
// ---------------------------------------------------------------------------------------------
#[derive(Deserialize)]
struct TakeQuery { take: Option<String>, file: Option<String>, seq: Option<u64> }

fn safe(s: &str) -> bool {
    !s.is_empty() && s.len() <= 80 && s.chars().all(|c| c.is_ascii_alphanumeric() || "._-".contains(c)) && !s.starts_with('.')
}
fn err(code: StatusCode, msg: &str) -> Response {
    (code, [(header::CONTENT_TYPE, "application/json")], serde_json::json!({ "error": msg }).to_string()).into_response()
}
fn ok_json(v: serde_json::Value) -> Response {
    ([(header::CONTENT_TYPE, "application/json"), (header::CACHE_CONTROL, "no-store")], v.to_string()).into_response()
}

async fn api_upload(State(hub): State<Arc<Hub>>, Query(q): Query<TakeQuery>, body: Body) -> Response {
    let (Some(take), Some(file)) = (q.take, q.file) else { return err(StatusCode::BAD_REQUEST, "paramètres manquants") };
    if !safe(&take) || !safe(&file) { return err(StatusCode::BAD_REQUEST, "nom invalide"); }
    let dir = hub.rec_dir().join(&take);
    if let Err(e) = tokio::fs::create_dir_all(&dir).await { return err(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()); }
    let path = dir.join(&file);
    let seq = q.seq.unwrap_or(0);
    let expected = *hub.expected.lock().unwrap().get(&path).unwrap_or(&0);
    if seq != 0 && seq != expected { return err(StatusCode::CONFLICT, "morceau hors d'ordre"); }
    // seq 0 : on supprime d'abord l'ancien fichier (un nouvel export ne doit pas écraser, à travers le lien,
    // la vidéo déjà placée dans « Vidéos finales »)
    if seq == 0 { let _ = tokio::fs::remove_file(&path).await; }
    let f = if seq == 0 { tokio::fs::File::create(&path).await } else { tokio::fs::OpenOptions::new().append(true).open(&path).await };
    let mut f = match f { Ok(f) => f, Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()) };
    let mut stream = body.into_data_stream();
    while let Some(chunk) = stream.next().await {
        match chunk {
            Ok(b) => { if let Err(e) = f.write_all(&b).await { return err(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()); } }
            Err(e) => return err(StatusCode::BAD_REQUEST, &e.to_string()),
        }
    }
    let _ = f.flush().await;
    hub.expected.lock().unwrap().insert(path.clone(), seq + 1);
    let size = tokio::fs::metadata(&path).await.map(|m| m.len()).unwrap_or(0);
    ok_json(serde_json::json!({ "ok": true, "size": size }))
}

async fn api_take_write(State(hub): State<Arc<Hub>>, Query(q): Query<TakeQuery>, body: String) -> Response {
    let Some(take) = q.take.filter(|t| safe(t)) else { return err(StatusCode::BAD_REQUEST, "nom invalide") };
    let path = hub.rec_dir().join(&take).join("take.json");
    let mut cur: serde_json::Value = tokio::fs::read_to_string(&path).await.ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(serde_json::json!({}));
    let new: serde_json::Value = match serde_json::from_str(&body) { Ok(v) => v, Err(e) => return err(StatusCode::BAD_REQUEST, &e.to_string()) };
    if let (Some(c), Some(n)) = (cur.as_object_mut(), new.as_object()) { for (k, v) in n { c.insert(k.clone(), v.clone()); } c.insert("id".into(), take.clone().into()); }
    let _ = tokio::fs::create_dir_all(path.parent().unwrap()).await;
    match tokio::fs::write(&path, serde_json::to_string_pretty(&cur).unwrap_or_default()).await {
        Ok(_) => ok_json(serde_json::json!({ "ok": true })),
        Err(e) => err(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    }
}

async fn api_takes(State(hub): State<Arc<Hub>>) -> Response {
    let mut takes = vec![];
    if let Ok(mut rd) = tokio::fs::read_dir(hub.rec_dir()).await {
        while let Ok(Some(e)) = rd.next_entry().await {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with('_') || !e.path().is_dir() { continue; }
            let mut files = vec![];
            let (mut newest, mut oldest) = (0u128, u128::MAX); // dates des fichiers média (ms)
            if let Ok(mut fd) = tokio::fs::read_dir(e.path()).await {
                while let Ok(Some(f)) = fd.next_entry().await {
                    let n = f.file_name().to_string_lossy().to_string();
                    if n == "take.json" { continue; }
                    let Ok(m) = f.metadata().await else { continue };
                    let ms = |t: std::io::Result<std::time::SystemTime>| t.ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis());
                    if !n.starts_with("export-") && n != "thumb.jpg" {
                        if let Some(t) = ms(m.modified()) { newest = newest.max(t); }
                        if let Some(t) = ms(m.created()) { oldest = oldest.min(t); }
                    }
                    files.push(serde_json::json!({ "name": n, "size": m.len() }));
                }
            }
            let stale = newest > 0 && now_ms().saturating_sub(newest) > 30_000; // plus rien n'arrive depuis 30 s
            let meta = tokio::fs::read_to_string(e.path().join("take.json")).await.ok().and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
            let mut v = match meta {
                // prise interrompue (plantage, coupure) : take.json écrit au début et mis à jour toutes les 5 s
                Some(mut v) if v["status"] == "en-cours" && stale => {
                    v["status"] = "brut".into();
                    v["recovered"] = true.into();
                    if let Some(t) = v["title"].as_str() { v["title"] = format!("{t} (récupérée)").into(); }
                    let _ = tokio::fs::write(e.path().join("take.json"), serde_json::to_string_pretty(&v).unwrap_or_default()).await;
                    hub.log(&format!("prise récupérée après interruption : {name}"));
                    v
                }
                Some(v) => v,
                // ancienne version sans take.json au début : on reconstruit le minimum pour ne rien perdre
                None if stale && !files.is_empty() => {
                    let start = if oldest == u128::MAX { newest } else { oldest };
                    let mut tracks = serde_json::Map::new();
                    for f in &files {
                        let n = f["name"].as_str().unwrap_or_default();
                        for k in ["camera", "ecran", "micro"] {
                            if n.starts_with(&format!("{k}.")) { tracks.insert(k.into(), serde_json::json!({ "file": n, "startedAt": start as f64 })); }
                        }
                    }
                    let v = serde_json::json!({
                        "id": name, "title": format!("Prise récupérée ({name})"), "startedAt": start as f64,
                        "duration": (newest.saturating_sub(start) as f64 / 1000.0).max(1.0), "format": "16:9",
                        "tracks": tracks, "timeline": { "scenes": [], "zooms": [] }, "status": "brut", "recovered": true,
                    });
                    let _ = tokio::fs::write(e.path().join("take.json"), serde_json::to_string_pretty(&v).unwrap_or_default()).await;
                    hub.log(&format!("prise sans take.json reconstruite : {name}"));
                    v
                }
                None => continue,
            };
            v["files"] = files.into();
            takes.push(v);
        }
    }
    takes.sort_by(|a, b| b["startedAt"].as_f64().unwrap_or(0.0).partial_cmp(&a["startedAt"].as_f64().unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal));
    ok_json(serde_json::json!({ "dir": hub.rec_dir().to_string_lossy(), "final": hub.final_dir().to_string_lossy(), "takes": takes }))
}

async fn api_file(State(hub): State<Arc<Hub>>, Query(q): Query<TakeQuery>, headers: HeaderMap) -> Response {
    let (Some(take), Some(file)) = (q.take, q.file) else { return err(StatusCode::BAD_REQUEST, "paramètres manquants") };
    if !safe(&take) || !safe(&file) { return err(StatusCode::BAD_REQUEST, "nom invalide"); }
    let path = hub.rec_dir().join(&take).join(&file);
    let Ok(mut f) = tokio::fs::File::open(&path).await else { return err(StatusCode::NOT_FOUND, "introuvable") };
    let size = f.metadata().await.map(|m| m.len()).unwrap_or(0);
    let mime = if file.ends_with(".mp4") { "video/mp4" } else if file.ends_with(".webm") { "video/webm" } else if file.ends_with(".jpg") { "image/jpeg" } else if file.ends_with(".png") { "image/png" } else { "application/octet-stream" };
    let range = headers.get(header::RANGE).and_then(|r| r.to_str().ok()).and_then(|r| r.strip_prefix("bytes=")).map(|r| {
        let mut it = r.splitn(2, '-');
        let s = it.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
        let e = it.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(size.saturating_sub(1)).min(size.saturating_sub(1));
        (s, e)
    });
    if let Some((start, end)) = range {
        if start > end || start >= size { return err(StatusCode::RANGE_NOT_SATISFIABLE, "plage invalide"); }
        let _ = f.seek(std::io::SeekFrom::Start(start)).await;
        let len = end - start + 1;
        let body = Body::from_stream(tokio_util::io::ReaderStream::new(f.take(len)));
        return Response::builder().status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, mime).header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_RANGE, format!("bytes {start}-{end}/{size}")).header(header::CONTENT_LENGTH, len)
            .body(body).unwrap_or_else(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "réponse"));
    }
    Response::builder().header(header::CONTENT_TYPE, mime).header(header::ACCEPT_RANGES, "bytes").header(header::CONTENT_LENGTH, size)
        .body(Body::from_stream(tokio_util::io::ReaderStream::new(f))).unwrap_or_else(|_| err(StatusCode::INTERNAL_SERVER_ERROR, "réponse"))
}

#[derive(serde::Deserialize)]
struct PublishReq { take: String, file: String, name: String, chapters: Option<String> }

/// Copie une vidéo exportée dans « Vidéos finales » sous un nom lisible (date – titre.mp4),
/// avec à côté le texte des chapitres à coller dans la description YouTube.
async fn api_publish(State(hub): State<Arc<Hub>>, body: String) -> Response {
    let Ok(r) = serde_json::from_str::<PublishReq>(&body) else { return err(StatusCode::BAD_REQUEST, "requête invalide") };
    if !safe(&r.take) || !safe(&r.file) { return err(StatusCode::BAD_REQUEST, "nom invalide"); }
    let src = hub.rec_dir().join(&r.take).join(&r.file);
    let name = file_name_safe(&r.name);
    let dir = hub.final_dir();
    let dest = match publish_file(&src, &dir, &name) { Ok(d) => d, Err(e) => return err(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()) };
    let txt = dir.join(format!("{name} - chapitres YouTube.txt"));
    match r.chapters.filter(|c| !c.trim().is_empty()) {
        Some(c) => { let _ = tokio::fs::write(&txt, c.replace('\n', "\r\n")).await; }
        None => { let _ = tokio::fs::remove_file(&txt).await; }
    }
    hub.log(&format!("vidéo finale : {}", dest.display()));
    ok_json(serde_json::json!({ "ok": true, "path": dest.to_string_lossy() }))
}

/// Nom de fichier Windows valide à partir d'un titre libre.
fn file_name_safe(s: &str) -> String {
    let t: String = s.chars().map(|c| if "<>:\"/\\|?*".contains(c) || c.is_control() { '-' } else { c }).collect();
    let t = t.trim().trim_end_matches(['.', ' ']).chars().take(120).collect::<String>();
    if t.is_empty() { "Vidéo".into() } else { t }
}

async fn api_take_delete(State(hub): State<Arc<Hub>>, Query(q): Query<TakeQuery>) -> Response {
    let Some(take) = q.take.filter(|t| safe(t)) else { return err(StatusCode::BAD_REQUEST, "nom invalide") };
    let src = hub.rec_dir().join(&take);
    if !src.exists() { return err(StatusCode::NOT_FOUND, "introuvable"); }
    let bin = hub.rec_dir().join("_corbeille");
    let _ = tokio::fs::create_dir_all(&bin).await;
    // un fichier encore ouvert (lecture en cours) peut bloquer le déplacement : on réessaie un peu, sans jamais planter
    for _ in 0..10 {
        match tokio::fs::rename(&src, bin.join(format!("{take}-{}", now_ms()))).await {
            Ok(_) => return ok_json(serde_json::json!({ "ok": true })),
            Err(_) => tokio::time::sleep(std::time::Duration::from_millis(300)).await,
        }
    }
    hub.log(&format!("corbeille impossible pour {take} (fichier ouvert ?)"));
    err(StatusCode::CONFLICT, "fichier encore utilisé : réessaie dans un instant")
}

async fn api_log(State(hub): State<Arc<Hub>>, body: String) -> Response {
    if let Ok(mut f) = tokio::fs::OpenOptions::new().create(true).append(true).open(&hub.log_file).await {
        let _ = f.write_all(format!("{}\n", body.replace('\n', " ")).as_bytes()).await;
    }
    StatusCode::NO_CONTENT.into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Une prise coupée par un plantage ne doit jamais disparaître de la liste.
    #[tokio::test]
    async fn prises_interrompues_recuperees() {
        let dir = std::env::temp_dir().join(format!("connector-takes-{}", now_ms()));
        let old = SystemTime::now() - std::time::Duration::from_secs(120);
        let media = |take: &str, file: &str, aged: bool| {
            let p = dir.join(take);
            std::fs::create_dir_all(&p).unwrap();
            let f = std::fs::File::create(p.join(file)).unwrap();
            std::io::Write::write_all(&mut &f, &[0u8; 64]).unwrap();
            if aged { f.set_modified(old).unwrap(); }
        };
        // A : ancienne version, plantage avant take.json → reconstruite
        media("prise-a", "camera.mp4", true);
        media("prise-a", "micro.webm", true);
        // B : take.json « en-cours », plus rien n'arrive depuis 2 min → récupérée
        media("prise-b", "camera.mp4", true);
        media("prise-b", "export-16x9.mp4", true);
        std::fs::write(dir.join("prise-b/take.json"), r#"{"id":"prise-b","title":"Prise B","startedAt":1,"duration":600,"status":"en-cours","tracks":{}}"#).unwrap();
        // C : enregistrement en cours (fichiers récents) → laissée telle quelle
        media("prise-c", "camera.mp4", false);
        std::fs::write(dir.join("prise-c/take.json"), r#"{"id":"prise-c","startedAt":2,"status":"en-cours","tracks":{}}"#).unwrap();

        let (viewers, _) = broadcast::channel::<Out>(4);
        let hub = Arc::new(Hub {
            phone: Mutex::new(None), phone_gen: Mutex::new(0), viewers, last_config: Mutex::new(None),
            recordings: Mutex::new(dir.clone()), log_file: dir.join("test.log"), expected: Mutex::new(HashMap::new()), ca_pem: String::new(),
        });
        // anciennes prises à la racine : rangées dans « Prises (fichiers bruts) »
        organize(&dir, &hub);
        assert!(dir.join(FINAL_DIR).is_dir() && !dir.join("prise-a").exists());
        assert!(dir.join(FINAL_DIR).join("Prise B.mp4").exists(), "ancienne vidéo exportée visible dans Vidéos finales");
        let res = api_takes(State(hub)).await;
        let dir = dir.join(RAW_DIR);
        let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
        let v: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        let get = |id: &str| v["takes"].as_array().unwrap().iter().find(|t| t["id"] == id).cloned().unwrap_or_else(|| panic!("{id} absente"));

        let a = get("prise-a");
        assert_eq!(a["recovered"], true);
        assert_eq!(a["tracks"]["camera"]["file"], "camera.mp4");
        assert_eq!(a["tracks"]["micro"]["file"], "micro.webm");
        assert!(dir.join("prise-a/take.json").exists(), "take.json reconstruit sur le disque");

        let b = get("prise-b");
        assert_eq!(b["status"], "brut");
        assert_eq!(b["recovered"], true);
        assert_eq!(b["title"], "Prise B (récupérée)");
        assert!(std::fs::read_to_string(dir.join("prise-b/take.json")).unwrap().contains("\"brut\""));

        let c = get("prise-c");
        assert_eq!(c["status"], "en-cours");
        assert!(c.get("recovered").is_none());
        let _ = std::fs::remove_dir_all(dir.parent().unwrap());
    }

    #[test]
    fn noms_de_fichiers_valides() {
        assert_eq!(final_name("Prise du 14 décembre à 20:42", "prise-2026-12-14T19-42-11", ""), "Prise du 14 décembre à 20:42");
        assert_eq!(final_name("Tuto Notion", "prise-2026-12-14T19-42-11", " (vertical)"), "2026-12-14 – Tuto Notion (vertical)");
        assert_eq!(file_name_safe("2026-12-14 – Tuto : Notion / partie 2?"), "2026-12-14 – Tuto - Notion - partie 2-");
        assert_eq!(file_name_safe("  ... "), "Vidéo");
    }

    #[test]
    fn dates_civiles() {
        assert_eq!(civil(0), (1970, 1, 1));
        assert_eq!(civil(19_723), (2024, 1, 1));
        assert_eq!(civil(20_773), (2026, 11, 16));
    }

    #[test]
    fn noms_de_fichiers_proteges() {
        assert!(safe("prise-2026-11-19T01-38-38"));
        assert!(safe("camera.mp4"));
        assert!(!safe("../secret"));
        assert!(!safe("a/b"));
        assert!(!safe(".cache"));
        assert!(!safe(""));
    }

    #[test]
    fn profil_ios_contient_le_certificat() {
        let pem = "-----BEGIN CERTIFICATE-----\nQUJD\nREVG\n-----END CERTIFICATE-----\n";
        let x = mobileconfig(pem);
        assert!(x.contains("<data>QUJDREVG</data>"));
        assert!(x.contains("com.apple.security.root"));
    }

    #[test]
    fn certificats_generes_et_resignes() {
        let dir = std::env::temp_dir().join(format!("connector-test-{}", now_ms()));
        let (cert, key, ca) = ensure_certs(&dir).expect("certificats");
        assert!(cert.contains("BEGIN CERTIFICATE") && key.contains("PRIVATE KEY") && ca.contains("BEGIN CERTIFICATE"));
        // second démarrage : même autorité, nouveau certificat serveur
        let (_, _, ca2) = ensure_certs(&dir).expect("certificats 2");
        assert_eq!(ca, ca2);
        let _ = std::fs::remove_dir_all(dir);
    }
}
