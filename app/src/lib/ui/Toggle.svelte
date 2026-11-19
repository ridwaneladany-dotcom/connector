<script lang="ts">
  let { checked = $bindable(false), label, onchange, disabled = false }: { checked?: boolean; label?: string; onchange?: (v: boolean) => void; disabled?: boolean } = $props();
</script>

<button type="button" role="switch" aria-checked={checked} aria-label={label} class:on={checked} {disabled}
  onclick={() => { checked = !checked; onchange?.(checked); }}></button>

<style>
  button { width: 38px; height: 22px; border-radius: 999px; background: var(--line-strong); position: relative; cursor: pointer; transition: background 0.18s var(--ease); flex: none; border: 0; padding: 0; }
  button::after { content: ""; position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25); transition: transform 0.18s var(--ease); }
  .on { background: var(--blue); }
  .on::after { transform: translateX(16px); }
  button:disabled { opacity: 0.4; cursor: not-allowed; }
</style>
