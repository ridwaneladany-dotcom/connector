// Cadrage centré (PRD F2.10) — simulation : la personne se déplace lentement de gauche à droite ;
// quand le cadrage est actif, l'image la suit (recadrage + panoramique lissé).
class Framing {
  webcam = $state(false);
  studio = $state(false);
  zoom = $state(1.35); // intensité : 1,15 (léger) – 1,6 (serré)
  offset = $state(0); // position horizontale simulée du visage (−0,25 … 0,25)

  constructor() {
    if (typeof window === "undefined") return;
    const t0 = performance.now();
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      this.offset = Math.sin(t / 3.2) * 0.09 + Math.sin(t / 1.3) * 0.015;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}
export const framing = new Framing();
