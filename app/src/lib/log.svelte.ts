// Journal de Connector : visible dans Préférences → Journal, et écrit sur le disque (connector.log)
// pour qu'on puisse diagnostiquer un problème après coup.
export interface LogLine { t: number; level: "info" | "warn" | "error"; msg: string }

class Journal {
  lines = $state<LogLine[]>([]);
  push(level: LogLine["level"], msg: string) {
    const line = { t: Date.now(), level, msg };
    this.lines = [...this.lines.slice(-299), line];
    (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(`[Connector] ${msg}`);
    fetch("http://localhost:8080/api/log", { method: "POST", body: `${new Date(line.t).toISOString()} ${level.toUpperCase()} ${msg}` }).catch(() => {});
  }
  get text() {
    return this.lines.map((l) => `${new Date(l.t).toLocaleTimeString("fr-FR")}.${String(l.t % 1000).padStart(3, "0")}  ${l.level.padEnd(5)}  ${l.msg}`).join("\n");
  }
}
export const journal = new Journal();
export const log = (level: LogLine["level"], msg: string) => journal.push(level, msg);

if (typeof window !== "undefined") {
  window.addEventListener("error", (e) => log("error", `${e.message} (${e.filename?.split("/").pop()}:${e.lineno})`));
  window.addEventListener("unhandledrejection", (e) => log("error", `Promesse rejetée : ${(e.reason as Error)?.message ?? e.reason}`));
}
