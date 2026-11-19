<script lang="ts">
  import type { Snippet } from "svelte";
  let { title, footer, children }: { title?: string; footer?: string; children: Snippet } = $props();
</script>

<section>
  {#if title}<div class="t-label head">{title}</div>{/if}
  <div class="group">{@render children()}</div>
  {#if footer}<p class="t-caption foot">{footer}</p>{/if}
</section>

<style>
  section { display: flex; flex-direction: column; min-width: 0; }
  .head { padding: 0 4px 6px; }
  .group { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-lg); overflow: hidden; }
  .foot { margin: 6px 4px 0; }
</style>
