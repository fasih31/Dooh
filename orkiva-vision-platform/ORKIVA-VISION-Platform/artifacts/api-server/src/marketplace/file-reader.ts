import { inflateRawSync } from "node:zlib";
import { GovernanceError } from "../governance/service";
import type { Country } from "./countries";

/**
 * The smart file reader behind bulk screen upload.
 *
 * Owners keep their screen lists in all sorts of spreadsheets: a title row
 * above the headers, their own column names (in English or Arabic, with typos),
 * columns in any order, semicolons or tabs instead of commas, prices per week
 * or with the currency written in, sizes in feet or centimetres, dates written
 * the Gulf way, the city in place of the country. This reads all of that into
 * ORKIVA's columns and says what it read, so the owner can check it before
 * anything is added.
 *
 * Everything here is plain parsing and matching that runs inside ORKIVA. It
 * calls no outside service and uses no outside library: Excel files are read
 * with Node's own unzip, with limits so a crafted file can't use up memory.
 */

// ------------------------------------------------------------------ columns

export type Field =
  | "name" | "area" | "venue" | "country" | "building" | "street" | "latitude" | "longitude" | "coordinates"
  | "dailyAed" | "weeklyPrice" | "monthlyPrice" | "slots" | "format" | "widthM" | "heightM" | "size" | "resolution"
  | "openFrom" | "openTo" | "hours" | "spotSeconds" | "permitRef" | "permitExpiresOn"
  | "nameAr" | "areaAr" | "venueAr";

/** Column names owners use for each field, after normalising (lower case, no punctuation, no units in brackets). */
export const COLUMNS: Record<Field, string[]> = {
  name: ["name", "screen name", "screen", "site name", "site", "display name", "panel", "panel name", "board name", "asset", "asset name", "face name", "title", "اسم", "الاسم", "اسم الشاشة", "الشاشة", "اسم الموقع"],
  area: ["area", "district", "neighbourhood", "neighborhood", "zone", "community", "locality", "region", "location", "city area", "المنطقة", "الحي", "الموقع"],
  venue: ["venue", "venue type", "type", "category", "environment", "site type", "placement", "نوع المكان", "المكان", "الفئة"],
  country: ["country", "nation", "market", "الدولة", "البلد"],
  building: ["building", "building or mall", "mall", "tower", "property", "landmark", "المبنى", "المول", "البرج"],
  street: ["street", "road", "address", "street address", "الشارع", "العنوان", "الطريق"],
  latitude: ["latitude", "lat", "خط العرض"],
  longitude: ["longitude", "lng", "lon", "long", "خط الطول"],
  coordinates: ["coordinates", "coords", "gps", "lat long", "lat lng", "latlong", "latlng", "geo", "geo location", "map pin", "الإحداثيات", "الاحداثيات"],
  dailyAed: ["price per day", "price", "daily price", "daily rate", "rate", "rate per day", "day rate", "cost per day", "daily cost", "cost", "price day", "السعر", "السعر اليومي", "سعر اليوم", "التكلفة"],
  weeklyPrice: ["price per week", "weekly price", "weekly rate", "week rate", "rate per week", "cost per week", "السعر الأسبوعي"],
  monthlyPrice: ["price per month", "monthly price", "monthly rate", "month rate", "rate per month", "cost per month", "السعر الشهري"],
  slots: ["slots", "ads at once", "ad slots", "slots per loop", "spots per loop", "loop", "advertisers", "number of ads", "عدد الإعلانات", "عدد الاعلانات"],
  format: ["format", "kind", "board", "media type", "screen type", "display type", "board type", "نوع الشاشة", "نوع اللوحة"],
  widthM: ["width m", "width", "width_m", "width metres", "face width", "العرض"],
  heightM: ["height m", "height", "height_m", "height metres", "face height", "الارتفاع"],
  size: ["size", "dimensions", "dimension", "screen size", "face size", "board size", "المقاس", "الحجم", "الأبعاد", "الابعاد"],
  resolution: ["resolution", "pixels", "pixel size", "px", "screen resolution", "الدقة"],
  openFrom: ["on from", "open from", "on_from", "opens", "start time", "from time", "يبدأ"],
  openTo: ["off at", "on to", "open to", "on_to", "closes", "end time", "to time", "ينتهي"],
  hours: ["hours", "operating hours", "opening hours", "on hours", "timings", "working hours", "schedule", "ساعات التشغيل", "الساعات"],
  spotSeconds: ["spot seconds", "ad length", "spot_seconds", "seconds", "spot length", "spot duration", "ad duration", "duration", "slot length", "مدة الإعلان", "مدة الاعلان"],
  permitRef: ["permit number", "permit", "permit_number", "permit ref", "permit no", "licence", "license", "licence number", "license number", "licence no", "license no", "approval number", "رقم التصريح", "التصريح", "الترخيص", "رقم الترخيص"],
  nameAr: ["arabic name", "name arabic", "name ar", "name in arabic", "screen name arabic", "screen name ar", "arabic screen name", "الاسم بالعربية", "الاسم بالعربي", "الاسم العربي", "اسم الشاشة بالعربية", "اسم الشاشة بالعربي"],
  areaAr: ["arabic area", "area arabic", "area ar", "area in arabic", "المنطقة بالعربية", "المنطقة بالعربي"],
  venueAr: ["arabic venue", "venue arabic", "venue ar", "venue in arabic", "arabic address", "address arabic", "address ar", "المكان بالعربية", "المكان بالعربي", "العنوان بالعربية", "العنوان بالعربي"],
  permitExpiresOn: ["permit expiry", "permit expires", "permit_expiry", "permit expiry date", "expiry", "expiry date", "expires", "licence expiry", "license expiry", "valid until", "permit valid until", "انتهاء التصريح", "تاريخ الانتهاء", "تاريخ انتهاء التصريح"],
};

