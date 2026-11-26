// Fonctions système de l'app (Tauri) : masquage des captures, espace disque, dossier des prises,
// lancement avec Windows, fenêtre du prompteur. Sans Tauri (aperçu navigateur) : rien ne se passe.
import { isTauri } from "$lib/platform";
import { log } from "$lib/log.svelte";

async function core() { return import("@tauri-apps/api/core"); }

export async function setCaptureExclusion(enabled: boolean) {
  if (!isTauri) return;
  await (await core()).invoke("set_capture_exclusion", { enabled }).catch((e) => log("warn", `Masquage des captures : ${e}`));
}

export async function diskFree(path: string): Promise<number | null> {
  if (!isTauri || !path) return null;
  try { return await (await core()).invoke<number>("disk_free", { path }); } catch { return null; }
}

/** Ouvre le sélecteur de dossier Windows ; retourne le dossier choisi (déjà appliqué) ou null. */
export async function chooseRecordingsDir(current: string): Promise<string | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const dir = await open({ directory: true, multiple: false, defaultPath: current || undefined, title: "Dossier des enregistrements" });
  if (!dir || Array.isArray(dir)) return null;
  await (await core()).invoke("set_recordings_dir", { path: dir });
  log("info", `Dossier des prises : ${dir}`);
  return dir;
}

export async function setAutostart(enabled: boolean) {
  if (!isTauri) return;
  const a = await import("@tauri-apps/plugin-autostart");
  try { if (enabled) await a.enable(); else await a.disable(); } catch (e) { log("warn", `Lancement avec Windows : ${e}`); }
}
export async function isAutostart(): Promise<boolean | null> {
  if (!isTauri) return null;
  try { return await (await import("@tauri-apps/plugin-autostart")).isEnabled(); } catch { return null; }
}

/** Prompteur dans sa propre fenêtre (toujours au premier plan, invisible dans les captures). */
export async function prompterWindow(show: boolean, state?: unknown) {
  if (!isTauri) return false;
  const { getAllWebviewWindows } = await import("@tauri-apps/api/webviewWindow");
  const w = (await getAllWebviewWindows()).find((x) => x.label === "prompteur");
  if (!w) return false;
  if (state !== undefined) await w.emit("prompter-sync", state);
  if (show) { await w.show(); await setCaptureExclusion(true); } else await w.hide();
  return true;
}

/** Mémoire du PC (Windows). `commitFreeMb` : mémoire encore allouable (RAM + fichier d'échange). */
export interface MemoryStatus { load: number; physFreeMb: number; commitFreeMb: number; commitTotalMb: number }
export async function memoryStatus(): Promise<MemoryStatus | null> {
  if (!isTauri) return null;
  try { return await (await core()).invoke<MemoryStatus>("memory_status"); } catch { return null; }
}

/** Signal de vie de l'interface : si elle plante, relancer Connector la recharge (voir lib.rs). */
export function startHeartbeat() {
  if (!isTauri) return;
  const beat = async () => { try { await (await core()).invoke("heartbeat"); } catch {} };
  beat(); setInterval(beat, 2000);
}
