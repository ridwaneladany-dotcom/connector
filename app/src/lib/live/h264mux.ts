// Écrit le flux H.264 reçu de l'iPhone (Annex B) dans un MP4 fragmenté, SANS ré-encodage :
// la qualité est exactement celle du flux, aucun calcul lourd sur le PC, et le fichier est prêt
// dès l'arrêt de la prise (envoyé au fil de l'eau via `onData`).
import { Muxer, StreamTarget } from "mp4-muxer";

/** Découpe un flux Annex B en unités NAL (sans les codes de début 00 00 01 / 00 00 00 01). */
function splitNals(b: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let i = 0, start = -1;
  while (i + 2 < b.length) {
    if (b[i] === 0 && b[i + 1] === 0 && (b[i + 2] === 1 || (b[i + 2] === 0 && b[i + 3] === 1))) {
      if (start >= 0) out.push(b.subarray(start, i));
      i += b[i + 2] === 1 ? 3 : 4;
      start = i;
    } else i++;
  }
  if (start >= 0) out.push(b.subarray(start));
  return out.filter((n) => n.length);
}

/** Construit l'enregistrement avcC (description du décodeur) à partir des SPS / PPS. */
function avcC(sps: Uint8Array, pps: Uint8Array) {
  const d = new Uint8Array(11 + sps.length + pps.length);
  d.set([1, sps[1], sps[2], sps[3], 0xff, 0xe1, sps.length >> 8, sps.length & 0xff], 0);
  d.set(sps, 8);
  d.set([1, pps.length >> 8, pps.length & 0xff], 8 + sps.length);
  d.set(pps, 11 + sps.length);
  return d;
}

export class H264Mp4Writer {
  #muxer: Muxer<StreamTarget> | null = null;
  #t0 = 0;
  #last = -1;
  #described = false;
  frames = 0;
  startedAt = 0; // horloge du PC (ms) de la première image = synchro avec l'écran
  lastAt = 0;    // heure de la dernière image (ms) : sert à mesurer les images/s réelles
  width: number;
  height: number;

  constructor(width: number, height: number, onData: (data: Uint8Array, position: number) => void) {
    this.width = width; this.height = height;
    this.#muxer = new Muxer({
      target: new StreamTarget({ onData }),
      video: { codec: "avc", width, height, frameRate: 30 },
      fastStart: "fragmented",
      minFragmentDuration: 1,
      firstTimestampBehavior: "offset",
    });
  }

  /** `cap` = heure de capture de l'image sur l'horloge du PC (ms). Retourne false si le paquet est ignoré. */
  push(data: Uint8Array, key: boolean, cap: number): boolean {
    if (!this.#muxer) return false;
    if (!this.frames && !key) return false; // le fichier doit commencer par une image clé
    const nals = splitNals(data);
    const body = nals.filter((n) => { const t = n[0] & 0x1f; return t !== 7 && t !== 8 && t !== 9; });
    if (!body.length) return false;
    let meta: EncodedVideoChunkMetadata | undefined;
    if (!this.#described) {
      const sps = nals.find((n) => (n[0] & 0x1f) === 7), pps = nals.find((n) => (n[0] & 0x1f) === 8);
      if (!sps || !pps) return false;
      const codec = "avc1." + [...sps.subarray(1, 4)].map((x) => x.toString(16).padStart(2, "0")).join("");
      meta = { decoderConfig: { codec, codedWidth: this.width, codedHeight: this.height, description: avcC(sps, pps) } };
      this.#described = true;
    }
    // AVCC : chaque NAL précédée de sa longueur sur 4 octets
    const size = body.reduce((a, n) => a + 4 + n.length, 0);
    const avcc = new Uint8Array(size);
    let o = 0;
    for (const n of body) { new DataView(avcc.buffer).setUint32(o, n.length); avcc.set(n, o + 4); o += 4 + n.length; }

    const now = cap > 0 ? cap : Date.now();
    if (!this.frames) { this.#t0 = now; this.startedAt = now; }
    this.lastAt = now;
    let ts = Math.round((now - this.#t0) * 1000); // µs
    if (ts <= this.#last) ts = this.#last + 1000; // horodatage strictement croissant
    this.#last = ts;
    this.#muxer.addVideoChunkRaw(avcc, key ? "key" : "delta", ts, 33_333, meta);
    this.frames++;
    return true;
  }

  finish() { this.#muxer?.finalize(); this.#muxer = null; }
}
