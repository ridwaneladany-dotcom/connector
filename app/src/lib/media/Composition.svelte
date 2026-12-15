<script lang="ts">
  // Composition « écran + toi » selon le format, la mise en page et les réglages.
  // Utilisée par le Studio (aperçu en direct, modifiable), l'Éditeur (lecture) et la Bibliothèque (vignettes).
  import { computeFrame, backgroundCss, overlayRect, FORMATS, defaultSettings, type Format, type LayoutId, type LayoutSettings, type Overlay } from "$lib/layouts";
  import LiveCamera from "./LiveCamera.svelte";
  import ScreenMock from "./ScreenMock.svelte";
  import SyncedVideo from "./SyncedVideo.svelte";
  import type { Lut } from "$lib/lut/lut.svelte";

  let {
    format = "16:9", layout = "bulle", settings = defaultSettings, zoom = null, view = null, cursor = null, still = false,
    editable = false, output = true, centerStage = false, live = false,
    screenStream = null, screenSrc = null, cameraSrc = null, time = 0, playing = false, offsets = { camera: 0, screen: 0 }, cameraAudio = false, lut = null, lutIntensity = 1, overlay = null,
    oncontextmenu, onmousemove, onmovecam, onswap, onlogo,
  }: {
    format?: Format; layout?: LayoutId; settings?: LayoutSettings; zoom?: { active: boolean; x: number; y: number; factor: number } | null;
    /** Vue calculée image par image (éditeur) : prioritaire sur `zoom`, sans animation CSS. */
    view?: { s: number; cx: number; cy: number } | null;
    cursor?: { x: number; y: number } | null; still?: boolean; editable?: boolean; output?: boolean; centerStage?: boolean; live?: boolean;
    screenStream?: MediaStream | null; screenSrc?: string | null; cameraSrc?: string | null; time?: number; playing?: boolean; offsets?: { camera: number; screen: number }; cameraAudio?: boolean; lut?: Lut | null; lutIntensity?: number; overlay?: Overlay | null;
    oncontextmenu?: (e: MouseEvent, x: number, y: number) => void; onmousemove?: (x: number, y: number) => void;
    onmovecam?: (pos: { x: number; y: number }) => void; onswap?: () => void;
    /** Logo modifiable à la souris : glisser = position libre, molette = taille. */
    onlogo?: (change: { pos?: { x: number; y: number }; size?: number }) => void;
  } = $props();

  const frame = $derived(computeFrame(layout, format, settings));
  const ratio = $derived(FORMATS.find((f) => f.id === format)!.ratio);
  let root: HTMLDivElement | undefined = $state();
  let screenEl: HTMLDivElement | undefined = $state();
  let dragging = $state(false);
  let ghost = $state<{ x: number; y: number } | null>(null);
  const style = $derived(settings.frameStyle ?? (settings.shadow ? "ombre" : "plat"));
  let logoRatio = $state(1);
  let brokenLogo = $state<string | null>(null); // image du logo introuvable : on n'affiche rien plutôt qu'une icône cassée
  const logo = $derived(overlay?.src ? overlayRect(overlay, ratio, logoRatio) : null); // aperçu de la position pendant le glisser (autres mises en page)

  function rel(e: MouseEvent, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  }
  const pct = (v: number) => `${v * 100}%`;
  // zoom : la zone autour de la souris est amenée au centre (et ne sort jamais du cadre)
  const zv = $derived.by(() => {
    if (view) return view;
    if (!zoom?.active) return { s: 1, cx: 0.5, cy: 0.5 };
    const s = zoom.factor, h = 0.5 / s;
    return { s, cx: Math.min(1 - h, Math.max(h, zoom.x)), cy: Math.min(1 - h, Math.max(h, zoom.y)) };
  });
  const zoomCss = $derived(`translate(${(0.5 - zv.cx * zv.s) * 100}%, ${(0.5 - zv.cy * zv.s) * 100}%) scale(${zv.s})`);

  // Glisser le logo : position libre, aimantée aux marges et au centre ; molette = taille
  let logoDrag = $state(false);
  function startLogoDrag(e: PointerEvent) {
    if (!onlogo || !root || !logo || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const r0 = logo, start = rel(e, root);
    const offset = { x: start.x - (r0.x + r0.w / 2), y: start.y - (r0.y + r0.h / 2) };
    const m = overlay?.margin ?? 0.035, mx = m / ratio;
    const snap = (v: number, half: number, mm: number) => {
      for (const t of [mm + half, 0.5, 1 - mm - half]) if (Math.abs(v - t) < 0.02) return t;
      return v;
    };
    logoDrag = true;
    const move = (ev: PointerEvent) => {
      const p = rel(ev, root!);
      onlogo?.({ pos: { x: snap(p.x - offset.x, r0.w / 2, mx), y: snap(p.y - offset.y, r0.h / 2, m) } });
    };
    const up = () => { logoDrag = false; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  function logoWheel(e: WheelEvent) {
    if (!onlogo || !overlay) return;
    e.preventDefault();
    onlogo({ size: Math.min(0.4, Math.max(0.03, overlay.size * (e.deltaY < 0 ? 1.06 : 1 / 1.06))) });
  }

  // Glisser la caméra : position libre (bulle) avec aimantation, ou changement de côté (autres mises en page)
  function startDrag(e: PointerEvent) {
    if (!editable || !root || e.button !== 0) return;
    e.preventDefault();
    const c = frame.cam;
    const start = rel(e, root);
    const offset = { x: start.x - (c.x + c.w / 2), y: start.y - (c.y + c.h / 2) };
    dragging = true;
    const snap = (v: number, half: number, m: number) => {
      const targets = [m + half, 0.5, 1 - m - half];
      for (const t of targets) if (Math.abs(v - t) < 0.03) return t;
      return v;
    };
    const move = (ev: PointerEvent) => {
      const p = rel(ev, root!);
      const center = { x: p.x - offset.x, y: p.y - offset.y };
      if (layout === "bulle") {
        const mx = settings.margin / ratio + 0.01, my = settings.margin + 0.01;
        onmovecam?.({ x: snap(center.x, c.w / 2, mx), y: snap(center.y, c.h / 2, my) });
      } else ghost = center;
    };
    const up = () => {
      dragging = false;
      if (layout !== "bulle" && ghost) {
        const camLeft = c.x + c.w / 2 < 0.5;
        if (camLeft !== ghost.x < 0.5) onswap?.();
      }
      ghost = null;
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
</script>

<div class="comp" class:still class:dragging bind:this={root} style="aspect-ratio:{ratio}; background:{backgroundCss(settings)}; --rad:{settings.radius}px">
  <div class="box screen" class:hidden={!frame.screen.visible} class:shadow={style === "ombre"} class:relief={style === "relief"}
    style="left:{pct(frame.screen.x)};top:{pct(frame.screen.y)};width:{pct(frame.screen.w)};height:{pct(frame.screen.h)}"
    bind:this={screenEl}
    role="presentation"
    oncontextmenu={(e) => { if (!oncontextmenu) return; e.preventDefault(); const p = rel(e, screenEl!); oncontextmenu(e, p.x, p.y); }}
    onmousemove={(e) => { if (onmousemove) { const p = rel(e, screenEl!); onmousemove(p.x, p.y); } }}>
    <div class="zoomer" class:frame={!!view} style="transform:{zoomCss}">
      {#if screenStream || screenSrc}
        <SyncedVideo stream={screenStream} src={screenSrc} {time} {playing} offset={offsets.screen} fit="contain" />
      {:else}
        <ScreenMock {cursor} />
      {/if}
    </div>
  </div>
  <div class="box cam" class:hidden={!frame.cam.visible} class:round={frame.camRound} class:ring={settings.border && layout === "bulle"} class:shadow={style === "ombre"} class:relief={style === "relief"}
    class:grab={editable} role="presentation" title={editable ? (layout === "bulle" ? "Glisse pour placer la caméra" : "Glisse de l'autre côté pour inverser") : undefined}
    style="left:{pct(frame.cam.x)};top:{pct(frame.cam.y)};width:{pct(frame.cam.w)};height:{pct(frame.cam.h)}"
    onpointerdown={startDrag}>
    {#if cameraSrc}
      <SyncedVideo src={cameraSrc} {time} {playing} offset={offsets.camera} muted={!cameraAudio} {lut} {lutIntensity} />
    {:else if frame.cam.visible}
      <!-- caméra masquée par la mise en page (écran seul) : on ne décode pas l'iPhone (CPU / GPU / mémoire) -->
      <LiveCamera {output} {centerStage} {live} {lut} {lutIntensity} />
    {/if}
  </div>
  {#if logo && overlay?.src && brokenLogo !== overlay.src}
    <img class="logo" class:movable={!!onlogo} class:moving={logoDrag} src={overlay.src} alt="" draggable="false"
      title={onlogo ? "Glisse pour placer le logo · molette pour la taille" : undefined}
      onpointerdown={startLogoDrag} onwheel={logoWheel}
      style="left:{pct(logo.x)};top:{pct(logo.y)};width:{pct(logo.w)};opacity:{overlay.opacity}"
      onload={(e) => { const i = e.currentTarget as HTMLImageElement; brokenLogo = null; if (i.naturalHeight) logoRatio = i.naturalWidth / i.naturalHeight; }}
      onerror={() => (brokenLogo = overlay?.src ?? null)} />
  {/if}
  {#if ghost}
    <div class="ghost" style="left:{pct(ghost.x < 0.5 ? 0.02 : 0.5)};width:48%"></div>
  {/if}
</div>

<style>
  .comp { position: relative; width: 100%; overflow: hidden; border-radius: var(--r-lg); container-type: size; }
  .box { position: absolute; overflow: hidden; border-radius: calc(var(--rad) * 0.6); transition: left 0.45s var(--ease), top 0.45s var(--ease), width 0.45s var(--ease), height 0.45s var(--ease), opacity 0.3s, border-radius 0.45s; }
  .still .box, .still .zoomer, .dragging .cam { transition: none; }
  .hidden { opacity: 0; pointer-events: none; }
  .round { border-radius: 50%; }
  .ring { box-shadow: 0 0 0 3px #fff, 0 10px 24px rgba(0, 0, 0, 0.45); }
  .shadow:not(.ring) { box-shadow: 0 10px 28px rgba(0, 0, 0, 0.4); }
  /* Studio : entrée/sortie du zoom et suivi de la souris adoucis (courbe façon Apple) */
  .zoomer { position: absolute; inset: 0; transform-origin: 0 0; will-change: transform; transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1); }
  .zoomer.frame { transition: none; }
  .screen { z-index: 1; }
  .cam { z-index: 2; background: #111; }
  /* Relief façon Apple : ombre douce en couches + liseré clair + léger dégradé sur le dessus */
  .relief { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22), 0 8px 18px rgba(0, 0, 0, 0.22), 0 26px 50px -18px rgba(0, 0, 0, 0.5); }
  .relief.ring { box-shadow: 0 0 0 3px #fff, 0 8px 18px rgba(0, 0, 0, 0.22), 0 26px 50px -18px rgba(0, 0, 0, 0.5); }
  .relief::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: 3;
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0) 42%);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.22); }
  .logo { position: absolute; z-index: 4; height: auto; pointer-events: none; user-select: none; }
  .logo.movable { pointer-events: auto; cursor: grab; outline: 1px dashed transparent; outline-offset: 4px; border-radius: 3px; transition: outline-color 0.15s; }
  .logo.movable:hover, .logo.moving { outline-color: rgba(255, 255, 255, 0.7); }
  .logo.moving { cursor: grabbing; }
  .grab { cursor: grab; }
  .dragging .grab { cursor: grabbing; }
  .ghost { position: absolute; top: 4%; height: 92%; z-index: 3; border: 2px dashed var(--blue); border-radius: 10px; background: rgba(0, 82, 255, 0.12); pointer-events: none; }
</style>
