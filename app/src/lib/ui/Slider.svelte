<script lang="ts">
  let { value = $bindable(0), min = 0, max = 100, step = 1, label, oninput }: { value?: number; min?: number; max?: number; step?: number; label?: string; oninput?: (v: number) => void } = $props();
  const pct = $derived(((value - min) / (max - min)) * 100);
</script>

<input type="range" {min} {max} {step} aria-label={label} bind:value style="--v:{pct}%" oninput={() => oninput?.(value)} />

<style>
  input { appearance: none; -webkit-appearance: none; width: 100%; height: 4px; border-radius: 4px; background: linear-gradient(90deg, var(--blue) var(--v), var(--line-strong) var(--v)); outline: none; margin: 8px 0; cursor: pointer; }
  input::-webkit-slider-thumb { -webkit-appearance: none; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3), 0 0 0 0.5px rgba(0, 0, 0, 0.1); transition: transform 0.1s; }
  input:active::-webkit-slider-thumb { transform: scale(1.08); }
  input:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px var(--blue-tint), 0 1px 4px rgba(0, 0, 0, 0.3); }
</style>
