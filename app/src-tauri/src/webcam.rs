//! Mode Webcam (PRD F2) : « Connector Camera » montre l'iPhone dans Meet, Teams, Zoom…
//!
//! 1. Au démarrage, l'app crée la caméra virtuelle (MFCreateVirtualCamera, durée = session de l'app).
//! 2. Un fil dédié reçoit le flux H.264 de l'iPhone (via le serveur intégré), le décode (OpenH264),
//!    l'ajuste en 1920×1080 (iPhone vertical affiché en entier, jamais déformé, jamais en miroir)
//!    et l'écrit dans la mémoire partagée lue par la DLL de la caméra.
//! 3. Le décodage ne tourne que si une app d'appel utilise réellement la caméra (CPU économisé).

use crate::server::{Out, HUB};
use fast_image_resize::{images::{Image, ImageRef}, FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use std::sync::{atomic::{AtomicBool, AtomicU32, Ordering}, Arc, Mutex};
use std::time::{Duration, Instant};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::Memory::{MapViewOfFile, OpenFileMappingW, UnmapViewOfFile, FILE_MAP_ALL_ACCESS, MEMORY_MAPPED_VIEW_ADDRESS};
use windows::Win32::System::SystemInformation::GetTickCount64;

// --- doit correspondre à vcam/src/shared.h ---
const SHM_NAME: PCWSTR = w!("Global\\ConnectorVCamFrames");
const MAGIC: u32 = 0x5443_4E43;
const HEADER: usize = 64;
const OUT_W: usize = 1920;
const OUT_H: usize = 1080;
const TOTAL: usize = HEADER + OUT_W * OUT_H * 3 / 2;

#[derive(serde::Serialize, Clone, Default)]
pub struct WebcamStatus {
    pub camera_created: bool,
    pub camera_error: Option<String>,
    pub in_use: bool,      // une app d'appel lit la caméra
    pub frames: u64,       // images envoyées à la caméra
    pub decode_ms: f32,
}

pub struct Webcam {
    pub enabled: AtomicBool,
    pub status: Mutex<WebcamStatus>,
    digital_x100: AtomicU32,
}

impl Webcam {
    pub fn new() -> Arc<Self> {
        Arc::new(Self { enabled: AtomicBool::new(true), status: Mutex::new(WebcamStatus::default()), digital_x100: AtomicU32::new(100) })
    }
}

// --------------------------------------------------------------------------------------------
// Caméra virtuelle (garde l'objet COM vivant pendant toute la session)
// --------------------------------------------------------------------------------------------
pub fn create_virtual_camera(cam: Arc<Webcam>) {
    std::thread::spawn(move || unsafe {
        use windows::Win32::Media::MediaFoundation::*;
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let res = (|| -> windows::core::Result<IMFVirtualCamera> {
            MFStartup(MF_VERSION, MFSTARTUP_FULL)?;
            let vc = MFCreateVirtualCamera(
                MFVirtualCameraType_SoftwareCameraSource,
                MFVirtualCameraLifetime_Session,
                MFVirtualCameraAccess_CurrentUser,
                w!("Connector Camera"),
                w!("{9C3A1F64-2B7E-4D85-A0C9-5E1F7B2D8A36}"),
                None,
            )?;
            vc.Start(None)?;
            Ok(vc)
        })();
        match res {
            Ok(vc) => {
                cam.status.lock().unwrap().camera_created = true;
                if let Some(h) = HUB.get() { h.log("caméra virtuelle créée"); }
                let _keep = vc;
                loop { std::thread::park(); }
            }
            Err(e) => {
                let msg = format!("{e} (la DLL de la caméra est-elle installée ?)");
                cam.status.lock().unwrap().camera_error = Some(msg.clone());
                if let Some(h) = HUB.get() { h.log(&format!("caméra virtuelle impossible : {msg}")); }
            }
        }
    });
}

// --------------------------------------------------------------------------------------------
// Mémoire partagée (créée par la DLL quand une app ouvre la caméra)
// --------------------------------------------------------------------------------------------
struct Shm { map: HANDLE, view: *mut u8 }
unsafe impl Send for Shm {}
impl Shm {
    fn open() -> Option<Shm> {
        unsafe {
            let map = OpenFileMappingW(FILE_MAP_ALL_ACCESS.0, false, SHM_NAME).ok()?;
            let view = MapViewOfFile(map, FILE_MAP_ALL_ACCESS, 0, 0, TOTAL);
            if view.Value.is_null() { let _ = CloseHandle(map); return None; }
            Some(Shm { map, view: view.Value as *mut u8 })
        }
    }
    fn reader_tick(&self) -> u64 { unsafe { std::ptr::read_volatile(self.view.add(32) as *const u64) } }
    /// Écrit une image NV12 1920×1080 (verrou par numéro de séquence).
    fn write(&self, nv12: &[u8]) {
        unsafe {
            let v = self.view;
            let seq = v.add(16) as *mut i64;
            let s = std::ptr::read_volatile(seq);
            std::ptr::write_volatile(seq, s | 1); // impair : écriture en cours
            std::sync::atomic::fence(Ordering::SeqCst);
            std::ptr::write_volatile(v as *mut u32, MAGIC);
            std::ptr::write_volatile(v.add(4) as *mut u32, 1);
            std::ptr::write_volatile(v.add(8) as *mut u32, OUT_W as u32);
            std::ptr::write_volatile(v.add(12) as *mut u32, OUT_H as u32);
            std::ptr::copy_nonoverlapping(nv12.as_ptr(), v.add(HEADER), nv12.len().min(TOTAL - HEADER));
            std::ptr::write_volatile(v.add(24) as *mut u64, GetTickCount64());
            std::sync::atomic::fence(Ordering::SeqCst);
            std::ptr::write_volatile(seq, (s | 1) + 1); // pair : stable
        }
    }
}
impl Drop for Shm {
    fn drop(&mut self) {
        unsafe {
            let _ = UnmapViewOfFile(MEMORY_MAPPED_VIEW_ADDRESS { Value: self.view as *mut _ });
            let _ = CloseHandle(self.map);
        }
    }
}

// --------------------------------------------------------------------------------------------
// Décodage + mise au format 1920×1080 NV12
// --------------------------------------------------------------------------------------------
struct Scaler { resizer: Resizer, y: Vec<u8>, u: Vec<u8>, v: Vec<u8> }

impl Scaler {
    /// Copie un plan (avec pas de ligne) dans un tampon contigu.
    fn plane(dst: &mut Vec<u8>, src: &[u8], stride: usize, w: usize, h: usize) {
        dst.resize(w * h, 0);
        for r in 0..h { dst[r * w..r * w + w].copy_from_slice(&src[r * stride..r * stride + w]); }
    }

    /// I420 (w×h) → NV12 1920×1080 : recadrage numérique `digital`, image entière centrée (bandes noires si besoin).
    fn to_nv12(&mut self, yuv: &openh264::decoder::DecodedYUV, digital: f32, out: &mut [u8]) -> Option<()> {
        use openh264::formats::YUVSource;
        let (w, h) = yuv.dimensions();
        let (sy, su, sv) = yuv.strides();
        Self::plane(&mut self.y, yuv.y(), sy, w, h);
        Self::plane(&mut self.u, yuv.u(), su, w / 2, h / 2);
        Self::plane(&mut self.v, yuv.v(), sv, w / 2, h / 2);
        // zone source (recadrage centré)
        let d = digital.max(1.0) as f64;
        let (cw, ch) = (w as f64 / d, h as f64 / d);
        let (cx, cy) = ((w as f64 - cw) / 2.0, (h as f64 - ch) / 2.0);
        // ajustement « contenir » dans 1920×1080, dimensions paires
        let k = (OUT_W as f64 / cw).min(OUT_H as f64 / ch);
        let tw = ((cw * k) as usize / 2 * 2).max(2);
        let th = ((ch * k) as usize / 2 * 2).max(2);
        let (ox, oy) = ((OUT_W - tw) / 2 / 2 * 2, (OUT_H - th) / 2 / 2 * 2);
        // fond noir
        out[..OUT_W * OUT_H].fill(16);
        out[OUT_W * OUT_H..].fill(128);
        let opts = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Bilinear));
        // luminance
        let src = ImageRef::new(w as u32, h as u32, &self.y, PixelType::U8).ok()?;
        let mut dst = Image::new(tw as u32, th as u32, PixelType::U8);
        self.resizer.resize(&src, &mut dst, &opts.clone().crop(cx, cy, cw, ch)).ok()?;
        let yb = dst.buffer();
        for r in 0..th { out[(oy + r) * OUT_W + ox..(oy + r) * OUT_W + ox + tw].copy_from_slice(&yb[r * tw..r * tw + tw]); }
        // chrominance (U et V à demi-résolution, entrelacées en NV12)
        let (uw, uh) = (w / 2, h / 2);
        let (tw2, th2) = (tw / 2, th / 2);
        let crop2 = opts.clone().crop(cx / 2.0, cy / 2.0, cw / 2.0, ch / 2.0);
        let su_img = ImageRef::new(uw as u32, uh as u32, &self.u, PixelType::U8).ok()?;
        let sv_img = ImageRef::new(uw as u32, uh as u32, &self.v, PixelType::U8).ok()?;
        let mut du = Image::new(tw2 as u32, th2 as u32, PixelType::U8);
        let mut dv = Image::new(tw2 as u32, th2 as u32, PixelType::U8);
        self.resizer.resize(&su_img, &mut du, &crop2).ok()?;
        self.resizer.resize(&sv_img, &mut dv, &crop2).ok()?;
        let (ub, vb) = (du.buffer(), dv.buffer());
        let uv = &mut out[OUT_W * OUT_H..];
        for r in 0..th2 {
            let row = (oy / 2 + r) * OUT_W + ox;
            for c in 0..tw2 { uv[row + c * 2] = ub[r * tw2 + c]; uv[row + c * 2 + 1] = vb[r * tw2 + c]; }
        }
        Some(())
    }
}

