<script lang="ts">
  import { page } from "$app/state";
  import Titlebar from "$lib/shell/Titlebar.svelte";
  import Sidebar from "$lib/shell/Sidebar.svelte";
  import UpdateBanner from "$lib/shell/UpdateBanner.svelte";
  import { updates } from "$lib/update.svelte";
  import { onMount } from "svelte";
  import { startHeartbeat } from "$lib/system.svelte";
  import { recordingsApi } from "$lib/live/recorder.svelte";
  import { toasts } from "$lib/sim/toast.svelte";
  import { goto } from "$app/navigation";
  onMount(() => {
    updates.watch();
    startHeartbeat();
    // prise interrompue par un plantage : le serveur l'a récupérée, on le dit une fois
    fetch(`${recordingsApi}/takes`).then((r) => r.json()).then((d) => {
      const seen: string[] = JSON.parse(localStorage.getItem("recovered-seen") ?? "[]");
      const fresh = (d.takes ?? []).filter((t: any) => t.recovered && !seen.includes(t.id) && Date.now() - (t.startedAt ?? 0) < 3 * 86400e3);
      if (!fresh.length) return;
      localStorage.setItem("recovered-seen", JSON.stringify([...seen, ...fresh.map((t: any) => t.id)]));
      const min = Math.round((fresh[0].duration ?? 0) / 60);
      toasts.show("success", fresh.length > 1 ? `${fresh.length} prises récupérées` : "Prise récupérée",
        `L'enregistrement interrompu${min ? ` (${min} min)` : ""} a été sauvegardé. Il est dans tes enregistrements.`,
        { label: "Voir", run: () => goto("/enregistrements") }, 12000);
    }).catch(() => {});
  });
  let { children } = $props();

  const titles: Record<string, string> = {
    webcam: "Webcam", studio: "Studio", enregistrements: "Enregistrements", editeur: "Éditeur", rendus: "Exports",
    audio: "Audio", preferences: "Préférences", connexion: "Connecter un iPhone", composants: "Composants",
  };
  const subtitle = $derived(titles[page.url.pathname.split("/")[1]] ?? "");
</script>

<div class="window">
  <Titlebar {subtitle} />
  <UpdateBanner />
  <div class="body">
    <Sidebar />
    <main>{@render children()}</main>
  </div>
</div>

<style>
  .window { height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
  .body { flex: 1; display: flex; min-height: 0; }
  main { flex: 1; min-width: 0; overflow: auto; background: var(--bg); display: flex; flex-direction: column; }
</style>
