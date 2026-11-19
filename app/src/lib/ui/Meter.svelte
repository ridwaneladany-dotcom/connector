<script lang="ts">
  // Vumètre segmenté : noir/blanc = OK, bleu = zone idéale, rouge = saturation (brand.md §6)
  let { level = 0, bars = 24, height = 8, big = false }: { level?: number; bars?: number; height?: number; big?: boolean } = $props();
  const on = $derived(Math.round(level * bars));
</script>

<div class="meter" class:big style="height:{big ? 28 : height}px" role="meter" aria-valuenow={Math.round(level * 100)} aria-valuemin="0" aria-valuemax="100" aria-label="Niveau d'entrée">
  {#each Array(bars) as _, i}
    <i class:on={i < on} class:hot={i >= bars * 0.58 && i < bars * 0.9} class:clip={i >= bars * 0.9}></i>
  {/each}
</div>

<style>
  .meter { display: flex; gap: 2px; align-items: stretch; min-width: 60px; }
  .big { gap: 3px; }
  i { flex: 1; border-radius: 2px; background: var(--line-strong); transition: background 0.06s; }
  .big i { border-radius: 3px; }
  i.on { background: var(--txt); }
  i.on.hot { background: var(--blue); }
  i.on.clip { background: var(--rec); }
</style>
