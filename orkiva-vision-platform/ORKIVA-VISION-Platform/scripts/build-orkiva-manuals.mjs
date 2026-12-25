// Writes the user manuals in docs/manuals from the same file that feeds the website's
// Guides and Support pages (artifacts/orkiva-vision/src/lib/guides.json), so they never drift.
// Run: node scripts/build-orkiva-manuals.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const content = JSON.parse(await readFile(resolve(root, "artifacts/orkiva-vision/src/lib/guides.json"), "utf8"));
const out = resolve(root, "docs/manuals");
await mkdir(out, { recursive: true });

// The live website.
const site = "https://vision.orkiva.io";
for (const guide of content.guides) {
  const lines = [`# ORKIVA VISION: ${guide.title}`, "", `For: ${guide.audience}. Last updated ${content.updated}.`, "", guide.summary, "", `Online version: ${site}${guide.path}`, "", "## Contents", ""];
  guide.sections.forEach((section, index) => lines.push(`${index + 1}. [${section.title}](#${section.id})`));
  guide.sections.forEach((section, index) => {
    lines.push("", `<a id="${section.id}"></a>`, `## ${index + 1}. ${section.title}`, "");
    if (section.intro) lines.push(section.intro, "");
    section.steps.forEach((step, n) => lines.push(`${n + 1}. ${step}`));
    if (section.tips?.length) { lines.push("", "Good to know:", ""); section.tips.forEach((tip) => lines.push(`- ${tip}`)); }
    if (section.video?.src) lines.push("", `Video: ${site}${section.video.src}`);
    if (section.links?.length) lines.push("", `Go to: ${section.links.map((link) => `[${link.label}](${site}${link.href})`).join(", ")}`);
    const questions = [...(section.faqs ?? []), ...content.faq.filter((item) => item.link === `${guide.path}#${section.id}`)];
    if (questions.length) { lines.push("", "Questions:", ""); questions.forEach((item) => lines.push(`- **${item.q}** ${item.a}`)); }
  });
  lines.push("", "## Need help?", "", `Ask the support assistant at ${site}/support, or send a message at ${site}/contact and a person will reply by email.`, "");
  await writeFile(resolve(out, `${guide.id}.md`), lines.join("\n"), "utf8");
}

const faq = ["# ORKIVA VISION: common questions", "", `Last updated ${content.updated}.`, ""];
for (const item of content.faq) faq.push(`## ${item.q}`, "", item.a, "", `More: ${site}${item.link}`, "");
await writeFile(resolve(out, "faq.md"), faq.join("\n"), "utf8");

const index = [
  "# ORKIVA VISION user manuals", "",
  `One manual for each kind of user. Last updated ${content.updated}.`, "",
  ...content.guides.map((guide) => `- [${guide.title}](${guide.id}.md): ${guide.summary}`),
  "- [Common questions](faq.md)", "",
  "These files are made from `artifacts/orkiva-vision/src/lib/guides.json`, the same file the website's Guides and Support pages use.",
  "To change a manual, edit that file and run `node scripts/build-orkiva-manuals.mjs`. Don't edit these Markdown files by hand.", "",
];
await writeFile(resolve(out, "README.md"), index.join("\n"), "utf8");
console.log(`Wrote ${content.guides.length} manuals, the FAQ and the index to docs/manuals`);
