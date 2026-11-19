// Mises à jour (revue n°7) : l'app regarde au démarrage puis toutes les 30 min si une version plus récente
// a été déposée dans le dossier Installeur/ du projet, et propose « Mettre à jour » (un clic).
import { isTauri } from "$lib/platform";
import { log } from "$lib/log.svelte";

interface UpdateInfo { current: string; available: string | null; notes: string; date: string; folder: string }

class Updates {
  current = $state("");
  available = $state<string | null>(null);
  notes = $state("");
  folder = $state("");
  checking = $state(false);
  installing = $state(false);
  dismissed = $state<string | null>(null);
  #timer: ReturnType<typeof setInterval> | null = null;

  /** Lance la surveillance (une seule fois, fenêtre principale). */
  watch() {
    if (!isTauri || this.#timer) return;
    this.check();
    this.#timer = setInterval(() => this.check(), 30 * 60 * 1000);
  }
  async check() {
    if (!isTauri) return null;
    this.checking = true;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const i = await invoke<UpdateInfo>("check_update");
      this.current = i.current; this.available = i.available; this.notes = i.notes; this.folder = i.folder;
      if (i.available) log("info", `Mise à jour disponible : ${i.current} → ${i.available}`);
      return i;
    } catch (e) { log("warn", `Vérification des mises à jour : ${e}`); return null; }
    finally { this.checking = false; }
  }
  async install() {
    if (!isTauri || !this.available) return;
    this.installing = true;
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("install_update"); // Connector se ferme puis se relance tout seul à la fin
    } catch (e) { this.installing = false; log("warn", `${e}`); throw e; }
  }
  /** « Plus tard » : le bandeau ne revient qu'à la version suivante. */
  later() { this.dismissed = this.available; }
  get showBanner() { return !!this.available && this.dismissed !== this.available; }
}

export const updates = new Updates();
