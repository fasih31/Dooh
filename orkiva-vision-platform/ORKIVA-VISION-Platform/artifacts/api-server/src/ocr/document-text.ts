import { createRequire } from "node:module";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { logger } from "../lib/logger";
import { mediaFacts } from "../marketplace/brand-safety";

/**
 * Reads the words on a permit or company document, on the platform itself.
 *
 * - A PDF made on a computer already holds its text, so that is read first.
 * - A photo, or a scanned PDF (which holds a JPEG of each page), goes through
 *   Tesseract OCR in English and Arabic. Tesseract runs inside this server from
 *   files installed with it: nothing is downloaded and nothing is sent anywhere.
 * - One page at a time, with a time limit, so a busy moment never slows the
 *   rest of the platform. Set ORKIVA_OCR=off to switch it off.
 * The words only ever fill in suggestions; a person always checks them.
 */

export type DocumentText = { text: string; source: "pdf" | "ocr" | "none"; note?: string };

const LANGS = ["eng", "ara"] as const;
const OCR_TIMEOUT_MS = Number(process.env.ORKIVA_OCR_TIMEOUT_MS) || 30_000;
const IDLE_MS = 2 * 60_000;
const MAX_QUEUE = 4;
const MAX_PAGES = 2;

export function ocrEnabled(): boolean {
  return process.env["ORKIVA_OCR"]?.trim().toLowerCase() !== "off";
}

type Worker = { recognize(image: Buffer): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> };
let worker: Promise<Worker> | null = null;
let idleTimer: NodeJS.Timeout | null = null;
let chain: Promise<unknown> = Promise.resolve();
let waiting = 0;

