<script lang="ts">
  import Page from "$lib/shell/Page.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import { renderQueue } from "$lib/sim/render.svelte";
  import { library } from "$lib/sim/library.svelte";
  import { prefs } from "$lib/sim/prefs.svelte";
  import { toasts } from "$lib/sim/toast.svelte";
  import { duration } from "$lib/format";
  import { openFile, revealFile } from "$lib/platform";

  const done = $derived(renderQueue.jobs.filter((j) => j.status === "fini" || j.status === "annule").length);
</script>

<Page title="Exports">
  {#snippet status()}<span class="muted small">{renderQueue.active ? `${renderQueue.active} en cours · priorité basse, le PC reste utilisable` : "Aucun export en cours"}</span>{/snippet}
  {#snippet actions()}{#if done}<Button size="sm" variant="ghost" onclick={() => renderQueue.clearDone()}>Effacer les terminés</Button>{/if}{/snippet}

  {#if renderQueue.jobs.length === 0}
    <div class="card"><EmptyState icon="render" title="Aucun export" text="Ouvre une prise dans l'éditeur et choisis un ou plusieurs formats : les exports s'affichent ici.">
      <Button href="/enregistrements" icon="lib">Voir les enregistrements</Button>
    </EmptyState></div>
  {:else}
    <div class="list">
      {#each renderQueue.jobs as j (j.id)}
        <div class="job">
          <div class="fmt">{j.format}</div>
          <div class="grow" style="min-width:0">
            <div class="row" style="gap:8px"><b class="name">{j.file}</b>
              {#if j.status === "fini"}<Pill tone="blue"><Icon name="check" size={11} stroke={2.2} /> Terminé</Pill>
              {:else if j.status === "annule"}<Pill>Annulé</Pill>
              {:else if j.status === "erreur"}<Pill tone="rec">Erreur</Pill>
              {:else if j.status === "attente"}<Pill>En attente</Pill>{/if}
            </div>
            {#if j.status === "rendu" || j.status === "attente"}
              <div class="bar"><i style="width:{j.progress * 100}%"></i></div>
              <div class="t-caption">{j.status === "rendu" ? `${Math.round(j.progress * 100)} % · environ ${duration(j.eta)} restantes` : "Démarre après l'export en cours"} · {j.quality === "haute" ? "Haute qualité" : "Standard"} · {j.fps} i/s · {j.real ? "encodeur matériel" : "simulation"}</div>
            {:else}
              <div class="t-caption mono">{j.error ?? j.path ?? (j.real ? [library.folder, j.takeId, j.file].join("\\") : `${prefs.folder}\Exports\${j.file}`)}</div>
            {/if}
          </div>
          {#if j.status === "fini"}
            {@const full = j.path ?? (j.real ? [library.folder, j.takeId, j.file].join("\\") : null)}
            <Button size="sm" icon="play" onclick={() => (full ? openFile(full) : toasts.show("info", "Lecture", j.file))}>Lire</Button>
            <Button size="sm" variant="ghost" icon="folder" title="Afficher dans le dossier" onclick={() => (full ? revealFile(full) : toasts.show("info", "Dossier ouvert", `${prefs.folder}\\Exports`))} />
          {:else if j.status !== "annule"}
            <Button size="sm" variant="ghost" onclick={() => renderQueue.cancel(j.id)}>Annuler</Button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</Page>

<style>
  .list { display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: var(--r-lg); background: var(--surface); overflow: hidden; }
  .job { display: flex; align-items: center; gap: 14px; padding: 14px 16px; }
  .job + .job { border-top: 1px solid var(--line); }
  .fmt { width: 44px; height: 44px; border-radius: 10px; background: var(--bg-3); display: grid; place-items: center; font-weight: 600; font-size: 12px; flex: none; }
  .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar { height: 5px; border-radius: 3px; background: var(--bg-3); overflow: hidden; margin: 8px 0 5px; }
  .bar i { display: block; height: 100%; background: var(--blue); transition: width 0.2s linear; }
</style>
