// Chapitres YouTube (0.3.0) : liste « 00:00 Titre » à coller dans la description de la vidéo.
// Sources, par ordre de priorité :
//  1. les repères posés pendant la prise (Ctrl+Maj+M) ou dans l'éditeur ;
//  2. sinon, automatiquement, les changements de scène (Intro, Démo, Explication…).
// Règles de YouTube : le premier chapitre commence à 00:00, au moins 3 chapitres, chacun d'au moins 10 s.
import type { Take } from "$lib/sim/library.svelte";

export interface ChapterLine { t: number; name: string }

const MIN_GAP = 10;

export function chapterList(take: Take): ChapterLine[] {
  const t0 = take.trimStart, t1 = take.trimEnd;
  let raw: ChapterLine[] = (take.chapters ?? []).map((c) => ({ t: c.t, name: c.name }));
  if (!raw.length) {
    // automatique : chaque changement de scène nommée
    raw = take.segments.filter((s, i, a) => i === 0 || (s.name ?? s.layout) !== (a[i - 1].name ?? a[i - 1].layout))
      .map((s) => ({ t: s.start, name: s.name ?? "" }));
  }
  const list = raw.filter((c) => c.t >= t0 - 0.01 && c.t < t1 - MIN_GAP).map((c) => ({ t: Math.max(0, c.t - t0), name: c.name.trim() })).sort((a, b) => a.t - b.t);
  // premier chapitre à 00:00
  if (!list.length || list[0].t > 0.5) list.unshift({ t: 0, name: take.segments[0]?.name || "Introduction" });
  else list[0].t = 0;
  // chapitre trop court (< 10 s) : il est remplacé par le suivant (sauf celui de 00:00)
  const out: ChapterLine[] = [];
  for (const c of list) {
    if (!out.length || c.t - out[out.length - 1].t >= MIN_GAP) out.push(c);
    else if (out.length > 1) out[out.length - 1] = c;
  }
  // deux chapitres de suite au même nom (scène reprise) : un seul
  for (let i = out.length - 1; i > 0; i--) if (out[i].name && out[i].name === out[i - 1].name) out.splice(i, 1);
  return out.map((c, i) => ({ ...c, name: c.name || `Partie ${i + 1}` }));
}

export function stamp(t: number, long: boolean) {
  const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return long ? `${h}:${p(m)}:${p(ss)}` : `${p(m)}:${p(ss)}`;
}

/** Texte à coller dans YouTube, ou "" s'il n'y a pas assez de chapitres pour YouTube (3 minimum). */
export function chaptersText(take: Take): string {
  const list = chapterList(take);
  if (list.length < 3) return "";
  const long = take.trimEnd - take.trimStart >= 3600;
  return list.map((c) => `${stamp(c.t, long)} ${c.name}`).join("\n") + "\n";
}
