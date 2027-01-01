import * as WORDS from "./ad-words";
import { anyWords, findWords, type WordList } from "./ad-words";

/**
 * The automatic check of an ad's words, for the country its screens are in.
 *
 * It is a basic check of the words only: it does not see the picture, and the
 * reviewer does. It is ORKIVA's own starting list, not legal advice and not
 * any authority's official list. It does two things:
 *
 * - Stops an ad whose words are clearly for something that can't run on public
 *   screens here: alcohol, tobacco and vaping, gambling, weapons, illegal
 *   drugs, pornography and, in the UAE, Saudi Arabia and Qatar, pork. This is
 *   a product rule that needs the owner's legal sign-off before it changes.
 * - Flags what a reviewer is likely to ask about (health, medicine, finance,
 *   property, promotions, charity, politics, religion...), and says when that
 *   kind of ad usually needs an ad permit from an authority.
 *
 * The pack is versioned so each check records which rules it ran.
 */
export const CONTENT_RULE_PACK_VERSION = "orkiva-gulf-words-0.2";

export type Severity = "high" | "medium" | "low";

/** Who gives ad permits in each country, as the check names them. Other countries read "the relevant authority". */
type CountryFacts = { place: string; health: string; finance: string; realEstate: string; promotions: string; charity: string; arabic: string };
const COUNTRY_FACTS: Record<string, CountryFacts> = {
  AE: {
    place: "the UAE", health: "the health authority", finance: "the Central Bank or the securities or virtual assets regulator", realEstate: "the emirate's real estate regulator",
    promotions: "the emirate's economic department", charity: "the emirate's charity regulator",
    arabic: "Many UAE publishers and approvers expect Arabic alongside English on public screens.",
  },
  SA: {
    place: "Saudi Arabia", health: "the Ministry of Health or the Food and Drug Authority", finance: "the Saudi Central Bank or the Capital Market Authority", realEstate: "the Real Estate General Authority",
    promotions: "the Ministry of Commerce", charity: "the National Center for Non-Profit Sector",
    arabic: "Ads shown in public in Saudi Arabia are expected to be in Arabic, with other languages beside it.",
  },
  QA: {
    place: "Qatar", health: "the Ministry of Public Health", finance: "the Qatar Central Bank or the Qatar Financial Markets Authority", realEstate: "the real estate regulator",
    promotions: "the Ministry of Commerce and Industry", charity: "the Regulatory Authority for Charitable Activities",
    arabic: "Ads shown in public in Qatar are expected to be in Arabic, with other languages beside it.",
  },
};
const OTHER_COUNTRY: CountryFacts = {
  place: "this country", health: "the relevant authority", finance: "the relevant authority", realEstate: "the relevant authority", promotions: "the relevant authority", charity: "the relevant authority",
  arabic: "Reviewers here usually expect Arabic alongside English on public screens.",
};
const factsOf = (country: string | undefined): CountryFacts => COUNTRY_FACTS[country ?? "AE"] ?? OTHER_COUNTRY;
/** The country as it reads in a sentence. */
export const placeName = (country: string | undefined): string => factsOf(country).place;
/** Where pork ads can't run. Elsewhere they are flagged for the reviewer. */
const NO_PORK = new Set(["AE", "SA", "QA"]);

export type ContentRule = {
  id: string;
  title: string;
  severity: Severity;
  words: WordList;
  detail: (facts: CountryFacts) => string;
  fix: string;
  /** What an ad on this can't do here: clear words stop it. The noun reads in "ads for {noun} can't run". */
  banned?: { noun: string; in?: Set<string> };
  /** Ads like this usually need an ad permit from an authority. */
  permit?: boolean;
  /** Extra item for the permit pack when this rule matches. */
  permitItem?: string;
};

const cannotRun = (noun: string) => (facts: CountryFacts) => `Ads for ${noun} can't run on public screens in ${facts.place}.`;

