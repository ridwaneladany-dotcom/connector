// Audio simulé (PRD F3) : sources, niveau en direct, gain, traitements, test 5 s.

export interface AudioDevice { id: string; name: string; detail: string; kind: "pc" | "usb" | "iphone"; studioOnly?: boolean; gain: number }

class Audio {
  devices = $state<AudioDevice[]>([
    { id: "pc", name: "Micro du PC", detail: "Réseau de microphones intégré", kind: "pc", gain: 0 },
    { id: "usb", name: "Micro sans fil", detail: "Récepteur USB", kind: "usb", gain: 9 },
    { id: "iphone", name: "iPhone 13", detail: "Envoyé avec la vidéo · Studio uniquement", kind: "iphone", studioOnly: true, gain: 3 },
  ]);
  selected = $state("usb");
  agc = $state(true);
  noise = $state(true);
  systemSound = $state(false);
  level = $state(0); // 0..1
  peak = $state(0);
  testState = $state<"idle" | "recording" | "playing">("idle");
  testProgress = $state(0);

  get current() { return this.devices.find((d) => d.id === this.selected)!; }
  get db() { return Math.round(-48 + this.level * 46); }
  get zone(): "bas" | "ideal" | "sature" {
    return this.level < 0.42 ? "bas" : this.level > 0.9 ? "sature" : "ideal";
  }

  #t = 0;
  constructor() {
    if (typeof window === "undefined") return;
    const tick = () => {
      this.#t += 1;
      const g = this.current.gain;
      const base = 0.36 + g / 40 + (this.agc ? 0.12 : 0);
      const speech = Math.max(0, Math.sin(this.#t / 7) * 0.5 + Math.sin(this.#t / 2.3) * 0.3 + 0.45);
      const silence = this.testState === "playing" ? 1 : Math.sin(this.#t / 23) > -0.6 ? 1 : 0.15;
      let v = Math.min(1, (base * speech + (Math.random() - 0.5) * 0.1) * silence);
      if (this.agc) v = Math.min(0.88, v);
      this.level = Math.max(0, v);
      this.peak = Math.max(this.level, this.peak - 0.02);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  setGain(db: number) { const d = this.current; d.gain = db; }

  runTest() {
    if (this.testState !== "idle") return;
    this.testState = "recording"; this.testProgress = 0;
    const start = performance.now();
    const step = () => {
      const p = (performance.now() - start) / 5000;
      this.testProgress = Math.min(1, p % 1);
      if (p < 1) return requestAnimationFrame(step);
      if (this.testState === "recording") { this.testState = "playing"; this.replay(); }
    };
    requestAnimationFrame(step);
  }
  replay() {
    this.testState = "playing"; this.testProgress = 0;
    const start = performance.now();
    const step = () => {
      const p = (performance.now() - start) / 5000;
      this.testProgress = Math.min(1, p);
      if (p < 1 && this.testState === "playing") return requestAnimationFrame(step);
      this.testState = "idle";
    };
    requestAnimationFrame(step);
  }
  stopTest() { this.testState = "idle"; this.testProgress = 0; }
}

export const audio = new Audio();
