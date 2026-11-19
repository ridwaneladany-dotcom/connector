// Mode Webcam (PRD F2) : état réel de « Connector Camera » (fourni par le cœur Rust).
import { isTauri } from "$lib/platform";

export interface WebcamStatus { camera_created: boolean; camera_error: string | null; in_use: boolean; frames: number; decode_ms: number }

class Webcam {
  enabled = $state(true);
  rotation = $state<0 | 90 | 180 | 270>(0);
  portraitMode = $state<"entier" | "remplir">("entier");
  status = $state<WebcamStatus>({ camera_created: false, camera_error: null, in_use: false, frames: 0, decode_ms: 0 });

  constructor() {
    if (typeof window === "undefined" || !isTauri) return;
    const poll = async () => {
      const { invoke } = await import("@tauri-apps/api/core");
      try { this.status = await invoke<WebcamStatus>("webcam_status"); } catch {}
    };
    poll(); setInterval(poll, 1000);
  }

  async setEnabled(v: boolean) {
    this.enabled = v;
    if (!isTauri) return;
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("webcam_enable", { enabled: v }).catch(() => {});
  }
}
export const webcam = new Webcam();
