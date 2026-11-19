<script lang="ts">
  import { page } from "$app/state";
  import Icon from "$lib/ui/Icon.svelte";
  import { phone } from "$lib/sim/phone.svelte";
  import { webcam } from "$lib/sim/webcam.svelte";
  import { studio } from "$lib/sim/studio.svelte";
  import { renderQueue } from "$lib/sim/render.svelte";

  const main = [
    { href: "/webcam", label: "Webcam", icon: "cam" },
    { href: "/studio", label: "Studio", icon: "studio" },
    { href: "/enregistrements", label: "Enregistrements", icon: "lib" },
    { href: "/rendus", label: "Exports", icon: "render" },
  ];
  const settings = [
    { href: "/audio", label: "Audio", icon: "mic" },
    { href: "/preferences", label: "Préférences", icon: "set" },
  ];
  const active = (href: string) => page.url.pathname === href || page.url.pathname.startsWith(href + "/") || (href === "/enregistrements" && page.url.pathname.startsWith("/editeur"));
</script>

<nav class="side" aria-label="Navigation principale">
  {#each main as item}
    <a href={item.href} class:on={active(item.href)} aria-current={active(item.href) ? "page" : undefined}>
      <Icon name={item.icon} />
      <span class="grow">{item.label}</span>
      {#if item.href === "/webcam" && webcam.enabled && phone.connected}<span class="dot blue" title="Webcam active"></span>{/if}
      {#if item.href === "/studio" && (studio.rec === "recording" || studio.rec === "paused")}<span class="dot rec" title="Enregistrement en cours"></span>{/if}
      {#if item.href === "/rendus" && renderQueue.active}<span class="badge">{renderQueue.active}</span>{/if}
    </a>
  {/each}
  <div class="sec t-label">Réglages</div>
  {#each settings as item}
    <a href={item.href} class:on={active(item.href)} aria-current={active(item.href) ? "page" : undefined}>
      <Icon name={item.icon} /><span class="grow">{item.label}</span>
    </a>
  {/each}

  <a class="device" href="/connexion" class:on={active("/connexion")}>
    <div class="row" style="gap:8px">
      <Icon name="phone" size={15} />
      <b class="grow">{phone.status === "absent" ? "Aucun iPhone" : phone.name}</b>
      <span class="st {phone.status}"></span>
    </div>
    <div class="meta">
      {#if phone.connected}
        <span title="Bande Wi-Fi du PC"><Icon name="wifi" size={12} /> Wi-Fi {phone.band}</span>
        {#if !phone.real}<span title="Batterie (simulation)"><Icon name={phone.charging ? "bolt" : "battery"} size={12} /> {phone.battery} %</span>{:else}<span class="mono" title="Images par seconde">{phone.fps} i/s</span>{/if}
        <span class="mono" title="Latence">{phone.latency} ms</span>
      {:else}
        <span>{phone.status === "absent" ? "Connecter un iPhone" : phone.statusLabel}</span>
      {/if}
    </div>
  </a>
</nav>

<style>
  .side { width: 208px; flex: none; background: var(--chrome); border-right: 1px solid var(--line); padding: 10px 10px 12px; display: flex; flex-direction: column; gap: 2px; overflow-y: auto; }
  a { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: var(--r); color: var(--txt); font-size: 13px; transition: background 0.12s; }
  a :global(svg) { color: var(--txt-2); }
  a:hover:not(.on) { background: color-mix(in srgb, var(--txt) 7%, transparent); }
  a.on { background: var(--blue); color: #fff; }
  a.on :global(svg) { color: #fff; }
  .sec { padding: 16px 10px 4px; }
  .dot { width: 7px; height: 7px; border-radius: 50%; }
  .dot.blue { background: var(--ok); }
  .on .dot.blue { background: #fff; }
  .dot.rec { background: var(--rec); animation: blink 1.2s infinite; }
  @keyframes blink { 50% { opacity: 0.25; } }
  .badge { font-size: 11px; font-weight: 600; min-width: 18px; height: 18px; border-radius: 9px; background: var(--blue); color: #fff; display: grid; place-items: center; padding: 0 5px; }
  .on .badge { background: #fff; color: var(--blue); }
  .device { margin-top: auto; display: block; padding: 10px 12px; border-radius: 10px; background: var(--surface); border: 1px solid var(--line); font-size: 12px; }
  .device.on { background: var(--surface); color: var(--txt); border-color: var(--blue); box-shadow: 0 0 0 3px var(--blue-tint); }
  .device.on :global(svg) { color: var(--txt-2); }
  .device:hover { background: var(--surface); border-color: var(--line-strong); }
  .meta { display: flex; gap: 10px; color: var(--txt-2); margin-top: 4px; flex-wrap: wrap; }
  .meta span { display: inline-flex; align-items: center; gap: 4px; }
  .st { width: 8px; height: 8px; border-radius: 50%; background: var(--txt-3); }
  .st.connected { background: var(--ok); }
  .st.waiting { background: var(--warn); animation: blink 1.2s infinite; }
  .st.lost { background: var(--rec); }
</style>
