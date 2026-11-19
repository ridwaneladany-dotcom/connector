<script lang="ts">
  import { page } from "$app/state";
  import Titlebar from "$lib/shell/Titlebar.svelte";
  import Sidebar from "$lib/shell/Sidebar.svelte";
  import UpdateBanner from "$lib/shell/UpdateBanner.svelte";
  import { updates } from "$lib/update.svelte";
  import { onMount } from "svelte";
  onMount(() => updates.watch());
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
