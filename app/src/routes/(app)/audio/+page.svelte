<script lang="ts">
  import { onMount } from "svelte";
  import Page from "$lib/shell/Page.svelte";
  import Button from "$lib/ui/Button.svelte";
  import Toggle from "$lib/ui/Toggle.svelte";
  import Slider from "$lib/ui/Slider.svelte";
  import Group from "$lib/ui/Group.svelte";
  import Row from "$lib/ui/Row.svelte";
  import Meter from "$lib/ui/Meter.svelte";
  import Pill from "$lib/ui/Pill.svelte";
  import Icon from "$lib/ui/Icon.svelte";
  import EmptyState from "$lib/ui/EmptyState.svelte";
  import { audio } from "$lib/sim/audio.svelte";

  onMount(() => { audio.acquire(); return () => audio.release(); });

  const zoneText = $derived(!audio.active ? "Aucun son : micro coupé, débranché ou non autorisé" : { bas: "Trop bas : monte le gain ou rapproche le micro", ideal: "Niveau idéal", sature: "Ça sature : baisse le gain" }[audio.zone]);
  const icons = { pc: "display", usb: "mic", iphone: "phone" } as const;
</script>

<Page title="Audio">
  {#snippet status()}<span class="muted small">Micro enregistré par le Studio · en appel, c'est le micro choisi dans ton logiciel d'appel</span>{/snippet}

  <div class="layout">
    <div class="col" style="gap:16px">
      <Group title="Source">
        {#if audio.devices.length === 0}
          <EmptyState icon="mic" title="Aucun micro détecté" text="Branche un micro ou autorise l'accès au micro." />
        {/if}
        {#each audio.devices as d (d.id)}
          <Row icon={icons[d.kind]} label={d.name} hint={d.detail} selected={audio.selected === d.id} disabled={d.disabled} onclick={() => audio.select(d.id)}>
            {#if d.disabled}<Pill>Bientôt</Pill>
            {:else if audio.selected === d.id}<Pill tone="blue">Actif</Pill>{/if}
            <span class="radio" class:on={audio.selected === d.id}></span>
          </Row>
        {/each}
      </Group>
      {#if audio.error}<p class="err small"><Icon name="alert" size={13} /> {audio.error}</p>{/if}

      <div class="card level">
        <div class="row"><b class="grow">Niveau d'entrée</b><span class="mono small muted">{audio.active ? `${audio.db} dB` : "—"}</span></div>
        <Meter level={audio.level} bars={40} big />
        <div class="zones t-caption"><span>Trop bas</span><span>Zone idéale</span><span>Sature</span></div>
        <div class="hint" class:ok={audio.active && audio.zone === "ideal"} class:bad={!audio.active || audio.zone !== "ideal"}>
          <Icon name={audio.active && audio.zone === "ideal" ? "check" : "info"} size={14} stroke={2} /> {zoneText}
        </div>
        <div class="row gain">
          <span style="width:64px">Gain</span>
          <div class="grow"><Slider value={audio.gain} min={-12} max={24} step={1} label="Gain" oninput={(v) => audio.setGain(v)} /></div>
          <span class="mono small" style="width:56px;text-align:right">{audio.gain > 0 ? "+" : ""}{audio.gain} dB</span>
        </div>
      </div>
    </div>

    <div class="col" style="gap:16px">
      <Group title="Traitements" footer="Appliqués à l'enregistrement du Studio et au test.">
        <Row label="Niveau automatique" hint="Remonte une voix trop faible, sans saturer"><Toggle checked={audio.agc} label="Niveau automatique" onchange={(v) => audio.setAgc(v)} /></Row>
        <Row label="Réduction du bruit" hint="Ventilateur, clavier, bruit de fond"><Toggle checked={audio.noise} label="Réduction du bruit" onchange={(v) => audio.setNoise(v)} /></Row>
      </Group>

      <div class="card test">
        <b>Tester</b>
        <p class="muted small">Enregistre 5 secondes en parlant normalement, puis réécoute le résultat avec les traitements.</p>
        {#if audio.testState !== "idle"}
          <div class="prog"><i style="width:{audio.testProgress * 100}%" class:rec={audio.testState === "recording"}></i></div>
          <div class="small muted">{audio.testState === "recording" ? "Enregistrement… parle maintenant" : "Lecture…"}</div>
        {/if}
        <div class="row">
          {#if audio.testState === "idle"}
            <Button variant="primary" icon="mic" disabled={!audio.active} onclick={() => audio.runTest()}>Tester : m'enregistrer 5 s</Button>
            <Button icon="headphones" disabled={!audio.hasTest} onclick={() => audio.replay()}>Réécouter</Button>
          {:else}
            <Button onclick={() => audio.stopTest()}>Arrêter</Button>
          {/if}
        </div>
      </div>
    </div>
  </div>
</Page>

<style>
  .layout { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 24px; align-items: start; }
  .radio { width: 18px; height: 18px; border-radius: 50%; border: 1.5px solid var(--line-strong); display: grid; place-items: center; flex: none; }
  .radio.on { border-color: var(--blue); background: var(--blue); }
  .radio.on::after { content: ""; width: 7px; height: 7px; border-radius: 50%; background: #fff; }
  .err { display: flex; align-items: center; gap: 6px; color: var(--rec); margin: -6px 4px 0; }
  .level { padding: 18px; display: flex; flex-direction: column; gap: 10px; }
  .zones { display: flex; justify-content: space-between; }
  .hint { display: flex; align-items: center; gap: 6px; font-size: 12.5px; padding: 8px 10px; border-radius: var(--r); }
  .hint.ok { background: var(--blue-tint); color: var(--blue-text); }
  .hint.bad { background: var(--bg-3); color: var(--txt-2); }
  .gain { margin-top: 4px; }
  .test { padding: 18px; display: flex; flex-direction: column; gap: 10px; }
  .test p { margin: 0; }
  .prog { height: 6px; border-radius: 3px; background: var(--bg-3); overflow: hidden; }
  .prog i { display: block; height: 100%; background: var(--blue); border-radius: 3px; }
  .prog i.rec { background: var(--rec); }
  @media (max-width: 1000px) { .layout { grid-template-columns: 1fr; } }
</style>
