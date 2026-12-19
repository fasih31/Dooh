import type { Country } from "../marketplace/countries";

/**
 * Plain text rules that pick a document's number, expiry date and name out of
 * the words read from it. Day-first dates, as permits and licences in the Gulf
 * are written. Only suggestions: the person always checks them.
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Every date written in the text, as YYYY-MM-DD, in the order they appear. */
export function datesIn(text: string): Array<{ date: string; at: number }> {
  const found: Array<{ date: string; at: number }> = [];
  const push = (y: number, m: number, d: number, at: number) => {
    if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return;
    found.push({ date: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, at });
  };
  for (const m of text.matchAll(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g)) push(+m[1]!, +m[2]!, +m[3]!, m.index!);
  for (const m of text.matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g)) push(+m[3]!, +m[2]!, +m[1]!, m.index!);
  for (const m of text.matchAll(/\b(\d{1,2})[\s-]+([A-Za-z]{3})[a-z]*\.?[\s-]+(\d{4})\b/g)) push(+m[3]!, MONTHS.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!, m.index!);
  return found.sort((a, b) => a.at - b.at);
}

const EXPIRY_WORDS = /(?:valid\s+(?:until|till|to|up\s*to)|expir\w*|ends?\s+on|تاريخ\s+ال[اإ]نتهاء|ينتهي|صالح(?:ة)?\s+(?:حتى|لغاية))/iu;

/** The date after an expiry word, or else the latest date in the text. */
export function expiryIn(text: string): string | null {
  const dates = datesIn(text);
  if (!dates.length) return null;
  const word = EXPIRY_WORDS.exec(text);
  const after = word ? dates.find((d) => d.at >= word.index) : undefined;
  return after?.date ?? [...dates].sort((a, b) => b.date.localeCompare(a.date))[0]!.date;
}

/** A permit's reference, such as RTA-ADV-2026-00451. */
export function permitNumberIn(text: string): string | null {
  const label = /(?:permit|licen[cs]e|ref(?:erence)?)\s*(?:no\.?|number|#)?\s*[:.]?\s*([A-Z]{1,6}(?:[-/][A-Z]{1,6})*[-/ ]?\d[\w/-]{1,20})/i.exec(text);
  const loose = /\b([A-Z]{1,6}(?:-[A-Z]{1,6})*-\d[\w-]{1,20})\b/.exec(text);
  return (label?.[1] ?? loose?.[1] ?? "").replace(/[.,;]$/, "").trim() || null;
}

/** A trade licence or commercial registration number, in the shape each country uses. */
export function companyNumberIn(text: string, country: Country): string | null {
  if (country === "SA") {
    const labelled = /(?:C\.?\s?R\.?|commercial\s+registration|unified|السجل\s+التجاري|الرقم\s+الموحد)[^\d\n]{0,25}([1-7]\d{9})\b/iu.exec(text);
    return labelled?.[1] ?? /\b([1-7]\d{9})\b/.exec(text)?.[1] ?? null;
  }
  const labelled = /(?:licen[cs]e|registration|C\.?\s?R\.?|رقم\s+الرخصة|رقم\s+السجل)\s*(?:no\.?|number|#)?\s*[:.]?\s*([A-Z]{0,4}[-\s]?\d[\dA-Z-]{3,18})\b/iu.exec(text);
  const value = (labelled?.[1] ?? "").replace(/\s+/g, "").replace(/[.,;-]$/, "");
  return value.length >= 4 ? value : null;
}

/** The registered name after a label such as "Trade Name:" or "Company Name:", on the same line. */
export function companyNameIn(text: string): string | null {
  const match = /(?:trade\s+name|company\s+name|company|name\s+of\s+(?:the\s+)?(?:company|establishment)|establishment\s+name)\s*[:.]\s*([^\n:]{2,120})/i.exec(text);
  const name = match?.[1]?.replace(/\s+/g, " ").trim().replace(/[.,;]$/, "");
  return name && /[A-Za-z]{2}/.test(name) ? name : null;
}

const AUTHORITY_WORDS: Array<{ country: Country; name: string; words: RegExp }> = [
  { country: "AE", name: "Dubai Department of Economy and Tourism", words: /dubai\s+(?:department\s+of\s+)?econom|department\s+of\s+economy\s+and\s+tourism|دائرة\s+الاقتصاد\s+والسياحة/iu },
  { country: "AE", name: "Abu Dhabi Department of Economic Development", words: /abu\s+dhabi.{0,40}economic\s+development|دائرة\s+التنمية\s+الاقتصادية.{0,20}أبوظبي/iu },
  { country: "AE", name: "Sharjah Economic Development Department", words: /sharjah\s+economic\s+development/iu },
  { country: "AE", name: "A free zone authority", words: /free\s*zone|المنطقة\s+الحرة/iu },
  { country: "SA", name: "Ministry of Commerce", words: /ministry\s+of\s+commerce|وزارة\s+التجارة/iu },
  { country: "QA", name: "Qatar Financial Centre", words: /qatar\s+financial\s+cent/iu },
  { country: "QA", name: "Qatar Free Zones Authority", words: /qatar\s+free\s+zones/iu },
  { country: "QA", name: "Ministry of Commerce and Industry", words: /ministry\s+of\s+commerce\s+and\s+industry|وزارة\s+التجارة\s+والصناعة/iu },
];

/** The issuing authority, when the document names one of those the form lists. */
export function authorityIn(text: string, country: Country): string | null {
  return AUTHORITY_WORDS.find((a) => a.country === country && a.words.test(text))?.name ?? null;
}

/** Text with spacing and case dropped, to see whether a number appears in it. */
export const squash = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
