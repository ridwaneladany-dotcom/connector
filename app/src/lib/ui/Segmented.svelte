<script lang="ts" generics="T extends string | number">
  let { options, value = $bindable(), onchange, size = "md", label }: {
    options: { value: T; label: string; title?: string }[]; value: T; onchange?: (v: T) => void; size?: "sm" | "md"; label?: string;
  } = $props();
  function pick(v: T) { value = v; onchange?.(v); }
  function key(e: KeyboardEvent) {
    const i = options.findIndex((o) => o.value === value);
    if (e.key === "ArrowRight") { e.preventDefault(); pick(options[(i + 1) % options.length].value); }
    if (e.key === "ArrowLeft") { e.preventDefault(); pick(options[(i - 1 + options.length) % options.length].value); }
  }
</script>

<div class="seg {size}" role="radiogroup" aria-label={label} tabindex="0" onkeydown={key}>
  {#each options as o (o.value)}
    <button type="button" role="radio" aria-checked={o.value === value} class:on={o.value === value} title={o.title} tabindex="-1" onclick={() => pick(o.value)}>{o.label}</button>
  {/each}
</div>

<style>
  .seg { display: inline-flex; background: var(--bg-3); border-radius: var(--r); padding: 2px; gap: 2px; flex: none; }
  button { font-size: 12.5px; font-weight: 500; border: 0; background: transparent; color: var(--txt-2); padding: 3px 12px; border-radius: 6px; cursor: pointer; transition: background 0.15s var(--ease), color 0.15s; white-space: nowrap; }
  button:hover:not(.on) { color: var(--txt); }
  button.on { background: var(--seg-on); color: var(--txt); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.12), 0 0 0 0.5px rgba(0, 0, 0, 0.06); }
  .sm button { font-size: 12px; padding: 2px 9px; }
</style>
