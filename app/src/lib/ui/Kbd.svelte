<script lang="ts">
  let { keys }: { keys: string[] } = $props();
</script>

<span class="keys">{#each keys as k, i}{#if i > 0}<span class="plus">+</span>{/if}<kbd>{k}</kbd>{/each}</span>

<style>
  .keys { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; }
  kbd { font-family: var(--font); font-size: 11.5px; font-weight: 500; border: 1px solid var(--line-strong); border-bottom-width: 2px; border-radius: 5px; padding: 0 6px; line-height: 18px; color: var(--txt-2); background: var(--surface); }
  .plus { color: var(--txt-3); font-size: 11px; }
</style>
