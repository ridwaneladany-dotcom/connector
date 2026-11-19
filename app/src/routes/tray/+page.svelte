<script lang="ts">
  // Panneau de la barre des tâches (PRD F2.6) : fenêtre flottante sans cadre.
  import Logo from "$lib/ui/Logo.svelte";
  import Toggle from "$lib/ui/Toggle.svelte";
  import Status from "$lib/ui/Status.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import { phone } from "$lib/sim/phone.svelte";
  import { webcam } from "$lib/sim/webcam.svelte";
  import { studio } from "$lib/sim/studio.svelte";
  import { openMain, quitApp } from "$lib/platform";
</script>

<div class="tray">
  <div class="head">
    <Logo size={28} outline />
    <div class="grow"><b>Connector</b>
      <div class="t-caption">{phone.connected ? `${phone.name} · ${phone.latency} ms` : phone.statusLabel}</div>
    </div>
    <button class="icon" title="Préférences" onclick={() => openMain("/preferences")}><Icon name="set" /></button>
  </div>

  <div class="group">
    <div class="r"><Icon name="cam" /><span class="grow">Webcam</span><Toggle checked={webcam.enabled} label="Webcam" onchange={(v) => webcam.setEnabled(v)} /></div>
    <div class="r"><Icon name="phone" /><span class="grow">{phone.status === "absent" ? "Aucun iPhone" : phone.name}</span>
      {#if phone.connected}<Status text={phone.real ? `${phone.latency} ms` : `${phone.battery} %`} />{:else}<Status kind="off" text={phone.statusLabel} />{/if}
    </div>
    {#if studio.rec === "recording" || studio.rec === "paused"}
      <div class="r"><Icon name="studio" /><span class="grow">Studio</span><Status kind="live" text="Enregistrement" /></div>
    {/if}
  </div>

  <div class="btns">
    <button class="btn primary" onclick={() => openMain("/studio")}><Icon name="studio" size={15} /> Ouvrir le Studio</button>
    <button class="btn" onclick={() => openMain("/webcam")}>Ouvrir Connector</button>
  </div>
  <button class="quit" onclick={() => quitApp()}>Quitter Connector</button>
</div>

<style>
  :global(html), :global(body) { background: transparent !important; }
  .tray { height: 100vh; padding: 14px; display: flex; flex-direction: column; gap: 12px; background: color-mix(in srgb, var(--bg) 80%, transparent); border: 1px solid var(--line-strong); border-radius: 12px; }
  .head { display: flex; align-items: center; gap: 10px; }
  .icon { border: 0; background: transparent; color: var(--txt-2); padding: 6px; border-radius: 8px; cursor: pointer; display: grid; }
  .icon:hover { background: var(--bg-3); color: var(--txt); }
  .group { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
  .r { display: flex; align-items: center; gap: 10px; padding: 10px 12px; min-height: 42px; }
  .r + .r { border-top: 1px solid var(--line); }
  .r > :global(svg) { color: var(--txt-2); }
  .btns { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--line-strong); background: var(--surface); cursor: pointer; font-weight: 500; }
  .btn:hover { background: var(--bg-2); }
  .btn.primary { background: var(--blue); color: #fff; border-color: transparent; }
  .btn.primary:hover { background: var(--blue-hover); }
  .quit { margin-top: auto; border: 0; background: transparent; color: var(--txt-2); font-size: 12px; cursor: pointer; padding: 4px; border-radius: 6px; }
  .quit:hover { color: var(--rec); }
</style>
