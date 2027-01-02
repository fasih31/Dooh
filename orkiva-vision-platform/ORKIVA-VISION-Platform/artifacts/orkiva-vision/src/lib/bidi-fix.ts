import { arabicFor } from "@/lib/site-lang";
import { arabicDates } from "@/lib/date-text";

/**
 * In the Arabic app, some text arrives from the server in English (summaries, check
 * results, error messages). This looks at the text on the page as it appears:
 * - English text that has an Arabic version is shown in Arabic;
 * - English text with no Arabic version (names, notes people wrote) keeps its own
 *   direction, so its full stops and numbers sit on the right side;
 * - English dates and times in any text ("20 Dec 2026, 06:00", "6:30 PM") are shown
 *   in Arabic ("20 ديسمبر 2026، 06:00", "6:30 م"); see arabicDates in lib/date-text.
 * Text with any Arabic in it is left alone. Form fields are never touched.
 */
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const LATIN = /[A-Za-z]/;
/** A currency code and its amount, not already kept apart by a left-to-right isolate. */
const MONEY = /(?<!\u2066)\b(?:AED|SAR|QAR|USD)[\s\u00a0]?-?\d[\d,]*(?:\.\d+)?/g;
const SKIP = new Set(["SCRIPT", "STYLE", "INPUT", "TEXTAREA", "SELECT", "OPTION", "SVG", "CODE", "PRE", "KBD"]);
/**
 * Lets English text read left to right. On a whole box (a table cell, a paragraph, an amount) changing "dir" would
 * also move its padding and its side of the column, so there only the text inside changes (see index.css) and the
 * box stays lined up with the Arabic around it.
 */
function ownDirection(el: HTMLElement) {
  // A screen reader then reads it with its English voice, not the page's Arabic one.
  if (!el.lang) el.lang = "en";
  const style = window.getComputedStyle(el);
  if (style.display.startsWith("inline")) { el.setAttribute("dir", "auto"); return; }
  el.setAttribute("data-own-direction", style.textAlign === "start" || style.textAlign === "" ? "start" : "");
}

/** Text this module wrote, so a change it made is not looked at again. */
const written = new WeakMap<Text, string>();

function look(node: Text) {
  const text = node.nodeValue ?? "";
  if (!LATIN.test(text) || written.get(node) === text) return;
  const el = node.parentElement;
  if (!el || SKIP.has(el.tagName) || el.isContentEditable || el.closest("[data-no-translate],[contenteditable=true]")) return;
  const write = (next: string) => {
    written.set(node, next);
    node.nodeValue = next;
  };
  if (!ARABIC.test(text)) {
    const arabic = arabicFor(text);
    if (arabic) {
      const lead = /^\s*/.exec(text)?.[0] ?? "";
      const trail = /\s*$/.exec(text)?.[0] ?? "";
      write(lead + arabicDates(arabic) + trail);
      return;
    }
  }
  // Looked at before the dates change, so English text keeps its own direction.
  const english = !el.hasAttribute("dir") && !el.hasAttribute("data-own-direction") && !ARABIC.test(el.textContent ?? "");
  let dated = arabicDates(text);
  // An amount inside an Arabic sentence ("AED 180 من المالكين") is kept as one left-to-right unit,
  // so the currency stays before the number instead of flipping to "180 AED".
  if (ARABIC.test(dated)) dated = dated.replace(MONEY, (amount) => `\u2066${amount}\u2069`);
  if (dated !== text) write(dated);
  if (english) ownDirection(el);
}

function scan(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) { look(root as Text); return; }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) look(node as Text);
}

/** Starts watching the page; returns a function that stops it. */
export function startBidiFix(root: HTMLElement): () => void {
  let pending = new Set<Node>();
  let queued = false;
  const run = () => {
    queued = false;
    const batch = pending;
    pending = new Set();
    for (const node of batch) if (node.isConnected) scan(node);
  };
  scan(root);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") pending.add(record.target);
      else record.addedNodes.forEach((node) => pending.add(node));
    }
    if (!queued && pending.size) { queued = true; window.requestAnimationFrame(run); }
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  return () => observer.disconnect();
}
