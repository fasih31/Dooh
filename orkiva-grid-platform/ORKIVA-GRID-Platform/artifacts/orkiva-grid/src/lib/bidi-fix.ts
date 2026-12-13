/**
 * In the Arabic app, some text still comes from the server in English (names, notes,
 * check findings). Inside a right-to-left page, English sentences show their full
 * stops and numbers on the wrong side. This marks each such English-only piece of
 * text as "auto" direction, so it reads left to right inside the Arabic layout.
 * Text with any Arabic in it is left alone.
 */
const ARABIC = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
const LATIN = /[A-Za-z]/;
const SKIP = new Set(["SCRIPT", "STYLE", "INPUT", "TEXTAREA", "SELECT", "OPTION", "SVG", "CODE", "PRE"]);

function mark(root: ParentNode) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    if (!LATIN.test(text)) continue;
    const el = node.parentElement;
    if (!el || SKIP.has(el.tagName) || el.hasAttribute("dir") || el.isContentEditable) continue;
    const whole = el.textContent ?? "";
    if (!ARABIC.test(whole)) el.setAttribute("dir", "auto");
  }
}

/** Starts watching the page; returns a function that stops it. */
export function startBidiFix(root: HTMLElement): () => void {
  let queued = false;
  const run = () => { queued = false; mark(root); };
  run();
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    window.requestAnimationFrame(run);
  });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  return () => observer.disconnect();
}
