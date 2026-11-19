<script lang="ts">
  import QRCode from "qrcode";
  let { text, size = 184 }: { text: string; size?: number } = $props();
  let svg = $state("");
  $effect(() => {
    QRCode.toString(text, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } }).then((s) => (svg = s));
  });
</script>

<div class="qr" style="width:{size}px;height:{size}px" role="img" aria-label="QR code : {text}">
  {@html svg}
  <div class="logo">
    <svg viewBox="0 0 100 100"><rect width="100" height="100" rx="23" fill="#000" /><rect x="19" y="27" width="56" height="40" rx="7" fill="none" stroke="#fff" stroke-width="5.5" /><circle cx="70" cy="66" r="16" fill="#000" /><circle cx="70" cy="66" r="12" fill="#0052FF" /><circle cx="70" cy="66" r="3.6" fill="#fff" /></svg>
  </div>
</div>

<style>
  .qr { position: relative; padding: 12px; background: #fff; border-radius: 14px; border: 1px solid var(--line); flex: none; box-sizing: content-box; }
  .qr :global(svg) { width: 100%; height: 100%; display: block; }
  .logo { position: absolute; left: 50%; top: 50%; width: 22%; height: 22%; translate: -50% -50%; background: #fff; padding: 3px; border-radius: 26%; }
</style>
