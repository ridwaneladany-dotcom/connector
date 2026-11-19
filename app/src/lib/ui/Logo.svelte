<script lang="ts">
  let { size = 24, outline = false }: { size?: number; outline?: boolean } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 100 100" class:outline aria-label="Connector">
  <rect width="100" height="100" rx="23" fill="#000" />
  <rect x="19" y="27" width="56" height="40" rx="7" fill="none" stroke="#fff" stroke-width="5.5" />
  <circle cx="70" cy="66" r="16" fill="#000" />
  <circle cx="70" cy="66" r="12" fill="#0052FF" />
  <circle cx="70" cy="66" r="3.6" fill="#fff" />
</svg>

<style>
  svg { flex: none; display: block; border-radius: 23%; }
  .outline { box-shadow: 0 0 0 1px var(--line-strong); }
</style>
