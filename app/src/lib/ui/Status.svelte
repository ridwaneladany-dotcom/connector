<script lang="ts">
  let { kind = "ok", text }: { kind?: "ok" | "live" | "off" | "warn"; text: string } = $props();
</script>

<span class="status {kind}">{text}</span>

<style>
  .status { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 500; color: var(--txt-2); white-space: nowrap; }
  .status::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--ok); flex: none; }
  .live::before { background: var(--rec); animation: blink 1.2s infinite; }
  .off::before { background: var(--txt-3); }
  .warn::before { background: var(--warn); }
  @keyframes blink { 50% { opacity: 0.25; } }
</style>
