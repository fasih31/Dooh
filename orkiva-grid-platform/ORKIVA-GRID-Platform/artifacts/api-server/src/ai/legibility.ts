/**
 * Deterministic legibility check for digital out-of-home creative.
 *
 * It answers one question per screen: will people actually be able to read
 * this ad from where they stand, in the time they look at it? It uses common
 * signage rules of thumb, stated in LEGIBILITY_RULES so they can be tuned.
 */

import { ARABIC_SIZE_FACTOR, checkArabicText, hasArabic } from "../marketplace/arabic-text";

export const LEGIBILITY_RULES = {
  /** Minimum capital-letter height per metre of viewing distance (about 1 inch per 10 feet). */
  capHeightMmPerMetre: 8.3,
  /** Capital-letter height as a share of the font size. */
  capHeightRatio: 0.7,
  /** Words a passer-by reads per second at a glance. */
  wordsPerSecond: 3,
  /** Share of the dwell time people spend actually reading. */
  readingShareOfDwell: 0.5,
  /** Hard cap on words for screens seen while moving. */
  maxWordsMoving: 7,
  /** Minimum contrast ratio (WCAG large text is 3, body text 4.5); outdoor glare needs more. */
  minContrastIndoor: 4.5,
  minContrastOutdoor: 7,
} as const;

type VenueDefaults = { viewingDistanceM: number; dwellSeconds: number; physicalHeightM: number; moving: boolean };

const VENUE_DEFAULTS: Array<[RegExp, VenueDefaults]> = [
  [/roadside|highway|billboard/i, { viewingDistanceM: 40, dwellSeconds: 3, physicalHeightM: 4, moving: true }],
  [/transit|airport|metro/i, { viewingDistanceM: 8, dwellSeconds: 12, physicalHeightM: 1.8, moving: true }],
  [/office|lift|elevator|lobby/i, { viewingDistanceM: 4, dwellSeconds: 15, physicalHeightM: 1.2, moving: false }],
  [/fitness|gym/i, { viewingDistanceM: 5, dwellSeconds: 20, physicalHeightM: 1.2, moving: false }],
  [/outdoor/i, { viewingDistanceM: 15, dwellSeconds: 6, physicalHeightM: 2.5, moving: true }],
  [/indoor|retail|mall|entertainment|cinema|events/i, { viewingDistanceM: 6, dwellSeconds: 8, physicalHeightM: 1.6, moving: true }],
];
const FALLBACK_DEFAULTS: VenueDefaults = { viewingDistanceM: 8, dwellSeconds: 8, physicalHeightM: 1.8, moving: true };

export function venueDefaults(category: string): VenueDefaults {
  return VENUE_DEFAULTS.find(([pattern]) => pattern.test(category))?.[1] ?? FALLBACK_DEFAULTS;
}

export function parseResolution(resolution: string): { width: number; height: number } | null {
  const match = resolution.match(/(\d{3,5})\s*[x×*]\s*(\d{3,5})/i);
  if (!match) return null;
  return { width: Number(match[1]), height: Number(match[2]) };
}

function channel(value: number): number {
  const scaled = value / 255;
  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
}

export function parseHexColour(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  const full = clean.length === 3 ? clean.split("").map((char) => char + char).join("") : clean;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16)) as [number, number, number];
}

