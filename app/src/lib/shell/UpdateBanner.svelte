<script lang="ts">
  // Bandeau « Nouvelle version disponible » en haut de la fenêtre principale.
  import { updates } from "$lib/update.svelte";
  import { toasts } from "$lib/sim/toast.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  async function go() {
    try { await updates.install(); } catch (e) { toasts.show("warning", "Mise à jour non lancée", String(e)); }
  }
</script>

{#if updates.showBanner}
  <div class="banner" role="status">
    <span class="dot"><Icon name="render" size={14} /></span>
    <div class="txt">
      <b>Connector {updates.available} est disponible</b>
      <span>{updates.notes || `Tu as la version ${updates.current}.`}</span>
    </div>
    <Button size="sm" variant="ghost" onclick={() => updates.later()}>Plus tard</Button>
    <Button size="sm" variant="primary" disabled={updates.installing} onclick={go}>{updates.installing ? "Installation…" : "Mettre à jour"}</Button>
  </div>
{/if}

<style>
  .banner { display: flex; align-items: center; gap: 12px; padding: 9px 14px 9px 12px; background: var(--blue-tint); border-bottom: 1px solid color-mix(in srgb, var(--blue) 30%, transparent); }
  .dot { width: 26px; height: 26px; border-radius: 50%; display: grid; place-items: center; background: var(--blue); color: #fff; flex: none; }
  .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
  .txt b { font-size: 13px; }
  .txt span { font-size: 12px; color: var(--txt-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
