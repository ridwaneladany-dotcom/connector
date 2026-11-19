<script lang="ts">
  import { fly } from "svelte/transition";
  import { flip } from "svelte/animate";
  import { toasts } from "$lib/sim/toast.svelte";
  import Icon from "./Icon.svelte";
  const icons = { info: "info", success: "check", warning: "alert", error: "alert" } as const;
</script>

<div class="stack" aria-live="polite">
  {#each toasts.items as t (t.id)}
    <div class="toast {t.kind}" animate:flip={{ duration: 180 }} in:fly={{ y: 12, duration: 200 }} out:fly={{ x: 40, duration: 160 }}>
      <span class="ic"><Icon name={icons[t.kind]} size={15} stroke={2} /></span>
      <div class="grow"><div class="t-head">{t.title}</div>{#if t.text}<div class="t-caption">{t.text}</div>{/if}</div>
      {#if t.action}<button class="act" onclick={() => { t.action!.run(); toasts.dismiss(t.id); }}>{t.action.label}</button>{/if}
      <button class="close" aria-label="Fermer" onclick={() => toasts.dismiss(t.id)}><Icon name="x" size={13} /></button>
    </div>
  {/each}
</div>

<style>
  .stack { position: fixed; right: 18px; bottom: 18px; display: flex; flex-direction: column; gap: 8px; z-index: 60; width: 340px; pointer-events: none; }
  .toast { pointer-events: auto; display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 12px; border-radius: var(--r-lg); background: var(--surface); border: 1px solid var(--line-strong); box-shadow: var(--shadow-lg); }
  .ic { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; flex: none; background: var(--blue-tint); color: var(--blue-text); }
  .warning .ic { background: rgba(255, 159, 10, 0.15); color: var(--warn); }
  .error .ic { background: rgba(255, 59, 48, 0.14); color: var(--rec); }
  .act { border: 0; background: transparent; color: var(--blue-text); font-weight: 600; cursor: pointer; padding: 4px 6px; border-radius: 6px; }
  .act:hover { background: var(--blue-tint); }
  .close { border: 0; background: transparent; color: var(--txt-3); cursor: pointer; padding: 4px; border-radius: 6px; display: grid; }
  .close:hover { background: var(--bg-3); color: var(--txt); }
</style>
