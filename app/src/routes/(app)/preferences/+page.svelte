<script lang="ts">
  import { goto } from "$app/navigation";
  import Page from "$lib/shell/Page.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Segmented from "$lib/ui/Segmented.svelte";
  import Toggle from "$lib/ui/Toggle.svelte";
  import Group from "$lib/ui/Group.svelte";
  import Row from "$lib/ui/Row.svelte";
  import Kbd from "$lib/ui/Kbd.svelte";
  import Dialog from "$lib/ui/Dialog.svelte";
  import Logo from "$lib/ui/Logo.svelte";
  import { prefs, type Theme } from "$lib/sim/prefs.svelte";
  import { phone } from "$lib/sim/phone.svelte";
  import { library } from "$lib/sim/library.svelte";
  import { toasts } from "$lib/sim/toast.svelte";
  import { size } from "$lib/format";
  import { journal } from "$lib/log.svelte";
  import { onMount } from "svelte";
  import { updates } from "$lib/update.svelte";
  import { chooseRecordingsDir, setAutostart, isAutostart } from "$lib/system.svelte";
  onMount(async () => { await library.refreshDisk(); const a = await isAutostart(); if (a !== null) prefs.launchAtStartup = a; });
  async function changeFolder() {
    const d = await chooseRecordingsDir(library.folder);
    if (d) { prefs.folder = d; prefs.save(); await library.loadReal(); await library.refreshDisk(); toasts.show("success", "Dossier changé", d); }
  }

  let editing = $state<string | null>(null);
  let captured = $state<string[]>([]);
  let resetOpen = $state(false);
  let logOpen = $state(false);
  let port = $state(String(prefs.port));

  const names: Record<string, string> = { Control: "Ctrl", Shift: "Maj", Alt: "Alt", Meta: "Win" };
  function capture(e: KeyboardEvent) {
    if (!editing) return;
    e.preventDefault();
    if (e.key === "Escape") { editing = null; return; }
    const keys = [e.ctrlKey && "Ctrl", e.shiftKey && "Maj", e.altKey && "Alt", e.metaKey && "Win"].filter(Boolean) as string[];
    if (!names[e.key]) keys.push(e.key.length === 1 ? e.key.toUpperCase() : e.key === "Insert" ? "Inser" : e.key);
    captured = keys;
    if (!names[e.key]) commit(keys);
  }
  function capturePointer(e: MouseEvent) {
    if (!editing || e.button !== 2) return;
    e.preventDefault();
    const keys = [e.ctrlKey && "Ctrl", e.shiftKey && "Maj", e.altKey && "Alt"].filter(Boolean) as string[];
    commit([...keys, "Clic droit"]);
  }
  function commit(keys: string[]) {
    const sig = keys.join("+");
    const clash = prefs.hotkeys.find((h) => h.id !== editing && h.keys.join("+") === sig);
    if (clash) { toasts.show("warning", "Raccourci déjà utilisé", `« ${clash.label} » utilise déjà ${keys.join(" + ")}.`); captured = []; return; }
    if (sig === "Clic droit") { toasts.show("warning", "Raccourci refusé", "Le clic droit seul ouvre les menus : ajoute Ctrl, Alt ou Maj."); captured = []; return; }
    const h = prefs.hotkeys.find((x) => x.id === editing);
    if (h) h.keys = keys;
    prefs.save(); editing = null; captured = [];
  }

  const logLines = [
    "00:41:02.118  réseau      serveur HTTPS prêt sur 192.168.1.5:8443",
    "00:41:05.902  iphone      connexion de 192.168.1.6 (jeton valide)",
    "00:41:06.010  vidéo       H.264 High 1920×1080 @30 — décodeur Quick Sync",
    "00:41:06.044  caméra      Connector Camera : 1 application connectée (Teams)",
    "00:43:17.551  réseau      pic de latence 128 ms (Wi-Fi), lissé",
    "00:47:40.210  audio       Micro sans fil : gain +9 dB, niveau automatique actif",
  ];
</script>

<svelte:window onkeydown={capture} oncontextmenu={capturePointer} />

