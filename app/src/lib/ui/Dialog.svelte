<script lang="ts">
  import type { Snippet } from "svelte";
  import { fade, scale } from "svelte/transition";
  let { open = $bindable(false), title, width = 420, children, actions }: { open?: boolean; title: string; width?: number; children: Snippet; actions?: Snippet } = $props();
  function key(e: KeyboardEvent) { if (open && e.key === "Escape") open = false; }
</script>

<svelte:window onkeydown={key} />

{#if open}
  <div class="scrim" transition:fade={{ duration: 120 }} onclick={() => (open = false)} role="presentation"></div>
  <div class="dialog" role="dialog" aria-modal="true" aria-label={title} style="width:min({width}px, calc(100vw - 48px))" transition:scale={{ duration: 160, start: 0.96 }}>
    <h3 class="t-title">{title}</h3>
    <div class="body">{@render children()}</div>
    {#if actions}<div class="actions">{@render actions()}</div>{/if}
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.32); z-index: 50; }
  .dialog { position: fixed; left: 50%; top: 50%; translate: -50% -50%; z-index: 51; background: var(--surface); border: 1px solid var(--line-strong); border-radius: 14px; box-shadow: var(--shadow-lg); padding: 22px 22px 18px; }
  h3 { font-size: 17px; }
  .body { margin: 10px 0 0; color: var(--txt-2); }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
</style>