export const FIELD_WORDS: Record<Field, string> = {
  name: "Screen name", area: "Area", venue: "Venue", country: "Country", building: "Building", street: "Street",
  latitude: "Latitude", longitude: "Longitude", coordinates: "Latitude and longitude", dailyAed: "Price per day",
  weeklyPrice: "Price per week", monthlyPrice: "Price per month", slots: "Ads at once", format: "Format",
  widthM: "Width", heightM: "Height", size: "Width and height", resolution: "Resolution", openFrom: "On from", openTo: "Off at",
  hours: "Hours on", spotSeconds: "Ad length", permitRef: "Permit number", permitExpiresOn: "Permit expiry",
  nameAr: "Arabic name", areaAr: "Arabic area", venueAr: "Arabic address or venue",
};

/** Lower case, Western digits, no punctuation, and units in brackets taken out (they're kept as a hint). */
export function normaliseHeader(raw: string) {
  const western = toWesternDigits(raw).toLowerCase();
  const unit = /\(([^)]*)\)|\[([^\]]*)\]/u.exec(western);
  const hint = (unit?.[1] ?? unit?.[2] ?? "").trim();
  const words = western.replace(/\([^)]*\)|\[[^\]]*\]/gu, " ").replace(/[_\-./:#*،]+/gu, " ").replace(/\s+/gu, " ").trim();
  return { words, hint: `${hint} ${western}` };
}

function editDistance(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 3) return 99;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length]!;
}

export type Match = { field: Field; how: "exact" | "similar" };

/** Which field a header names, if any: the exact name, then a name inside it, then a close spelling. */
export function matchHeader(raw: string): Match | null {
  const { words } = normaliseHeader(raw);
  if (!words) return null;
  const fields = Object.keys(COLUMNS) as Field[];
  for (const field of fields) if (COLUMNS[field].includes(words)) return { field, how: "exact" };
  // "Screen name (English)", "Daily rate in AED", "Lat." and so on: the longest known name that is a whole-word part of the header.
  let best: { field: Field; length: number } | null = null;
  const padded = ` ${words} `;
  for (const field of fields) {
    for (const name of COLUMNS[field]) {
      if (name.length < 3) continue;
      if (padded.includes(` ${name} `) && (!best || name.length > best.length)) best = { field, length: name.length };
    }
  }
  if (best) return { field: best.field, how: "similar" };
  // Typos like "lattitude" or "pirce per day".
  let close: { field: Field; distance: number } | null = null;
  for (const field of fields) {
    for (const name of COLUMNS[field]) {
      if (name.length < 5) continue;
      const distance = editDistance(words, name);
      const allowed = name.length >= 9 ? 2 : 1;
      if (distance <= allowed && (!close || distance < close.distance)) close = { field, distance };
    }
  }
  return close ? { field: close.field, how: "similar" } : null;
}

