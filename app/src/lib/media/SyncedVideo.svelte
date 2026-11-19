<script lang="ts">
  import LutLayer from "$lib/lut/LutLayer.svelte";
  import type { Lut } from "$lib/lut/lut.svelte";
  // Vidéo d'une piste, synchronisée sur une horloge commune (éditeur), ou flux en direct (capture d'écran).
  let { src = null, stream = null, time = 0, offset = 0, playing = false, fit = "cover", muted = true, lut = null, lutIntensity = 1 }: {
    src?: string | null; stream?: MediaStream | null; time?: number; offset?: number; playing?: boolean; fit?: "cover" | "contain"; muted?: boolean; lut?: Lut | null; lutIntensity?: number;
  } = $props();
  let el: HTMLVideoElement | undefined = $state();

  $effect(() => { if (el && stream) { el.srcObject = stream; el.play().catch(() => {}); } });
  // synchronisation : position de la piste = temps global − décalage de départ de la piste
  $effect(() => {
    if (!el || stream || !src) return;
    const local = time - offset;
    if (local < 0 || (el.duration && local > el.duration)) { el.pause(); return; }
    if (Math.abs(el.currentTime - local) > 0.25) el.currentTime = local;
    if (playing && el.paused) el.play().catch(() => {});
    if (!playing && !el.paused) el.pause();
  });
</script>

{#if stream}
  <video bind:this={el} autoplay playsinline muted style="object-fit:{fit}"></video>
{:else if src}
  <video bind:this={el} {src} playsinline {muted} preload="auto" crossorigin="anonymous" style="object-fit:{fit}; visibility:{lut ? 'hidden' : 'visible'}"></video>
  {#if lut}<LutLayer source={el ?? null} {lut} intensity={lutIntensity} {fit} />{/if}
{/if}

<style>
  video { position: absolute; inset: 0; width: 100%; height: 100%; display: block; background: #000; }
</style>
