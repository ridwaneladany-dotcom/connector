// Vignettes fixes des prises (thumb.jpg dans le dossier de la prise) : générées une seule fois,
// au lieu de lire des vidéos de plusieurs centaines de Mo dans la bibliothèque.
const API = "http://localhost:8080/api";
let queue: Promise<void> = Promise.resolve();

/** Génère (une fois) et enregistre la vignette d'une prise ; retourne son URL ou null. */
export function makeThumb(takeId: string, src: string, at: number): Promise<string | null> {
  const job = queue.then(async () => {
    const v = document.createElement("video");
    v.crossOrigin = "anonymous"; v.muted = true; v.preload = "auto"; v.src = src;
    try {
      await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error("lecture")); setTimeout(() => rej(new Error("délai")), 15000); });
      v.currentTime = Math.min(at, Math.max(0, v.duration - 0.1));
      await new Promise<void>((res) => { v.onseeked = () => res(); setTimeout(res, 5000); });
      const c = document.createElement("canvas");
      const k = Math.min(1, 480 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
      c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.8));
      if (!blob) return null;
      const r = await fetch(`${API}/upload?take=${encodeURIComponent(takeId)}&file=thumb.jpg&seq=0`, { method: "POST", body: blob });
      return r.ok ? `${API}/file?take=${encodeURIComponent(takeId)}&file=thumb.jpg&v=${Date.now()}` : null;
    } catch { return null; }
    finally { v.removeAttribute("src"); v.load(); }
  });
  queue = job.then(() => {});
  return job;
}
