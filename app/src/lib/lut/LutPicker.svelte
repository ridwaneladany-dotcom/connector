<script lang="ts">
  // Choix de LUT : aucune / préréglage / fichier .cube importé, + intensité.
  import Row from "$lib/ui/Row.svelte";
  import Slider from "$lib/ui/Slider.svelte";
  import Select from "$lib/ui/Select.svelte";
  import Button from "$lib/ui/Button.svelte";
  import { luts } from "./lut.svelte";
  import { toasts } from "$lib/sim/toast.svelte";

  let { target }: { target: { id: string | null; intensity: number } } = $props();
  let input: HTMLInputElement | undefined = $state();
  const options = $derived([{ value: "", label: "Aucune" }, ...luts.all.map((l) => ({ value: l.id, label: l.builtin ? l.name : `${l.name} (.cube)` }))]);

  async function pick(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    try { const l = await luts.importFile(f); target.id = l.id; toasts.show("success", "LUT importée", l.name); }
    catch (err) { toasts.show("error", "LUT illisible", (err as Error).message); }
    (e.target as HTMLInputElement).value = "";
  }
</script>

<Row label="LUT" hint="Étalonnage de la caméra">
  <Select value={target.id ?? ""} label="LUT" options={options} onchange={(v) => (target.id = v || null)} />
</Row>
{#if target.id}
  <Row label="Intensité" hint="{Math.round(target.intensity * 100)} %">
    <div style="width:110px"><Slider bind:value={target.intensity} min={0} max={1} step={0.05} label="Intensité de la LUT" /></div>
  </Row>
{/if}
<Row label="Importer une LUT" hint="Fichier .cube (Resolve, Premiere, Final Cut…)">
  <Button size="sm" onclick={() => input?.click()}>Importer…</Button>
  <input bind:this={input} type="file" accept=".cube" hidden onchange={pick} />
</Row>
