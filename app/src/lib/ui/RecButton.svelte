<script lang="ts">
  let { recording = false, size = 44, onclick, label }: { recording?: boolean; size?: number; onclick?: () => void; label?: string } = $props();
</script>

<button type="button" class:on={recording} style="--s:{size}px" aria-label={label ?? (recording ? "Arrêter l'enregistrement" : "Démarrer l'enregistrement")} {onclick}></button>

<style>
  button { width: var(--s); height: var(--s); border-radius: 50%; border: 3px solid var(--txt); display: grid; place-items: center; cursor: pointer; background: transparent; padding: 0; flex: none; transition: transform 0.1s; }
  button:active { transform: scale(0.95); }
  button::after { content: ""; width: calc(var(--s) * 0.68); height: calc(var(--s) * 0.68); border-radius: 50%; background: var(--rec); transition: all 0.22s var(--ease); }
  .on::after { width: calc(var(--s) * 0.36); height: calc(var(--s) * 0.36); border-radius: 4px; }
</style>
