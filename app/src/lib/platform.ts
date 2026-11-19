// Accès à Tauri, avec repli silencieux quand l'interface tourne dans un simple navigateur
// (pratique pour prévisualiser l'UI avec `npm run dev`).
import { invoke } from "@tauri-apps/api/core";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function win() {
  if (!isTauri) return null;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

export const windowControls = {
  async minimize() { (await win())?.minimize(); },
  async toggleMaximize() { (await win())?.toggleMaximize(); },
  async close() { (await win())?.close(); },
  async hide() { (await win())?.hide(); },
  async isMaximized() { return (await win())?.isMaximized() ?? false; },
  async setTheme(theme: "light" | "dark" | null) { (await win())?.setTheme(theme); },
};

export async function openMain(path?: string) {
  if (isTauri) await invoke("open_main", { path });
  else if (path) location.assign(path);
}

export async function quitApp() {
  if (isTauri) await invoke("quit_app");
}

/** Écoute les demandes de navigation venant du panneau de la barre des tâches. */
export async function onNavigate(cb: (path: string) => void) {
  if (!isTauri) return () => {};
  const { listen } = await import("@tauri-apps/api/event");
  return listen<string>("navigate", (e) => cb(e.payload));
}

/** Ouvre un fichier avec l'app par défaut de Windows (lecteur vidéo…). */
export async function openFile(path: string) {
  if (!isTauri) return;
  const { openPath } = await import("@tauri-apps/plugin-opener");
  await openPath(path).catch(() => {});
}
/** Montre un fichier (ou dossier) dans l'Explorateur. */
export async function revealFile(path: string) {
  if (!isTauri) return;
  const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
  await revealItemInDir(path).catch(() => {});
}