/** The language files ship in @tesseract.js-data; Tesseract wants them side by side in one folder. */
function languageFolder(): string {
  const require = createRequire(import.meta.url);
  const folder = path.join(tmpdir(), "orkiva-ocr-languages");
  mkdirSync(folder, { recursive: true });
  for (const lang of LANGS) {
    const target = path.join(folder, `${lang}.traineddata.gz`);
    if (existsSync(target)) continue;
    const source = path.join(path.dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`)), "4.0.0_best_int", `${lang}.traineddata.gz`);
    copyFileSync(source, target);
  }
  return folder;
}

async function startWorker(): Promise<Worker> {
  const { createWorker } = await import("tesseract.js");
  return createWorker([...LANGS], 1, { langPath: languageFolder(), cachePath: path.join(tmpdir(), "orkiva-ocr-cache"), cacheMethod: "none", gzip: true }) as unknown as Promise<Worker>;
}

function stopWhenIdle() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => void stopOcr(), IDLE_MS);
  idleTimer.unref?.();
}

/** Frees the OCR engine's memory; it starts again on the next document. */
export async function stopOcr(): Promise<void> {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
  const current = worker;
  worker = null;
  if (current) await current.then((w) => w.terminate()).catch(() => undefined);
}

class OcrBusy extends Error {}

/** One image through OCR, queued behind any other, with a time limit. */
async function recognize(image: Buffer): Promise<string> {
  if (waiting >= MAX_QUEUE) throw new OcrBusy("busy");
  waiting += 1;
  const run = chain.then(async () => {
    worker ??= startWorker();
    const engine = await worker;
    let timer: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        engine.recognize(image),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), OCR_TIMEOUT_MS); }),
      ]);
      return result.data.text;
    } catch (error) {
      // A stuck or failed engine is thrown away, so the next document starts clean.
      await stopOcr();
      throw error;
    } finally {
      if (timer) clearTimeout(timer);
      stopWhenIdle();
    }
  });
  chain = run.catch(() => undefined);
  try { return await run; } finally { waiting -= 1; }
}

/** The JPEG pages inside a scanned PDF, largest first. Scanners save each page as one JPEG stream. */
export function scannedPages(bytes: Buffer): Buffer[] {
  const raw = bytes.toString("latin1");
  const pages: Buffer[] = [];
  let from = 0;
  // One pass: from each mention of the JPEG filter to the data that follows it. Its picture starts within a short dictionary.
  for (let budget = 20; budget > 0; budget--) {
    const mark = raw.indexOf("/DCTDecode", from);
    if (mark < 0) break;
    from = mark + 10;
    const head = raw.slice(mark, mark + 1_200);
    const open = /stream\r?\n/.exec(head);
    if (!open) continue;
    const start = mark + open.index + open[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    let page = bytes.subarray(start, end);
    while (page.length && (page[page.length - 1] === 0x0a || page[page.length - 1] === 0x0d)) page = page.subarray(0, page.length - 1);
    if (page.length > 2_000 && page[0] === 0xff && page[1] === 0xd8) pages.push(page);
    from = end;
  }
  return pages.sort((a, b) => b.length - a.length).slice(0, MAX_PAGES);
}

/** The most a picture may hold to be read. A phone's 24-megapixel photo fits; a small file that opens into gigabytes doesn't. */
const MAX_PIXELS = 30_000_000;
/** True when a picture says how big it is and that is small enough to open. */
function sizeIsSafe(image: Buffer): boolean {
  const mime = image[0] === 0xff ? "image/jpeg" : image[0] === 0x89 ? "image/png" : "image/webp";
  const { width, height } = mediaFacts(image, mime);
  return Boolean(width && height && width * height <= MAX_PIXELS && width <= 12_000 && height <= 12_000);
}

/** Arabic-Indic and Persian digits as 0-9, so numbers and dates read the same in either script. */
export function westernDigits(text: string): string {
  return text.replace(/[\u0660-\u0669]/gu, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06f0-\u06f9]/gu, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const remembered = new Map<string, DocumentText>();
/** Results by file, so a reviewer's list doesn't read the same photo again. A busy or failed read is not kept. */
function remember(key: string, value: DocumentText): DocumentText {
  remembered.set(key, value);
  if (remembered.size > 200) remembered.delete(remembered.keys().next().value!);
  return value;
}

/**
 * The words in a document. pdfText reads a PDF's own text; anything else, or a PDF
 * with no text, is read with OCR. Never throws: a document it can't read gives
 * source "none" and a note the person can act on.
 */
export async function documentText(file: { mime: string; bytes: Buffer }, pdfText: (bytes: Buffer) => string): Promise<DocumentText> {
  const key = createHash("sha256").update(file.bytes).digest("hex");
  const known = remembered.get(key);
  if (known) return known;
  const isPdf = file.mime === "application/pdf";
  const own = isPdf ? westernDigits(pdfText(file.bytes)) : "";
  if (own.trim().length >= 20) return remember(key, { text: own, source: "pdf" });
  const images = isPdf ? scannedPages(file.bytes) : [file.bytes];
  // A PDF with only a little text and no scanned pages: use what it has.
  if (own.trim() && (!images.length || !ocrEnabled())) return remember(key, { text: own, source: "pdf" });
  if (!images.length) return { text: "", source: "none", note: "This PDF has no text to read, so it may be a scan saved in a form that can't be read." };
  if (!ocrEnabled()) return { text: "", source: "none", note: "Reading photos and scans is switched off here." };
  const safe = images.filter(sizeIsSafe);
  if (!safe.length) return { text: "", source: "none", note: "This picture is too large to be read automatically. Send a photo under 30 megapixels." };
  try {
    const parts: string[] = [];
    for (const image of safe) parts.push(await recognize(image));
    const text = westernDigits(parts.join("\n")).replace(/[ \t]+/g, " ").slice(0, 20_000);
    return remember(key, text.trim() ? { text, source: "ocr" } : { text: "", source: "none", note: "No words could be read in this file. A sharper, straight photo usually works." });
  } catch (error) {
    if (error instanceof OcrBusy) return { text: "", source: "none", note: "Many documents are being read right now, so try again in a minute." };
    logger.warn({ event: "ocr.failed", err: error }, "OCR could not read a document");
    return { text: "", source: "none", note: "This file couldn't be read automatically." };
  }
}