export const CONTENT_RULES: ContentRule[] = [
  { id: "alcohol", title: "Alcohol", severity: "high", words: WORDS.ALCOHOL, banned: { noun: "alcohol" }, detail: cannotRun("alcohol"), fix: "Take out the alcohol, in the words and the picture." },
  { id: "tobacco", title: "Tobacco, vaping or shisha", severity: "high", words: WORDS.TOBACCO, banned: { noun: "tobacco and vaping" }, detail: cannotRun("tobacco and vaping"), fix: "Take out all tobacco, vaping and shisha, in the words and the picture." },
  { id: "gambling", title: "Gambling or betting", severity: "high", words: WORDS.GAMBLING, banned: { noun: "gambling" }, detail: cannotRun("gambling"), fix: "Take out the gambling, betting or lottery." },
  { id: "weapons", title: "Weapons", severity: "high", words: WORDS.WEAPONS, banned: { noun: "weapons" }, detail: cannotRun("weapons"), fix: "Take out the weapons, in the words and the picture." },
  { id: "drugs", title: "Illegal drugs", severity: "high", words: WORDS.DRUGS, banned: { noun: "illegal drugs" }, detail: cannotRun("illegal drugs"), fix: "Take out the drugs." },
  { id: "adult", title: "Pornography or sexual services", severity: "high", words: WORDS.ADULT, banned: { noun: "pornography and sexual services" }, detail: cannotRun("pornography and sexual services"), fix: "Take out the sexual content." },
  { id: "pork", title: "Pork products", severity: "high", words: WORDS.PORK, banned: { noun: "pork", in: NO_PORK }, detail: (facts) => (facts === OTHER_COUNTRY ? "Pork is often refused on public screens in the Gulf." : cannotRun("pork")(facts)), fix: "Use a halal alternative, and say so (for example beef bacon), or take out the product." },
  { id: "modesty", title: "Revealing or suggestive content", severity: "high", words: WORDS.REVEALING, detail: () => "Screens in public places follow modesty standards; revealing or suggestive content is usually refused.", fix: "Use modest styling and neutral wording; check the image as well as the words." },
  { id: "dating", title: "Dating", severity: "high", words: WORDS.DATING, detail: () => "Dating services are usually refused on public screens in the Gulf.", fix: "Take out the dating service, or ask the reviewer before booking." },
  { id: "politics-religion", title: "Political or religious message", severity: "high", words: WORDS.POLITICS_RELIGION, detail: () => "Political, religious or sectarian messages need specific approval and are usually refused.", fix: "Remove the message, or get written approval before booking." },
  { id: "national-symbols", title: "National symbols or leaders", severity: "high", words: WORDS.NATIONAL, detail: () => "Using national symbols or images of leaders in ads needs official permission.", fix: "Remove them, or attach the written permission.", permitItem: "Written permission to use national symbols or leaders' images" },
  { id: "medicine", title: "Medicine", severity: "high", words: WORDS.MEDICINE, permit: true, detail: (facts) => `Prescription medicines usually can't be advertised to the public, and other medicines need a permit from ${facts.health}.`, fix: "Take out prescription medicines. For others, get the permit and add its number.", permitItem: "Health authority advertising permit for the medicine" },
  { id: "health-claims", title: "Health or medical claim", severity: "medium", words: WORDS.HEALTH, permit: true, detail: (facts) => `Health and medical ads usually need an ad permit from ${facts.health}.`, fix: "Get the health ad permit and add its number, or remove the claim.", permitItem: "Health authority advertising permit for medical or health claims" },
  { id: "weight-loss", title: "Weight loss or cosmetic treatment", severity: "medium", words: WORDS.WEIGHT_LOSS, permit: true, detail: (facts) => `Weight-loss products and cosmetic treatments usually need an ad permit from ${facts.health}, and promised results are often refused.`, fix: "Get the health ad permit and add its number, and take out promised results.", permitItem: "Health authority advertising permit for weight-loss or cosmetic treatment" },
  { id: "crypto", title: "Crypto or trading", severity: "high", words: WORDS.CRYPTO, permit: true, detail: (facts) => `Crypto and trading ads are allowed only for licensed firms and need approval from ${facts.finance}.`, fix: "Remove return promises and add the approval's number.", permitItem: "Financial regulator approval for investment or virtual-asset promotions" },
  { id: "financial", title: "Finance or investment", severity: "medium", words: WORDS.FINANCE, permit: true, detail: (facts) => `Loans, insurance and investment ads usually need the advertiser to be licensed by ${facts.finance}.`, fix: "Remove return promises and add the licence or approval number.", permitItem: "Financial regulator licence or approval for the finance or investment offer" },
  { id: "real-estate", title: "Property", severity: "medium", words: WORDS.REAL_ESTATE, permit: true, detail: (facts) => `Property ads usually need an ad permit from ${facts.realEstate}, often shown on the ad.`, fix: "Get the property ad permit and add its number.", permitItem: "Real estate advertising permit" },
  { id: "charity", title: "Charity or donations", severity: "medium", words: WORDS.CHARITY, permit: true, detail: (facts) => `Only licensed charities can ask for donations, with a permit from ${facts.charity}.`, fix: "Add the fundraising permit's number, or take out the request for donations.", permitItem: "Fundraising permit from the charity regulator" },
  { id: "competitions", title: "Competition or prize draw", severity: "medium", words: WORDS.COMPETITIONS, permit: true, detail: (facts) => `Competitions and prize draws usually need a permit from ${facts.promotions}.`, fix: "Get the permit for the competition or draw and add its number.", permitItem: "Permit for the competition or prize draw" },
  { id: "superlatives", title: "Unproven claim", severity: "medium", words: WORDS.SUPERLATIVES, detail: () => "Claims like best, number one or cheapest need proof that approvers can check.", fix: "Add the source of the claim, or soften the wording.", permitItem: "Evidence for each comparative or superlative claim" },
  { id: "competitors", title: "Comparison with a competitor", severity: "medium", words: WORDS.COMPARISONS, detail: () => "Comparing with competitors needs fair, provable claims and can be refused.", fix: "Remove the comparison or attach the evidence." },
  { id: "promotions", title: "Discount or offer", severity: "low", words: WORDS.PROMOTIONS, permit: true, detail: (facts) => `Sales and discounts often need a permit from ${facts.promotions}, and offers should state their dates and conditions.`, fix: "Add the offer dates, and the permit number if you have one.", permitItem: "Promotion permit for discounts or sales, where the local authority requires one" },
  { id: "pricing", title: "Price", severity: "low", words: WORDS.PRICES, detail: () => "Prices should be shown including VAT.", fix: "Show prices including VAT." },
];