// ------------------------------------------------------------------ reading the file

const MAX_CSV_BYTES = 1_000_000;
const MAX_XLSX_BYTES = 2_000_000;
const MAX_UNZIPPED = 20_000_000;
const MAX_ZIP_ENTRIES = 2_000;

export type Table = { rows: string[][]; readAs: string };

/** Splits delimited text into rows of cells: double-quoted cells with "" for a quote, and any line ending. */
export function parseDelimited(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^﻿/u, "");
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === "") { quoted = true; cell = ""; }
    else if (ch === delimiter) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

const DELIMITERS: Array<[string, string]> = [[",", "commas"], [";", "semicolons"], ["\t", "tabs"], ["|", "bars"]];

/** Which character separates the cells: the one that splits the first lines most evenly. */
export function guessDelimiter(text: string) {
  const lines = text.replace(/^﻿/u, "").split(/\r?\n/u).filter((line) => line.trim()).slice(0, 12);
  let best: [string, string] = DELIMITERS[0]!;
  let bestScore = -1;
  for (const pair of DELIMITERS) {
    const counts = lines.map((line) => line.replace(/"[^"]*"/gu, "").split(pair[0]).length - 1);
    const common = counts.filter((count) => count > 0);
    if (!common.length) continue;
    // Many cells, the same number on most lines.
    const mode = [...common].sort((a, b) => common.filter((x) => x === b).length - common.filter((x) => x === a).length)[0]!;
    const score = mode * (common.filter((count) => count === mode).length / lines.length);
    if (score > bestScore) { best = pair; bestScore = score; }
  }
  return best;
}

const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/giu, (_, code: string) => {
  if (code[0] === "#") {
    const value = code[1] === "x" || code[1] === "X" ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return Number.isFinite(value) && value > 0 && value < 0x110000 ? String.fromCodePoint(value) : "";
  }
  return XML_ENTITIES[code.toLowerCase()] ?? "";
});

/** Reads the named files out of a zip, with limits on count and size. */
function unzip(buffer: Buffer, wanted: (name: string) => boolean): Map<string, string> {
  const fail = () => new GovernanceError(422, "FILE_UNREADABLE", "This Excel file couldn't be read. Save it again as .xlsx or .csv and try once more.");
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65_557); i--) if (buffer.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw fail();
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  if (count > MAX_ZIP_ENTRIES) throw fail();
  const out = new Map<string, string>();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buffer.length || buffer.readUInt32LE(at) !== 0x02014b50) throw fail();
    const method = buffer.readUInt16LE(at + 10);
    const packed = buffer.readUInt32LE(at + 20);
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extra = buffer.readUInt16LE(at + 30);
    const comment = buffer.readUInt16LE(at + 32);
    const local = buffer.readUInt32LE(at + 42);
    const name = buffer.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    at += 46 + nameLength + extra + comment;
    if (!wanted(name)) continue;
    total += size;
    if (size > MAX_UNZIPPED || total > MAX_UNZIPPED) throw new GovernanceError(413, "FILE_TOO_BIG", "This Excel file is too big once opened. Keep it to the screens you're adding.");
    if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50) throw fail();
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(start, start + packed);
    let bytes: Buffer;
    try {
      bytes = method === 0 ? data : method === 8 ? inflateRawSync(data, { maxOutputLength: Math.min(MAX_UNZIPPED, size + 1) }) : (() => { throw fail(); })();
    } catch (error) {
      if (error instanceof GovernanceError) throw error;
      throw fail();
    }
    out.set(name, bytes.toString("utf8"));
  }
  return out;
}

const columnIndex = (ref: string) => {
  const letters = /^[A-Z]+/u.exec(ref)?.[0] ?? "A";
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
};

/**
 * Each <tag ...>inner</tag> or <tag .../> in order, in one pass. The workbook comes from anyone with an account,
 * so nothing here may search the same text again for every tag it starts.
 */
