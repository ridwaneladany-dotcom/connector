<script lang="ts">
  // Applique une LUT 3D (WebGL2) à une source (canvas ou vidéo) et affiche le résultat par-dessus.
  // La source reste en place (masquée) : on lit ses pixels à chaque image.
  import { onDestroy } from "svelte";
  import type { Lut } from "./lut.svelte";

  let { source, lut, intensity = 1, fit = "cover" }: { source: HTMLCanvasElement | HTMLVideoElement | null; lut: Lut | null; intensity?: number; fit?: "cover" | "contain" } = $props();
  let canvas: HTMLCanvasElement | undefined = $state();
  let gl: WebGL2RenderingContext | null = null;
  let prog: WebGLProgram | null = null, srcTex: WebGLTexture | null = null, lutTex: WebGLTexture | null = null;
  let uIntensity: WebGLUniformLocation | null = null, uSize: WebGLUniformLocation | null = null;
  let loadedLut: Lut | null = null, raf = 0;

  const VS = `#version 300 es
  in vec2 p; out vec2 uv;
  void main() { uv = vec2((p.x + 1.0) * 0.5, 1.0 - (p.y + 1.0) * 0.5); gl_Position = vec4(p, 0.0, 1.0); }`;
  const FS = `#version 300 es
  precision highp float; precision highp sampler3D;
  in vec2 uv; out vec4 o;
  uniform sampler2D src; uniform sampler3D lut; uniform float intensity; uniform float size;
  void main() {
    vec3 c = texture(src, uv).rgb;
    vec3 coord = c * ((size - 1.0) / size) + 0.5 / size; // centre des cellules
    vec3 g = texture(lut, coord).rgb;
    o = vec4(mix(c, g, intensity), 1.0);
  }`;

  function init() {
    gl = canvas!.getContext("webgl2", { premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) return;
    const sh = (t: number, s: string) => { const x = gl!.createShader(t)!; gl!.shaderSource(x, s); gl!.compileShader(x); return x; };
    prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    srcTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    lutTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, lutTex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    gl.uniform1i(gl.getUniformLocation(prog, "src"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "lut"), 1);
    uIntensity = gl.getUniformLocation(prog, "intensity"); uSize = gl.getUniformLocation(prog, "size");
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!canvas || !source || !lut) return;
    if (!gl) init();
    if (!gl) return;
    const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
    const h = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    if (loadedLut !== lut) {
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, lutTex);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, lut.size, lut.size, lut.size, 0, gl.RGB, gl.FLOAT, lut.data);
      gl.uniform1f(uSize, lut.size); loadedLut = lut;
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.uniform1f(uIntensity, intensity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  raf = requestAnimationFrame(frame);
  onDestroy(() => cancelAnimationFrame(raf));
</script>

{#if lut}<canvas bind:this={canvas} style="object-fit:{fit}"></canvas>{/if}

<style>
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
</style>
