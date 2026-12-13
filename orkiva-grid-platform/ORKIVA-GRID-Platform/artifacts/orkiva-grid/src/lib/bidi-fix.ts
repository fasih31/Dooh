import { arabicFor } from "@/lib/site-lang";

/**
 * In the Arabic app, some text arrives from the server in English (summaries, check
 * results, error messages). This looks at the text on the page as it appears:
 * - English text that has an Arabic version is shown in Arabic;
 * - English text with no Arabic version (names, notes people wrote) is marked as
 *   "auto" direction, so its full stops and numbers sit on the right side.
 * Text with any Arabic in it is left alone. Form fields are never touched.
 */
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const LATIN = /[A-Za-z]/;
const SKIP = new Set(["SCRIPT", "STYLE", "INPUT", "TEXTAREA", "SELECT", "OPTION", "SVG", "CODE", "PRE", "KBD"]);
/** Text this module wrote, so a change it made is not looked at again. */
const written = new WeakMap<Text, string>();

function look(node: Text) {
  const text = node.nodeValue ?? "";
  if (!LATIN.test(text) || written.get(node) === text) return;
  const el = node.parentElement;
  if (!el || SKIP.has(el.tagName) || el.isContentEditable || el.closest("[data-no-translate],[contenteditable=true]")) return;
  if (!ARABIC.test(text)) {
    const arabic = arabicFor(text);
    if (arabic) {
      const lead = /^\s*/.exec(text)?.[0] ?? "";
      const trail = /\s*$/.exec(text)?.[0] ?? "";
      const next = lead + arabic + trail;
      written.set(node, next);
      node.nodeValue = next;
      return;
    }
  }
  if (!el.hasAttribute("dir") && !ARABIC.test(el.textContent ?? "")) el.setAttribute("dir", "auto");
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
