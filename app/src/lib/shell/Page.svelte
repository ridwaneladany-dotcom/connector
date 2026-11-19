<script lang="ts">
  // En-tête d'écran standard : titre, statut, actions à droite.
  import type { Snippet } from "svelte";
  let { title, status, actions, children, wide = false, fill = false }: { title: string; status?: Snippet; actions?: Snippet; children: Snippet; wide?: boolean; fill?: boolean } = $props();
</script>

<div class="page" class:wide class:fill>
  <div class="hdr">
    <h1 class="t-large">{title}</h1>
    {#if status}{@render status()}{/if}
    {#if actions}<div class="act">{@render actions()}</div>{/if}
  </div>
  {@render children()}
</div>

<style>
  .page { padding: 22px 28px 32px; display: flex; flex-direction: column; gap: 18px; width: 100%; max-width: 1100px; margin: 0 auto; }
  .wide { max-width: 1400px; }
  .fill { flex: 1; min-height: 0; padding-bottom: 16px; }
  .hdr { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; min-height: 34px; }
  .act { margin-left: auto; display: flex; align-items: center; gap: 8px; }
</style>
