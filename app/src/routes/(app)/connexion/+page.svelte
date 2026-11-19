<script lang="ts">
  import Page from "$lib/shell/Page.svelte";
  import QrCode from "$lib/ui/QrCode.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Status from "$lib/ui/Status.svelte";
  import Group from "$lib/ui/Group.svelte";
  import Row from "$lib/ui/Row.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Dialog from "$lib/ui/Dialog.svelte";
  import { phone } from "$lib/sim/phone.svelte";
  import { toasts } from "$lib/sim/toast.svelte";

  let showCert = $state(false);
  let confirmForget = $state(false);
</script>

<Page title="Connecter un iPhone">
  {#snippet status()}
    {#if phone.connected}<Status text="{phone.name} connecté" />
    {:else if phone.status === "waiting"}<Status kind="warn" text="En attente de l'iPhone…" />
    {:else if phone.status === "lost"}<Status kind="off" text="Connexion perdue" />
    {:else}<Status kind="off" text="Aucun iPhone" />{/if}
  {/snippet}

  <div class="card pair">
    <QrCode text={phone.pairingUrl} size={196} />
    <div class="steps">
      <h2 class="t-title">{phone.connected ? "Ton iPhone est connecté" : "Connecte ton iPhone"}</h2>
      <div class="s"><b>1</b><div>Mets l'iPhone sur le <strong>même Wi-Fi</strong> que ce PC.</div></div>
      <div class="s"><b>2</b><div>Ouvre l'<strong>Appareil photo</strong> et vise ce code.</div></div>
      <div class="s"><b>3</b><div>Touche <strong>Démarrer la caméra</strong>, puis <strong>Autoriser</strong>. La prochaine fois, ce sera automatique.</div></div>
      <div class="row" style="margin-top:6px">
        {#if phone.connected}
          <Button variant="primary" icon="cam" href="/webcam">Voir la webcam</Button>
        {:else}
          <Status kind="warn" text="En attente de l'iPhone…" />
          <Button size="sm" variant="plain" onclick={() => phone.waitForPhone(1200)}>Simuler l'arrivée</Button>
        {/if}
      </div>
      <p class="t-caption">Adresse : <span class="mono">{phone.pairingUrl}</span></p>
    </div>
  </div>

  <div class="grid">
    <Group title="Réseau">
      <Row icon="wifi" label="Wi-Fi 5 GHz · 802.11ac" hint="Signal excellent · 585 Mb/s">
        <Pill tone="blue"><Icon name="check" size={12} stroke={2.2} /> Idéal</Pill>
      </Row>
      <Row icon="lock" label="Profil réseau Windows : Public" hint="Connector est autorisé dans le pare-feu pour ce réseau">
        <Pill><Icon name="check" size={12} stroke={2.2} /> OK</Pill>
      </Row>
    </Group>

    <Group title="Certificat de l'iPhone" footer="Installé une seule fois. Sans lui, Safari refuse l'accès à la caméra.">
      <Row icon="lock" label="Connector Local CA" hint="Profil « Connector » · Ridwane Ladany">
        <Pill tone="blue"><Icon name="check" size={12} stroke={2.2} /> Installé</Pill>
      </Row>
      <Row icon="qr" label="Installer sur un autre iPhone" hint="Ouvre la page d'installation du profil" onclick={() => (showCert = true)}>
        <Icon name="chevron" size={14} />
      </Row>
    </Group>
  </div>

  {#if phone.status !== "absent"}
    <Group title="Appareil">
      <Row icon="phone" label={phone.name} hint={phone.real ? `Wi-Fi ${phone.band} · ${phone.fps} i/s · ${phone.latency} ms` : `Batterie ${phone.battery} %${phone.charging ? " · en charge" : ""} · Wi-Fi ${phone.band} (simulation)`}>
        <Button size="sm" variant="danger" onclick={() => (confirmForget = true)}>Oublier cet iPhone</Button>
      </Row>
    </Group>
  {/if}
</Page>

<Dialog bind:open={showCert} title="Installer le certificat" width={520}>
  <div class="row" style="align-items:flex-start;gap:20px;margin-top:6px">
    <QrCode text={phone.setupUrl} size={150} />
    <div class="col" style="gap:8px;color:var(--txt)">
      <div>1. Scanne ce code avec l'iPhone, touche <b>Télécharger le profil</b> puis <b>Autoriser</b>.</div>
      <div>2. Réglages → <b>Profil téléchargé</b> → Installer.</div>
      <div>3. Réglages → Général → Informations → <b>Réglages des certificats</b> → active « Connector Local CA ».</div>
      <div class="t-caption mono">{phone.setupUrl}</div>
    </div>
  </div>
  {#snippet actions()}<Button variant="primary" onclick={() => (showCert = false)}>Terminé</Button>{/snippet}
</Dialog>

<Dialog bind:open={confirmForget} title="Oublier cet iPhone ?">
  L'iPhone devra scanner à nouveau le QR code pour se reconnecter. Le certificat installé sur l'iPhone reste valable.
  {#snippet actions()}
    <Button onclick={() => (confirmForget = false)}>Annuler</Button>
    <Button variant="primary" onclick={() => { phone.forget(); confirmForget = false; toasts.show("info", "iPhone oublié"); }}>Oublier</Button>
  {/snippet}
</Dialog>

<style>
  .pair { display: flex; gap: 40px; align-items: center; padding: 32px 36px; }
  .steps { display: flex; flex-direction: column; gap: 14px; }
  .steps h2 { font-size: 22px; margin-bottom: 4px; }
  .s { display: flex; gap: 12px; align-items: flex-start; font-size: 14px; }
  .s > b { width: 24px; height: 24px; border-radius: 50%; background: var(--blue-tint); color: var(--blue-text); display: grid; place-items: center; font-size: 12px; flex: none; }
  .steps p { margin: 0; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  @media (max-width: 1000px) { .grid { grid-template-columns: 1fr; } .pair { flex-direction: column; align-items: flex-start; } }
</style>
