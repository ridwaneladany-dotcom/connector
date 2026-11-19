<script lang="ts">
  // Prompteur flottant (PRD F4b). Dans l'app finale : fenêtre séparée, toujours au premier plan,
  // exclue de la capture d'écran. Ici : panneau déplaçable au-dessus du Studio.
  import { onDestroy } from "svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import { studio } from "$lib/sim/studio.svelte";

  let { onedit, standalone = false }: { onedit?: () => void; standalone?: boolean } = $props();
  const p = studio.prompter;
  let pos = $state({ x: 0, y: 0 });
  let scroller: HTMLDivElement | undefined = $state();
  let raf = 0, last = 0;

  function loop(now: number) {
    if (p.running && scroller) {
      const dt = last ? (now - last) / 1000 : 0;
      p.position += dt * 38 * p.speed; // px/s
      scroller.scrollTop = p.position;
      if (p.position > scroller.scrollHeight - scroller.clientHeight + 40) p.running = false;
    }
    last = now;
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);
  onDestroy(() => cancelAnimationFrame(raf));
  $effect(() => { if (scroller && !p.running) scroller.scrollTop = p.position; });

  async function closeMe() {
    p.enabled = false;
    if (standalone) { const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow"); getCurrentWebviewWindow().hide(); }
  }
  function drag(e: PointerEvent) {
    if ((e.target as HTMLElement).closest("button")) return;
    const sx = e.clientX - pos.x, sy = e.clientY - pos.y;
    const move = (ev: PointerEvent) => (pos = { x: ev.clientX - sx, y: ev.clientY - sy });
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
</script>

<div class="prompter" class:standalone style={standalone ? "" : `translate:${pos.x}px ${pos.y}px`} role="dialog" aria-label="Prompteur">
  <div class="bar" onpointerdown={standalone ? undefined : drag} data-tauri-drag-region={standalone ? true : undefined} role="toolbar" tabindex="-1">
    <span class="t">Prompteur</span>
    <span class="hint">invisible dans la vidéo</span>
    <div class="ctl">
      <button title="Revenir au début" onclick={() => (p.position = 0)}><Icon name="refresh" size={13} /></button>
      <button title={p.running ? "Pause" : "Lire"} onclick={() => (p.running = !p.running)}><Icon name={p.running ? "pause" : "play"} size={13} /></button>
      <button title="Plus lent" onclick={() => (p.speed = Math.max(0.25, +(p.speed - 0.25).toFixed(2)))}>−</button>
      <span class="speed mono">×{p.speed.toFixed(2)}</span>
      <button title="Plus rapide" onclick={() => (p.speed = Math.min(3, +(p.speed + 0.25).toFixed(2)))}>+</button>
      {#if !standalone}<button title="Modifier le texte" onclick={() => onedit?.()}><Icon name="text" size={13} /></button>{/if}
      <button title="Fermer" onclick={closeMe}><Icon name="x" size={13} /></button>
    </div>
  </div>
  <div class="scroll" bind:this={scroller}>
    <div class="txt" style="font-size:{p.size}px" class:mirror={p.mirror}>{p.text}</div>
  </div>
  <div class="fade top"></div><div class="fade bottom"></div>
  <div class="line"></div>
</div>

<style>
  .standalone { position: static !important; width: 100% !important; height: 100vh !important; border-radius: 12px; }
  .prompter { position: fixed; top: 54px; left: calc(50% - 230px + 104px); width: 460px; height: 250px; z-index: 40; background: rgba(10, 10, 12, 0.92); backdrop-filter: blur(20px); border: 1px solid #2a2a30; border-radius: 14px; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5); color: #fcfcfd; overflow: hidden; display: flex; flex-direction: column; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 6px 8px 6px 12px; border-bottom: 1px solid #2a2a30; cursor: grab; flex: none; }
  .t { font-weight: 600; font-size: 12px; }
  .hint { font-size: 11px; color: #6e6e7a; }
  .ctl { margin-left: auto; display: flex; align-items: center; gap: 2px; }
  .ctl button { border: 0; background: transparent; color: #a8a8b3; min-width: 24px; height: 24px; border-radius: 6px; cursor: pointer; display: grid; place-items: center; font-size: 15px; }
  .ctl button:hover { background: #2a2a30; color: #fff; }
  .speed { font-size: 11px; color: #a8a8b3; width: 40px; text-align: center; }
  .scroll { flex: 1; overflow: hidden; padding: 90px 22px 160px; }
  .txt { white-space: pre-wrap; font-weight: 600; line-height: 1.35; letter-spacing: -0.01em; }
  .mirror { transform: scaleX(-1); }
  .fade { position: absolute; left: 0; right: 0; height: 60px; pointer-events: none; }
  .fade.top { top: 37px; background: linear-gradient(rgba(10, 10, 12, 0.95), transparent); }
  .fade.bottom { bottom: 0; background: linear-gradient(transparent, rgba(10, 10, 12, 0.95)); }
  .line { position: absolute; left: 0; right: 0; top: 118px; height: 2px; background: rgba(0, 82, 255, 0.7); pointer-events: none; }
</style>
