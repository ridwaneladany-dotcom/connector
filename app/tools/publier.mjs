// Publie une nouvelle version de Connector dans le dossier Installeur/ du projet.
//   npm run publier -- "Ce qui change"            → version suivante (0.2.0 → 0.2.1)
//   npm run publier -- "Ce qui change" --mineure  → 0.2.0 → 0.3.0
// L'app installée voit la nouvelle version (au démarrage puis toutes les 30 min) et propose « Mettre à jour ».
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, readdirSync, rmSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(app, "..", "Installeur");
const args = process.argv.slice(2);
const notes = args.find((a) => !a.startsWith("--")) ?? "";
const minor = args.includes("--mineure");
const noBump = args.includes("--sans-version"); // reconstruit la version actuelle

const conf = join(app, "src-tauri", "tauri.conf.json"), pkg = join(app, "package.json"), cargo = join(app, "src-tauri", "Cargo.toml");
const cur = JSON.parse(readFileSync(conf, "utf8")).version;
const [ma, mi, pa] = cur.split(".").map(Number);
const next = noBump ? cur : minor ? `${ma}.${mi + 1}.0` : `${ma}.${mi}.${pa + 1}`;
const setVersion = (file, re, rep) => writeFileSync(file, readFileSync(file, "utf8").replace(re, rep));
setVersion(conf, /"version":\s*"[^"]+"/, `"version": "${next}"`);
setVersion(pkg, /"version":\s*"[^"]+"/, `"version": "${next}"`);
setVersion(cargo, /^version = "[^"]+"/m, `version = "${next}"`);
console.log(`Version ${cur} → ${next}`);

const env = { ...process.env, PATH: `${join(homedir(), ".cargo", "bin")};${process.env.PATH}` };
execSync("npm run tauri build", { cwd: app, stdio: "inherit", env });

const setup = join(app, "src-tauri", "target", "release", "bundle", "nsis", `Connector_${next}_x64-setup.exe`);
if (!existsSync(setup)) throw new Error(`Installeur introuvable : ${setup}`);
mkdirSync(out, { recursive: true });
const name = `Connector_${next}_setup.exe`;
copyFileSync(setup, join(out, name));
writeFileSync(join(out, "latest.json"), JSON.stringify({ version: next, file: name, notes, date: new Date().toISOString() }, null, 2));
// on garde la nouvelle version et la précédente (retour arrière possible), pas plus
const old = readdirSync(out).filter((f) => /^Connector_.*_setup\.exe$/.test(f) && f !== name)
  .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
for (const f of old.slice(1)) rmSync(join(out, f));
console.log(`\nPublié : Installeur/${name}${notes ? ` — ${notes}` : ""}`);
