<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { prefs } from "$lib/sim/prefs.svelte";
  onMount(() => goto(prefs.onboardingDone ? "/webcam" : "/bienvenue", { replaceState: true }));
</script>