const bannedHere = (rule: ContentRule, country: string | undefined) => Boolean(rule.banned && (!rule.banned.in || rule.banned.in.has(country ?? "AE")));

/**
 * Ramadan dates move each year with the moon. They are worked out from the
 * Umm al-Qura calendar (the one Saudi Arabia publishes) for this year and the
 * next twenty, so the rule keeps working without a yearly update. The official
 * moon sighting can move the start or end by a day, so these stay planning
 * dates to confirm each year. If the server cannot read that calendar, the
 * fixed list below is used.
 */
const FALLBACK_RAMADAN: Array<{ start: string; end: string }> = [
  { start: "2026-02-18", end: "2026-03-19" },
  { start: "2027-02-08", end: "2027-03-09" },
  { start: "2028-01-28", end: "2028-02-26" },
];

function ramadanFromCalendar(fromYear: number, years: number): Array<{ start: string; end: string }> {
  try {
    const format = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", { timeZone: "UTC", year: "numeric", month: "numeric", day: "numeric" });
    if (!format.resolvedOptions().calendar.startsWith("islamic")) return [];
    const windows: Array<{ start: string; end: string }> = [];
    let open: string | null = null;
    let last = "";
    const day = new Date(Date.UTC(fromYear, 0, 1, 12));
    const stop = Date.UTC(fromYear + years, 0, 1, 12);
    for (; day.getTime() < stop; day.setUTCDate(day.getUTCDate() + 1)) {
      const month = format.formatToParts(day).find((part) => part.type === "month")?.value;
      const iso = day.toISOString().slice(0, 10);
      if (month === "9" && !open) open = iso;
      if (month !== "9" && open) { windows.push({ start: open, end: last }); open = null; }
      last = iso;
    }
    return windows;
  } catch {
    return [];
  }
}

