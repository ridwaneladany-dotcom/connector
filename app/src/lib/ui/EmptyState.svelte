<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  let { icon, title, text, children }: { icon: string; title: string; text?: string; children?: Snippet } = $props();
</script>

<div class="empty">
  <div class="ic"><Icon name={icon} size={26} stroke={1.5} /></div>
  <h3 class="t-title">{title}</h3>
  {#if text}<p class="muted">{text}</p>{/if}
  {#if children}<div class="row">{@render children()}</div>{/if}
</div>

<style>
  .empty { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 8px; padding: 48px 24px; flex: 1; }
  .ic { width: 56px; height: 56px; border-radius: 16px; background: var(--bg-3); color: var(--txt-2); display: grid; place-items: center; margin-bottom: 6px; }
  h3 { font-size: 18px; }
  p { margin: 0 0 8px; max-width: 380px; }
</style>
