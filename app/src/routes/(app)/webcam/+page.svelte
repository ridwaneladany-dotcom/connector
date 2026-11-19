<script lang="ts">
  import Page from "$lib/shell/Page.svelte";
  import LiveCamera from "$lib/media/LiveCamera.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Toggle from "$lib/ui/Toggle.svelte";
  import Slider from "$lib/ui/Slider.svelte";
  import Group from "$lib/ui/Group.svelte";
  import Row from "$lib/ui/Row.svelte";
  import Status from "$lib/ui/Status.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import { phone } from "$lib/sim/phone.svelte";
  import { webcam } from "$lib/sim/webcam.svelte";
  import { prefs } from "$lib/sim/prefs.svelte";
  import { toasts } from "$lib/sim/toast.svelte";
  import { framing } from "$lib/sim/framing.svelte";
  import { liveFeed } from "$lib/live/feed.svelte";
  import LutPicker from "$lib/lut/LutPicker.svelte";
  import { luts } from "$lib/lut/lut.svelte";

  const live = $derived(phone.connected && webcam.enabled);
</script>

<Page title="Webcam">
  {#snippet status()}
    {#if live}<Status kind="ok" text="Connector Camera active" />
    {:else if !webcam.enabled}<Status kind="off" text="Webcam coupée" />
    {:else}<Status kind="warn" text={phone.statusLabel} />{/if}
  {/snippet}
  {#snippet actions()}
    <span class="muted small">Webcam</span>
    <Toggle checked={webcam.enabled} label="Activer la webcam" onchange={(v) => { webcam.setEnabled(v); toasts.show("info", v ? "Webcam activée" : "Webcam coupée", v ? "Connector Camera diffuse l'image de l'iPhone." : "Les apps d'appel voient l'image d'attente."); }} />
  {/snippet}

  {#if phone.status === "absent"}
    <div class="card">
      <EmptyState icon="phone" title="Aucun iPhone connecté" text="Pose ton iPhone sur le trépied et connecte-le : il deviendra la caméra « Connector Camera » dans Meet, Teams, Zoom…">
        <Button variant="primary" size="lg" icon="qr" href="/connexion">Connecter un iPhone</Button>
      </EmptyState>
    </div>
  {:else}
    <div class="layout">
      <div class="col" style="gap:12px">
        <div class="preview">
          <LiveCamera lut={luts.get(luts.webcam.id)} lutIntensity={luts.webcam.intensity} paused={!live} pausedLabel={!webcam.enabled ? "Webcam coupée" : ""} centerStage={framing.webcam} fit={webcam.portraitMode === "remplir" ? "cover" : "adapt"} />
          <div class="overlay">
            <span>Connector Camera</span>
            <span class:real={phone.real}>{phone.real ? (liveFeed.live ? "● iPhone en direct" : "Relais prêt") : "Simulation"}</span>
            {#if live}<span>{phone.real ? `${liveFeed.width}×${liveFeed.height}` : phone.resolution} · {phone.fps} i/s</span><span class="mono">{phone.latency} ms</span>{/if}
          </div>
          {#if phone.status === "waiting" || phone.status === "lost"}
            <div class="center">
              <div class="spinner"></div>
              <b>{phone.status === "lost" ? "Connexion perdue" : "En attente de l'iPhone…"}</b>
              <span>Les apps d'appel voient l'image d'attente en attendant.</span>
            </div>
          {/if}
          {#if webcam.status.in_use}
            <div class="using"><Icon name="cam" size={13} /> Utilisée par une app d'appel{webcam.status.frames ? ` · ${webcam.status.decode_ms.toFixed(0)} ms/image` : ""}</div>
          {/if}
        </div>

        <div class="zoombar">
          <div class="zooms" role="group" aria-label="Zoom">
            {#each [0.5, 1, 2, 3] as z}
              <button class:on={Math.abs(phone.zoom - z) < 0.05} disabled={phone.facing === "front" && z < 1} onclick={() => phone.setZoom(z)}>{z === 0.5 ? "0,5" : z}{Math.abs(phone.zoom - z) < 0.05 ? "×" : ""}</button>
            {/each}
          </div>
          <div class="grow"><Slider value={phone.zoom} min={phone.facing === "front" ? 1 : 0.5} max={3} step={0.1} label="Zoom" oninput={(v) => phone.setZoom(v)} /></div>
          <span class="mono zv">{String(+phone.zoom.toFixed(1)).replace(".", ",")}×</span>
        </div>

        {#if phone.orientation === "portrait" && live}
          <div class="banner">
            <Icon name="phone" size={18} />
            <div class="grow"><b>iPhone à la verticale</b><div class="muted small">{webcam.portraitMode === "remplir" ? "L'image remplit le cadre (recadrée en haut et en bas)." : "Tu es affiché en entier, avec un fond flou sur les côtés."}</div></div>
            <Segmented size="sm" bind:value={webcam.portraitMode} options={[{ value: "entier", label: "En entier" }, { value: "remplir", label: "Remplir" }]} />
          </div>
        {/if}

        {#if webcam.status.camera_error}
          <div class="banner"><Icon name="alert" size={18} /><div class="grow"><b>Caméra virtuelle indisponible</b><div class="muted small">{webcam.status.camera_error}</div></div></div>
        {/if}
        <p class="muted small help">Dans Meet, Teams ou Zoom, choisis <b>Connector Camera</b> comme caméra. Le son reste celui de ton PC. L'image part même quand la fenêtre de Connector est fermée.</p>
      </div>

      <div class="col" style="gap:16px">
        <Group title="Image">
          <Row label="Caméra">
            <Segmented value={phone.facing} onchange={(v) => phone.setFacing(v)} options={[{ value: "back", label: "Arrière" }, { value: "front", label: "Avant" }]} />
          </Row>
          <Row label="Résolution">
            <Segmented bind:value={phone.resolution} options={[{ value: "720p", label: "720p" }, { value: "1080p", label: "1080p" }]} />
          </Row>
          <Row label="Miroir" hint={phone.facing === "front" ? "Aperçu en miroir pour toi ; ton interlocuteur te voit à l'endroit" : "Caméra arrière : jamais de miroir"}>
            <Pill>Automatique</Pill>
          </Row>
        </Group>

        <Group title="Rendu" footer={phone.real ? "Appliquée à l'image envoyée aux apps d'appel." : "La LUT s'applique au vrai flux de l'iPhone (pas à la simulation)."}>
          <LutPicker target={luts.webcam} />
        </Group>

        <Group title="Cadrage centré" footer="L'image suivra ton visage quand tu bouges, comme le Cadre centré d'Apple. Arrive avec la logique caméra (Phase 3).">
          <Row label="Suivre mon visage"><Pill>Bientôt</Pill></Row>
        </Group>

        <Group title="Démarrage">
          <Row label="Lancer avec Windows" hint="Connector démarre réduit dans la barre des tâches">
            <Toggle bind:checked={prefs.launchAtStartup} label="Lancer avec Windows" onchange={(v) => { prefs.save(); import("$lib/system.svelte").then((m) => m.setAutostart(v)); }} />
          </Row>
        </Group>

        <Group title="Simulation (Phase 1)" footer="Ces boutons servent uniquement à tester l'interface.">
          <Row label="État de l'iPhone">
            <div class="row" style="gap:6px">
              <Button size="sm" onclick={() => phone.disconnect()}>Couper</Button>
              <Button size="sm" onclick={() => phone.waitForPhone(1500)}>Reconnecter</Button>
            </div>
          </Row>
          <Row label="Orientation">
            <Segmented size="sm" bind:value={phone.orientation} options={[{ value: "paysage", label: "Paysage" }, { value: "portrait", label: "Portrait" }]} />
          </Row>
        </Group>

        <Pill tone="blue"><Icon name="info" size={12} /> Fermer la fenêtre ne coupe pas la webcam</Pill>
      </div>
    </div>
  {/if}
</Page>

<style>
  .layout { display: grid; grid-template-columns: minmax(0, 1fr) 320px; gap: 24px; align-items: start; }
  .preview { position: relative; aspect-ratio: 16 / 9; border-radius: var(--r-lg); overflow: hidden; background: #0b0b0d; }
  .overlay { position: absolute; left: 12px; top: 12px; display: flex; gap: 6px; }
  .overlay span.real { background: rgba(0, 82, 255, 0.85); }
  .overlay span, .using { background: rgba(0, 0, 0, 0.55); backdrop-filter: blur(12px); color: #fff; font-size: 11.5px; font-weight: 500; padding: 4px 10px; border-radius: 999px; }
  .using { position: absolute; right: 12px; bottom: 12px; display: inline-flex; gap: 6px; align-items: center; }
  .center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: #fff; background: rgba(0, 0, 0, 0.45); }
  .center span { font-size: 12px; opacity: 0.75; }
  .spinner { width: 26px; height: 26px; border-radius: 50%; border: 2.5px solid rgba(255, 255, 255, 0.25); border-top-color: #fff; animation: spin 0.9s linear infinite; margin-bottom: 6px; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .zoombar { display: flex; align-items: center; gap: 14px; padding: 8px 14px; border: 1px solid var(--line); border-radius: var(--r-lg); background: var(--surface); }
  .zooms { display: flex; gap: 6px; padding: 3px; border-radius: 999px; background: var(--bg-3); }
  .zooms button { min-width: 34px; height: 34px; border-radius: 50%; border: 0; background: transparent; color: var(--txt); font-weight: 600; font-size: 12px; cursor: pointer; }
  .zooms button.on { background: var(--surface); color: var(--blue-text); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2); }
  .zooms button:disabled { opacity: 0.3; cursor: not-allowed; }
  .zv { width: 40px; text-align: right; font-size: 13px; }
  .banner { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: var(--r-lg); background: var(--blue-tint); color: var(--txt); }
  .banner :global(svg) { color: var(--blue-text); }
  .help { margin: 0; }
  .help b { color: var(--txt); }
  @media (max-width: 1080px) { .layout { grid-template-columns: 1fr; } }
</style>
