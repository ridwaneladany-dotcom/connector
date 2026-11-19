export function duration(sec: number): string {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export function chrono(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

export function timecode(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60), r = s - m * 60;
  return `${String(m).padStart(2, "0")}:${r.toFixed(1).padStart(4, "0")}`;
}

export function size(bytes: number): string {
  if (bytes >= 1e9) return (bytes / 1e9).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " Go";
  if (bytes >= 1e6) return Math.round(bytes / 1e6) + " Mo";
  return Math.round(bytes / 1e3) + " Ko";
}

export function relativeDate(d: Date): string {
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(d)) / 86400000);
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (days <= 0) return `Aujourd'hui, ${time}`;
  if (days === 1) return `Hier, ${time}`;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) + `, ${time}`;
}
