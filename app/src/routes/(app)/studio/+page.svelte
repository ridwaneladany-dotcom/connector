<script lang="ts">
  import { fade, scale } from "svelte/transition";
  import { tick } from "svelte";
  import Page from "$lib/shell/Page.svelte";
  import Composition from "$lib/media/Composition.svelte";
  import LayoutThumb from "$lib/media/LayoutThumb.svelte";
  import Prompter from "$lib/media/Prompter.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Toggle from "$lib/ui/Toggle.svelte";
  import Slider from "$lib/ui/Slider.svelte";
  import Select from "$lib/ui/Select.svelte";
  import Group from "$lib/ui/Group.svelte";
  import Row from "$lib/ui/Row.svelte";
  import Status from "$lib/ui/Status.svelte";
  import RecButton from "$lib/ui/RecButton.svelte";
  import Meter from "$lib/ui/Meter.svelte";
  import Kbd from "$lib/ui/Kbd.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Dialog from "$lib/ui/Dialog.svelte";
  import { FORMATS, LAYOUTS, BACKGROUNDS, defaultSettings, type Background } from "$lib/layouts";
  import { uploadAsset } from "$lib/assets";
  import { studio } from "$lib/sim/studio.svelte";
  import { audio } from "$lib/sim/audio.svelte";
  import { phone } from "$lib/sim/phone.svelte";
  import { library } from "$lib/sim/library.svelte";
  import { prefs } from "$lib/sim/prefs.svelte";
  import { framing } from "$lib/sim/framing.svelte";
  import { recorder } from "$lib/live/recorder.svelte";
  import { liveFeed } from "$lib/live/feed.svelte";
  import LutPicker from "$lib/lut/LutPicker.svelte";
  import { luts } from "$lib/lut/lut.svelte";
  import { chrono, size } from "$lib/format";

  import { onMount } from "svelte";
  import { isTauri } from "$lib/platform";
  import { prompterWindow, setCaptureExclusion } from "$lib/system.svelte";
  onMount(() => {
    audio.acquire(); library.refreshDisk();
    return () => {
      audio.release();
      // en quittant le Studio (hors prise), on arrête la capture d'écran : elle coûte du processeur en continu
      if (studio.rec === "idle") recorder.stopScreen();
    };
  });
  // prompteur : fenêtre séparée invisible dans les captures (app installée), panneau sinon
  $effect(() => { const p = $state.snapshot(studio.prompter); if (isTauri) prompterWindow(p.enabled, p); });
  $effect(() => { setCaptureExclusion(studio.excludeSelf); });
  let cursor = $state<{ x: number; y: number } | null>({ x: 0.42, y: 0.46 });
  let customize = $state(false);
  let renaming = $state<number | null>(null);
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  let dragging = $state(false);
  let justDragged = false;

  /** Glisser une scène à la souris : clic maintenu puis déplacement vers sa nouvelle place. */
  function pressScene(e: PointerEvent, i: number) {
    if (e.button !== 0 || recording || renaming !== null || (e.target as HTMLElement).closest("button, input")) return;
    const x0 = e.clientX, y0 = e.clientY;
    dragFrom = i; dragging = false; dragOver = i;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      dragging = true;
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-scene-index]") as HTMLElement | null;
      if (el) dragOver = +el.dataset.sceneIndex!;
    };
    const up = () => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      if (dragging && dragFrom !== null && dragOver !== null && dragOver !== dragFrom) studio.moveScene(dragFrom, dragOver);
      justDragged = dragging; setTimeout(() => (justDragged = false), 0);
      dragFrom = null; dragOver = null; dragging = false;
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  let prompterDialog = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  let logoInput: HTMLInputElement | undefined = $state();
  async function pickLogo(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    studio.overlay.src = await uploadAsset(f); studio.saveOverlay();
    (e.target as HTMLInputElement).value = "";
  }
  const recording = $derived(studio.rec === "recording" || studio.rec === "paused");
  const zoomKeys = $derived(prefs.hotkeys.find((h) => h.id === "zoom")?.keys ?? ["Double-clic"]);
  const hoursLeft = $derived(library.freeSpace / (studio.estimatedSizePerMin * 60));
  const twoBlocks = $derived(["moitie", "ecran-large", "toi-grand"].includes(studio.layout));
  const bgKeys = Object.keys(BACKGROUNDS).filter((k) => k !== "image") as Background[];

  // Dans la fenêtre Connector (hors prise). Pendant une prise, les mêmes raccourcis marchent partout (système).
  function onKey(e: KeyboardEvent) {
    if (!e.ctrlKey || (e.target as HTMLElement).closest("input, textarea")) return;
    if (e.shiftKey && e.code === "KeyR") { e.preventDefault(); studio.toggle(); }
    else if (e.shiftKey && e.code === "KeyP") { e.preventDefault(); studio.togglePause(); }
    else if (!e.shiftKey && /^Digit[1-9]$/.test(e.code)) { e.preventDefault(); studio.setSceneByIndex(+e.code.slice(5) - 1); }
    else if (!e.shiftKey && e.code === "KeyW") { e.preventDefault(); studio.triggerZoom(cursor?.x ?? 0.5, cursor?.y ?? 0.5); }
  }
  async function pickImage(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    studio.settings.bgImage = await uploadAsset(f);
    studio.settings.background = "image";
    if (studio.settings.margin < 0.03) studio.settings.margin = 0.05;
  }
  async function startRename(id: number) { renaming = id; await tick(); (document.getElementById(`scene-${id}`) as HTMLInputElement)?.select(); }
