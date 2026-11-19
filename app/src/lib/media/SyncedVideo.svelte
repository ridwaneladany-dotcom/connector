<script lang="ts">
  // Vidéo d'une piste, synchronisée sur une horloge commune (éditeur), ou flux en direct (capture d'écran).
  // Optimisations : une seule recherche à la fois (la plus récente gagne) → la tête de lecture glisse sans
  // latence accumulée ; la vidéo libère son décodeur et sa mémoire quand le composant disparaît.
  import { onDestroy } from "svelte";
  import LutLayer from "$lib/lut/LutLayer.svelte";
  import type { Lut } from "$lib/lut/lut.svelte";
  let { src = null, stream = null, time = 0, offset = 0, playing = false, fit = "cover", muted = true, lut = null, lutIntensity = 1 }: {
    src?: string | null; stream?: MediaStream | null; time?: number; offset?: number; playing?: boolean; fit?: "cover" | "contain"; muted?: boolean; lut?: Lut | null; lutIntensity?: number;
  } = $props();
  let el: HTMLVideoElement | undefined = $state();
  let pending: number | null = null;

  function seek(t: number) {
    if (!el) return;
    if (el.seeking) { pending = t; return; } // une recherche est en cours : on retient juste la dernière demande
    el.currentTime = t;
  }
  function onSeeked() {
    if (pending !== null && el) { const t = pending; pending = null; if (Math.abs(el.currentTime - t) > 0.04) el.currentTime = t; }
  }

  $effect(() => { if (el && stream) { el.srcObject = stream; el.play().catch(() => {}); } });
  // synchronisation : position de la piste = temps global − décalage de départ de la piste
  $effect(() => {
    if (!el || stream || !src) return;
    const local = time - offset;
    if (local < 0 || (el.duration && local > el.duration)) { el.pause(); return; }
    const drift = Math.abs(el.currentTime - local);
    if (playing) {
      if (drift > 0.3) seek(local); // en lecture, on ne recale que si ça dérive vraiment
      if (el.paused) el.play().catch(() => {});
    } else {
      if (!el.paused) el.pause();
      if (drift > 0.02) seek(local);
    }
  });

  onDestroy(() => {
    if (!el) return;
    el.pause();
    if (stream) el.srcObject = null;
    else { el.removeAttribute("src"); el.load(); } // libère le décodeur et la mémoire tout de suite
  });
</script>

{#if stream}
  <video bind:this={el} autoplay playsinline muted style="object-fit:{fit}"></video>
{:else if src}
  <video bind:this={el} {src} playsinline {muted} preload="auto" crossorigin="anonymous" onseeked={onSeeked} style="object-fit:{fit}; visibility:{lut ? 'hidden' : 'visible'}"></video>
  {#if lut}<LutLayer source={el ?? null} {lut} intensity={lutIntensity} {fit} />{/if}
{/if}

<style>
  video { position: absolute; inset: 0; width: 100%; height: 100%; display: block; background: #000; }
</style>
