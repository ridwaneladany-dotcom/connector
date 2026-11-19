<script lang="ts">
  // Assistant de premier lancement (PRD F1.2) : bienvenue → réseau → certificat → connexion → test.
  import { goto } from "$app/navigation";
  import { fly } from "svelte/transition";
  import Titlebar from "$lib/shell/Titlebar.svelte";
  import Logo from "$lib/ui/Logo.svelte";
  import Button from "$lib/ui/Button.svelte";
  import QrCode from "$lib/ui/QrCode.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import Status from "$lib/ui/Status.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import CameraFeed from "$lib/media/CameraFeed.svelte";
  import { phone } from "$lib/sim/phone.svelte";
  import { prefs } from "$lib/sim/prefs.svelte";

  const steps = ["Bienvenue", "Réseau", "Certificat", "Connexion", "C'est prêt"];
  let step = $state(0);
  let certDone = $state(false);

  function next() {
    if (step === 2) phone.waitForPhone(4000);
    step = Math.min(steps.length - 1, step + 1);
  }
  function finish() {
    prefs.onboardingDone = true; prefs.save();
    goto("/webcam");
  }
</script>

<div class="window">
  <Titlebar subtitle="Bienvenue" />
  <div class="stage">
    {#key step}
      <div class="panel" in:fly={{ x: 24, duration: 260, delay: 80 }} out:fly={{ x: -24, duration: 160 }}>
        {#if step === 0}
          <div class="hero">
            <Logo size={88} />
            <h1>Ton iPhone devient ta caméra.</h1>
            <p class="muted">Une image nette dans tes appels, et un studio pour enregistrer « toi + ton écran ». Tout reste sur ton réseau local.</p>
            <div class="feats">
              <div><Icon name="cam" size={18} /><b>Webcam</b><span>Meet, Teams, Zoom…</span></div>
              <div><Icon name="studio" size={18} /><b>Studio</b><span>Toi + ton écran</span></div>
              <div><Icon name="zoom" size={18} /><b>Zoom au clic</b><span>Pour expliquer</span></div>
            </div>
          </div>
        {:else if step === 1}
          <h2 class="t-large">Même réseau Wi-Fi</h2>
          <p class="muted lead">L'iPhone et ce PC doivent être sur le même Wi-Fi. Connector a vérifié ta connexion :</p>
          <div class="checks">
            <div class="check"><Icon name="wifi" size={18} /><div class="grow"><b>USER_F167E1-5G</b><div class="muted small">5 GHz · 802.11ac · 585 Mb/s</div></div><Pill tone="blue"><Icon name="check" size={12} stroke={2.2} /> Idéal</Pill></div>
            <div class="check"><Icon name="lock" size={18} /><div class="grow"><b>Pare-feu Windows</b><div class="muted small">Connector est autorisé sur ce réseau</div></div><Pill tone="blue"><Icon name="check" size={12} stroke={2.2} /> OK</Pill></div>
          </div>
          <p class="t-caption">Astuce : la bande 5 GHz donne une image plus fluide que le 2,4 GHz.</p>
        {:else if step === 2}
          <h2 class="t-large">Installer le certificat</h2>
          <p class="muted lead">Une seule fois. Il permet à Safari d'ouvrir la caméra en toute sécurité.</p>
          <div class="pair">
            <QrCode text={phone.setupUrl} size={164} />
            <ol>
              <li>Scanne ce code avec l'<b>Appareil photo</b>, touche <b>Télécharger le profil</b> puis <b>Autoriser</b>.</li>
              <li>Ouvre <b>Réglages</b> → « Profil téléchargé » → <b>Installer</b>.</li>
              <li>Réglages → Général → Informations → <b>Réglages des certificats</b> → active « Connector Local CA ».</li>
            </ol>
          </div>
          <label class="confirm"><input type="checkbox" bind:checked={certDone} /> C'est fait (ou déjà installé)</label>
        {:else if step === 3}
          <h2 class="t-large">Connecte ton iPhone</h2>
          <p class="muted lead">Pose-le sur le trépied, <b>à l'horizontale</b>, et branche-le sur un chargeur.</p>
          <div class="pair">
            <QrCode text={phone.pairingUrl} size={164} />
            <ol>
              <li>Scanne ce code avec l'<b>Appareil photo</b>.</li>
              <li>Touche <b>Démarrer la caméra</b>, puis <b>Autoriser</b>.</li>
              <li>Astuce : ajoute la page à l'écran d'accueil pour la rouvrir d'un tap.</li>
            </ol>
          </div>
          <div class="wait">
            {#if phone.connected}<Status text="{phone.name} connecté" />{:else}<span class="spinner"></span><span class="muted">En attente de l'iPhone…</span>{/if}
          </div>
        {:else}
          <h2 class="t-large">C'est prêt.</h2>
          <p class="muted lead">Dans tes appels, choisis <b>Connector Camera</b>. Connector reste dans la barre des tâches.</p>
          <div class="preview"><CameraFeed /><span class="tag">Connector Camera · 1080p</span></div>
        {/if}
      </div>
    {/key}
  </div>

  <footer>
    <div class="dots" aria-label="Étape {step + 1} sur {steps.length}">
      {#each steps as s, i}<span class:on={i === step} class:done={i < step} title={s}></span>{/each}
    </div>
    <div class="row">
      {#if step > 0 && step < 4}<Button variant="ghost" onclick={() => step--}>Retour</Button>{/if}
      {#if step === 0}<Button variant="plain" onclick={finish}>Passer</Button>{/if}
      {#if step < 4}
        <Button variant="primary" size="lg" disabled={(step === 2 && !certDone) || (step === 3 && !phone.connected)} onclick={next}>
          {step === 0 ? "Commencer" : "Continuer"}
        </Button>
      {:else}
        <Button variant="primary" size="lg" onclick={finish}>Ouvrir Connector</Button>
      {/if}
    </div>
  </footer>
</div>

<style>
  .window { height: 100vh; display: flex; flex-direction: column; background: var(--bg); }
  .stage { flex: 1; display: grid; place-items: center; overflow: auto; padding: 24px; }
  .panel { grid-area: 1 / 1; width: min(640px, 100%); display: flex; flex-direction: column; gap: 14px; }
  .hero { display: flex; flex-direction: column; align-items: center; text-align: center; gap: 14px; }
  .hero h1 { font-size: 40px; letter-spacing: -0.035em; line-height: 1.05; margin-top: 10px; }
  .hero p { font-size: 15px; max-width: 460px; margin: 0; }
  .feats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 18px; width: 100%; }
  .feats div { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 16px 10px; border-radius: var(--r-lg); background: var(--surface-2); }
  .feats :global(svg) { color: var(--blue-text); margin-bottom: 4px; }
  .feats span { font-size: 12px; color: var(--txt-2); }
  .lead { font-size: 15px; margin: 0 0 8px; }
  .lead b { color: var(--txt); }
  .checks { display: flex; flex-direction: column; gap: 10px; }
  .check { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border: 1px solid var(--line); border-radius: var(--r-lg); background: var(--surface); }
  .check > :global(svg) { color: var(--txt-2); }
  .pair { display: flex; gap: 28px; align-items: center; padding: 22px; border: 1px solid var(--line); border-radius: var(--r-xl); background: var(--surface); }
  ol { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 10px; font-size: 14px; }
  .confirm { display: flex; align-items: center; gap: 8px; font-size: 14px; cursor: pointer; }
  .confirm input { accent-color: var(--blue); width: 16px; height: 16px; }
  .wait { display: flex; align-items: center; gap: 10px; min-height: 24px; }
  .spinner { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--line-strong); border-top-color: var(--blue); animation: spin 0.9s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .preview { position: relative; aspect-ratio: 16 / 9; border-radius: var(--r-xl); overflow: hidden; }
  .tag { position: absolute; left: 12px; top: 12px; background: rgba(0, 0, 0, 0.55); color: #fff; font-size: 11.5px; padding: 4px 10px; border-radius: 999px; backdrop-filter: blur(12px); }
  footer { display: flex; align-items: center; justify-content: space-between; padding: 16px 24px; border-top: 1px solid var(--line); }
  .dots { display: flex; gap: 6px; }
  .dots span { width: 7px; height: 7px; border-radius: 50%; background: var(--line-strong); transition: all 0.2s; }
  .dots .done { background: var(--txt-3); }
  .dots .on { background: var(--blue); width: 22px; border-radius: 4px; }
</style>
