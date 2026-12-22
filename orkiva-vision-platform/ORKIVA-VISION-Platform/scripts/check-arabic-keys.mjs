// Checks that every t()/tf() text in the web app has an Arabic version in
// src/lib/site-ar.json or src/lib/app-ar/*.json. Brand names stay as they are.
// Usage: node scripts/check-arabic-keys.mjs  (exits 1 when something is missing)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, "artifacts/orkiva-vision/src");
const KEEP_AS_IS = new Set(["ORKIVA", "Orkiva", "GRID", "Grid", "VISION", "Vision", "ORKIVA VISION", "security.txt"]);

const dict = JSON.parse(fs.readFileSync(path.join(src, "lib/site-ar.json"), "utf8"));
const dir = path.join(src, "lib/app-ar");
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  try { Object.assign(dict, JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))); }
  catch (e) { console.log(`Bad JSON in app-ar/${f}: ${e.message}`); process.exitCode = 1; }
}
const norm = (s) => s.replace(/\s+/g, " ").trim();
const escape = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patterns = Object.keys(dict).filter((k) => /\{\w+\}/.test(k))
  .map((k) => new RegExp("^" + k.split(/(\{\w+\})/).map((p) => (/^\{\w+\}$/.test(p) ? "(.+?)" : escape(p))).join("") + "$"));

function files(dirPath) {
  return fs.readdirSync(dirPath, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) return entry.name === "app-ar" ? [] : files(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

let missing = 0;
let total = 0;
for (const file of files(src)) {
  const code = fs.readFileSync(file, "utf8");
  const re = /\bt[f]?\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`((?:[^`\\$]|\\.)*)`)/g;
  const seen = new Set();
  let m;
  while ((m = re.exec(code))) {
    const key = norm((m[1] ?? m[2] ?? m[3]).replace(/\\(["'`\\])/g, "$1").replace(/\\n/g, "\n"));
    if (!key || seen.has(key) || KEEP_AS_IS.has(key)) continue;
    seen.add(key);
    total++;
    if (dict[key] === undefined && !patterns.some((p) => p.test(key))) {
      missing++;
      console.log(`${path.relative(src, file)}: ${key}`);
    }
  }
}
console.log(`Checked ${total} texts, ${missing} without Arabic`);
if (missing) process.exitCode = 1;
