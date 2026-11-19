<script lang="ts" generics="T extends string | number">
  let { options, value = $bindable(), label, onchange }: { options: { value: T; label: string }[]; value: T; label?: string; onchange?: (v: T) => void } = $props();
</script>

<select aria-label={label} bind:value onchange={() => onchange?.(value)}>
  {#each options as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
</select>

<style>
  select {
    font-size: 13px; background-color: var(--surface); color: var(--txt); border: 1px solid var(--line-strong); border-radius: var(--r);
    padding: 4px 28px 4px 10px; appearance: none; cursor: pointer; max-width: 100%;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%238E8E99' stroke-width='1.5' stroke-linecap='round'/%3E%3C/svg%3E");
    background-repeat: no-repeat; background-position: right 10px center;
  }
  select:hover { border-color: var(--txt-3); }
  option { background: var(--surface); color: var(--txt); }
</style>
