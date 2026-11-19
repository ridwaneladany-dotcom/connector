<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  let { label, hint, icon, onclick, children, selected = false, disabled = false }: {
    label?: string; hint?: string; icon?: string; onclick?: () => void; children?: Snippet; selected?: boolean; disabled?: boolean;
  } = $props();
</script>

{#if onclick}
  <button type="button" class="row clickable" class:selected class:disabled {disabled} {onclick}>
    {#if icon}<span class="ic"><Icon name={icon} /></span>{/if}
    <span class="txt"><span class="lbl">{label}</span>{#if hint}<span class="hint">{hint}</span>{/if}</span>
    {@render children?.()}
  </button>
{:else}
  <div class="row" class:disabled>
    {#if icon}<span class="ic"><Icon name={icon} /></span>{/if}
    <span class="txt"><span class="lbl">{label}</span>{#if hint}<span class="hint">{hint}</span>{/if}</span>
    {@render children?.()}
  </div>
{/if}

<style>
  .row { display: flex; align-items: center; gap: 12px; padding: 10px 14px; min-height: 44px; width: 100%; text-align: left; background: transparent; border: 0; color: var(--txt); font-size: 13px; }
  .row + :global(.row) { border-top: 1px solid var(--line); }
  .clickable { cursor: pointer; transition: background 0.12s; }
  .clickable:hover { background: var(--bg-2); }
  .selected { background: var(--blue-tint) !important; }
  .disabled { opacity: 0.5; }
  .ic { color: var(--txt-2); display: grid; place-items: center; width: 28px; height: 28px; border-radius: 7px; background: var(--bg-3); flex: none; }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .lbl { font-weight: 450; }
  .hint { font-size: 11.5px; color: var(--txt-2); line-height: 1.4; margin-top: 1px; }
</style>