pub fn start_feed(cam: Arc<Webcam>) {
    std::thread::spawn(move || {
        // attendre le serveur
        let hub = loop { if let Some(h) = HUB.get() { break h.clone(); } std::thread::sleep(Duration::from_millis(200)); };
        let mut rx = hub.subscribe();
        let mut shm: Option<Shm> = None;
        let mut last_try = Instant::now() - Duration::from_secs(5);
        let mut decoder: Option<openh264::decoder::Decoder> = None;
        let mut scaler = Scaler { resizer: Resizer::new(), y: vec![], u: vec![], v: vec![] };
        let mut out = vec![0u8; OUT_W * OUT_H * 3 / 2];
        let mut active = false;
        let rt = tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap();
        loop {
            let msg = rt.block_on(async { tokio::time::timeout(Duration::from_millis(500), rx.recv()).await });
            // la DLL crée la mémoire partagée dès qu'une app ouvre la caméra
            if shm.is_none() && last_try.elapsed() > Duration::from_secs(1) { shm = Shm::open(); last_try = Instant::now(); }
            let in_use = shm.as_ref().map(|s| unsafe { GetTickCount64() }.saturating_sub(s.reader_tick()) < 2000).unwrap_or(false);
            let want = in_use && cam.enabled.load(Ordering::Relaxed);
            if want && !active { hub.send_to_phone(r#"{"t":"keyframe"}"#); decoder = openh264::decoder::Decoder::new().ok(); }
            if !want { decoder = None; }
            active = want;
            cam.status.lock().unwrap().in_use = in_use;
            let Ok(msg) = msg else { continue };
            match msg {
                Ok(Out::Text(t)) => {
                    if t.contains(r#""t":"config""#) {
                        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) {
                            let d = v.get("digital").and_then(|x| x.as_f64()).unwrap_or(1.0);
                            cam.digital_x100.store((d * 100.0) as u32, Ordering::Relaxed);
                        }
                        if active { decoder = openh264::decoder::Decoder::new().ok(); hub.send_to_phone(r#"{"t":"keyframe"}"#); }
                    }
                }
                Ok(Out::Bin(b)) if active => {
                    if b.len() <= 18 { continue; }
                    let (Some(dec), Some(s)) = (decoder.as_mut(), shm.as_ref()) else { continue };
                    let t0 = Instant::now();
                    match dec.decode(&b[18..]) {
                        Ok(Some(yuv)) => {
                            let digital = cam.digital_x100.load(Ordering::Relaxed) as f32 / 100.0;
                            if scaler.to_nv12(&yuv, digital, &mut out).is_some() {
                                s.write(&out);
                                let mut st = cam.status.lock().unwrap();
                                st.frames += 1;
                                st.decode_ms = st.decode_ms * 0.9 + t0.elapsed().as_secs_f32() * 1000.0 * 0.1;
                            }
                        }
                        Ok(None) => {}
                        Err(_) => { decoder = openh264::decoder::Decoder::new().ok(); hub.send_to_phone(r#"{"t":"keyframe"}"#); }
                    }
                }
                Ok(_) => {}
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => { if active { hub.send_to_phone(r#"{"t":"keyframe"}"#); } }
                Err(_) => {}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use openh264::encoder::Encoder;
    use openh264::formats::{RgbSliceU8, YUVBuffer};

    /// Chaîne complète de la webcam : image → H.264 → décodage → 1920×1080 NV12.
    fn roundtrip(w: usize, h: usize, digital: f32) -> Vec<u8> {
        // image de test : moitié gauche blanche, moitié droite noire
        let mut rgb = vec![0u8; w * h * 3];
        for y in 0..h { for x in 0..w / 2 { let i = (y * w + x) * 3; rgb[i] = 255; rgb[i + 1] = 255; rgb[i + 2] = 255; } }
        let yuv = YUVBuffer::from_rgb_source(RgbSliceU8::new(&rgb, (w, h)));
        let mut enc = Encoder::new().unwrap();
        let bits = enc.encode(&yuv).unwrap().to_vec();
        let mut dec = openh264::decoder::Decoder::new().unwrap();
        let out_yuv = dec.decode(&bits).unwrap().expect("image décodée");
        let mut scaler = Scaler { resizer: Resizer::new(), y: vec![], u: vec![], v: vec![] };
        let mut out = vec![0u8; OUT_W * OUT_H * 3 / 2];
        scaler.to_nv12(&out_yuv, digital, &mut out).expect("conversion");
        out
    }

    #[test]
    fn paysage_remplit_l_image() {
        let out = roundtrip(1280, 720, 1.0);
        let y = |x: usize, yy: usize| out[yy * OUT_W + x];
        assert!(y(200, 540) > 200, "gauche blanche : {}", y(200, 540));
        assert!(y(1700, 540) < 40, "droite noire : {}", y(1700, 540));
    }

    #[test]
    fn portrait_entier_avec_bandes() {
        let out = roundtrip(720, 1280, 1.0);
        let y = |x: usize, yy: usize| out[yy * OUT_W + x];
        // image 9:16 centrée : bandes noires sur les côtés, contenu au milieu
        assert!(y(50, 540) <= 20, "bande gauche : {}", y(50, 540));
        assert!(y(1870, 540) <= 20, "bande droite : {}", y(1870, 540));
        assert!(y(800, 540) > 200, "contenu blanc au centre-gauche : {}", y(800, 540));
    }

    #[test]
    fn recadrage_numerique() {
        // zoom ×2 : on ne garde que le centre ; la frontière blanc/noir reste au milieu
        let out = roundtrip(1280, 720, 2.0);
        let y = |x: usize, yy: usize| out[yy * OUT_W + x];
        assert!(y(700, 540) > 200 && y(1220, 540) < 40);
    }
}
