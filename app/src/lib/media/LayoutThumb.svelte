<script lang="ts">
  import { computeFrame, FORMATS, defaultSettings, type Format, type LayoutId, type LayoutSettings } from "$lib/layouts";
  let { layout, format = "16:9", settings = defaultSettings, selected = false, onclick, label }: {
    layout: LayoutId; format?: Format; settings?: LayoutSettings; selected?: boolean; onclick?: () => void; label?: string;
  } = $props();
  const f = $derived(computeFrame(layout, format, settings));
  const ratio = $derived(FORMATS.find((x) => x.id === format)!.ratio);
  const s = (r: { x: number; y: number; w: number; h: number }) => `left:${r.x * 100}%;top:${r.y * 100}%;width:${r.w * 100}%;height:${r.h * 100}%`;
</script>

<button type="button" class="lt" class:on={selected} {onclick} aria-pressed={selected} aria-label={label} title={label}>
  <span class="frame" style="aspect-ratio:{ratio}">
    {#if f.screen.visible}<i class="s" style={s(f.screen)}></i>{/if}
    {#if f.cam.visible}<i class="c" class:round={f.camRound} style={s(f.cam)}></i>{/if}
  </span>
</button>

<style>
  .lt { display: grid; place-items: center; padding: 6px; border-radius: 9px; border: 1.5px solid var(--line-strong); background: var(--surface-2); cursor: pointer; aspect-ratio: 16 / 11; transition: border-color 0.15s, box-shadow 0.15s; }
  .lt:hover { border-color: var(--txt-3); }
  .on, .on:hover { border-color: var(--blue); box-shadow: 0 0 0 3px var(--blue-tint); }
  .frame { position: relative; height: 100%; max-width: 100%; display: block; background: var(--bg-3); border-radius: 3px; overflow: hidden; }
  i { position: absolute; border-radius: 2px; background: var(--txt-3); }
  i.c { background: var(--blue); }
  i.round { border-radius: 50%; }
</style>