<Page title="Préférences">
  <div class="cols">
    <div class="col" style="gap:20px">
      <Group title="Apparence">
        <Row label="Thème" hint="« Système » suit le mode clair ou sombre de Windows">
          <Segmented value={prefs.theme} onchange={(v: Theme) => prefs.setTheme(v)} options={[{ value: "system", label: "Système" }, { value: "light", label: "Clair" }, { value: "dark", label: "Sombre" }]} />
        </Row>
      </Group>

      <Group title="Mises à jour" footer={updates.folder ? `Nouvelles versions cherchées dans ${updates.folder}` : undefined}>
        <Row label="Version installée" hint={updates.available ? `Version ${updates.available} disponible` : "À jour"}><span class="muted mono">{updates.current || "—"}</span></Row>
        <Row label={updates.available ? `Installer la version ${updates.available}` : "Rechercher une mise à jour"}>
          {#if updates.available}
            <Button size="sm" variant="primary" disabled={updates.installing} onclick={() => updates.install().catch((e) => toasts.show("warning", "Mise à jour non lancée", String(e)))}>Mettre à jour</Button>
          {:else}
            <Button size="sm" disabled={updates.checking} onclick={async () => { const i = await updates.check(); if (i && !i.available) toasts.show("success", "Connector est à jour", `Version ${i.current}`); }}>Rechercher</Button>
          {/if}
        </Row>
      </Group>

      <Group title="Démarrage">
        <Row label="Lancer avec Windows"><Toggle bind:checked={prefs.launchAtStartup} label="Lancer avec Windows" onchange={(v) => { prefs.save(); setAutostart(v); }} /></Row>
        <Row label="Démarrer réduit" hint="Uniquement l'icône dans la barre des tâches"><Toggle bind:checked={prefs.startMinimized} label="Démarrer réduit" onchange={() => prefs.save()} /></Row>
      </Group>

      <Group title="Enregistrements">
        <Row icon="folder" label="Dossier" hint={library.folder || prefs.folder}>
          <Button size="sm" onclick={changeFolder}>Changer…</Button>
        </Row>
        <Row label="Espace libre" hint="Alerte sous 5 Go, arrêt propre sous 1 Go"><span class="muted">{size(library.freeSpace)}</span></Row>
      </Group>

      <Group title="Réseau et iPhone">
        <Row label="Port" hint="Utilisé par l'iPhone pour se connecter">
          <input class="num mono" bind:value={port} inputmode="numeric" aria-label="Port" onchange={() => { const p = parseInt(port); if (p > 1024 && p < 65536) { prefs.port = p; prefs.save(); } else port = String(prefs.port); }} />
        </Row>
        <Row label="Réinitialiser l'appairage" hint="Nouveau certificat et nouveau QR code"><Button size="sm" variant="danger" onclick={() => (resetOpen = true)}>Réinitialiser…</Button></Row>
      </Group>
    </div>

    <div class="col" style="gap:20px">
      <Group title="Raccourcis clavier" footer="Fonctionnent même quand Connector est en arrière-plan.">
        {#each prefs.hotkeys as h (h.id)}
          <Row label={h.label} onclick={() => { editing = h.id; captured = []; }} selected={editing === h.id}>
            {#if editing === h.id}<span class="small" style="color:var(--blue-text)">{captured.length ? captured.join(" + ") + " …" : "Appuie sur une combinaison…"}</span>
            {:else}<Kbd keys={h.keys} />{/if}
          </Row>
        {/each}
      </Group>
      <div class="row" style="justify-content:flex-end;margin-top:-10px"><Button size="sm" variant="ghost" onclick={() => prefs.resetHotkeys()}>Rétablir les raccourcis</Button></div>

      <Group title="Diagnostic">
        <Row icon="log" label="Journal" hint="Latence, erreurs, événements" onclick={() => (logOpen = true)} />
        <Row icon="sparkle" label="Revoir l'assistant de démarrage" onclick={() => { prefs.onboardingDone = false; prefs.save(); goto("/bienvenue"); }} />
        <Row icon="layout" label="Voir tous les composants" hint="Page de revue du design system" onclick={() => goto("/composants")} />
      </Group>

      <div class="about">
        <Logo size={40} outline />
        <div><b>Connector</b> <span class="muted">0.1.0 · Phase 1 (interface)</span><div class="t-caption">par Ridwane Ladany</div></div>
      </div>
    </div>
  </div>
</Page>

<Dialog bind:open={resetOpen} title="Réinitialiser l'appairage ?">
  Un nouveau certificat et un nouveau QR code seront créés. Ton iPhone devra réinstaller le profil et scanner à nouveau le code.
  {#snippet actions()}
    <Button onclick={() => (resetOpen = false)}>Annuler</Button>
    <Button variant="primary" onclick={() => { resetOpen = false; phone.forget(); toasts.show("info", "Appairage réinitialisé", "Scanne le nouveau QR code depuis ton iPhone."); goto("/connexion"); }}>Réinitialiser</Button>
  {/snippet}
</Dialog>

<Dialog bind:open={logOpen} title="Journal" width={640}>
  <pre class="log mono">{journal.text || "Rien à signaler pour l'instant."}</pre>
  {#snippet actions()}
    <Button onclick={() => { navigator.clipboard.writeText(journal.text); toasts.show("success", "Journal copié"); }}>Copier</Button>
    <Button variant="primary" onclick={() => (logOpen = false)}>Fermer</Button>
  {/snippet}
</Dialog>

<style>
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; align-items: start; }
  .num { width: 80px; text-align: right; border: 1px solid var(--line-strong); border-radius: var(--r); background: var(--surface); padding: 4px 8px; font-size: 12.5px; }
  .num:focus { outline: none; border-color: var(--blue); box-shadow: 0 0 0 3px var(--blue-tint); }
  .about { display: flex; align-items: center; gap: 12px; padding: 4px; }
  .log { font-size: 11.5px; line-height: 1.7; background: var(--bg-2); border: 1px solid var(--line); border-radius: 8px; padding: 12px; color: var(--txt); white-space: pre-wrap; margin: 6px 0 0; user-select: text; max-height: 300px; overflow: auto; }
  @media (max-width: 1000px) { .cols { grid-template-columns: 1fr; } }
</style>