function* elements(xml: string, tag: string): Generator<{ attrs: string; inner: string }> {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let at = xml.indexOf(open);
  while (at >= 0) {
    const next = xml[at + open.length];
    if (next !== ">" && next !== "/" && next !== " " && next !== "\t" && next !== "\n" && next !== "\r") { at = xml.indexOf(open, at + open.length); continue; }
    const gt = xml.indexOf(">", at);
    if (gt < 0) return;
    const empty = xml[gt - 1] === "/";
    const attrs = xml.slice(at + open.length, empty ? gt - 1 : gt);
    if (empty) { yield { attrs, inner: "" }; at = xml.indexOf(open, gt); continue; }
    const end = xml.indexOf(close, gt);
    if (end < 0) return;
    yield { attrs, inner: xml.slice(gt + 1, end) };
    at = xml.indexOf(open, end);
  }
}
/** One attribute's value, or undefined. Tags with more than 2,000 characters of attributes aren't a spreadsheet's. */
function attribute(attrs: string, name: string): string | undefined {
  const text = ` ${attrs.slice(0, 2_000).replace(/\s/gu, " ")}`;
  const at = text.indexOf(` ${name}="`);
  if (at < 0) return undefined;
  const start = at + name.length + 3;
  const end = text.indexOf('"', start);
  return end < 0 ? undefined : text.slice(start, end);
}
const wordsIn = (xml: string) => [...elements(xml, "t")].map((part) => unescapeXml(part.inner)).join("");

/** The first sheet of an Excel (.xlsx) workbook as rows of text. */
export function readXlsx(buffer: Buffer): Table {
  const files = unzip(buffer, (name) => name === "xl/workbook.xml" || name === "xl/_rels/workbook.xml.rels" || name === "xl/sharedStrings.xml" || /^xl\/worksheets\/sheet\d+\.xml$/u.test(name));
  const first = elements(files.get("xl/workbook.xml") ?? "", "sheet").next();
  const firstSheet = first.done ? null : first.value.attrs;
  const sheetName = (firstSheet && attribute(firstSheet, "name")) ? unescapeXml(attribute(firstSheet, "name")!) : "Sheet1";
  const relId = firstSheet ? attribute(firstSheet, "r:id") ?? "" : "";
  let target: string | undefined;
  let seen = 0;
  if (relId) for (const rel of elements(files.get("xl/_rels/workbook.xml.rels") ?? "", "Relationship")) {
    if (attribute(rel.attrs, "Id") === relId) { target = attribute(rel.attrs, "Target"); break; }
    if (++seen > 2_000) break;
  }
  const path = target ? `xl/${target.replace(/^\/?xl\//u, "").replace(/^\//u, "")}` : "xl/worksheets/sheet1.xml";
  const sheet = files.get(path) ?? files.get("xl/worksheets/sheet1.xml");
  if (!sheet) throw new GovernanceError(422, "FILE_UNREADABLE", "This Excel file has no sheet with screens in it.");
  const shared: string[] = [];
  for (const item of elements(files.get("xl/sharedStrings.xml") ?? "", "si")) shared.push(wordsIn(item.inner));
  const rows: string[][] = [];
  for (const row of elements(sheet, "row")) {
    const cells: string[] = [];
    for (const { attrs, inner } of elements(row.inner, "c")) {
      const ref = /^([A-Z]{1,3})\d*$/u.exec(attribute(attrs, "r") ?? "")?.[1];
      const type = attribute(attrs, "t") ?? "n";
      const found = elements(inner, "v").next();
      const value = found.done ? undefined : found.value.inner;
      let text = "";
      if (type === "s") text = shared[Number(value)] ?? "";
      else if (type === "inlineStr") text = wordsIn(inner);
      else if (type === "b") text = value === "1" ? "TRUE" : "FALSE";
      else text = unescapeXml(value ?? "");
      const index = ref ? columnIndex(ref) : cells.length;
      if (index > 200) continue;
      while (cells.length < index) cells.push("");
      cells[index] = text.trim();
    }
    if (cells.some((value) => value !== "")) rows.push(cells);
    if (rows.length > 1_000) break;
  }
  return { rows, readAs: `Excel sheet "${sheetName.slice(0, 40)}"` };
}

