// Préférences (PRD F8), mémorisées dans le navigateur de l'app pour la Phase 1.
import { windowControls } from "$lib/platform";

export type Theme = "system" | "light" | "dark";
export interface Hotkey { id: string; label: string; keys: string[] }

const KEY = "connector.prefs";

const defaultHotkeys: Hotkey[] = [
  { id: "rec", label: "Démarrer / arrêter l'enregistrement", keys: ["Ctrl", "Maj", "R"] },
  { id: "pause", label: "Pause / reprise", keys: ["Ctrl", "Maj", "P"] },
  { id: "zoom", label: "Zoom à la souris (partout)", keys: ["Double-clic"] },
  { id: "chapter", label: "Nouveau chapitre YouTube (pendant la prise)", keys: ["Ctrl", "Maj", "M"] },
  { id: "layout", label: "Changer de scène (partout)", keys: ["Ctrl", "1…9"] },
  { id: "marker", label: "Ajouter un marqueur", keys: ["Ctrl", "Maj", "M"] },
  { id: "webcam", label: "Activer / couper la webcam", keys: ["Ctrl", "Maj", "W"] },
];

class Prefs {
  theme = $state<Theme>("system");
  folder = $state("C:\\Users\\ridwa\\Videos\\Connector");
  port = $state(8443);
  launchAtStartup = $state(true);
  startMinimized = $state(true);
  onboardingDone = $state(false);
  hotkeys = $state<Hotkey[]>(structuredClone(defaultHotkeys));

  constructor() {
    if (typeof localStorage === "undefined") return;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
      for (const k of ["theme", "folder", "port", "launchAtStartup", "startMinimized", "onboardingDone", "hotkeys"] as const)
        if (saved[k] !== undefined) (this as any)[k] = saved[k];
      // migration revue n°4 : nouveaux raccourcis du zoom et des scènes
      for (const h of this.hotkeys) {
        if (h.id === "zoom") { h.keys = ["Double-clic"]; h.label = "Zoom à la souris (partout)"; } // 0.2.2 : double-clic gauche
        if (h.id === "layout" && h.keys.includes("Maj")) { h.keys = ["Ctrl", "1…9"]; h.label = "Changer de scène (partout)"; }
      }
      // 0.3.0 : raccourci des chapitres
      if (!this.hotkeys.some((h) => h.id === "chapter")) {
        const i = this.hotkeys.findIndex((h) => h.id === "zoom");
        this.hotkeys.splice(i + 1, 0, structuredClone(defaultHotkeys.find((h) => h.id === "chapter")!));
      }
    } catch {}
    this.applyTheme();
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        theme: this.theme, folder: this.folder, port: this.port, launchAtStartup: this.launchAtStartup,
        startMinimized: this.startMinimized, onboardingDone: this.onboardingDone, hotkeys: this.hotkeys,
      }));
    } catch {}
  }

  setTheme(t: Theme) {
    this.theme = t;
    this.applyTheme();
    this.save();
  }

  applyTheme() {
    if (typeof document === "undefined") return;
    if (this.theme === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = this.theme;
    windowControls.setTheme(this.theme === "system" ? null : this.theme);
  }

  resetHotkeys() { this.hotkeys = structuredClone(defaultHotkeys); this.save(); }
}

export const prefs = new Prefs();
