import fs from "node:fs";

const source = fs.readFileSync(
  "C:/Users/pc/dooh/hfd-previews/orkiva-premium-all-pages-hfd.html",
  "utf8",
);

const panels = [...source.matchAll(/<section class="pa-page[^"]*" data-pa-page="([^"]+)"/g)].map(
  (match) => match[1],
);
const headings = [...source.matchAll(/<h2 class="pa-display">([\s\S]*?)<\/h2>/g)].map(
  (match) => match[1].replace(/<[^>]+>/g, ""),
);

const checks = {
  bytes: Buffer.byteLength(source),
  panels,
  uniquePanels: new Set(panels).size,
  headings: headings.length,
  uniqueHeadings: new Set(headings).size,
  embeddedImages: (source.match(/data:image\/jpeg;base64,/g) ?? []).length,
  reducedMotion: source.includes("prefers-reduced-motion"),
  tabletRule: source.includes("@media(max-width:820px)"),
  mobileRule: source.includes("@media(max-width:480px)"),
  hasNetworkCalls: /\b(fetch|XMLHttpRequest|WebSocket)\b/.test(source),
  isFragment: !/<(?:!doctype|html|body)\b/i.test(source),
};

console.log(JSON.stringify(checks, null, 2));

if (
  checks.bytes >= 1_000_000 ||
  checks.uniquePanels !== 12 ||
  checks.uniqueHeadings !== 12 ||
  checks.embeddedImages !== 5 ||
  checks.hasNetworkCalls ||
  !checks.isFragment ||
  !checks.reducedMotion ||
  !checks.tabletRule ||
  !checks.mobileRule
) {
  process.exitCode = 1;
}
