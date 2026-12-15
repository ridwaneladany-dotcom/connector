<script lang="ts">
  // Éditeur léger (PRD F6.2 – F6.4) + panneau d'export (F7.2).
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { onDestroy } from "svelte";
  import Composition from "$lib/media/Composition.svelte";
  import SyncedVideo from "$lib/media/SyncedVideo.svelte";
  import LutPicker from "$lib/lut/LutPicker.svelte";
  import { luts } from "$lib/lut/lut.svelte";
  import { onMount } from "svelte";
  import LayoutThumb from "$lib/media/LayoutThumb.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Toggle from "$lib/ui/Toggle.svelte";
  import Slider from "$lib/ui/Slider.svelte";
  import Group from "$lib/ui/Group.svelte";
  import Row from "$lib/ui/Row.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Dialog from "$lib/ui/Dialog.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import { LAYOUTS, FORMATS, defaultSettings, type Format } from "$lib/layouts";
  import { library } from "$lib/sim/library.svelte";
  import { renderQueue } from "$lib/sim/render.svelte";
  import { toasts } from "$lib/sim/toast.svelte";
  import { timecode, duration, size } from "$lib/format";
  import { revealFile } from "$lib/platform";
  import { makeZoomView } from "$lib/zoom";
  import { chapterList, chaptersText, stamp } from "$lib/chapters";

  const take = $derived(library.get(page.params.id ?? ""));
  onMount(() => { if (!library.get(page.params.id ?? "")) library.loadReal(); });
  let t = $state(0); // position de lecture (s)
  let playing = $state(false);
  let selected = $state<{ kind: "segment" | "zoom"; id: number } | null>(null);
  let format = $state<Format>("16:9");
  let exportFormats = $state<Format[]>(["16:9"]);
  let quality = $state<"standard" | "haute">("haute");
  let fps = $state<30 | 60>(30);
  let normalize = $state(true);
  let ffmpegDialog = $state(false);
  let lastId = "";

  $effect(() => {
    if (take && take.id !== lastId) { lastId = take.id; format = take.format; exportFormats = [take.format]; t = take.trimStart; selected = null; }
  });

  // le montage est enregistré tout seul sur le disque (rien n'est perdu en fermant l'app)
  let savedFor = "";
  $effect(() => {
    if (!take?.real) return;
    JSON.stringify([take.title, take.trimStart, take.trimEnd, take.segments, take.zooms, take.overlay, take.chapters]); // dépendances suivies
    if (savedFor !== take.id) { savedFor = take.id; return; } // pas d'écriture à l'ouverture
    library.save(take);
  });
  function moveLogo(c: { pos?: { x: number; y: number }; size?: number }) {
    if (!take?.overlay) return;
    if (c.pos) take.overlay.pos = c.pos;
    if (c.size) take.overlay.size = c.size;
  }

  let raf = 0, last = 0;
  function loop(now: number) {
    if (!playing || !take) return;
    t += (now - last) / 1000; last = now;
    if (t >= take.trimEnd) { t = take.trimEnd; playing = false; return; }
    raf = requestAnimationFrame(loop);
  }
  function togglePlay() {
    if (!take) return;
    playing = !playing;
    if (playing) { if (t >= take.trimEnd - 0.1) t = take.trimStart; last = performance.now(); raf = requestAnimationFrame(loop); }
  }
  onDestroy(() => cancelAnimationFrame(raf));

  const segment = $derived(take?.segments.find((s) => t >= s.start && t < s.end) ?? take?.segments.at(-1));
  // zoom identique à la vidéo finale : il suit la souris en douceur
  const zoomView = $derived(take ? makeZoomView($state.snapshot(take.zooms), take.cursor) : null);
  const view = $derived(zoomView?.(t) ?? null);
  const selSegment = $derived(selected?.kind === "segment" ? take?.segments.find((s) => s.id === selected!.id) : undefined);
  const selZoom = $derived(selected?.kind === "zoom" ? take?.zooms.find((z) => z.id === selected!.id) : undefined);
  const pct = (v: number) => (take ? (v / take.duration) * 100 : 0);

  // ----- timeline -----
  let track: HTMLDivElement | undefined = $state();
  function timeAt(clientX: number) {
    const r = track!.getBoundingClientRect();
    return Math.min(take!.duration, Math.max(0, ((clientX - r.left) / r.width) * take!.duration));
  }
  function scrub(e: PointerEvent) {
    if (!take) return;
    t = Math.min(take.trimEnd, Math.max(take.trimStart, timeAt(e.clientX)));
    const move = (ev: PointerEvent) => (t = Math.min(take.trimEnd, Math.max(take.trimStart, timeAt(ev.clientX))));
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  function dragTrim(e: PointerEvent, side: "start" | "end") {
    e.stopPropagation();
    if (!take) return;
    const move = (ev: PointerEvent) => {
      const v = timeAt(ev.clientX);
      if (side === "start") take.trimStart = Math.min(v, take.trimEnd - 1);
      else take.trimEnd = Math.max(v, take.trimStart + 1);
      t = Math.min(take.trimEnd, Math.max(take.trimStart, t));
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  function dragZoom(e: PointerEvent, id: number) {
    e.stopPropagation();
    selected = { kind: "zoom", id };
    const z = take!.zooms.find((x) => x.id === id)!;
    const start = timeAt(e.clientX), s0 = z.start, len = z.end - z.start;
    const move = (ev: PointerEvent) => { const d = timeAt(ev.clientX) - start; z.start = Math.min(take!.duration - len, Math.max(0, s0 + d)); z.end = z.start + len; };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }

  function splitAtPlayhead() {
    if (!take || !segment) return;
    if (t - segment.start < 1 || segment.end - t < 1) return toasts.show("warning", "Trop près d'une coupure", "Place la tête de lecture à au moins 1 s d'un changement.");
    const right = { id: library.newSegmentId(), start: t, end: segment.end, layout: segment.layout };
    segment.end = t;
    take.segments = [...take.segments, right].sort((a, b) => a.start - b.start);
    selected = { kind: "segment", id: right.id };
  }
  function addZoom() {
    if (!take) return;
    const z = { id: library.newZoomId(), start: t, end: Math.min(take.duration, t + 5), x: 0.45, y: 0.45, factor: 1.8 };
    take.zooms = [...take.zooms, z];
    selected = { kind: "zoom", id: z.id };
  }
  // ----- chapitres YouTube -----
  const chapters = $derived(take ? chapterList(take) : []);
  const manual = $derived(!!take?.chapters?.length);
  /** Passe de la liste automatique (scènes) à une liste modifiable. */
  function ensureManual() {
    if (!take || manual) return;
    take.chapters = chapters.map((c) => ({ id: library.newZoomId(), t: c.t + take!.trimStart, name: c.name }));
  }
  function addChapter() {
    if (!take) return;
    ensureManual();
    if (take.chapters!.some((c) => Math.abs(c.t - t) < 10)) return toasts.show("warning", "Chapitre trop proche", "YouTube demande au moins 10 s entre deux chapitres.");
    take.chapters = [...take.chapters!, { id: library.newZoomId(), t, name: `Chapitre ${take.chapters!.length + 1}` }].sort((a, b) => a.t - b.t);
  }
  function removeChapter(id: number) { if (take?.chapters) take.chapters = take.chapters.filter((c) => c.id !== id); }
  async function copyChapters() {
    if (!take) return;
    const txt = chaptersText(take);
    if (!txt) return toasts.show("warning", "Pas assez de chapitres", "YouTube en demande au moins 3 (le premier à 00:00), espacés d'au moins 10 s.");
    await navigator.clipboard.writeText(txt).catch(() => {});
    toasts.show("success", "Chapitres copiés", "Colle-les dans la description de ta vidéo YouTube.");
  }
  function deleteSelected() {
    if (!take || !selected) return;
    if (selected.kind === "zoom") take.zooms = take.zooms.filter((z) => z.id !== selected!.id);
    else if (take.segments.length > 1) {
      const i = take.segments.findIndex((s) => s.id === selected!.id);
      const s = take.segments[i];
      const neighbour = take.segments[i - 1] ?? take.segments[i + 1];
      if (take.segments[i - 1]) neighbour.end = s.end; else neighbour.start = s.start;
      take.segments = take.segments.filter((x) => x.id !== s.id);
    }
    selected = null;
  }
  function key(e: KeyboardEvent) {
    if ((e.target as HTMLElement).closest("input, textarea, select")) return;
    if (e.code === "Space") { e.preventDefault(); togglePlay(); }
    if (e.key === "Delete" || e.key === "Backspace") deleteSelected();
    if (e.key === "s" || e.key === "S") splitAtPlayhead();
    if (e.key === "z" || e.key === "Z") addZoom();
    if (e.key === "c" || e.key === "C") addChapter();
  }

  function startExport() {
    if (!take || !exportFormats.length) return;
    if (!take.real && !renderQueue.ffmpegReady) { ffmpegDialog = true; return; }
    renderQueue.add(take.id, exportFormats, quality, fps, { normalize, lut: luts.get(luts.studio.id), lutIntensity: luts.studio.intensity });
    toasts.show("info", "Ajouté aux exports", `${exportFormats.length} format${exportFormats.length > 1 ? "s" : ""}`, { label: "Voir", run: () => goto("/rendus") });
  }
  function toggleFormat(f: Format) { exportFormats = exportFormats.includes(f) ? exportFormats.filter((x) => x !== f) : [...exportFormats, f]; }
</script>

<svelte:window onkeydown={key} />

{#if !take}
  <EmptyState icon="lib" title="Prise introuvable" text="Elle a peut-être été supprimée.">
    <Button href="/enregistrements">Retour aux enregistrements</Button>
  </EmptyState>
{:else}
  <div class="editor">
    <div class="top">
      <Button variant="ghost" icon="back" href="/enregistrements" title="Retour" />
      <div class="grow" style="min-width:0">
        <input class="title" bind:value={take.title} aria-label="Titre de la prise" />
        <div class="t-caption">{duration(take.duration)} · {size(take.size)} · pistes : {take.tracks.map((x) => x.file).join(", ")}</div>
      </div>
      <Segmented bind:value={format} label="Format de l'aperçu" options={FORMATS.map((f) => ({ value: f.id, label: f.label }))} />
    </div>

    <div class="main">
      <div class="viewer">
        <div class="stage">
          <div class="frame" class:v={format === "9:16"} class:sq={format === "1:1"}>
            <Composition {format} layout={segment?.layout ?? "bulle"} settings={segment?.settings ?? defaultSettings} {view}
              cameraSrc={take.media?.camera ?? null} screenSrc={take.media?.screen ?? null} time={t} {playing}
              offsets={{ camera: take.offsets?.camera ?? 0, screen: take.offsets?.screen ?? 0 }} cameraAudio={take.cameraAudio ?? false}
              lut={luts.get(luts.studio.id)} lutIntensity={luts.studio.intensity} overlay={take.overlay ?? null} onlogo={take.overlay?.src ? moveLogo : undefined} />
            {#if take.media?.mic}<div hidden><SyncedVideo src={take.media.mic} time={t} {playing} offset={take.offsets?.mic ?? 0} muted={false} /></div>{/if}
          </div>
        </div>

        <div class="transport">
          <Button variant="ghost" icon={playing ? "pause" : "play"} title={playing ? "Pause (Espace)" : "Lire (Espace)"} onclick={togglePlay} />
          <span class="mono small">{timecode(t)} <span class="dim">/ {timecode(take.trimEnd - take.trimStart)}</span></span>
          <div class="grow"></div>
          <Button size="sm" icon="scissors" title="Couper la mise en page ici (S)" onclick={splitAtPlayhead}>Couper ici</Button>
          <Button size="sm" icon="zoom" title="Ajouter un zoom (Z)" onclick={addZoom}>Ajouter un zoom</Button>
          <Button size="sm" title="Nouveau chapitre YouTube ici (C)" onclick={addChapter}>+ Chapitre</Button>
          <Button size="sm" variant="ghost" icon="trash" title="Supprimer la sélection (Suppr)" disabled={!selected} onclick={deleteSelected} />
        </div>

        <div class="timeline">
          <div class="labels t-caption"><span>Mise en page</span><span>Zooms</span><span>Chapitres</span></div>
          <div class="tracks" bind:this={track} onpointerdown={scrub} role="slider" tabindex="0" aria-label="Position de lecture" aria-valuemin={0} aria-valuemax={take.duration} aria-valuenow={t}>
            <div class="lane">
              {#each take.segments as s (s.id)}
                <button class="seg" class:sel={selected?.id === s.id} style="left:{pct(s.start)}%;width:{pct(s.end - s.start)}%"
                  onpointerdown={(e) => { e.stopPropagation(); selected = { kind: "segment", id: s.id }; }}>
                  <span>{s.name ?? LAYOUTS.find((l) => l.id === s.layout)?.name}</span>
                </button>
              {/each}
            </div>
            <div class="lane zl">
              {#each take.zooms as z (z.id)}
                <button class="zoom" class:sel={selected?.id === z.id} style="left:{pct(z.start)}%;width:{Math.max(0.6, pct(z.end - z.start))}%" title="Zoom ×{z.factor.toFixed(1)} — glisser pour déplacer"
                  onpointerdown={(e) => dragZoom(e, z.id)}><Icon name="zoom" size={11} /></button>
              {/each}
            </div>
            <div class="lane cl">
              {#each chapters as c, i (i)}
                <span class="chap" class:auto={!manual} style="left:{pct(c.t + take.trimStart)}%" title="{stamp(c.t, false)} {c.name}">{c.name}</span>
              {/each}
            </div>
            <div class="shade" style="left:0;width:{pct(take.trimStart)}%"></div>
            <div class="shade" style="left:{pct(take.trimEnd)}%;right:0"></div>
            <div class="trim" style="left:{pct(take.trimStart)}%" onpointerdown={(e) => dragTrim(e, "start")} role="separator" aria-label="Début"></div>
            <div class="trim end" style="left:{pct(take.trimEnd)}%" onpointerdown={(e) => dragTrim(e, "end")} role="separator" aria-label="Fin"></div>
            <div class="head" style="left:{pct(t)}%" role="slider" tabindex="0" aria-label="Tête de lecture" aria-valuenow={t} aria-valuemin={0} aria-valuemax={take.duration}
              onpointerdown={(e) => { e.stopPropagation(); playing = false; scrub(e); }}></div>
          </div>
        </div>
        <p class="t-caption keys">Glisse la tête rouge (ou clique sur la timeline) pour te déplacer · Espace : lecture · S : couper · Z : ajouter un zoom · Suppr : supprimer · poignées orange : début et fin</p>
      </div>

      <aside class="panel">
        {#if selSegment}
          <div class="t-label">Mise en page du passage</div>
          <div class="lays">
            {#each LAYOUTS as l (l.id)}
              <div class="ltw"><LayoutThumb layout={l.id} {format} settings={selSegment.settings ?? defaultSettings} selected={selSegment.layout === l.id} label={l.name} onclick={() => (selSegment.layout = l.id)} /><span>{l.name}</span></div>
            {/each}
          </div>
          <Button size="sm" variant="ghost" onclick={() => take.segments.forEach((s) => (s.layout = selSegment.layout))}>Appliquer à toute la vidéo</Button>
        {:else if selZoom}
          <Group title="Zoom sélectionné">
            <Row label="Grossissement" hint="×{selZoom.factor.toFixed(2)}"><div style="width:110px"><Slider bind:value={selZoom.factor} min={1.25} max={3} step={0.05} label="Grossissement" /></div></Row>
            <Row label="Durée" hint="{(selZoom.end - selZoom.start).toFixed(1)} s"><div style="width:110px"><Slider value={selZoom.end - selZoom.start} min={1} max={20} step={0.5} label="Durée" oninput={(v) => (selZoom.end = Math.min(take.duration, selZoom.start + v))} /></div></Row>
            <Row label="Supprimer ce zoom"><Button size="sm" variant="danger" icon="trash" onclick={deleteSelected}>Supprimer</Button></Row>
          </Group>
        {:else}
          <p class="muted small" style="margin:0">Clique sur un passage de la timeline pour changer sa mise en page, ou sur un zoom pour le régler.</p>
        {/if}

        <div class="sep"></div>

        {#if take.overlay?.src}
          <Group title="Logo" footer="Glisse le logo dans l'aperçu pour le placer · molette : taille">
            <Row label="Taille"><div style="width:110px"><Slider bind:value={take.overlay.size} min={0.03} max={0.4} step={0.005} label="Taille du logo" /></div></Row>
            <Row label="Opacité"><div style="width:110px"><Slider bind:value={take.overlay.opacity} min={0.2} max={1} step={0.02} label="Opacité du logo" /></div></Row>
            <Row label="Coin"><Segmented size="sm" value={(take.overlay.pos ? "" : take.overlay.corner) as typeof take.overlay.corner} onchange={(v) => { take.overlay!.corner = v; take.overlay!.pos = null; }} options={[{ value: "tl", label: "↖" }, { value: "tr", label: "↗" }, { value: "bl", label: "↙" }, { value: "br", label: "↘" }]} /></Row>
          </Group>
          <div class="sep"></div>
        {/if}

        <Group title="Chapitres YouTube" footer={manual ? "C : nouveau chapitre à la tête de lecture · pendant la prise : Ctrl+Maj+M" : "Automatiques, d'après tes scènes. Pendant la prise, Ctrl+Maj+M pose un chapitre."}>
          {@const long = take.trimEnd - take.trimStart >= 3600}
          {#if manual && take.chapters}
            {#each take.chapters as mc, i (mc.id)}
              <div class="chrow">
                <button class="mono small linkish" onclick={() => (t = mc.t)}>{stamp(i === 0 ? 0 : Math.max(0, mc.t - take.trimStart), long)}</button>
                <input class="chname" bind:value={mc.name} aria-label="Nom du chapitre" />
                {#if i > 0}<Button size="sm" variant="ghost" icon="trash" title="Supprimer ce chapitre" onclick={() => removeChapter(mc.id)} />{/if}
              </div>
            {/each}
          {:else}
            {#each chapters as c, i (i)}
              <div class="chrow"><button class="mono small linkish" onclick={() => (t = c.t + take.trimStart)}>{stamp(c.t, long)}</button><span class="small grow">{c.name}</span></div>
            {/each}
          {/if}
          <div class="row" style="gap:6px;margin-top:6px">
            {#if !manual}<Button size="sm" variant="ghost" onclick={ensureManual}>Modifier</Button>{/if}
            <Button size="sm" onclick={copyChapters}>Copier pour YouTube</Button>
          </div>
        </Group>
        <div class="sep"></div>

        <div class="t-label">Rendu de la caméra</div>
        <div><Group><LutPicker target={luts.studio} /></Group></div>
        <div class="sep"></div>

        <div class="t-label">Exporter</div>
        <div class="fmts">
          {#each FORMATS as f (f.id)}
            <button class="fmt" class:on={exportFormats.includes(f.id)} onclick={() => toggleFormat(f.id)} aria-pressed={exportFormats.includes(f.id)}>
              <span class="shape" style="aspect-ratio:{f.ratio}"></span>
              <b>{f.label}</b><span class="t-caption">{f.id === "16:9" ? "YouTube" : f.id === "9:16" ? "Shorts, Reels" : "LinkedIn"}</span>
            </button>
          {/each}
        </div>
        <Group>
          <Row label="Qualité"><Segmented size="sm" bind:value={quality} options={[{ value: "standard", label: "Standard" }, { value: "haute", label: "Haute" }]} /></Row>
          <Row label="Images/s"><Segmented size="sm" bind:value={fps} options={[{ value: 30, label: "30" }, { value: 60, label: "60" }]} /></Row>
          <Row label="Volume YouTube" hint="Normalise à −14 LUFS"><Toggle bind:checked={normalize} label="Normaliser le volume" /></Row>
        </Group>
        {#if take.real}<p class="t-caption" style="margin:0">L'export se fait à la vitesse de la vidéo : garde Connector ouvert pendant ce temps. La vidéo finale arrive dans <b>Vidéos › Connector › Vidéos finales</b>, avec ses chapitres YouTube.</p>{/if}
        <Button variant="primary" size="lg" icon="render" full disabled={!exportFormats.length} onclick={startExport}>
          Exporter {exportFormats.length > 1 ? `${exportFormats.length} formats` : ""}
        </Button>
        {#if take.real && library.folder}<Button variant="plain" size="sm" onclick={() => revealFile([library.folder, take.id, take.tracks[0]?.file ?? "take.json"].join("\\"))}>Afficher les pistes brutes dans le dossier</Button>{/if}
      </aside>
    </div>
  </div>
{/if}

<Dialog bind:open={ffmpegDialog} title="Télécharger le moteur d'export ?">
  Connector utilise <b>FFmpeg</b> pour créer les vidéos finales. Il n'est pas inclus pour garder l'app légère : environ <b>80 Mo</b>, téléchargés une seule fois depuis la source officielle et vérifiés.
  {#if renderQueue.ffmpegDownload !== null}
    <div class="dl"><i style="width:{renderQueue.ffmpegDownload * 100}%"></i></div>
  {/if}
  {#snippet actions()}
    <Button onclick={() => (ffmpegDialog = false)}>Plus tard</Button>
    <Button variant="primary" disabled={renderQueue.ffmpegDownload !== null} onclick={() => renderQueue.downloadFfmpeg(() => { ffmpegDialog = false; startExport(); })}>Télécharger</Button>
  {/snippet}
</Dialog>

<style>
  .editor { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .top { display: flex; align-items: center; gap: 12px; padding: 14px 20px; border-bottom: 1px solid var(--line); }
  .title { font-size: 18px; font-weight: 700; letter-spacing: -0.02em; border: 1px solid transparent; background: transparent; border-radius: 6px; padding: 1px 6px; margin-left: -6px; width: 100%; color: var(--txt); }
  .title:hover { border-color: var(--line); }
  .title:focus { outline: none; border-color: var(--blue); box-shadow: 0 0 0 3px var(--blue-tint); }
  .main { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) 290px; min-height: 0; }
  .viewer { display: flex; flex-direction: column; gap: 10px; padding: 16px 20px; min-width: 0; overflow: auto; }
  .stage { flex: 1; min-height: 240px; background: var(--bg-2); border: 1px solid var(--line); border-radius: var(--r-xl); display: grid; place-items: center; padding: 16px; }
  .frame { width: min(100%, 860px); }
  .frame.v { width: auto; height: min(52vh, 480px); aspect-ratio: 9 / 16; }
  .frame.sq { width: auto; height: min(52vh, 460px); aspect-ratio: 1; }
  .frame.v :global(.comp), .frame.sq :global(.comp) { height: 100%; width: auto; }
  .transport { display: flex; align-items: center; gap: 8px; }
  .timeline { display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 8px; }
  .labels { display: flex; flex-direction: column; justify-content: space-around; padding: 4px 0; }
  .tracks { position: relative; background: var(--bg-2); border: 1px solid var(--line); border-radius: 10px; padding: 6px 0; display: flex; flex-direction: column; gap: 6px; cursor: text; touch-action: none; }
  .lane { position: relative; height: 34px; }
  .zl { height: 22px; }
  .cl { height: 18px; }
  .chap { position: absolute; top: 2px; transform: translateX(-1px); font-size: 10px; line-height: 14px; padding: 0 5px; border-left: 2px solid var(--blue); color: var(--fg-2, inherit); white-space: nowrap; max-width: 140px; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
  .chap.auto { border-left-style: dashed; opacity: 0.75; }
  .chrow { display: flex; align-items: center; gap: 8px; padding: 3px 0; }
  .chname { flex: 1; min-width: 0; font: inherit; font-size: 13px; border: 1px solid var(--line, #ddd); border-radius: 6px; padding: 3px 6px; background: transparent; color: inherit; }
  .linkish { border: 0; background: none; padding: 0; color: var(--blue-text, #0052ff); cursor: pointer; min-width: 44px; text-align: left; }
  .seg { position: absolute; top: 0; bottom: 0; border: 0; padding: 0 8px; background: color-mix(in srgb, var(--txt-3) 28%, var(--surface)); border-left: 2px solid var(--bg-2); border-radius: 6px; color: var(--txt); font-size: 11.5px; font-weight: 500; text-align: left; overflow: hidden; white-space: nowrap; cursor: pointer; }
  .seg:hover { background: color-mix(in srgb, var(--txt-3) 40%, var(--surface)); }
  .seg.sel { background: var(--blue); color: #fff; }
  .zoom { position: absolute; top: 0; bottom: 0; border: 0; border-radius: 5px; background: var(--blue-tint); color: var(--blue-text); display: grid; place-items: center; cursor: grab; padding: 0; min-width: 14px; box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--blue) 45%, transparent); }
  .zoom.sel { background: var(--blue); color: #fff; }
  .shade { position: absolute; top: 0; bottom: 0; background: color-mix(in srgb, var(--bg) 70%, transparent); pointer-events: none; }
  .trim { position: absolute; top: -1px; bottom: -1px; width: 10px; margin-left: -5px; background: var(--warn); border-radius: 4px; cursor: ew-resize; z-index: 3; }
  .trim::after { content: ""; position: absolute; left: 4px; top: 40%; height: 20%; width: 2px; background: rgba(0, 0, 0, 0.45); border-radius: 1px; }
  .head { position: absolute; top: -8px; bottom: -4px; width: 16px; margin-left: -8px; z-index: 4; cursor: ew-resize; touch-action: none; }
  .head::after { content: ""; position: absolute; top: 6px; bottom: 0; left: 7px; width: 2px; background: var(--rec); }
  .head::before { content: ""; position: absolute; top: 0; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: var(--rec); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.35); }
  .head:hover::before { transform: scale(1.2); }
  .keys { margin: 0; }
  .panel { border-left: 1px solid var(--line); padding: 16px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; background: var(--bg); }
  .lays { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .ltw { display: flex; flex-direction: column; gap: 3px; }
  .ltw span { font-size: 10.5px; color: var(--txt-2); text-align: center; line-height: 1.2; }
  .sep { border-top: 1px solid var(--line); margin: 4px 0; }
  .fmts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
  .fmt { display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 10px 4px 8px; border: 1.5px solid var(--line-strong); border-radius: 10px; background: var(--surface); cursor: pointer; color: var(--txt); }
  .fmt.on { border-color: var(--blue); box-shadow: 0 0 0 3px var(--blue-tint); }
  .shape { height: 26px; border: 2px solid var(--txt-3); border-radius: 4px; margin-bottom: 4px; }
  .fmt.on .shape { border-color: var(--blue); background: var(--blue-tint); }
  .dl { height: 6px; background: var(--bg-3); border-radius: 3px; overflow: hidden; margin-top: 14px; }
  .dl i { display: block; height: 100%; background: var(--blue); }
  @media (max-width: 1050px) { .main { grid-template-columns: 1fr; } .panel { border-left: 0; border-top: 1px solid var(--line); } }
</style>
