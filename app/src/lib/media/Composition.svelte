<script lang="ts">
  // Composition « écran + toi » selon le format, la mise en page et les réglages.
  // Utilisée par le Studio (aperçu en direct, modifiable), l'Éditeur (lecture) et la Bibliothèque (vignettes).
  import { computeFrame, backgroundCss, overlayRect, FORMATS, defaultSettings, type Format, type LayoutId, type LayoutSettings, type Overlay } from "$lib/layouts";
  import LiveCamera from "./LiveCamera.svelte";
  import ScreenMock from "./ScreenMock.svelte";
  import SyncedVideo from "./SyncedVideo.svelte";
  import type { Lut } from "$lib/lut/lut.svelte";

  let {
    format = "16:9", layout = "bulle", settings = defaultSettings, zoom = null, cursor = null, still = false,
    editable = false, output = true, centerStage = false, live = false,
    screenStream = null, screenSrc = null, cameraSrc = null, time = 0, playing = false, offsets = { camera: 0, screen: 0 }, cameraAudio = false, lut = null, lutIntensity = 1, overlay = null,
    oncontextmenu, onmousemove, onmovecam, onswap,
  }: {
    format?: Format; layout?: LayoutId; settings?: LayoutSettings; zoom?: { active: boolean; x: number; y: number; factor: number } | null;
    cursor?: { x: number; y: number } | null; still?: boolean; editable?: boolean; output?: boolean; centerStage?: boolean; live?: boolean;
    screenStream?: MediaStream | null; screenSrc?: string | null; cameraSrc?: string | null; time?: number; playing?: boolean; offsets?: { camera: number; screen: number }; cameraAudio?: boolean; lut?: Lut | null; lutIntensity?: number; overlay?: Overlay | null;
    oncontextmenu?: (e: MouseEvent, x: number, y: number) => void; onmousemove?: (x: number, y: number) => void;
    onmovecam?: (pos: { x: number; y: number }) => void; onswap?: () => void;
  } = $props();

  const frame = $derived(computeFrame(layout, format, settings));
  const ratio = $derived(FORMATS.find((f) => f.id === format)!.ratio);
  let root: HTMLDivElement | undefined = $state();
  let screenEl: HTMLDivElement | undefined = $state();
  let dragging = $state(false);
  let ghost = $state<{ x: number; y: number } | null>(null);
  const style = $derived(settings.frameStyle ?? (settings.shadow ? "ombre" : "plat"));
  let logoRatio = $state(1);
  const logo = $derived(overlay?.src ? overlayRect(overlay, ratio, logoRatio) : null); // aperçu de la position pendant le glisser (autres mises en page)

  function rel(e: MouseEvent, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  }
  const pct = (v: number) => `${v * 100}%`;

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
    <div class="zoomer" style="transform-origin:{pct(zoom?.x ?? 0.5)} {pct(zoom?.y ?? 0.5)}; transform:scale({zoom?.active ? zoom.factor : 1})">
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
    {:else}
      <LiveCamera {output} {centerStage} {live} {lut} {lutIntensity} />
    {/if}
  </div>
  {#if logo && overlay?.src}
    <img class="logo" src={overlay.src} alt="" style="left:{pct(logo.x)};top:{pct(logo.y)};width:{pct(logo.w)};opacity:{overlay.opacity}"
      onload={(e) => { const i = e.currentTarget as HTMLImageElement; if (i.naturalHeight) logoRatio = i.naturalWidth / i.naturalHeight; }} />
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
  .zoomer { position: absolute; inset: 0; transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), transform-origin 0.6s var(--ease); }
  .screen { z-index: 1; }
  .cam { z-index: 2; background: #111; }
  /* Relief façon Apple : ombre douce en couches + liseré clair + léger dégradé sur le dessus */
  .relief { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22), 0 8px 18px rgba(0, 0, 0, 0.22), 0 26px 50px -18px rgba(0, 0, 0, 0.5); }
  .relief.ring { box-shadow: 0 0 0 3px #fff, 0 8px 18px rgba(0, 0, 0, 0.22), 0 26px 50px -18px rgba(0, 0, 0, 0.5); }
  .relief::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: 3;
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0) 42%);
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.22); }
  .logo { position: absolute; z-index: 4; height: auto; pointer-events: none; }
  .grab { cursor: grab; }
  .dragging .grab { cursor: grabbing; }
  .ghost { position: absolute; top: 4%; height: 92%; z-index: 3; border: 2px dashed var(--blue); border-radius: 10px; background: rgba(0, 82, 255, 0.12); pointer-events: none; }
</style>
