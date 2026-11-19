<script lang="ts" module>
  // Écran simulé : un éditeur de code (lignes colorées déterministes).
  const palette = ["#569cd6", "#c586c0", "#9cdcfe", "#ce9178", "#dcdcaa", "#4ec9b0", "#6a9955", "#d4d4d4"];
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lines = Array.from({ length: 34 }, (_, i) => {
    const indent = [0, 1, 1, 2, 2, 3, 1, 0][i % 8] * 28;
    let x = 140 + indent;
    const toks = [] as { x: number; w: number; c: string }[];
    const n = i % 6 === 5 ? 0 : 2 + Math.floor(rnd() * 4);
    for (let t = 0; t < n; t++) { const w = 30 + Math.floor(rnd() * 110); toks.push({ x, w, c: palette[Math.floor(rnd() * palette.length)] }); x += w + 12; }
    return { y: 120 + i * 22, toks };
  });
</script>

<script lang="ts">
  let { cursor = null }: { cursor?: { x: number; y: number } | null } = $props();
</script>

<svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect width="1600" height="900" fill="#1e1e1e" />
  <rect width="1600" height="36" fill="#2d2d2d" />
  <circle cx="22" cy="18" r="6" fill="#ff5f57" /><circle cx="42" cy="18" r="6" fill="#febc2e" /><circle cx="62" cy="18" r="6" fill="#28c840" />
  <rect x="640" y="10" width="320" height="16" rx="4" fill="#3c3c3c" />
  <rect y="36" width="56" height="864" fill="#333333" />
  {#each [70, 120, 170, 220] as y}<rect x="16" {y} width="24" height="24" rx="5" fill="#5a5a5a" />{/each}
  <rect x="56" y="36" width="0" height="864" fill="#252526" />
  <rect x="56" y="36" width="1544" height="34" fill="#252526" />
  <rect x="56" y="36" width="190" height="34" fill="#1e1e1e" /><rect x="74" y="49" width="120" height="9" rx="4" fill="#cccccc" opacity="0.8" />
  <rect x="250" y="49" width="110" height="9" rx="4" fill="#8a8a8a" opacity="0.6" />
  {#each lines as l, i}
    <text x="100" y={l.y + 4} fill="#6e7681" font-size="13" font-family="Consolas, monospace" text-anchor="end">{i + 1}</text>
    {#each l.toks as t}<rect x={t.x} y={l.y - 6} width={t.w} height="10" rx="3" fill={t.c} opacity="0.9" />{/each}
  {/each}
  <rect x="140" y="400" width="980" height="22" fill="#264f78" opacity="0.35" />
  <rect x="1180" y="90" width="380" height="250" rx="10" fill="#252526" stroke="#3c3c3c" />
  <rect x="1200" y="112" width="200" height="12" rx="4" fill="#4ec9b0" opacity="0.8" />
  {#each [0, 1, 2, 3, 4, 5] as k}<rect x="1200" y={140 + k * 30} width={300 - k * 30} height="10" rx="4" fill="#9cdcfe" opacity="0.5" />{/each}
  <rect y="870" width="1600" height="30" fill="#0052ff" />
  <rect x="16" y="880" width="120" height="10" rx="4" fill="#fff" opacity="0.85" />
  {#if cursor}
    <path transform="translate({cursor.x * 1600} {cursor.y * 900}) scale(1.6)" d="M0 0l0 22l6-6l4 9l4-2l-4-9l8 0z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round" />
  {/if}
</svg>

<style>
  svg { width: 100%; height: 100%; display: block; }
</style>
