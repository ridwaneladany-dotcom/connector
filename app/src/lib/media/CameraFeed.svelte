<script lang="ts">
  // Image caméra simulée (Phase 1) : une personne devant un fond flou.
  // `drift` déplace la personne (−0,3 … 0,3 de la largeur), `pan` fait défiler le décor (cadrage centré).
  let { paused = false, drift = 0, pan = 0 }: { paused?: boolean; drift?: number; pan?: number } = $props();
</script>

<div class="feed" class:paused>
  <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <radialGradient id="cf-bg" cx="72%" cy="18%" r="95%">
        <stop offset="0" stop-color="#4b5263" /><stop offset="0.45" stop-color="#262a33" /><stop offset="1" stop-color="#101114" />
      </radialGradient>
      <radialGradient id="cf-lamp" cx="18%" cy="30%" r="35%">
        <stop offset="0" stop-color="#f5c27a" stop-opacity="0.35" /><stop offset="1" stop-color="#f5c27a" stop-opacity="0" />
      </radialGradient>
      <linearGradient id="cf-skin" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#8a6a55" /><stop offset="1" stop-color="#6c5141" /></linearGradient>
      <linearGradient id="cf-shirt" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#2c3340" /><stop offset="1" stop-color="#1b1f27" /></linearGradient>
      <filter id="cf-blur"><feGaussianBlur stdDeviation="18" /></filter>
    </defs>
    <g transform="translate({pan * 1600 * 0.35} 0)">
      <rect x="-800" width="3200" height="900" fill="url(#cf-bg)" />
      <g filter="url(#cf-blur)" opacity="0.8">
        <rect x="120" y="140" width="260" height="420" rx="16" fill="#3a3f4b" />
        <rect x="150" y="180" width="200" height="40" rx="6" fill="#5b6273" />
        <rect x="150" y="250" width="160" height="40" rx="6" fill="#4c5263" />
        <rect x="1180" y="120" width="300" height="200" rx="10" fill="#202530" />
        <circle cx="1360" cy="560" r="70" fill="#2f5a3a" />
        <rect x="-420" y="200" width="300" height="360" rx="14" fill="#2d3340" />
        <rect x="1720" y="160" width="260" height="300" rx="14" fill="#343a47" />
      </g>
      <rect x="-800" width="3200" height="900" fill="url(#cf-lamp)" />
    </g>
    <g transform="translate({drift * 1600} 0)">
      <g class="person">
        <path d="M470 900c20-190 150-300 330-300s310 110 330 300z" fill="url(#cf-shirt)" />
        <rect x="745" y="470" width="110" height="150" rx="40" fill="#6c5141" />
        <ellipse cx="800" cy="380" rx="128" ry="158" fill="url(#cf-skin)" />
        <path d="M672 360c0-120 60-190 130-190s128 60 128 180c-20-60-60-100-128-100s-108 40-130 110z" fill="#1d1a18" />
        <ellipse cx="755" cy="395" rx="9" ry="6" fill="#2a211c" /><ellipse cx="845" cy="395" rx="9" ry="6" fill="#2a211c" />
      </g>
    </g>
  </svg>
</div>

<style>
  .feed { position: absolute; inset: 0; overflow: hidden; background: #101114; }
  svg { width: 100%; height: 100%; display: block; }
  .person { transform-origin: 800px 900px; animation: breathe 5s ease-in-out infinite; }
  @keyframes breathe { 50% { transform: translateY(-4px) rotate(-0.4deg); } }
  .paused svg { filter: grayscale(1) brightness(0.4); }
  .paused .person { animation: none; }
</style>
