<script lang="ts">
  import type { Snippet } from "svelte";
  let { tone = "neutral", children }: { tone?: "neutral" | "blue" | "rec" | "warn" | "ok"; children: Snippet } = $props();
</script>

<span class="pill {tone}">{@render children()}</span>

<style>
  .pill { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 500; padding: 1px 9px; border-radius: 999px; background: var(--bg-3); color: var(--txt-2); white-space: nowrap; line-height: 20px; }
  .blue { background: var(--blue-tint); color: var(--blue-text); }
  .rec { background: rgba(255, 59, 48, 0.14); color: var(--rec); }
  .warn { background: rgba(255, 159, 10, 0.15); color: #c77700; }
  :global([data-theme="dark"]) .warn, :global(:root:not([data-theme="light"])) .warn { color: var(--warn); }
  .ok { background: var(--blue-tint); color: var(--blue-text); }
</style>
