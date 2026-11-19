<script lang="ts">
  // Image caméra : flux réel de l'iPhone s'il est disponible, sinon simulation.
  // - Miroir (PRD F2.4b) : seul l'aperçu de la caméra avant est en miroir ; `output` = rendu final, jamais en miroir.
  // - Jamais d'étirement. Modes d'ajustement :
  //     "adapt"   : image entière + fond flou de la même image (portrait dans un cadre paysage, et inversement)
  //     "cover"   : remplit le cadre en recadrant
  //     "contain" : image entière avec bandes noires
  // - Zoom numérique complémentaire (`liveFeed.digital`) quand l'iPhone n'a pas de zoom natif.
  import { onMount } from "svelte";
  import { liveFeed } from "$lib/live/feed.svelte";
  import { phone } from "$lib/sim/phone.svelte";
  import { framing } from "$lib/sim/framing.svelte";
  import CameraFeed from "./CameraFeed.svelte";
  import LutLayer from "$lib/lut/LutLayer.svelte";
  import type { Lut } from "$lib/lut/lut.svelte";

  let { fit = "cover", output = false, zoom = 1, paused = false, centerStage = false, live: allowLive = true, pausedLabel = "", lut = null, lutIntensity = 1 }: {
    fit?: "adapt" | "cover" | "contain"; output?: boolean; zoom?: number; paused?: boolean; centerStage?: boolean; live?: boolean; pausedLabel?: string; lut?: Lut | null; lutIntensity?: number;
  } = $props();

  let canvas: HTMLCanvasElement | undefined = $state();
  let bg: HTMLCanvasElement | undefined = $state();
  onMount(() => { liveFeed.start(); });
  const useLive = $derived(allowLive && liveFeed.live);
  $effect(() => { if (canvas && useLive) return liveFeed.attach(canvas); });
  // fond flou : une image 10 fois plus petite suffit (le flou masque les détails) → bien moins de calcul
  $effect(() => { if (bg && useLive && fit === "adapt") return liveFeed.attach(bg, 0.1); });

  const front = $derived(useLive ? liveFeed.facing === "front" : phone.facing === "front");
  const mirror = $derived(!output && front);
  const z = $derived(zoom * (centerStage ? framing.zoom : 1) * (useLive ? liveFeed.digital : 1));
</script>

<div class="cam" style="--z:{z}; --m:{mirror ? -1 : 1}">
  {#if useLive}
    {#if fit === "adapt"}<canvas bind:this={bg} class="bg" aria-hidden="true"></canvas>{/if}
    <canvas bind:this={canvas} class="fg" style="object-fit:{fit === 'cover' ? 'cover' : 'contain'}; visibility:{lut ? 'hidden' : 'visible'}" class:paused></canvas>
    {#if lut}<LutLayer source={canvas ?? null} {lut} intensity={lutIntensity} fit={fit === "cover" ? "cover" : "contain"} />{/if}
  {:else}
    <!-- simulation : avec le cadrage centré, la personne reste au centre et c'est le décor qui défile -->
    <CameraFeed {paused} drift={centerStage ? 0 : framing.offset} pan={centerStage ? -framing.offset : 0} />
  {/if}
</div>
{#if paused && pausedLabel}<div class="pause">{pausedLabel}</div>{/if}

<style>
  .cam { position: absolute; inset: 0; overflow: hidden; background: #0b0b0d; }
  .cam > :global(*) { transform: scale(calc(var(--z) * var(--m)), var(--z)); transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1); }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
  .bg { object-fit: cover; filter: blur(28px) brightness(0.55) saturate(1.2); scale: 1.15; }
  .paused { filter: grayscale(1) brightness(0.4); }
  .pause { position: absolute; inset: 0; display: grid; place-items: center; color: #fff; font-weight: 600; font-size: 14px; }
</style>