const computedRamadan = ramadanFromCalendar(new Date().getUTCFullYear() - 1, 22);
export const APPROXIMATE_RAMADAN: Array<{ start: string; end: string }> = computedRamadan.length >= 3 ? computedRamadan : FALLBACK_RAMADAN;

export type ContentFinding = {
  ruleId: string;
  title: string;
  severity: Severity;
  detail: string;
  fix: string;
  matched: string[];
  source: "rules" | "claude";
  /** The words are clearly for something that can't run on public screens here, so the ad can't be sent. */
  banned?: true;
  /** Ads like this usually need an ad permit, so its number is asked for. */
  permit?: true;
};

export type ContentCheckInput = {
  headline: string;
  body?: string;
  imageDescription?: string;
  advertiserCategory?: string;
  flightStart?: string | null;
  flightEnd?: string | null;
  /** Country the screens are in; the UAE when not given. */
  country?: string;
  /** The ad is planned for people under 18. */
  forMinors?: boolean;
};

export function overlapsRamadan(start?: string | null, end?: string | null): boolean {
  if (!start) return false;
  const finish = end ?? start;
  return APPROXIMATE_RAMADAN.some((window) => start <= window.end && finish >= window.start);
}

export function runContentRules(input: ContentCheckInput): ContentFinding[] {
  const text = [input.headline, input.body, input.imageDescription, input.advertiserCategory].filter(Boolean).join(" \n ");
  const facts = factsOf(input.country);
  const findings: ContentFinding[] = [];
  for (const rule of CONTENT_RULES) {
    const { clear, maybe } = findWords(rule.words, text);
    const permit = rule.permit ? { permit: true as const } : {};
    if (clear.length) {
      const banned = bannedHere(rule, input.country) ? { banned: true as const } : {};
      findings.push({ ruleId: rule.id, title: rule.title, severity: rule.severity, detail: rule.detail(facts), fix: rule.fix, matched: [...clear, ...maybe].slice(0, 5), source: "rules", ...banned, ...permit });
    } else if (maybe.length) {
      // The words could be harmless, so the reviewer looks; nothing is stopped.
      findings.push({
        ruleId: rule.id, title: rule.banned ? `Might be about ${rule.banned.noun}` : rule.title, severity: "medium",
        detail: rule.banned ? `These words can be about ${rule.banned.noun}. The reviewer will check; ads for it can't run on public screens in ${facts.place}.` : rule.detail(facts),
        fix: rule.fix, matched: maybe.slice(0, 5), source: "rules", ...permit,
      });
    }
  }
  if (input.forMinors) {
    const matched = [WORDS.ENERGY_DRINKS, WORDS.DATING, WORDS.WEIGHT_LOSS, WORDS.CRYPTO].flatMap((list) => anyWords(list, text));
    if (matched.length) findings.push({ ruleId: "not-for-minors", title: "Not for under-18s", severity: "high", detail: "This ad is planned for people under 18, and this kind of product can't be advertised to them.", fix: "Plan the ad for adults, or advertise something else.", matched: matched.slice(0, 5), source: "rules" });
  }
  const copy = `${input.headline} ${input.body ?? ""}`;
  if (copy.trim() && !/[؀-ۿ]/.test(copy)) {
    findings.push({ ruleId: "arabic-missing", title: "No Arabic text", severity: "medium", detail: facts.arabic, fix: "Add an Arabic version of the headline.", matched: [], source: "rules" });
  }
  if (overlapsRamadan(input.flightStart, input.flightEnd) && anyWords(WORDS.FOOD, text).length) {
    findings.push({ ruleId: "ramadan-daytime", title: "Food or drink during Ramadan", severity: "medium", detail: "The flight overlaps Ramadan (approximate dates). Food and drink ads are usually scheduled after sunset during the fasting month.", fix: "Schedule food and drink creative from sunset, or use a Ramadan-specific message by day.", matched: [], source: "rules" });
  }
  return findings;
}

export type BannedWords = { nouns: string[]; matched: string[]; message: string };

