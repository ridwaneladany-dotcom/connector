<script lang="ts">
  import type { Snippet } from "svelte";
  import Icon from "./Icon.svelte";
  let {
    variant = "secondary", size = "md", icon, disabled = false, type = "button", title, href, onclick, children, full = false,
  }: {
    variant?: "primary" | "secondary" | "plain" | "danger" | "ghost"; size?: "sm" | "md" | "lg"; icon?: string; disabled?: boolean;
    type?: "button" | "submit"; title?: string; href?: string; onclick?: (e: MouseEvent) => void; children?: Snippet; full?: boolean;
  } = $props();
</script>

{#if href}
  <a class="btn {variant} {size}" class:full class:icononly={!children} {href} {title} aria-disabled={disabled}>
    {#if icon}<Icon name={icon} size={size === "lg" ? 17 : 15} />{/if}{@render children?.()}
  </a>
{:else}
  <button class="btn {variant} {size}" class:full class:icononly={!children} {type} {disabled} {title} aria-label={!children ? title : undefined} {onclick}>
    {#if icon}<Icon name={icon} size={size === "lg" ? 17 : 15} />{/if}{@render children?.()}
  </button>
{/if}

<style>
  .btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    font-size: 13px; font-weight: 500; line-height: 20px; white-space: nowrap;
    padding: 6px 14px; border-radius: var(--r); border: 1px solid transparent; cursor: pointer;
    transition: background 0.12s var(--ease), border-color 0.12s, transform 0.06s, opacity 0.12s;
    text-decoration: none;
  }
  .btn:active:not(:disabled) { transform: scale(0.98); }
  .btn:disabled, .btn[aria-disabled="true"] { opacity: 0.45; cursor: not-allowed; pointer-events: none; }
  .full { width: 100%; }
  .sm { font-size: 12px; padding: 3px 10px; border-radius: 7px; }
  .lg { font-size: 14px; padding: 9px 18px; border-radius: 10px; }
  .icononly { padding: 6px; }
  .icononly.sm { padding: 4px; }
  .primary { background: var(--blue); color: #fff; }
  .primary:hover { background: var(--blue-hover); }
  .primary:active { background: var(--blue-press); }
  .secondary { background: var(--surface); color: var(--txt); border-color: var(--line-strong); box-shadow: 0 1px 1px rgba(0, 0, 0, 0.04); }
  .secondary:hover { background: var(--bg-2); }
  .plain { background: transparent; color: var(--blue-text); padding-left: 8px; padding-right: 8px; }
  .plain:hover { background: var(--blue-tint); }
  .ghost { background: transparent; color: var(--txt-2); }
  .ghost:hover { background: var(--bg-3); color: var(--txt); }
  .danger { background: transparent; color: var(--rec); border-color: var(--line-strong); }
  .danger:hover { background: rgba(255, 59, 48, 0.1); }
</style>
