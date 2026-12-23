/**
 * Content and permit pre-check for UAE screens.
 *
 * This is a starting rule pack, not legal advice and not any authority's
 * official list. It flags what publishers and approvers commonly question so a
 * person can fix it before submitting. Every rule names why it exists; the
 * pack is versioned so each check records which rules it ran.
 */
export const CONTENT_RULE_PACK_VERSION = "orkiva-uae-content-0.1";

export type Severity = "high" | "medium" | "low";

export type ContentRule = {
  id: string;
  title: string;
  severity: Severity;
  pattern: RegExp;
  detail: string;
  fix: string;
  /** Extra item for the permit pack when this rule matches. */
  permitItem?: string;
};

export const CONTENT_RULES: ContentRule[] = [
  { id: "alcohol", title: "Alcohol", severity: "high", pattern: /\b(alcohol|beer|wine|vodka|whisk(?:e)?y|gin|rum|tequila|champagne|cocktails?|happy hour|brewery|liquor)\b|كحول|خمر|بيرة|نبيذ/i, detail: "Alcohol advertising in public spaces is tightly restricted and most UAE publishers refuse it.", fix: "Remove alcohol references, or confirm in writing that the publisher and venue accept it." },
  { id: "gambling", title: "Gambling or betting", severity: "high", pattern: /\b(casino|betting|bet now|wager|gambl\w*|jackpot|odds|sportsbook|poker|slots?)\b|قمار|رهان|مراهنة/i, detail: "Gambling and betting ads are restricted; only licensed operators may qualify, case by case.", fix: "Remove it, or attach the operator's licence and the publisher's written acceptance.", permitItem: "Operator licence for any lottery or gaming promotion" },
  { id: "pork", title: "Pork products", severity: "high", pattern: /\b(pork|bacon|ham|prosciutto|pepperoni|salami)\b|خنزير/i, detail: "Pork products are not advertised on public screens in the UAE.", fix: "Use a halal alternative or remove the product." },
  { id: "tobacco", title: "Tobacco, vaping or shisha", severity: "high", pattern: /\b(tobacco|cigarettes?|cigars?|vap(?:e|es|ing)|e-?cig\w*|shisha|hookah|nicotine)\b|تبغ|سجائر|شيشة|تدخين/i, detail: "Tobacco and vaping advertising is banned in the UAE.", fix: "Remove all tobacco, vaping and shisha references and imagery." },
  { id: "modesty", title: "Revealing or suggestive content", severity: "high", pattern: /\b(lingerie|bikini|swimwear|nud\w*|sexy|seductive|topless|dating app|hook ?up)\b/i, detail: "Screens in public places follow modesty standards; revealing or suggestive content is usually refused.", fix: "Use modest styling and neutral wording; check the image as well as the words." },
  { id: "politics-religion", title: "Political or religious message", severity: "high", pattern: /\b(election|vote for|political party|protest|religio\w*|church|temple|sect\w*)\b|انتخاب|حزب/i, detail: "Political, religious or sectarian messages need specific approval and are usually refused.", fix: "Remove the message, or get written approval before booking." },
  { id: "national-symbols", title: "National symbols or leaders", severity: "high", pattern: /\b(uae flag|national emblem|coat of arms|sheikh|his highness|ruler)\b|علم الإمارات|الشيخ|صاحب السمو/i, detail: "Using national symbols or images of leaders in ads needs official permission.", fix: "Remove them, or attach the written permission.", permitItem: "Written permission to use national symbols or leaders' images" },
  { id: "health-claims", title: "Health or medical claim", severity: "medium", pattern: /\b(cures?|treats?|clinically proven|doctor recommended|weight loss|lose \d+ ?kg|detox|supplements?|botox|filler|clinic|hospital|dental|pharma\w*)\b|علاج|عيادة|مستشفى/i, detail: "Health and medical ads usually need an advertising permit from the health authority before they run.", fix: "Get the health advertising permit, or remove the claim.", permitItem: "Health authority advertising permit for medical or health claims" },
  { id: "financial", title: "Investment or crypto promotion", severity: "medium", pattern: /\b(crypto\w*|bitcoin|token sale|ico|guaranteed returns?|forex|trading signals|invest(?:ment)? returns?|\d+% returns?)\b|عملات رقمية|استثمار/i, detail: "Financial and virtual-asset promotions may need approval from the relevant financial regulator.", fix: "Remove return promises and attach the regulator approval.", permitItem: "Financial regulator approval for investment or virtual-asset promotions" },
  { id: "superlatives", title: "Unproven claim", severity: "medium", pattern: /\b(best|no\.? ?1|number one|cheapest|lowest price|guaranteed|world'?s first)\b|#1\b|\b100\s?%|الأفضل|الأول|الأرخص/i, detail: "Claims like best, number one or cheapest need proof that approvers can check.", fix: "Add the source of the claim, or soften the wording.", permitItem: "Evidence for each comparative or superlative claim" },
  { id: "competitors", title: "Comparison with a competitor", severity: "medium", pattern: /\b(vs\.?|versus|better than|unlike other|compared to)\b/i, detail: "Comparing with competitors needs fair, provable claims and can be refused.", fix: "Remove the comparison or attach the evidence." },
  { id: "pricing", title: "Price or discount", severity: "low", pattern: /\b(aed|dhs?|dirhams?|sar|riyals?|\d+\s?%\s?off|sale|discount|offer)\b|درهم|ريال|خصم|عرض/i, detail: "Prices should be shown including VAT, and offers should state their dates and conditions.", fix: "Show prices including VAT and add the offer dates.", permitItem: "Promotion permit for discounts or sales, where the local authority requires one" },
];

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
};

export type ContentCheckInput = {
  headline: string;
  body?: string;
  imageDescription?: string;
  advertiserCategory?: string;
  flightStart?: string | null;
  flightEnd?: string | null;
};

export function overlapsRamadan(start?: string | null, end?: string | null): boolean {
  if (!start) return false;
  const finish = end ?? start;
  return APPROXIMATE_RAMADAN.some((window) => start <= window.end && finish >= window.start);
}

export function runContentRules(input: ContentCheckInput): ContentFinding[] {
  const text = [input.headline, input.body, input.imageDescription, input.advertiserCategory].filter(Boolean).join(" \n ");
  const findings: ContentFinding[] = [];
  for (const rule of CONTENT_RULES) {
    const global = new RegExp(rule.pattern.source, rule.pattern.flags.includes("g") ? rule.pattern.flags : `${rule.pattern.flags}g`);
    const matched = [...new Set([...text.matchAll(global)].map((match) => match[0].trim()).filter(Boolean))];
    if (matched.length) findings.push({ ruleId: rule.id, title: rule.title, severity: rule.severity, detail: rule.detail, fix: rule.fix, matched: matched.slice(0, 5), source: "rules" });
  }
  const copy = `${input.headline} ${input.body ?? ""}`;
  if (copy.trim() && !/[؀-ۿ]/.test(copy)) {
    findings.push({ ruleId: "arabic-missing", title: "No Arabic text", severity: "medium", detail: "Many UAE publishers and approvers expect Arabic alongside English on public screens.", fix: "Add an Arabic version of the headline.", matched: [], source: "rules" });
  }
  if (overlapsRamadan(input.flightStart, input.flightEnd) && /\b(food|eat|drink|burger|coffee|juice|snack|meal|lunch|breakfast|restaurant)\b|طعام|مشروب|قهوة|وجبة/i.test(text)) {
    findings.push({ ruleId: "ramadan-daytime", title: "Food or drink during Ramadan", severity: "medium", detail: "The flight overlaps Ramadan (approximate dates). Food and drink ads are usually scheduled after sunset during the fasting month.", fix: "Schedule food and drink creative from sunset, or use a Ramadan-specific message by day.", matched: [], source: "rules" });
  }
  return findings;
}

const SEVERITY_ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

export function mergeFindings(rules: ContentFinding[], model: ContentFinding[]): ContentFinding[] {
  const byId = new Map<string, ContentFinding>();
  for (const finding of [...rules, ...model]) {
    const existing = byId.get(finding.ruleId);
    if (!existing) byId.set(finding.ruleId, finding);
    else if (SEVERITY_ORDER[finding.severity] < SEVERITY_ORDER[existing.severity]) byId.set(finding.ruleId, { ...finding, matched: [...new Set([...existing.matched, ...finding.matched])] });
  }
  return [...byId.values()].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.title.localeCompare(b.title));
}

/** Ads checked before the wording changed keep their old summary on record; people see today's wording. */
const RENAMED_SUMMARIES: Record<string, string> = {
  "Needs changes or supporting documents before submission.": "Needs changes or supporting documents.",
  "No common issues found. A person still reviews and submits it.": "No common issues found. A person still reviews it.",
};
export const shownSummary = (summary: string): string => RENAMED_SUMMARIES[summary] ?? summary;

export function verdictFor(findings: ContentFinding[]): { verdict: "clear" | "needs_changes" | "likely_refused"; summary: string } {
  if (findings.some((finding) => finding.severity === "high")) return { verdict: "likely_refused", summary: "Likely to be refused as it stands. Fix the high-risk items first." };
  if (findings.some((finding) => finding.severity === "medium")) return { verdict: "needs_changes", summary: "Needs changes or supporting documents." };
  return { verdict: "clear", summary: "No common issues found. A person still reviews it." };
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
