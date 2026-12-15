<script lang="ts">
  import { goto } from "$app/navigation";
  import Page from "$lib/shell/Page.svelte";
  import Composition from "$lib/media/Composition.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Dialog from "$lib/ui/Dialog.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import { library, type Take } from "$lib/sim/library.svelte";
  import { prefs } from "$lib/sim/prefs.svelte";
  import { toasts } from "$lib/sim/toast.svelte";
  import { duration, size, relativeDate } from "$lib/format";
  import { onMount } from "svelte";
  import { makeThumb } from "$lib/media/thumbs";
  import { openFile, revealFile } from "$lib/platform";
  // vignettes fixes : générées une seule fois par prise (pas de vidéos lourdes qui tournent ici)
  onMount(async () => {
    await library.loadReal();
    for (const t of library.takes) {
      if (!t.real || t.thumb) continue;
      const src = t.media?.camera ?? t.media?.screen;
      if (!src) continue;
      const url = await makeThumb(t.id, src, Math.min(3, t.duration / 3));
      if (url) t.thumb = url;
    }
  });

  let filter = $state<"tout" | "brut" | "rendu">("tout");
  let menuFor = $state<string | null>(null);
  let toDelete = $state<Take | null>(null);
  let confirmOpen = $state(false);

  const list = $derived(library.takes.filter((t) => filter === "tout" || (filter === "brut" ? t.status !== "rendu" : t.status === "rendu")));
  const used = $derived(library.totalSpace - library.freeSpace);

  function askDelete(t: Take) { toDelete = t; confirmOpen = true; menuFor = null; }
  function doDelete() {
    if (!toDelete) return;
    const t = toDelete;
    library.remove(t.id);
    confirmOpen = false;
    toasts.show("info", "Prise mise à la corbeille", t.title);
  }
</script>

<svelte:window onclick={() => (menuFor = null)} />

