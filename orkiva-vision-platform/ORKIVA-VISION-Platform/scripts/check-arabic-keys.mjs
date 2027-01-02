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
// The website's own pages load site-ar.json alone, so a text found only in app-ar would show in English there.
const siteDict = JSON.parse(fs.readFileSync(path.join(src, "lib/site-ar.json"), "utf8"));
const PUBLIC = /^(?:pages\/(?:site-|public-|premium-public|auth|account-pages)|components\/(?:join-link|demo-role-picker|site-))[\w-]*\.tsx$/;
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
const sitePatterns = Object.keys(siteDict).filter((k) => /\{\w+\}/.test(k)).map((k) => new RegExp("^" + k.split(/\{\w+\}/).map(escape).join("(.+?)") + "$"));
for (const file of files(src)) {
  const name = path.relative(src, file).split(path.sep).join("/");
  if (!PUBLIC.test(name)) continue;
  const seen = new Set();
  // Both sides of t(open ? "One" : "Two") count, not only a plain t("One").
  for (const call of fs.readFileSync(file, "utf8").matchAll(/\btf?\(([^()]*)\)/g)) {
    for (const part of call[1].matchAll(/"((?:[^"\\]|\\.)+)"/g)) {
      const key = norm(part[1].replace(/\\(["'`\\])/g, "$1"));
      if (seen.has(key) || !/^[A-Z]/.test(key) || /^[A-Z]{2}$/.test(key) || KEEP_AS_IS.has(key)) continue;
      seen.add(key);
      total++;
      if (siteDict[key] === undefined && !sitePatterns.some((p) => p.test(key))) { missing++; console.log(`${name} (website): ${key}`); }
    }
  }
}
console.log(`Checked ${total} texts, ${missing} without Arabic`);
if (missing) process.exitCode = 1;
