<script lang="ts">
  // Page de revue du design system (brand.md §6), avec tous les composants interactifs.
  import Page from "$lib/shell/Page.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Toggle from "$lib/ui/Toggle.svelte";
  import Slider from "$lib/ui/Slider.svelte";
  import Select from "$lib/ui/Select.svelte";
  import Group from "$lib/ui/Group.svelte";
  import Row from "$lib/ui/Row.svelte";
  import Status from "$lib/ui/Status.svelte";
  import Kbd from "$lib/ui/Kbd.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import RecButton from "$lib/ui/RecButton.svelte";
  import Meter from "$lib/ui/Meter.svelte";
  import Dialog from "$lib/ui/Dialog.svelte";
  import Logo from "$lib/ui/Logo.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import { audio } from "$lib/sim/audio.svelte";
  import { toasts } from "$lib/sim/toast.svelte";

  let seg = $state("16:9");
  let on = $state(true);
  let off = $state(false);
  let val = $state(60);
  let sel = $state("usb");
  let rec = $state(false);
  let dlg = $state(false);
  const icons = ["cam", "studio", "lib", "render", "mic", "set", "phone", "zoom", "scissors", "layout", "folder", "trash", "play", "pause", "wifi", "battery", "bolt", "keyboard", "info", "alert", "check", "x", "qr", "lock", "rotate", "cursor", "display", "window", "region", "headphones", "log", "sparkle"];
</script>

<Page title="Composants">
  {#snippet status()}<span class="muted small">Design system de Connector · brand.md</span>{/snippet}
  <div class="grid">
    <div class="card c"><span class="t-label">Boutons</span>
      <div class="row wrap"><Button variant="primary">Enregistrer</Button><Button>Tester</Button><Button variant="plain">Annuler</Button><Button variant="ghost" icon="more" title="Plus" /></div>
      <div class="row wrap"><Button variant="primary" size="lg" icon="qr">Connecter l'iPhone</Button><Button variant="danger" size="sm">Supprimer</Button><Button size="sm" disabled>Désactivé</Button></div>
    </div>
    <div class="card c"><span class="t-label">Contrôles</span>
      <Segmented bind:value={seg} options={[{ value: "16:9", label: "16:9" }, { value: "9:16", label: "9:16" }, { value: "1:1", label: "1:1" }]} />
      <div class="row"><Toggle bind:checked={on} label="A" /><Toggle bind:checked={off} label="B" /><Select bind:value={sel} options={[{ value: "usb", label: "Micro sans fil" }, { value: "pc", label: "Micro du PC" }]} /></div>
      <Slider bind:value={val} />
    </div>
    <div class="card c"><span class="t-label">Enregistrement</span>
      <div class="row"><RecButton recording={rec} onclick={() => (rec = !rec)} /><span class="mono" style="font-size:20px">00:12:47</span>{#if rec}<Status kind="live" text="Enregistrement" />{/if}</div>
      <Meter level={audio.level} bars={28} />
      <Meter level={audio.level} bars={40} big />
    </div>
    <div class="card c"><span class="t-label">Statuts et pastilles</span>
      <div class="row wrap"><Status text="Connecté" /><Status kind="live" text="En direct" /><Status kind="warn" text="En attente" /><Status kind="off" text="Hors ligne" /></div>
      <div class="row wrap"><Pill tone="blue">Actif</Pill><Pill>Brut</Pill><Pill tone="warn">En cours</Pill><Pill tone="rec">REC</Pill></div>
      <div class="row"><span class="small">Zoom</span><Kbd keys={["Ctrl", "Clic droit"]} /></div>
    </div>
    <div class="card c"><span class="t-label">Retours</span>
      <div class="row wrap">
        <Button size="sm" onclick={() => toasts.show("success", "Prise enregistrée", "Pistes séparées prêtes")}>Toast succès</Button>
        <Button size="sm" onclick={() => toasts.show("warning", "Espace disque faible", "Moins de 5 Go libres")}>Toast alerte</Button>
        <Button size="sm" onclick={() => toasts.show("error", "iPhone introuvable", "Vérifie qu'il est sur le même Wi-Fi")}>Toast erreur</Button>
        <Button size="sm" onclick={() => (dlg = true)}>Boîte de dialogue</Button>
      </div>
    </div>
    <div class="card c"><span class="t-label">Marque</span>
      <div class="row"><Logo size={56} /><Logo size={32} outline /><Logo size={16} outline /><b style="font-size:24px;letter-spacing:-.035em">Connector</b></div>
    </div>
  </div>

  <Group title="Liste de réglages">
    <Row icon="mic" label="Micro sans fil" hint="Récepteur USB" selected><Pill tone="blue">Actif</Pill></Row>
    <Row icon="display" label="Micro du PC" hint="Réseau de microphones intégré" onclick={() => {}} />
    <Row label="Réduction du bruit"><Toggle checked label="Bruit" /></Row>
  </Group>

  <div class="card"><EmptyState icon="lib" title="État vide" text="Chaque écran a un état vide qui explique quoi faire."><Button variant="primary">Action principale</Button></EmptyState></div>

  <div class="card c"><span class="t-label">Icônes</span>
    <div class="icons">{#each icons as i}<span title={i}><Icon name={i} size={18} /></span>{/each}</div>
  </div>
</Page>

<Dialog bind:open={dlg} title="Exemple de confirmation">
  Les dialogues expliquent la conséquence et proposent l'action la moins risquée par défaut.
  {#snippet actions()}<Button onclick={() => (dlg = false)}>Annuler</Button><Button variant="primary" onclick={() => (dlg = false)}>Confirmer</Button>{/snippet}
</Dialog>

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
  .c { padding: 18px; display: flex; flex-direction: column; gap: 14px; }
  .wrap { flex-wrap: wrap; }
  .icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(40px, 1fr)); gap: 8px; color: var(--txt-2); }
  .icons span { display: grid; place-items: center; height: 40px; border-radius: 8px; background: var(--bg-2); }
</style>
