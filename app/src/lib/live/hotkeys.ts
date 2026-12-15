// Pendant une prise du Studio, partout sur le PC (même quand une autre app est au premier plan) :
//   double-clic gauche = zoom à la souris (0.2.2 : remplace Ctrl+W, qui fermait les onglets des autres applis)
//   Ctrl+1…9 = scènes, Ctrl+Maj+M = nouveau chapitre (repère YouTube), Ctrl+Maj+R = arrêt. Le reste du temps, ces raccourcis restent à tes autres apps.
import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "$lib/platform";

export interface RecordingHandlers { scene: (index: number) => void; zoom: (at: { x: number; y: number; t: number }) => void; stop: () => void; chapter?: () => void }

export const RECORDING_KEYS = {
  scenes: Array.from({ length: 9 }, (_, i) => `CommandOrControl+${i + 1}`),
  stop: "CommandOrControl+Shift+R",
  chapter: "CommandOrControl+Shift+M",
};

/** Arme les raccourcis ; retourne la fonction qui les désarme. */
/** `originMs` : début de la prise (Date.now()), origine des temps de la souris et des double-clics. */
export async function armRecordingShortcuts(h: RecordingHandlers, originMs: number): Promise<() => Promise<void>> {
  if (!isTauri) return async () => {};
  const gs = await import("@tauri-apps/plugin-global-shortcut");
  const all = [RECORDING_KEYS.stop, RECORDING_KEYS.chapter, ...RECORDING_KEYS.scenes];
  try { await gs.unregister(all); } catch {}
  await gs.register(all, (e) => {
    if (e.state !== "Pressed") return;
    if (/Shift\+R$/i.test(e.shortcut)) return h.stop();
    if (/Shift\+M$/i.test(e.shortcut)) return h.chapter?.();
    const m = /\+(?:Digit)?([1-9])$/.exec(e.shortcut);
    if (m) h.scene(+m[1] - 1);
  });
  // zoom au double-clic gauche (détecté par Connector, position du curseur fournie)
  const { listen } = await import("@tauri-apps/api/event");
  const off = await listen<{ x: number; y: number; t: number }>("global-dblclick", (e) => h.zoom(e.payload));
  await invoke("dblclick_watch", { enabled: true, originMs }).catch(() => {});
  return async () => {
    off();
    await invoke("dblclick_watch", { enabled: false }).catch(() => {});
    try { await gs.unregister(all); } catch {}
  };
}

/** Position du curseur sur son écran (0..1). */
export async function cursorRel(): Promise<{ x: number; y: number } | null> {
  if (!isTauri) return null;
  try { return await invoke<{ x: number; y: number }>("cursor_rel"); } catch { return null; }
}

/** Trajectoire de la souris + double-clics notés pendant la dernière prise. */
export async function pointerLog(): Promise<{ cursor: [number, number, number][]; clicks: [number, number, number][] } | null> {
  if (!isTauri) return null;
  try { return await invoke("pointer_log"); } catch { return null; }
}
