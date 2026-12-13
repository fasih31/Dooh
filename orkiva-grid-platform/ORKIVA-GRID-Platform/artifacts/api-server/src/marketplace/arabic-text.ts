/**
 * Arabic text check, run on ORKIVA's own servers before an ad goes for review.
 *
 * Approvers in the UAE and Saudi Arabia often send an ad back because its
 * Arabic is broken: letters copied out of a design tool that can't join them,
 * a line that came out backwards, Latin letters stuck inside an Arabic word,
 * or an Arabic line that says much less than the English one. These are easy
 * to fix before sending and slow to fix after a refusal.
 */

export type ArabicIssue = {
  id: string;
  level: "fix" | "tip";
  title: string;
  detail: string;
  matched?: string[];
};

const ARABIC_LETTER = /[ء-يٱ-ۓۺ-ۼ]/;
const ARABIC_ANY = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;
/** Pre-shaped letters (Arabic presentation forms): what a tool pastes when it can't join letters itself. */
const PRESENTATION = /[ﭐ-﷿ﹰ-ﻼ]/g;
const LATIN = /[A-Za-z]/;
/** Letters that only ever end a word. A word that starts with one was most likely written backwards. */
const END_ONLY = new Set(["ة", "ى"]);
/** Arabic letters that are joined in normal words; a lone one between spaces is a sign of split letters. */
const SINGLE_WORDS = new Set(["و", "ف", "ب", "ك", "ل"]);

const words = (text: string) => text.split(/[\s‌‍.,،؛;:!?؟"'()\[\]{}«»\-–—/]+/).filter(Boolean);
const arabicWords = (text: string) => words(text).filter((word) => ARABIC_LETTER.test(word));
const latinWords = (text: string) => words(text).filter((word) => LATIN.test(word) && !ARABIC_ANY.test(word));

/** Turns pre-shaped letters back into plain Arabic letters, so the rest of the check can read them. */
export function plainArabic(text: string): string {
  return text.normalize("NFKC");
}

export function hasArabic(text: string): boolean {
  return ARABIC_ANY.test(text);
}

/**
 * Looks at the words of an ad and returns what is likely to be broken in its
 * Arabic. An empty list means nothing was found, not that the Arabic is
 * correct: the check can't read meaning.
 */
export function checkArabicText(raw: string): ArabicIssue[] {
  const issues: ArabicIssue[] = [];
  const text = raw.slice(0, 4_000);
  if (!hasArabic(text)) return issues;

  const shaped = [...new Set(text.match(PRESENTATION) ?? [])];
  if (shaped.length) {
    issues.push({
      id: "arabic-shaped",
      level: "fix",
      title: "Arabic letters copied in a pre-joined form",
      detail: "Some Arabic letters were pasted in a fixed shape, which usually happens when a design tool can't join Arabic. On screen they can show apart or in the wrong order. Retype the Arabic in a tool with Arabic support, then export again.",
      matched: shaped.slice(0, 5),
    });
  }

  const plain = plainArabic(text);
  const arabic = arabicWords(plain);
  const backwards = arabic.filter((word) => {
    const letters = [...word].filter((ch) => ARABIC_LETTER.test(ch));
    return letters.length > 1 && END_ONLY.has(letters[0]!);
  });
  if (backwards.length) {
    issues.push({
      id: "arabic-reversed",
      level: "fix",
      title: "Arabic looks written backwards",
      detail: "Some Arabic words start with a letter that only ever ends a word, which is what happens when the letters are put in reverse order. Check the line reads right to left, from its first letter.",
      matched: backwards.slice(0, 5),
    });
  }

  const tokens = plain.split(/\s+/).filter(Boolean);
  let run: string[] = [];
  let longest: string[] = [];
  for (const token of tokens) {
    const letters = [...token].filter((ch) => ARABIC_LETTER.test(ch));
    const lone = letters.length === 1 && [...token].length === 1 && !SINGLE_WORDS.has(token);
    run = lone ? [...run, token] : [];
    if (run.length > longest.length) longest = run;
  }
  if (longest.length >= 3) {
    issues.push({
      id: "arabic-split",
      level: "fix",
      title: "Arabic letters standing apart",
      detail: "Several Arabic letters stand on their own with spaces between them. Arabic letters join inside a word, so this reads as broken. Join them into words.",
      matched: [longest.join(" ")],
    });
  }

  const mixed = words(plain).filter((word) => ARABIC_LETTER.test(word) && LATIN.test(word));
  if (mixed.length) {
    issues.push({
      id: "arabic-mixed",
      level: "fix",
      title: "Arabic and English letters in one word",
      detail: "Some words mix Arabic and English letters with no space between them. On screen the two parts can swap places. Put a space between them.",
      matched: [...new Set(mixed)].slice(0, 5),
    });
  }

  const english = latinWords(plain).filter((word) => word.length > 1);
  if (english.length >= 4 && arabic.length > 0 && arabic.length < english.length * 0.4) {
    issues.push({
      id: "arabic-short",
      level: "tip",
      title: "The Arabic says much less than the English",
      detail: `The English has about ${english.length} words and the Arabic about ${arabic.length}. Approvers usually expect the Arabic to carry the same message, at least as prominently.`,
    });
  }

  const tatweel = (plain.match(/ـ{3,}/g) ?? []).length;
  if (tatweel) {
    issues.push({
      id: "arabic-stretch",
      level: "tip",
      title: "Stretched Arabic letters",
      detail: "Some words are stretched with long joining strokes. They look fine in print but can break across lines on screens. Set the width with the font instead.",
    });
  }
  return issues;
}

/**
 * Arabic letters have a smaller body than Latin capitals at the same font size,
 * so Arabic needs more size to read from the same distance.
 */
export const ARABIC_SIZE_FACTOR = 1.15;