/** Turns what the owner sent (CSV text, or an uploaded .csv, .tsv, .txt or .xlsx file) into rows. */
export function readUpload(input: Record<string, unknown>): Table {
  if (typeof input.csv === "string" && input.csv.trim()) {
    if (Buffer.byteLength(input.csv) > MAX_CSV_BYTES) throw new GovernanceError(413, "CSV_TOO_BIG", "The file must be under 1 MB");
    return delimited(input.csv);
  }
  const raw = typeof input.file === "string" ? input.file : "";
  if (!raw) throw new GovernanceError(422, "CSV_EMPTY", "Choose a CSV or Excel file");
  const base64 = raw.replace(/^data:[^,]*;base64,/u, "");
  if (base64.length > Math.ceil(MAX_XLSX_BYTES / 3) * 4 + 4) throw new GovernanceError(413, "FILE_TOO_BIG", "The file must be under 2 MB");
  if (!/^[A-Za-z0-9+/=\s]*$/u.test(base64)) throw new GovernanceError(422, "FILE_UNREADABLE", "The file didn't arrive whole. Choose it again.");
  const buffer = Buffer.from(base64, "base64");
  const name = typeof input.fileName === "string" ? input.fileName.toLowerCase() : "";
  if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) return readXlsx(buffer);
  if (buffer.length >= 8 && buffer.readUInt32BE(0) === 0xd0cf11e0) throw new GovernanceError(422, "FILE_OLD_EXCEL", "This is an old Excel (.xls) file. Save it as .xlsx or .csv and upload that.");
  if (/\.(xlsx|xlsm)$/u.test(name)) throw new GovernanceError(422, "FILE_UNREADABLE", "This Excel file couldn't be read. Save it again as .xlsx or .csv and try once more.");
  if (buffer.length > MAX_CSV_BYTES) throw new GovernanceError(413, "CSV_TOO_BIG", "The file must be under 1 MB");
  const text = buffer.toString("utf8");
  if (text.includes("\u0000")) throw new GovernanceError(422, "FILE_UNREADABLE", "This file isn't a spreadsheet. Upload a .csv or .xlsx file.");
  return delimited(text);
}

function delimited(text: string): Table {
  const [delimiter, words] = guessDelimiter(text);
  return { rows: parseDelimited(text, delimiter), readAs: delimiter === "," ? "CSV" : `Text split by ${words}` };
}

// ------------------------------------------------------------------ finding the header row

export type ColumnUse = { column: string; field: Field; label: string; how: "exact" | "similar" };
export type Layout = { headerRow: number; index: Partial<Record<Field, number>>; mapping: ColumnUse[]; ignored: string[] };

/** The header is the row in the first ten that names the most known columns, so title rows above it are skipped. */
export function findLayout(rows: string[][]): Layout {
  let headerRow = 0;
  let bestCount = 0;
  for (let i = 0; i < Math.min(10, rows.length); i++) {
    const count = rows[i]!.filter((cell) => matchHeader(cell)).length;
    if (count > bestCount) { bestCount = count; headerRow = i; }
  }
  const index: Partial<Record<Field, number>> = {};
  const mapping: ColumnUse[] = [];
  const ignored: string[] = [];
  rows[headerRow]?.forEach((cell, i) => {
    const match = matchHeader(cell);
    if (match && index[match.field] === undefined) {
      index[match.field] = i;
      mapping.push({ column: cell, field: match.field, label: FIELD_WORDS[match.field], how: match.how });
    } else if (cell.trim()) ignored.push(cell.trim());
  });
  return { headerRow, index, mapping, ignored };
}

// ------------------------------------------------------------------ reading values

export function toWesternDigits(text: string) {
  return text
    .replace(/[٠-٩]/gu, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/gu, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/gu, ".").replace(/٬/gu, ",");
}