/** What in these words can't be advertised on public screens in the country, in one plain message; null when nothing is. */
export function bannedWords(text: string, country?: string): BannedWords | null {
  const hits = CONTENT_RULES.filter((rule) => bannedHere(rule, country)).map((rule) => ({ noun: rule.banned!.noun, words: findWords(rule.words, text).clear })).filter((hit) => hit.words.length);
  if (!hits.length) return null;
  const nouns = hits.map((hit) => hit.noun);
  const matched = hits.flatMap((hit) => hit.words).slice(0, 5);
  return {
    nouns, matched,
    message: `This ad can't be sent. Its words are about ${nouns.slice(0, 2).join(" and also ")} ("${matched.join('", "')}"), and such ads can't run on public screens in ${factsOf(country).place}. If that's a mistake, change the words and try again, or ask support.`,
  };
}

/** True when what the check found usually needs an ad permit. */
export const needsAdPermit = (findings: ContentFinding[]): boolean => findings.some((finding) => finding.permit);

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export function mergeFindings(rules: ContentFinding[], model: ContentFinding[]): ContentFinding[] {
  const byId = new Map<string, ContentFinding>();
  for (const finding of [...rules, ...model]) {
    const existing = byId.get(finding.ruleId);
    if (!existing) byId.set(finding.ruleId, finding);
    else if (SEVERITY_ORDER[finding.severity] < SEVERITY_ORDER[existing.severity]) byId.set(finding.ruleId, { ...finding, ...(existing.banned ? { banned: true as const } : {}), ...(existing.permit ? { permit: true as const } : {}), matched: [...new Set([...existing.matched, ...finding.matched])] });
  }
  return [...byId.values()].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.title.localeCompare(b.title));
}

const WORDS_ONLY = "This is a basic automatic check of the words; the reviewer checks the picture.";
const SUMMARIES = {
  likely_refused: `The words are likely to be refused as they stand. Fix the high-risk items first. ${WORDS_ONLY}`,
  needs_changes: `The words need changes or supporting documents. ${WORDS_ONLY}`,
  clear: `No common issues found in the words. ${WORDS_ONLY}`,
} as const;

/** Ads checked before the wording changed keep their old summary on record; people see today's wording. */
const RENAMED_SUMMARIES: Record<string, string> = {
  "Needs changes or supporting documents before submission.": SUMMARIES.needs_changes,
  "Needs changes or supporting documents.": SUMMARIES.needs_changes,
  "No common issues found. A person still reviews and submits it.": SUMMARIES.clear,
  "No common issues found. A person still reviews it.": SUMMARIES.clear,
  "Likely to be refused as it stands. Fix the high-risk items first.": SUMMARIES.likely_refused,
};
export const shownSummary = (summary: string): string => RENAMED_SUMMARIES[summary] ?? summary;

export function verdictFor(findings: ContentFinding[]): { verdict: "clear" | "needs_changes" | "likely_refused"; summary: string } {
  const verdict = findings.some((finding) => finding.severity === "high") ? "likely_refused" : findings.some((finding) => finding.severity === "medium") ? "needs_changes" : "clear";
  return { verdict, summary: SUMMARIES[verdict] };
}

export function permitPack(findings: ContentFinding[], context: { advertiser?: string; screenCount: number; flightStart?: string | null; flightEnd?: string | null }) {
  const items = [
    "Final creative for each screen size, in the publisher's file format",
    "English and Arabic copy as plain text",
    "Advertiser trade licence (copy)",
    "Brand or trademark authorization if the advertiser is not the brand owner",
    `Screen list with locations and dates${context.flightStart ? ` (${context.flightStart}${context.flightEnd ? ` to ${context.flightEnd}` : ""})` : ""}: ${context.screenCount} screen${context.screenCount === 1 ? "" : "s"}`,
  ];
  for (const finding of findings) {
    const rule = CONTENT_RULES.find((candidate) => candidate.id === finding.ruleId);
    if (rule?.permitItem && !items.includes(rule.permitItem)) items.push(rule.permitItem);
  }
  return {
    advertiser: context.advertiser ?? null,
    items,
    submittedBy: "A named person on your team submits this pack; ORKIVA never submits permits automatically.",
    rulePack: CONTENT_RULE_PACK_VERSION,
  };
}
