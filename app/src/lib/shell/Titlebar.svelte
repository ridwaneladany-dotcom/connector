<script lang="ts">
  import { onMount } from "svelte";
  import Logo from "$lib/ui/Logo.svelte";
  import { windowControls, isTauri } from "$lib/platform";
  let { subtitle = "" }: { subtitle?: string } = $props();
  let maximized = $state(false);
  onMount(() => {
    const r = () => windowControls.isMaximized().then((m) => (maximized = m));
    r();
    window.addEventListener("resize", r);
    return () => window.removeEventListener("resize", r);
  });
</script>

<header class="titlebar" data-tauri-drag-region>
  <div class="id" data-tauri-drag-region>
    <Logo size={16} outline />
    <b data-tauri-drag-region>Connector</b>
    {#if subtitle}<span data-tauri-drag-region>— {subtitle}</span>{/if}
  </div>
  <div class="ctl" class:web={!isTauri}>
    <button aria-label="Réduire" onclick={() => windowControls.minimize()}>
      <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" /></svg>
    </button>
    <button aria-label={maximized ? "Restaurer" : "Agrandir"} onclick={() => windowControls.toggleMaximize()}>
      {#if maximized}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"><rect x="0.5" y="2.5" width="7" height="7" /><path d="M2.5 2.5V.5h7v7h-2" /></svg>
      {:else}
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"><rect x="0.5" y="0.5" width="9" height="9" /></svg>
      {/if}
    </button>
    <button class="close" aria-label="Fermer (Connector reste dans la barre des tâches)" title="Fermer — Connector reste dans la barre des tâches" onclick={() => windowControls.close()}>
      <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 0l10 10M10 0L0 10" stroke="currentColor" /></svg>
    </button>
  </div>
</header>

<style>
  .titlebar { height: 38px; display: flex; align-items: center; flex: none; background: var(--chrome); border-bottom: 1px solid var(--line); }
  .id { display: flex; align-items: center; gap: 9px; padding-left: 14px; flex: 1; height: 100%; font-size: 12.5px; color: var(--txt-2); }
  .id b { color: var(--txt); font-weight: 600; }
  .ctl { display: flex; height: 100%; }
  .ctl button { width: 46px; height: 100%; display: grid; place-items: center; border: 0; background: transparent; color: var(--txt-2); cursor: pointer; transition: background 0.1s; }
  .ctl button:hover { background: var(--bg-3); color: var(--txt); }
  .ctl .close:hover { background: #c42b1c; color: #fff; }
  .web { opacity: 0.6; }
</style>
