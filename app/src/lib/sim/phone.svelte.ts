// État de l'iPhone. Si le relais de la Phase 0 tourne, il reflète le vrai iPhone (liveFeed) ;
// sinon il est simulé. Remplacé en Phase 2 par le cœur Rust, même interface.
import { liveFeed } from "$lib/live/feed.svelte";

export type PhoneStatus = "absent" | "waiting" | "connected" | "lost";
export type Facing = "back" | "front";

class Phone {
  status = $state<PhoneStatus>("connected");
  name = $state("iPhone 13");
  battery = $state(84);
  charging = $state(true);
  band = $state("5 GHz");
  signal = $state<"excellent" | "bon" | "faible">("excellent");
  latency = $state(58);
  fps = $state(30);
  bitrate = $state(7.8);
  facing = $state<Facing>("back");
  zoom = $state(1); // 0,5 → 3
  resolution = $state<"720p" | "1080p">("1080p");
  orientation = $state<"paysage" | "portrait">("paysage");
  ip = $state("192.168.1.5");
  token = "k7Qm2Z";

  get connected() { return this.status === "connected"; }
  get statusLabel() {
    return { absent: "Aucun iPhone", waiting: "En attente…", connected: "Connecté", lost: "Connexion perdue" }[this.status];
  }
  get pairingUrl() { return `https://${this.ip}:8443/?t=${this.token}`; }
  get setupUrl() { return `http://${this.ip}:8081/`; }

  /** true quand les données viennent du vrai iPhone (relais lancé). */
  real = $state(false);

  /** Libellé court de la caméra, ex. « Arrière 1× » */
  get lens() { return `${this.facing === "front" ? "Avant" : "Arrière"} ${String(+this.zoom.toFixed(1)).replace(".", ",")}×`; }
  setZoom(z: number) { this.zoom = Math.min(3, Math.max(this.facing === "front" ? 1 : 0.5, z)); liveFeed.setZoom(this.zoom); }
  setFacing(f: Facing) { this.facing = f; if (f === "front" && this.zoom < 1) this.zoom = 1; liveFeed.setFacing(f); }

  constructor() {
    if (typeof window === "undefined") return;
    // Adresse réelle du PC, fournie par le serveur intégré
    import("$lib/platform").then(async ({ isTauri }) => {
      if (!isTauri) return;
      const { invoke } = await import("@tauri-apps/api/core");
      for (let i = 0; i < 20; i++) {
        const info = await invoke<{ ips: string[] }>("server_info").catch(() => null);
        // le Wi-Fi de la box d'abord (192.168…), pas les cartes virtuelles (WSL / Hyper-V en 172.x)
        const ip = info?.ips.find((a) => a.startsWith("192.168.")) ?? info?.ips.find((a) => a.startsWith("10.")) ?? info?.ips[0];
        if (ip) { this.ip = ip; break; }
        await new Promise((r) => setTimeout(r, 500));
      }
    });
    // Synchronisation réactive (immédiate) avec le vrai iPhone quand le relais tourne
    $effect.root(() => {
      $effect(() => {
        this.real = liveFeed.relay === "on";
        if (!this.real) return;
        this.status = liveFeed.live ? "connected" : "waiting";
        if (liveFeed.live) {
          this.latency = liveFeed.latency; this.fps = liveFeed.fps; this.bitrate = liveFeed.bitrate;
          this.facing = liveFeed.facing; this.zoom = liveFeed.zoom;
          this.orientation = liveFeed.portrait ? "portrait" : "paysage";
          this.resolution = Math.min(liveFeed.width, liveFeed.height) >= 1080 ? "1080p" : "720p";
        }
      });
    });
    setInterval(() => {
      if (this.real || this.status !== "connected") return;
      this.latency = Math.round(52 + Math.random() * 14 + (Math.random() < 0.05 ? 40 : 0));
      this.bitrate = +(7.4 + Math.random() * 0.8).toFixed(1);
      this.fps = Math.random() < 0.04 ? 29 : 30;
    }, 1000);
    setInterval(() => { if (!this.charging && this.battery > 5) this.battery--; else if (this.charging && this.battery < 100) this.battery++; }, 60000);
  }

  /** Démo : simule l'arrivée de l'iPhone après un délai. */
  waitForPhone(delay = 3500) {
    this.status = "waiting";
    setTimeout(() => { if (this.status === "waiting") this.status = "connected"; }, delay);
  }
  disconnect() { this.status = "lost"; setTimeout(() => { if (this.status === "lost") this.status = "waiting"; }, 2500); }
  forget() { this.status = "absent"; }
}

export const phone = new Phone();