</script>

<svelte:window onkeydown={onKey} />

<Page title="Studio" wide fill>
  {#snippet status()}
    {#if studio.rec === "recording"}<Status kind="live" text="Enregistrement" />
    {:else if studio.rec === "paused"}<Status kind="warn" text="En pause" />
    {:else if studio.rec === "countdown"}<Status kind="warn" text="Prépare-toi…" />
    {:else if recorder.phase === "finalizing"}<Status kind="warn" text="Enregistrement des fichiers…" />
    {:else}<Status kind={phone.connected ? "ok" : "off"} text={phone.connected ? "Prêt à enregistrer" : "iPhone non connecté"} />{/if}
    {#if recorder.available}
      <Pill tone={liveFeed.live || recorder.screen ? "blue" : "neutral"}>{liveFeed.live || recorder.screen ? `Enregistrement réel : ${[liveFeed.live && "caméra iPhone", recorder.screen && "écran", audio.isPhone ? "micro iPhone" : "micro PC"].filter(Boolean).join(" + ")}` : "Simulation"}</Pill>
    {/if}
    {#if recorder.error}<Pill tone="warn">{recorder.error}</Pill>{/if}
  {/snippet}
  {#snippet actions()}
    <Segmented bind:value={studio.format} label="Format" options={FORMATS.map((f) => ({ value: f.id, label: f.label, title: f.out }))} />
  {/snippet}

  <div class="studio">
    <div class="stagecol">
      <div class="stage">
        <div class="frame" class:portrait={studio.format === "9:16"} class:square={studio.format === "1:1"}>
          <Composition format={studio.format} layout={studio.layout} settings={studio.settings} zoom={studio.zoom} cursor={studio.smoothCursor ? cursor : null}
            editable live output={false} centerStage={framing.studio} screenStream={recorder.screen}
            lut={luts.get(luts.studio.id)} lutIntensity={luts.studio.intensity} overlay={studio.overlay}
            onmovecam={(p) => (studio.settings.camPos = p)}
            onlogo={(c) => { if (c.pos) studio.overlay.pos = c.pos; if (c.size) studio.overlay.size = c.size; studio.saveOverlay(); }}
            onswap={() => (studio.settings.swap = !studio.settings.swap)}
            oncontextmenu={(e, x, y) => { if (e.ctrlKey) studio.triggerZoom(x, y); }}
            onmousemove={(x, y) => { cursor = { x, y }; studio.followCursor(x, y); }} />
          {#if studio.zoom.active}<span class="badge" transition:fade={{ duration: 120 }}><Icon name="zoom" size={12} /> Zoom ×{studio.zoom.factor.toFixed(1)}</span>{/if}
          {#if recording}<span class="badge rec"><i></i>{studio.rec === "paused" ? "PAUSE" : "REC"}</span>{/if}
          {#if studio.rec === "countdown"}
            <div class="count" transition:fade={{ duration: 150 }}>
              {#key studio.count}<span in:scale={{ start: 1.6, duration: 380 }}>{studio.count}</span>{/key}
              <button onclick={() => studio.cancelCountdown()}>Annuler</button>
            </div>
          {/if}
        </div>
      </div>

      <!-- Barre de scènes (façon OBS) -->
      <div class="scenes" role="tablist" aria-label="Scènes">
        {#each studio.scenes as s, i (s.id)}
          <div class="scene" class:on={s.id === studio.activeId} class:dragover={dragOver === i && dragFrom !== i} class:lifted={dragFrom === i && dragging}
            role="tab" aria-selected={s.id === studio.activeId} tabindex="0" data-scene-index={i}
            onpointerdown={(e) => pressScene(e, i)}
            onclick={() => { if (!justDragged) studio.setScene(s.id); }} ondblclick={() => startRename(s.id)} onkeydown={(e) => e.key === "Enter" && studio.setScene(s.id)}>
            <div class="sthumb"><LayoutThumb layout={s.layout} format={studio.format} settings={s.settings} selected={s.id === studio.activeId} /></div>
            {#if renaming === s.id}
              <input id="scene-{s.id}" class="rename" bind:value={s.name} onblur={() => (renaming = null)} onkeydown={(e) => (e.key === "Enter" || e.key === "Escape") && (renaming = null)} />
            {:else}
              <span class="sname">{s.name}</span>
            {/if}
            {#if i < 9}<span class="skey">{i + 1}</span>{/if}
            {#if renaming !== s.id}
              <button class="sedit" title="Renommer la scène" onpointerdown={(e) => e.stopPropagation()} onclick={(e) => { e.stopPropagation(); startRename(s.id); }}><Icon name="text" size={11} /></button>
            {/if}
            {#if studio.scenes.length > 1 && !recording}
              <button class="sdel" onpointerdown={(e) => e.stopPropagation()} title="Supprimer la scène" onclick={(e) => { e.stopPropagation(); studio.removeScene(s.id); }}><Icon name="x" size={11} /></button>
            {/if}
          </div>
        {/each}
        <button class="scene add" title="Nouvelle scène (copie de la scène active)" onclick={() => studio.addScene()}><Icon name="plus" size={18} /><span class="sname">Scène</span></button>
      </div>

      <div class="recbar">
        <RecButton recording={studio.rec !== "idle"} onclick={() => studio.toggle()} />
        <div class="col" style="gap:0">
          <span class="time mono">{chrono(studio.elapsed)}</span>
          <span class="t-caption">{recording && studio.real ? `Caméra : ${recorder.camFrames} images · ${studio.zoomEvents} zoom${studio.zoomEvents > 1 ? "s" : ""}` : recording ? `${size(studio.elapsed * studio.estimatedSizePerMin / 60)} · ${studio.zoomEvents} zoom${studio.zoomEvents > 1 ? "s" : ""}` : `≈ ${size(studio.estimatedSizePerMin * 60)}/h · ${hoursLeft.toFixed(0)} h d'espace libre`}</span>
        </div>
        {#if recording}
          <Button icon={studio.rec === "paused" ? "play" : "pause"} onclick={() => studio.togglePause()}>{studio.rec === "paused" ? "Reprendre" : "Pause"}</Button>
        {/if}
        <div class="meterbox"><Icon name="mic" size={14} /><Meter level={audio.level} bars={22} /></div>
        <div class="hint t-caption">
          <span>Zoom : <Kbd keys={zoomKeys} /></span>
          <span>Scène : <Kbd keys={["Ctrl", "1…9"]} /></span>
          <span>Chapitre : <Kbd keys={["Ctrl", "Maj", "M"]} /></span>
        </div>
      </div>
    </div>

    <aside class="inspector">
      <div class="col" style="gap:8px">
        <div class="t-label">Mise en page · {studio.active.name}</div>
        <div class="layouts">
          {#each LAYOUTS as l (l.id)}
            <div class="lt">
              <LayoutThumb layout={l.id} format={studio.format} settings={studio.settings} selected={studio.layout === l.id} label={l.name} onclick={() => studio.setLayout(l.id)} />
              <span class:on={studio.layout === l.id}>{l.name}</span>
            </div>
          {/each}
        </div>
        <p class="t-caption tip"><Icon name="cursor" size={12} /> {studio.layout === "bulle" ? "Glisse ta bulle dans l'aperçu pour la placer où tu veux." : twoBlocks ? "Glisse ta caméra de l'autre côté pour inverser." : "Double-clique sur une scène pour la renommer."}</p>
      </div>

      <Group title="Fond et cadres">
        <div class="swatches">
          {#each bgKeys as k}
            <button class="sw" class:on={studio.settings.background === k} style="background:{BACKGROUNDS[k].css}" title={BACKGROUNDS[k].label} aria-label={BACKGROUNDS[k].label}
              onclick={() => { studio.settings.background = k; if (studio.settings.margin < 0.02) studio.settings.margin = 0.035; }}></button>
          {/each}
          <button class="sw img" class:on={studio.settings.background === "image"} style={studio.settings.bgImage ? `background:center/cover url("${studio.settings.bgImage}")` : ""}
            title="Importer une image" aria-label="Importer une image de fond" onclick={() => fileInput?.click()}>
            {#if !studio.settings.bgImage}<Icon name="plus" size={14} />{/if}
          </button>
          <input bind:this={fileInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onchange={pickImage} />
        </div>
        <Row label="Marges" hint="Laisse voir le fond autour de l'écran"><div style="width:110px"><Slider bind:value={studio.settings.margin} min={0} max={0.08} step={0.005} label="Marges" /></div></Row>
        <Row label="Style des cadres" hint={(studio.settings.frameStyle ?? "relief") === "relief" ? "Ombre douce, liseré et léger dégradé : les cadres semblent surélevés" : undefined}>
          <Segmented size="sm" value={studio.settings.frameStyle ?? "relief"} onchange={(v) => (studio.settings.frameStyle = v)} options={[{ value: "plat", label: "Plat" }, { value: "ombre", label: "Ombre" }, { value: "relief", label: "Relief" }]} />
        </Row>
      </Group>

      <Group title="Logo" footer="Incrusté sur toute la vidéo, dans l'aperçu et à l'export.">
        <Row label={studio.overlay.src ? "Ton logo" : "Ajouter un logo"} hint="PNG transparent conseillé">
          {#if studio.overlay.src}<img class="logothumb" src={studio.overlay.src} alt="" />{/if}
          <Button size="sm" onclick={() => logoInput?.click()}>{studio.overlay.src ? "Changer…" : "Importer…"}</Button>
          <input bind:this={logoInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onchange={pickLogo} />
        </Row>
        {#if studio.overlay.src}
          <Row label="Position" hint={studio.overlay.pos ? "Libre : glisse le logo dans l'aperçu" : "Ou glisse-le dans l'aperçu"}><Segmented size="sm" value={(studio.overlay.pos ? "" : studio.overlay.corner) as typeof studio.overlay.corner} onchange={(v) => { studio.overlay.corner = v; studio.overlay.pos = null; studio.saveOverlay(); }} options={[{ value: "tl", label: "↖" }, { value: "tr", label: "↗" }, { value: "bl", label: "↙" }, { value: "br", label: "↘" }]} /></Row>
          <Row label="Taille"><div style="width:110px"><Slider bind:value={studio.overlay.size} min={0.04} max={0.3} step={0.005} label="Taille du logo" oninput={() => studio.saveOverlay()} /></div></Row>
          <Row label="Opacité"><div style="width:110px"><Slider bind:value={studio.overlay.opacity} min={0.2} max={1} step={0.02} label="Opacité du logo" oninput={() => studio.saveOverlay()} /></div></Row>
          <Row label="Retirer le logo"><Button size="sm" variant="danger" onclick={() => { studio.overlay.src = null; studio.saveOverlay(); }}>Retirer</Button></Row>
        {/if}
      </Group>

      <Group title="Caméra">
        {#if studio.layout === "bulle"}
          <Row label="Taille"><div style="width:110px"><Slider bind:value={studio.settings.bubbleSize} min={0.14} max={0.45} step={0.01} label="Taille de la bulle" /></div></Row>
          <Row label="Forme"><Segmented size="sm" bind:value={studio.settings.shape} options={[{ value: "cercle", label: "Rond" }, { value: "arrondi", label: "Arrondi" }]} /></Row>
          <Row label="Position" hint={studio.settings.camPos ? "Placée à la main" : "Dans un coin"}>
            {#if studio.settings.camPos}
              <Button size="sm" variant="ghost" onclick={() => (studio.settings.camPos = null)}>Remettre au coin</Button>
            {:else}
              <Segmented size="sm" bind:value={studio.settings.corner} options={[{ value: "tl", label: "↖" }, { value: "tr", label: "↗" }, { value: "bl", label: "↙" }, { value: "br", label: "↘" }]} />
            {/if}
          </Row>
        {:else if twoBlocks}
          <Row label="Inverser les côtés" hint={studio.settings.swap ? "Toi à gauche" : "Toi à droite"}><Toggle bind:checked={studio.settings.swap} label="Inverser" /></Row>
        {/if}
        <Row label="Cadrage centré" hint="L'image suivra ton visage (Phase 3)"><Pill>Bientôt</Pill></Row>
        <button class="disclose" onclick={() => (customize = !customize)} aria-expanded={customize}>
          <Icon name={customize ? "chevdown" : "chevron"} size={13} /> Plus de réglages
        </button>
        {#if customize}
          <Row label="Contour blanc"><Toggle bind:checked={studio.settings.border} label="Contour" /></Row>
          <Row label="Arrondi des blocs"><div style="width:110px"><Slider bind:value={studio.settings.radius} min={0} max={28} step={1} label="Arrondi" /></div></Row>
          <Row label="Réinitialiser la scène"><Button size="sm" variant="ghost" onclick={() => (studio.settings = { ...defaultSettings })}>Réinitialiser</Button></Row>
        {/if}
      </Group>

      <Group title="Rendu de la caméra" footer="Aperçu en direct ; appliquée au master à l'export.">
        <LutPicker target={luts.studio} />
      </Group>

      <Group title="Sources">
        <Row icon="display" label="Écran" hint={recorder.screen ? (recorder.screen.getVideoTracks()[0]?.label || "Capture active") : recorder.available ? "Choisis l'écran ou la fenêtre à filmer" : "Aperçu simulé (relais non lancé)"}>
          {#if recorder.screen}
            <Button size="sm" variant="ghost" onclick={() => recorder.pickScreen(audio.systemSound)}>Changer</Button>
          {:else}
            <Button size="sm" onclick={() => recorder.pickScreen(audio.systemSound)}>Choisir…</Button>
          {/if}
        </Row>
        <Row icon="cam" label="Caméra" hint={phone.connected ? `${phone.name} · ${phone.lens}` : "Non connectée"}>
          {#if !phone.connected}<Button size="sm" href="/connexion">Connecter</Button>{/if}
        </Row>
        <Row icon="mic" label="Micro">
          <Select value={audio.selected} label="Micro" options={audio.devices.filter((d) => !d.disabled).map((d) => ({ value: d.id, label: d.name }))} onchange={(v) => audio.select(v)} />
        </Row>
      </Group>

      <Group title="Pendant la prise">
        <Row label="Prompteur" hint="Ton texte défile, invisible dans la vidéo"><Toggle bind:checked={studio.prompter.enabled} label="Prompteur" /></Row>
        {#if studio.prompter.enabled}
          <Row label="Texte du prompteur" onclick={() => (prompterDialog = true)}><Icon name="chevron" size={14} /></Row>
        {/if}
        <Row label="Zoom à la souris" hint="Double-clic gauche, dans n'importe quelle app pendant la prise : la zone autour de la souris est agrandie et suit la souris en douceur. Double-clic à nouveau (ou souris immobile) pour dézoomer."><Toggle bind:checked={studio.zoomOnClick} label="Zoom au clic" /></Row>
        {#if studio.zoomOnClick}
          <Row label="Grossissement" hint="×{studio.zoomFactor.toFixed(1)}"><div style="width:110px"><Slider bind:value={studio.zoomFactor} min={1.25} max={3} step={0.05} label="Grossissement" /></div></Row>
        {/if}
        <Row label="Curseur lissé"><Toggle bind:checked={studio.smoothCursor} label="Curseur lissé" /></Row>
        <Row label="Compte à rebours" hint="3 secondes avant de démarrer"><Toggle bind:checked={studio.countdown} label="Compte à rebours" /></Row>
        <Row label="Masquer Connector" hint="La fenêtre n'apparaît pas dans la vidéo"><Toggle bind:checked={studio.excludeSelf} label="Masquer Connector" /></Row>
      </Group>
    </aside>
  </div>
</Page>

{#if studio.prompter.enabled && !isTauri}<Prompter onedit={() => (prompterDialog = true)} />{/if}

<Dialog bind:open={prompterDialog} title="Prompteur" width={600}>
  <div class="pdlg">
    <textarea bind:value={studio.prompter.text} rows="10" aria-label="Texte du prompteur" placeholder="Colle ton script ici…"></textarea>
    <div class="t-caption">{studio.prompter.text.trim().split(/\s+/).filter(Boolean).length} mots · environ {Math.max(1, Math.round(studio.prompter.text.trim().split(/\s+/).length / (150 * studio.prompter.speed)))} min de lecture</div>
    <Group>
      <Row label="Vitesse" hint="×{studio.prompter.speed.toFixed(2)}"><div style="width:140px"><Slider bind:value={studio.prompter.speed} min={0.25} max={3} step={0.05} label="Vitesse" /></div></Row>
      <Row label="Taille du texte" hint="{studio.prompter.size} px"><div style="width:140px"><Slider bind:value={studio.prompter.size} min={18} max={56} step={1} label="Taille" /></div></Row>
      <Row label="Miroir" hint="Pour un prompteur à miroir physique"><Toggle bind:checked={studio.prompter.mirror} label="Miroir" /></Row>
    </Group>
  </div>
  {#snippet actions()}
    <Button onclick={() => { studio.prompter.position = 0; studio.prompter.running = true; prompterDialog = false; }}>Tester le défilement</Button>
    <Button variant="primary" onclick={() => (prompterDialog = false)}>Terminé</Button>
  {/snippet}
</Dialog>

<style>
  /* l'aperçu reste fixe ; seule la colonne de réglages défile */
  .studio { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 24px; align-items: stretch; }
  .stagecol { display: flex; flex-direction: column; gap: 12px; min-width: 0; min-height: 0; overflow-y: auto; }
  .stage { background: var(--bg-2); border: 1px solid var(--line); border-radius: var(--r-xl); padding: 18px; display: grid; place-items: center; min-height: 340px; }
  .frame { position: relative; width: 100%; }
  .frame.portrait { width: auto; height: min(56vh, 540px); aspect-ratio: 9 / 16; }
  .frame.square { width: auto; height: min(56vh, 500px); aspect-ratio: 1; }
  .frame :global(.comp) { box-shadow: var(--shadow); }
  .frame.portrait :global(.comp), .frame.square :global(.comp) { height: 100%; width: auto; }
  .badge { position: absolute; top: 10px; left: 10px; z-index: 5; display: inline-flex; align-items: center; gap: 5px; background: rgba(0, 0, 0, 0.6); color: #fff; font-size: 11.5px; font-weight: 600; padding: 4px 9px; border-radius: 999px; backdrop-filter: blur(10px); pointer-events: none; }
  .badge.rec { left: auto; right: 10px; letter-spacing: 0.06em; }
  .badge.rec i { width: 7px; height: 7px; border-radius: 50%; background: var(--rec); animation: blink 1.2s infinite; }
  @keyframes blink { 50% { opacity: 0.25; } }
  .count { position: absolute; inset: 0; z-index: 6; background: rgba(0, 0, 0, 0.55); border-radius: var(--r-lg); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; }
  .count span { font-size: 120px; font-weight: 700; color: #fff; line-height: 1; letter-spacing: -0.04em; }
  .count button { border: 1px solid rgba(255, 255, 255, 0.3); background: rgba(255, 255, 255, 0.1); color: #fff; border-radius: 8px; padding: 5px 14px; cursor: pointer; }

  .scenes { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 2px; }
  .scene { position: relative; flex: none; width: 112px; display: flex; flex-direction: column; gap: 4px; padding: 6px; border-radius: 12px; border: 1.5px solid var(--line); background: var(--surface); cursor: pointer; text-align: left; transition: border-color 0.15s, background 0.15s; }
  .scene:hover { border-color: var(--line-strong); }
  .scene.on { border-color: var(--blue); background: var(--blue-tint); }
  .scene { touch-action: none; }
  .scene.dragover { border-style: dashed; border-color: var(--blue); transform: translateX(4px); }
  .scene.lifted { opacity: 0.55; transform: scale(0.97); cursor: grabbing; }
  .sedit { position: absolute; top: 9px; right: 31px; width: 18px; height: 18px; border-radius: 50%; border: 0; background: rgba(0, 0, 0, 0.6); color: #fff; display: none; place-items: center; cursor: pointer; padding: 0; }
  .scene:hover .sedit { display: grid; }
  .sthumb { pointer-events: none; }
  .sthumb :global(.lt) { width: 100%; padding: 4px; border: 0; background: var(--bg-2); box-shadow: none !important; }
  .sname { font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 2px; }
  .scene.on .sname { color: var(--blue-text); }
  .skey { position: absolute; top: 9px; left: 9px; font-size: 10px; font-weight: 600; background: rgba(0, 0, 0, 0.55); color: #fff; border-radius: 4px; padding: 0 5px; line-height: 16px; }
  .sdel { position: absolute; top: 9px; right: 9px; width: 18px; height: 18px; border-radius: 50%; border: 0; background: rgba(0, 0, 0, 0.6); color: #fff; display: none; place-items: center; cursor: pointer; padding: 0; }
  .scene:hover .sdel { display: grid; }
  .rename { font-size: 12px; font-weight: 600; border: 1px solid var(--blue); border-radius: 5px; padding: 0 4px; background: var(--surface); width: 100%; }
  .add { align-items: center; justify-content: center; color: var(--txt-2); border-style: dashed; background: transparent; }
  .add:hover { color: var(--blue-text); border-color: var(--blue); }

  .recbar { display: flex; align-items: center; gap: 16px; padding: 12px 16px; border: 1px solid var(--line); border-radius: var(--r-xl); background: var(--surface); flex-wrap: wrap; }
  .time { font-size: 22px; letter-spacing: -0.02em; line-height: 1.2; }
  .meterbox { display: flex; align-items: center; gap: 8px; color: var(--txt-2); width: 170px; }
  .meterbox :global(.meter) { flex: 1; }
  .hint { margin-left: auto; display: flex; flex-direction: column; gap: 4px; align-items: flex-end; }
  .inspector { display: flex; flex-direction: column; gap: 18px; min-height: 0; overflow-y: auto; padding: 0 6px 12px 0; margin-right: -6px; overscroll-behavior: contain; }
  .layouts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px 8px; }
  .lt { display: flex; flex-direction: column; gap: 4px; }
  .lt span { font-size: 11px; color: var(--txt-2); text-align: center; line-height: 1.2; }
  .lt span.on { color: var(--blue-text); font-weight: 600; }
  .tip { display: flex; gap: 6px; align-items: flex-start; margin: 2px 0 0; }
  .swatches { display: flex; gap: 8px; padding: 12px 14px; flex-wrap: wrap; }
  .sw { width: 30px; height: 30px; border-radius: 8px; border: 1px solid var(--line-strong); cursor: pointer; padding: 0; display: grid; place-items: center; color: var(--txt-2); }
  .sw.on { box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--blue); }
  .sw.img { background: var(--bg-3); border-style: dashed; }
  .logothumb { height: 26px; max-width: 70px; object-fit: contain; border-radius: 4px; background: var(--bg-3); }
  .disclose { display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent; color: var(--blue-text); font-weight: 500; padding: 8px 14px; cursor: pointer; width: 100%; text-align: left; border-top: 1px solid var(--line); }
  .pdlg { display: flex; flex-direction: column; gap: 10px; color: var(--txt); }
  textarea { width: 100%; resize: vertical; border: 1px solid var(--line-strong); border-radius: 10px; background: var(--bg-2); padding: 12px; font-size: 14px; line-height: 1.5; user-select: text; }
  textarea:focus { outline: none; border-color: var(--blue); box-shadow: 0 0 0 3px var(--blue-tint); }
  @media (max-width: 1100px) { .studio { grid-template-columns: 1fr; overflow-y: auto; } .stagecol, .inspector { overflow: visible; } }
</style>
