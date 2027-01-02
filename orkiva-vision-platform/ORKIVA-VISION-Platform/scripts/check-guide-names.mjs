// Checks that every button and page the guides and help answers name is on a screen today.
// English: a capitalised name after "press", "open", "under" and the like must be a text in the
// website's source. Arabic: every «name» must be a translation the website uses, of a text the
// English side of the same line also names.
// Run: node scripts/check-guide-names.mjs
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const src = resolve(root, "artifacts/orkiva-vision/src");
const read = (path) => readFileSync(resolve(src, path), "utf8");

// A label may carry more on screen than the guides say: a count, a colon, a question mark.
const plain = (text) => text.replace(/ \(\{\w+\}\)$/, "").replace(/[:?؟]$/, "").trim();

const shown = new Set();
const arabic = new Map();
const addArabic = (en, ar) => arabic.set(plain(ar), [...(arabic.get(plain(ar)) ?? []), plain(en)]);
for (const file of readdirSync(src, { recursive: true })) {
  if (!/\.tsx?$/.test(file) || file.includes(".test.")) continue;
  const text = read(file);
  for (const pattern of [/"((?:[^"\\\n]|\\.)+)"/g, /'((?:[^'\\\n]|\\.)+)'/g, />([^<>{}]+)</g, /(?:\(|: |\? )'((?:[^'\\\n]|\\.)+)'/g]) {
    for (const match of text.matchAll(pattern)) shown.add(plain(match[1].replace(/\\(.)/g, "$1").trim()));
  }
  for (const match of text.matchAll(/label: '([^']+)', labelAr: '([^']+)'/g)) addArabic(match[1], match[2]);
}
for (const file of ["lib/site-ar.json", ...readdirSync(resolve(src, "lib/app-ar")).filter((name) => name.endsWith(".json") && name !== "help.json").map((name) => `lib/app-ar/${name}`)]) {
  for (const [en, ar] of Object.entries(JSON.parse(read(file)))) if (typeof ar === "string") addArabic(en, ar);
}

/** Every text in a guide file, by where it stands, so the two languages can be read side by side. */
const lines = (value, at = "", out = {}) => {
  if (typeof value === "string") out[at] = value;
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) if (!["id", "href", "path", "words", "link", "video", "about", "title", "label", "q"].includes(key)) lines(item, `${at}/${item?.id ?? key}`, out);
  return out;
};
const english = lines(JSON.parse(read("lib/guides.json")));
const inArabic = lines(JSON.parse(read("lib/guides.ar.json")));
const answers = Object.assign({}, ...readdirSync(resolve(src, "lib/app-ar")).map((name) => JSON.parse(read(`lib/app-ar/${name}`))));
const assistant = readFileSync(resolve(root, "artifacts/api-server/src/marketplace/assistant.ts"), "utf8");
for (const [, id, text] of assistant.matchAll(/\{ id: "([^"]+)", spaces.*?answer: ("(?:[^"\\]|\\.)*")/g)) {
  english[`help/${id}`] = JSON.parse(text);
  inArabic[`help/${id}`] = answers[JSON.parse(text)] ?? "";
}

// Names of things, not of anything on a screen.
const NOT_ON_SCREEN = /^(ORKIVA('s)?|UAE|AED|SAR|QAR|VAT|QR|CSV|PDF|CO₂|WebP|WebM|Saudi|Qatar|Arabic|English|Government|Super Admin|In)(?!\w)/;
const problems = [];
for (const [at, text] of Object.entries(english)) {
  for (const match of text.matchAll(/\b(?:[Pp]ress(?:es)?|[Oo]pens?|[Uu]nder|[Cc]hoose|[Tt]ick|says|beside|[Uu]se|or|and|then|[Ii]n|[Tt]he|for) (?=[A-Z])/g)) {
    const words = text.slice(match.index + match[0].length).split(/\s+/).slice(0, 16);
    if (NOT_ON_SCREEN.test(words.join(" "))) continue;
    const found = words.some((_, n) => { const name = words.slice(0, words.length - n).join(" "); return shown.has(plain(name)) || shown.has(plain(name.replace(/[.,;:"]+$/, "")))
      || shown.has(plain(name.replace(/\)?[.,;:"]+$/, ""))); });
    if (!found) problems.push(`${at}: no "${words.slice(0, 5).join(" ")}…" on any screen`);
  }
  const ar = inArabic[at];
  if (!ar) { problems.push(`${at}: no Arabic`); continue; }
  for (const [, name] of ar.matchAll(/«([^»]+)»/g)) {
    // Sample briefs and ad names are in the same marks; they hold a number or a colon.
    if (/[\d:]/.test(name) && !arabic.has(plain(name)) || name === "English" || name === "العربية") continue;
    const meant = arabic.get(plain(name));
    if (!meant) problems.push(`${at}: «${name}» is not a translation in use`);
    else if (!meant.some((en) => text.toLowerCase().includes(en.toLowerCase()))) problems.push(`${at}: «${name}» stands for "${meant[0]}", which the English doesn't name`);
  }
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`Names checked in ${Object.keys(english).length} texts of the guides and help answers.`);
