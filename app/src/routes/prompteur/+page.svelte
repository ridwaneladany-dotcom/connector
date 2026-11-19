<script lang="ts">
  // Fenêtre du prompteur (PRD F4b.2) : toujours au premier plan, exclue des captures d'écran.
  // Le texte et les réglages viennent du Studio ; les commandes d'ici lui sont renvoyées.
  import { onMount } from "svelte";
  import Prompter from "$lib/media/Prompter.svelte";
  import { studio } from "$lib/sim/studio.svelte";
  import { isTauri } from "$lib/platform";

  onMount(() => {
    if (!isTauri) return;
    let off: (() => void) | undefined;
    (async () => {
      const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
      const me = getCurrentWebviewWindow();
      off = await me.listen<Record<string, unknown>>("prompter-sync", (e) => {
        const p = e.payload as typeof studio.prompter & { reset?: boolean };
        const keep = studio.prompter.position, wasRunning = studio.prompter.running;
        Object.assign(studio.prompter, p);
        // début d'une prise (le défilement démarre) : on repart du début ; sinon on garde la position
        studio.prompter.position = p.reset || (p.running && !wasRunning) ? 0 : keep;
      });
    })();
    return () => off?.();
  });
</script>

<div class="win"><Prompter standalone /></div>

<style>
  :global(html), :global(body) { background: transparent !important; }
  .win { height: 100vh; }
</style>