export function contrastRatio(foreground: string, background: string): number | null {
  const a = parseHexColour(foreground);
  const b = parseHexColour(background);
  if (!a || !b) return null;
  const luminance = ([r, g, bl]: [number, number, number]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(bl);
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export type LegibilityInput = {
  headline: string;
  supportingText?: string;
  /** Font size of the headline as a percentage of the screen height (0-100). */
  headlineSizePercent: number;
  textColour: string;
  backgroundColour: string;
  screen: { id: string; name: string; category: string; resolution: string; orientation: string };
  /** Optional measured values from the Screen Passport; defaults by venue type otherwise. */
  viewingDistanceM?: number;
  dwellSeconds?: number;
  physicalHeightM?: number;
};

export type LegibilityCheck = { id: string; label: string; status: "pass" | "warn" | "fail"; detail: string };

export type LegibilityResult = {
  screenId: string;
  screenName: string;
  score: number;
  checks: LegibilityCheck[];
  assumptions: { viewingDistanceM: number; dwellSeconds: number; physicalHeightM: number };
};

export function checkLegibility(input: LegibilityInput): LegibilityResult {
  const defaults = venueDefaults(input.screen.category);
  const viewingDistanceM = input.viewingDistanceM ?? defaults.viewingDistanceM;
  const dwellSeconds = input.dwellSeconds ?? defaults.dwellSeconds;
  const physicalHeightM = input.physicalHeightM ?? defaults.physicalHeightM;
  const checks: LegibilityCheck[] = [];

  const capHeightMm = (input.headlineSizePercent / 100) * physicalHeightM * 1000 * LEGIBILITY_RULES.capHeightRatio;
  const neededMm = viewingDistanceM * LEGIBILITY_RULES.capHeightMmPerMetre;
  const sizeRatio = capHeightMm / neededMm;
  checks.push({
    id: "text-size",
    label: "Headline size",
    status: sizeRatio >= 1 ? "pass" : sizeRatio >= 0.75 ? "warn" : "fail",
    detail: `Capital letters about ${Math.round(capHeightMm)} mm tall; at ${viewingDistanceM} m people need at least ${Math.round(neededMm)} mm.`,
  });

  const allText = `${input.headline} ${input.supportingText ?? ""}`;
  const words = countWords(allText);
  const readable = Math.max(1, Math.floor(dwellSeconds * LEGIBILITY_RULES.readingShareOfDwell * LEGIBILITY_RULES.wordsPerSecond));
  const limit = defaults.moving ? Math.min(readable, LEGIBILITY_RULES.maxWordsMoving) : readable;
  checks.push({
    id: "word-count",
    label: "Words on screen",
    status: words <= limit ? "pass" : words <= limit * 1.5 ? "warn" : "fail",
    detail: `${words} ${words === 1 ? "word" : "words"}; people here look for about ${dwellSeconds} ${dwellSeconds === 1 ? "second" : "seconds"}, enough for about ${limit}.`,
  });

  const ratio = contrastRatio(input.textColour, input.backgroundColour);
  const outdoor = /outdoor|roadside/i.test(input.screen.category);
  const minContrast = outdoor ? LEGIBILITY_RULES.minContrastOutdoor : LEGIBILITY_RULES.minContrastIndoor;
  checks.push({
    id: "contrast",
    label: "Colour contrast",
    status: ratio === null ? "warn" : ratio >= minContrast ? "pass" : ratio >= 3 ? "warn" : "fail",
    detail: ratio === null ? "Colours could not be read; use hex values such as #FFFFFF." : `Contrast ${ratio}:1; ${outdoor ? "outdoor screens in daylight" : "indoor screens"} need ${minContrast}:1.`,
  });

  const resolution = parseResolution(input.screen.resolution);
  if (resolution) {
    const portrait = resolution.height > resolution.width;
    const headlineChars = input.headline.length;
    const fontPx = (input.headlineSizePercent / 100) * resolution.height;
    const lineWidthPx = headlineChars * fontPx * 0.55;
    const lines = Math.ceil(lineWidthPx / (resolution.width * 0.9));
    checks.push({
      id: "fit",
      label: "Fits the screen",
      status: lines <= (portrait ? 4 : 2) ? "pass" : lines <= (portrait ? 6 : 3) ? "warn" : "fail",
      detail: `The headline wraps to about ${lines} line${lines === 1 ? "" : "s"} on this ${portrait ? "portrait" : "landscape"} screen (${resolution.width} × ${resolution.height}).`,
    });
  }

  if (hasArabic(allText)) {
    const neededArabicMm = neededMm * ARABIC_SIZE_FACTOR;
    const arabicRatio = capHeightMm / neededArabicMm;
    checks.push({
      id: "arabic",
      label: "Arabic text size",
      status: arabicRatio >= 1 ? "pass" : arabicRatio >= 0.8 ? "warn" : "fail",
      detail: `Arabic letters sit smaller than Latin capitals, so at ${viewingDistanceM} m the Arabic needs about ${Math.round(neededArabicMm)} mm; yours is about ${Math.round(capHeightMm)} mm. Use a font with full Arabic support.`,
    });
    const broken = checkArabicText(allText).filter((issue) => issue.level === "fix");
    if (broken.length) {
      checks.push({ id: "arabic-shape", label: "Arabic letters", status: "fail", detail: broken.map((issue) => issue.title).join("; ") + "." });
    }
  }

  const points = checks.reduce((sum, check) => sum + (check.status === "pass" ? 1 : check.status === "warn" ? 0.5 : 0), 0);
  return {
    screenId: input.screen.id,
    screenName: input.screen.name,
    score: Math.round((points / checks.length) * 100),
    checks,
    assumptions: { viewingDistanceM, dwellSeconds, physicalHeightM },
  };
}