<Page title="Enregistrements" wide>
  {#snippet status()}<span class="muted small">{library.takes.length} prises</span>{/snippet}
  {#snippet actions()}
    <Segmented bind:value={filter} options={[{ value: "tout", label: "Tout" }, { value: "brut", label: "À exporter" }, { value: "rendu", label: "Exportés" }]} />
    <Button icon="folder" title="Vidéos › Connector › Vidéos finales : tes vidéos exportées, prêtes à publier" onclick={() => (library.finalFolder ? openFile(library.finalFolder) : toasts.show("info", "Dossier", prefs.folder))}>Vidéos finales</Button>
  {/snippet}

  <div class="disk">
    <div class="row small"><Icon name="folder" size={14} /><span class="mono grow" title="Fichiers bruts des prises (caméra, écran, micro séparés)">{library.folder || prefs.folder}</span><span class="muted">{size(library.freeSpace)} libres sur {size(library.totalSpace)}</span></div>
    <div class="bar"><i style="width:{(used / library.totalSpace) * 100}%"></i></div>
  </div>

  {#if list.length === 0}
    <div class="card"><EmptyState icon="lib" title="Aucune prise ici" text="Tes enregistrements du Studio apparaîtront ici, avec leurs pistes séparées.">
      <Button variant="primary" icon="studio" href="/studio">Ouvrir le Studio</Button>
    </EmptyState></div>
  {:else}
    <div class="grid">
      {#each list as t (t.id)}
        <article class="take">
          <button class="thumb" onclick={() => goto(`/editeur/${t.id}`)} aria-label="Ouvrir {t.title}">
            <div class="tw" class:v={t.format === "9:16"} class:sq={t.format === "1:1"}>
              {#if t.real}
                {#if t.thumb}<img class="poster" src={t.thumb} alt="" loading="lazy" />{:else}<div class="poster ph"><Icon name="lib" size={22} /></div>{/if}
              {:else}
                <Composition format={t.format} layout={t.segments[Math.min(1, t.segments.length - 1)].layout} still />
              {/if}
            </div>
            <span class="dur mono">{duration(t.duration)}</span>
            <span class="fmt">{t.format}</span>
          </button>
          <div class="meta">
            <div class="grow" style="min-width:0">
              <div class="title">{t.title}</div>
              <div class="t-caption">{relativeDate(t.date)} · {size(t.size)}</div>
            </div>
            <div class="menuwrap">
              <Button size="sm" variant="ghost" icon="more" title="Actions" onclick={(e) => { e.stopPropagation(); menuFor = menuFor === t.id ? null : t.id; }} />
              {#if menuFor === t.id}
                <div class="menu" role="menu">
                  <button role="menuitem" onclick={() => goto(`/editeur/${t.id}`)}><Icon name="scissors" size={14} /> Ouvrir dans l'éditeur</button>
                  <button role="menuitem" onclick={() => (t.real && library.folder ? revealFile([library.folder, t.id].join("\\")) : toasts.show("info", "Dossier ouvert", `${prefs.folder}\\${t.title}`))}><Icon name="folder" size={14} /> Afficher les fichiers bruts</button>
                  <button role="menuitem" onclick={() => toasts.show("success", "Pistes brutes exportées", `${t.tracks.length} fichiers copiés`)}><Icon name="render" size={14} /> Exporter les pistes brutes</button>
                  <hr />
                  <button role="menuitem" class="danger" onclick={() => askDelete(t)}><Icon name="trash" size={14} /> Mettre à la corbeille</button>
                </div>
              {/if}
            </div>
          </div>
          <div class="tags">
            {#if !t.real}<Pill>Exemple</Pill>{/if}
            {#if t.status === "rendu"}<Pill tone="blue"><Icon name="check" size={11} stroke={2.2} /> Exporté</Pill>
            {:else if t.status === "en-cours"}<Pill tone="warn">Export en cours</Pill>
            {:else}<Pill>Brut</Pill>{/if}
            {#if t.zooms.length}<Pill><Icon name="zoom" size={11} /> {t.zooms.length}</Pill>{/if}
            {#if t.segments.length > 1}<Pill><Icon name="layout" size={11} /> {t.segments.length}</Pill>{/if}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</Page>

<Dialog bind:open={confirmOpen} title="Mettre cette prise à la corbeille ?">
  « {toDelete?.title} » et ses {toDelete?.tracks.length} pistes ({toDelete ? size(toDelete.size) : ""}) iront dans la corbeille Windows. Tu pourras les restaurer depuis la corbeille.
  {#snippet actions()}
    <Button onclick={() => (confirmOpen = false)}>Annuler</Button>
    <Button variant="primary" onclick={doDelete}>Mettre à la corbeille</Button>
  {/snippet}
</Dialog>

<style>
  .disk { display: flex; flex-direction: column; gap: 8px; color: var(--txt-2); }
  .bar { height: 5px; border-radius: 3px; background: var(--bg-3); overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--txt-3); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 20px; }
  .take { display: flex; flex-direction: column; gap: 8px; }
  .thumb { position: relative; aspect-ratio: 16 / 10; border-radius: var(--r-lg); background: var(--bg-2); border: 1px solid var(--line); display: grid; place-items: center; padding: 10px; cursor: pointer; overflow: hidden; transition: border-color 0.15s, transform 0.15s; }
  .thumb:hover { border-color: var(--blue); }
  .tw { width: 100%; }
  .poster { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; background: #0b0b0d; }
  .poster.ph { display: grid; place-items: center; color: var(--txt-3); }
  .tw.v { width: auto; height: 100%; aspect-ratio: 9 / 16; }
  .tw.sq { width: auto; height: 100%; aspect-ratio: 1; }
  .tw :global(.comp) { border-radius: 6px; pointer-events: none; }
  .tw.v :global(.comp), .tw.sq :global(.comp) { height: 100%; width: auto; }
  .dur, .fmt { position: absolute; z-index: 5; bottom: 8px; background: rgba(0, 0, 0, 0.65); color: #fff; font-size: 11px; padding: 1px 7px; border-radius: 6px; }
  .dur { right: 8px; }
  .fmt { left: 8px; }
  .meta { display: flex; align-items: flex-start; gap: 6px; }
  .title { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tags { display: flex; gap: 6px; flex-wrap: wrap; }
  .menuwrap { position: relative; }
  .menu { position: absolute; right: 0; top: 30px; z-index: 20; width: 240px; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 10px; box-shadow: var(--shadow-lg); padding: 5px; }
  .menu button { display: flex; align-items: center; gap: 9px; width: 100%; padding: 7px 9px; border: 0; background: transparent; border-radius: 6px; cursor: pointer; text-align: left; color: var(--txt); }
  .menu button:hover { background: var(--blue); color: #fff; }
  .menu .danger { color: var(--rec); }
  .menu .danger:hover { background: var(--rec); color: #fff; }
  .menu hr { border: 0; border-top: 1px solid var(--line); margin: 4px 0; }
</style>
