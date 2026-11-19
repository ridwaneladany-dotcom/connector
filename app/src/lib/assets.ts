// Images importées (logo, fond) : copiées dans le dossier des prises (sous-dossier _assets) pour
// rester disponibles à l'export et après un redémarrage (une URL « blob: » disparaît à la fermeture).
const API = "http://localhost:8080/api";

export async function uploadAsset(file: File): Promise<string> {
  const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
  const name = `img-${Date.now()}.${ext}`;
  try {
    const r = await fetch(`${API}/upload?take=_assets&file=${name}&seq=0`, { method: "POST", body: file });
    if (r.ok) return `${API}/file?take=_assets&file=${name}`;
  } catch {}
  return URL.createObjectURL(file); // serveur indisponible (aperçu navigateur) : image temporaire
}
