<script lang="ts">
  import "@fontsource-variable/inter";
  import "@fontsource/jetbrains-mono/400.css";
  import "@fontsource/jetbrains-mono/500.css";
  import "../app.css";
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { onNavigate } from "$lib/platform";
  import { prefs } from "$lib/sim/prefs.svelte";
  import Toasts from "$lib/ui/Toasts.svelte";
  import { liveFeed } from "$lib/live/feed.svelte";

  let { children } = $props();

  onMount(() => {
    prefs.applyTheme();
    liveFeed.start();
    let off: (() => void) | undefined;
    onNavigate((p) => goto(p)).then((u) => (off = u));
    return () => off?.();
  });
</script>

{@render children()}
<Toasts />
