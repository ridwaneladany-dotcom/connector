// Raccourcis système (Ctrl+W zoom, Ctrl+1…9 scènes, Ctrl+Maj+R arrêt) (fonctionnent même quand une autre app est au premier plan), actifs uniquement
// pendant une prise du Studio : le reste du temps, Ctrl+K / Ctrl+1… restent à tes autres apps.
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "$lib/platform";

export interface RecordingHandlers { scene: (index: number) => void; zoom: () => void; stop: () => void }

export const RECORDING_KEYS = {
  zoom: "CommandOrControl+W",
  scenes: Array.from({ length: 9 }, (_, i) => `CommandOrControl+${i + 1}`),
  stop: "CommandOrControl+Shift+R",
};

/** Arme les raccourcis ; retourne la fonction qui les désarme. */
export async function armRecordingShortcuts(h: RecordingHandlers): Promise<() => Promise<void>> {
  if (!isTauri) return async () => {};
  const gs = await import("@tauri-apps/plugin-global-shortcut");
  const all = [RECORDING_KEYS.zoom, RECORDING_KEYS.stop, ...RECORDING_KEYS.scenes];
  try { await gs.unregister(all); } catch {}
  await gs.register(all, (e) => {
    if (e.state !== "Pressed") return;
    if (e.shortcut === RECORDING_KEYS.zoom || /\+(Key)?W$/i.test(e.shortcut)) return h.zoom();
    if (/Shift\+R$/i.test(e.shortcut)) return h.stop();
    const m = /\+(?:Digit)?([1-9])$/.exec(e.shortcut);
    if (m) h.scene(+m[1] - 1);
  });
  return async () => { try { await gs.unregister(all); } catch {} };
}

/** Position du curseur sur son écran (0..1). */
export async function cursorRel(): Promise<{ x: number; y: number } | null> {
  if (!isTauri) return null;
  try { return await invoke<{ x: number; y: number }>("cursor_rel"); } catch { return null; }
}