/** A number written any common way: 1,200.50, 1.200,50, 1 200, 1.2k. */
export function readNumber(raw: string): number | null {
  let text = toWesternDigits(raw).toLowerCase().replace(/[\s ']/gu, "");
  const thousand = /(\d)k$/u.test(text);
  if (thousand) text = text.slice(0, -1);
  const match = /-?[\d.,]+/u.exec(text);
  if (!match) return null;
  let number = match[0];
  const lastComma = number.lastIndexOf(",");
  const lastDot = number.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) number = lastComma > lastDot ? number.replace(/\./gu, "").replace(",", ".") : number.replace(/,/gu, "");
  else if (lastComma >= 0) number = /,\d{3}$/u.test(number) && !/,\d{3},?\d{1,2}$/u.test(number) ? number.replace(/,/gu, "") : number.replace(",", ".");
  else if ((number.match(/\./gu) ?? []).length > 1) number = number.replace(/\./gu, "");
  const value = Number(number);
  if (!Number.isFinite(value)) return null;
  return thousand ? value * 1000 : value;
}

const CURRENCIES: Array<[RegExp, string]> = [
  [/\baed\b|د\.?\s?إ|dhs?\b|dirhams?|درهم/iu, "AED"],
  [/\bsar\b|ر\.?\s?س|riyals?\s*saudi|saudi\s*riyals?|ريال\s*سعودي/iu, "SAR"],
  [/\bqar\b|ر\.?\s?ق|qatari\s*riyals?|ريال\s*قطري/iu, "QAR"],
  [/\busd\b|\$|dollars?|\beur\b|€|\bgbp\b|£/iu, "OTHER"],
];

export type Price = { perDay: number; currency: string | null; period: "day" | "week" | "month"; changed: boolean };

/** A price, with its currency and whether it is per day, week or month. */
export function readPrice(raw: string, field: Field, headerHint = ""): Price | null {
  const text = toWesternDigits(raw);
  if (!text.trim()) return null;
  // The first number in the cell, with a k after it for thousands.
  const found = /(\d[\d.,\s]*\d|\d)\s*(k\b)?/iu.exec(text);
  if (!found) return null;
  const digits = found[1]!.replace(/\s/gu, "");
  // 8.400 or 1.250.000 is a price written with dots between the thousands.
  const number = /^\d{1,3}(\.\d{3})+$/u.test(digits) ? Number(digits.replace(/\./gu, "")) : readNumber(digits);
  if (number === null) return null;
  const value = found[2] ? number * 1000 : number;
  // The currency written in the cell wins over one in the column's name.
  const currency = CURRENCIES.find(([pattern]) => pattern.test(text.toLowerCase()))?.[1] ?? CURRENCIES.find(([pattern]) => pattern.test(headerHint.toLowerCase()))?.[1] ?? null;
  const period: Price["period"] = field === "weeklyPrice" || /\bper\s*week|\/\s*w(ee)?k|\bweekly\b|\ba\s*week|أسبوع/iu.test(text) ? "week"
    : field === "monthlyPrice" || /\bper\s*month|\/\s*mo(nth)?|\bmonthly\b|\ba\s*month|شهر/iu.test(text) ? "month" : "day";
  const perDay = period === "week" ? value / 7 : period === "month" ? value / 30 : value;
  return { perDay: Math.round(perDay), currency, period, changed: period !== "day" };
}

/** A length in metres: 6, 6m, 600 cm, 20 ft, 20', 240 in. The header's unit is used when the cell has none. */
export function readLength(raw: string, headerHint = ""): { metres: number; from: string | null } | null {
  const text = toWesternDigits(raw).toLowerCase().trim();
  if (!text) return null;
  const value = readNumber(text);
  if (value === null || value <= 0) return null;
  const unitOf = (source: string) => (/\bcm\b|centi|سم/u.test(source) ? "cm" : /\bmm\b|milli|مم/u.test(source) ? "mm" : /\bft\b|feet|foot|'|قدم/u.test(source) ? "ft" : /\bin\b|inch|"|بوصة/u.test(source) ? "in" : /\bm\b|metre|meter|م\b/u.test(source) ? "m" : null);
  let unit = unitOf(text.replace(/[\d.,\s]/gu, " ")) ?? unitOf(headerHint.toLowerCase());
  // A bare number over 60 is not a screen width in metres; owners who write sizes that big mean centimetres.
  let guessed = false;
  if (!unit && value > 60 && value <= 6_000) { unit = "cm"; guessed = true; }
  const metres = unit === "cm" ? value / 100 : unit === "mm" ? value / 1000 : unit === "ft" ? value * 0.3048 : unit === "in" ? value * 0.0254 : value;
  return { metres: Math.round(metres * 100) / 100, from: unit && unit !== "m" ? (guessed ? "cm (guessed)" : unit) : null };
}

/** "6 x 3 m", "20ft x 10ft", "6×3", or a resolution like "1920x1080" written in a size column. */
type Length = { metres: number; from: string | null };
export function readSize(raw: string, headerHint = ""): { resolution: string } | { width: Length; height: Length } | null {
  const text = toWesternDigits(raw).toLowerCase();
  const parts = text.split(/\s*(?:x|×|\*|by|بـ?)\s*/u).filter((part) => /\d/u.test(part));
  if (parts.length !== 2) return null;
  const tail = text.replace(/^[\s\S]*\d/u, "");
  const [a, b] = parts.map((part) => (/[a-z'"]/iu.test(part.replace(/[\d.,\s]/gu, "")) ? part : `${part} ${tail}`)) as [string, string];
  const rawA = readNumber(a);
  const rawB = readNumber(b);
  if (rawA !== null && rawB !== null && rawA >= 240 && rawB >= 240 && !/cm|mm|ft|m\b|'|"/u.test(text)) return { resolution: `${Math.round(rawA)}x${Math.round(rawB)}` };
  const width = readLength(a, headerHint);
  const height = readLength(b, headerHint);
  return width && height ? { width, height } : null;
}

/** "25.0812, 55.1411" or "25.0812 55.1411" in one cell. */
export function readCoordinates(raw: string) {
  const numbers = toWesternDigits(raw).match(/-?\d{1,3}\.\d+/gu);
  if (!numbers || numbers.length !== 2) return null;
  const [lat, lng] = numbers.map(Number) as [number, number];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { latitude: lat, longitude: lng } : null;
}

/** A time of day as HH:MM: 8am, 8:30 pm, 0800, 20:00, noon, midnight. */
export function readTime(raw: string): string | null {
  const text = toWesternDigits(raw).toLowerCase().replace(/\s+/gu, "").replace(/\./gu, ":");
  if (!text) return null;
  if (/^(midnight|منتصفالليل)$/u.test(text)) return "00:00";
  if (/^(noon|midday|ظهرا?)$/u.test(text)) return "12:00";
  const match = /^(\d{1,2})(?::?(\d{2}))?(am|pm|ص|م)?$/u.exec(text);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? "0");
  const half = match[3];
  if (half === "pm" || half === "م") { if (hour < 12) hour += 12; } else if ((half === "am" || half === "ص") && hour === 12) hour = 0;
  if (hour === 24 && minute === 0) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** "8am - 11pm", "08:00–23:00", "8 to 23"; "24/7" and "all day" mean on all day. */
export function readHours(raw: string): { from: string; to: string } | "all_day" | null {
  const text = toWesternDigits(raw).toLowerCase().trim();
  if (!text) return null;
  if (/24\s*\/\s*7|24\s*h(ou)?rs?|all\s*day|always|طوال اليوم|٢٤ ساعة|24 ساعة/u.test(text)) return "all_day";
  const parts = text.split(/\s*(?:-|–|—|to|till|until|إلى|الى|حتى)\s*/u).filter(Boolean);
  if (parts.length !== 2) return null;
  const from = readTime(parts[0]!);
  const to = readTime(parts[1]!);
  return from && to ? { from, to } : null;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  يناير: 1, فبراير: 2, مارس: 3, أبريل: 4, ابريل: 4, مايو: 5, يونيو: 6, يوليو: 7, أغسطس: 8, اغسطس: 8, سبتمبر: 9, أكتوبر: 10, اكتوبر: 10, نوفمبر: 11, ديسمبر: 12,
};

const isoOf = (year: number, month: number, day: number) => {
  if (year < 100) year += 2000;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
};

/**
 * A date as YYYY-MM-DD. Numbers like 30/06/2027 are read day first, as they are
 * written in the Gulf, unless that can't be a date. An Excel date number counts too.
 */
export function readDate(raw: string): { iso: string; note: string | null } | null {
  const text = toWesternDigits(raw).trim().toLowerCase().replace(/,/gu, " ").replace(/\s+/gu, " ");
  if (!text) return null;
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t ].*)?$/u.exec(text);
  if (match) { const iso = isoOf(+match[1]!, +match[2]!, +match[3]!); return iso ? { iso, note: null } : null; }
  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/u.exec(text);
  if (match) {
    const [a, b, year] = [+match[1]!, +match[2]!, +match[3]!];
    const dayFirst = isoOf(year, b, a);
    if (dayFirst) return { iso: dayFirst, note: a <= 12 && b <= 12 && a !== b ? "read day first" : null };
    const monthFirst = isoOf(year, a, b);
    return monthFirst ? { iso: monthFirst, note: "read month first" } : null;
  }
  match = /^(\d{1,2})(?:st|nd|rd|th)? ([^\d\s]+) (\d{2}|\d{4})$/u.exec(text);
  if (match && MONTHS[match[2]!.replace(/\.$/u, "")]) { const iso = isoOf(+match[3]!, MONTHS[match[2]!.replace(/\.$/u, "")]!, +match[1]!); return iso ? { iso, note: null } : null; }
  match = /^([^\d\s]+) (\d{1,2})(?:st|nd|rd|th)? (\d{4})$/u.exec(text);
  if (match && MONTHS[match[1]!.replace(/\.$/u, "")]) { const iso = isoOf(+match[3]!, MONTHS[match[1]!.replace(/\.$/u, "")]!, +match[2]!); return iso ? { iso, note: null } : null; }
  if (/^\d{5}(\.\d+)?$/u.test(text)) {
    const serial = Math.floor(Number(text));
    if (serial > 30_000 && serial < 80_000) return { iso: new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10), note: "read from an Excel date" };
  }
  return null;
}

const COUNTRY_WORDS: Array<[Country, string[]]> = [
  ["AE", ["ae", "uae", "u a e", "united arab emirates", "emirates", "the emirates", "الإمارات", "الامارات", "الإمارات العربية المتحدة", "الامارات العربية المتحدة"]],
  ["SA", ["sa", "ksa", "k s a", "saudi", "saudi arabia", "kingdom of saudi arabia", "السعودية", "المملكة العربية السعودية", "المملكة"]],
  ["QA", ["qa", "qatar", "state of qatar", "قطر", "دولة قطر"]],
];
const CITIES: Array<[Country, string[]]> = [
  ["AE", ["dubai", "abu dhabi", "sharjah", "ajman", "ras al khaimah", "rak", "fujairah", "umm al quwain", "al ain", "دبي", "أبوظبي", "ابوظبي", "أبو ظبي", "الشارقة", "عجمان", "رأس الخيمة", "الفجيرة", "العين"]],
  ["SA", ["riyadh", "jeddah", "jiddah", "dammam", "khobar", "al khobar", "dhahran", "mecca", "makkah", "medina", "madinah", "taif", "tabuk", "abha", "الرياض", "جدة", "الدمام", "الخبر", "مكة", "المدينة", "الطائف", "تبوك", "أبها"]],
  ["QA", ["doha", "lusail", "al wakrah", "al rayyan", "the pearl", "الدوحة", "لوسيل", "الوكرة", "الريان"]],
];
const plain = (text: string) => toWesternDigits(text).toLowerCase().replace(/[.\-_,()]/gu, " ").replace(/\s+/gu, " ").trim();

/** A country from its name, code or a city in it, in English or Arabic. */
export function readCountry(raw: string): { country: Country; fromCity: boolean } | null {
  const text = plain(raw);
  if (!text) return null;
  for (const [country, words] of COUNTRY_WORDS) if (words.includes(text)) return { country, fromCity: false };
  for (const [country, words] of CITIES) if (words.includes(text)) return { country, fromCity: true };
  return null;
}

/** The country a place name points to, when it names a city: "Olaya, Riyadh" is in Saudi Arabia. */
export function countryFromPlace(...places: string[]): Country | null {
  const text = ` ${places.map(plain).join(" ")} `;
  for (const [country, words] of CITIES) if (country !== "AE" && words.some((word) => word.length > 3 && text.includes(` ${word} `))) return country;
  return null;
}

/** Digital or printed, from the many words owners use. Null when the word means neither. */
export function readFormat(raw: string): "digital" | "printed" | "" | null {
  const text = plain(raw);
  if (!text) return "";
  if (/^(digital|digital screen|led|led screen|lcd|screen|dooh|video wall|video|digital billboard|ديجيتال|رقمي|رقمية|شاشة)/u.test(text)) return "digital";
  if (/^(print|printed|static|billboard|poster|vinyl|unipole|bridge banner|banner|mupi|flex|مطبوع|مطبوعة|لوحة ثابتة|ثابتة)/u.test(text)) return "printed";
  return null;
}

/** A whole number from "6 ads", "loop of 6", "10s", "10 sec". */
export function readCount(raw: string): number | null {
  const value = readNumber(toWesternDigits(raw).replace(/[^\d.,]/gu, " ").trim().split(/\s+/u)[0] ?? "");
  return value === null ? null : Math.round(value);
}

/** "1920 x 1080 px" as 1920x1080. */
export function readResolution(raw: string) {
  const numbers = toWesternDigits(raw).match(/\d{2,5}/gu);
  return numbers && numbers.length === 2 ? `${numbers[0]}x${numbers[1]}` : raw.trim();
}
