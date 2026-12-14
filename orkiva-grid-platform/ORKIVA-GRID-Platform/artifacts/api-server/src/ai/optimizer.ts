import type { InventoryScreen, PlanLine, PlanOption, StructuredBrief } from "./types";

/**
 * Deterministic media planner. Given a structured brief and the screens that
 * are verified and bookable right now, it builds three plans (most reach, best
 * fit, lowest cost) with exact spend per screen. No language model is involved:
 * the same brief and inventory always give the same plans.
 *
 * Every number that is an assumption rather than data lives in
 * PLANNING_ASSUMPTIONS so operations can tune it and buyers can see it.
 */
export const PLANNING_ASSUMPTIONS = {
  /** Impressions a screen can deliver per day at 100% share of voice, as a multiple of daily footfall. */
  impressionsPerFootfallAtFullShare: 2,
  /** Largest share of a screen's loop one buyer may take. */
  maxShareOfVoice: 0.5,
  /** Loop and operating hours used to turn spend into plays per day. */
  spotSeconds: 10,
  loopSeconds: 60,
  operatingHoursPerDay: 18,
  /** Average times one person sees the campaign; reach is impressions divided by this range. */
  frequencyLow: 2.5,
  frequencyHigh: 4,
  /** Most screens one plan uses, so it stays easy to approve and verify. */
  maxScreensPerPlan: 12,
  minScreensPerPlan: 2,
  /** Smallest spend worth booking on one screen, in AED. */
  minSpendPerScreenAed: 750,
} as const;

/**
 * Working days needed before a campaign can start on a screen, by venue type.
 * These are planning defaults to confirm with operations and each publisher;
 * they are not statements of any authority's official timeline.
 */
export const PERMIT_LEAD_DAYS: Array<[RegExp, number]> = [
  [/transit|airport|metro/i, 7],
  [/outdoor|roadside|street/i, 10],
  [/indoor|mall|office|gym|fitness|cinema|entertainment|events/i, 3],
];
const DEFAULT_PERMIT_LEAD_DAYS = 5;

export function permitLeadDays(screen: Pick<InventoryScreen, "category">): number {
  let lead = 0;
  for (const [pattern, days] of PERMIT_LEAD_DAYS) if (pattern.test(screen.category)) lead = Math.max(lead, days);
  return lead || DEFAULT_PERMIT_LEAD_DAYS;
}

export function addWorkingDays(start: Date, workingDays: number): Date {
  const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  let remaining = workingDays;
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    const day = date.getUTCDay();
    // UAE weekend: Saturday and Sunday.
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return date;
}

export function isBookable(screen: InventoryScreen): boolean {
  return screen.verified && screen.availableSlots > 0 && screen.cpm > 0 && screen.footfall > 0 && !/paused|offline|maintenance|suspended/i.test(screen.status);
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

type ScoredScreen = { screen: InventoryScreen; fit: number; quality: number; reasons: string[]; areaMatch: boolean };

export function scoreScreen(screen: InventoryScreen, brief: StructuredBrief): ScoredScreen {
  const reasons: string[] = [];
  const areaMatch = brief.areas.some((area) => screen.location.toLowerCase() === area.toLowerCase() || screen.location.toLowerCase().includes(area.toLowerCase()));
  let fit = 1;
  if (brief.areas.length) {
    fit *= areaMatch ? 1 : 0.35;
    if (areaMatch) reasons.push(`In ${screen.location}, which the brief names`);
  }
  const venueMatch = brief.venueTypes.find((venue) => screen.category.toLowerCase().includes(venue.toLowerCase()));
  if (brief.venueTypes.length) {
    fit *= venueMatch ? 1 : 0.5;
    if (venueMatch) reasons.push(`${venueMatch} venue, which suits this audience`);
  } else fit *= 0.8;
  const orientation = screen.orientation.toLowerCase();
  if (brief.orientation !== "any" && !orientation.includes(brief.orientation)) fit *= 0.4;
  if (brief.objective === "store_visits" && /retail|fitness|community|hospitality/i.test(screen.category)) {
    fit *= 1.15;
    reasons.push("Close to where people shop, which suits store visits");
  }
  if (brief.objective === "launch" && screen.capabilities.some((capability) => /premium/i.test(capability))) {
    fit *= 1.15;
    reasons.push("Premium screen, which suits a launch");
  }
  if (brief.objective === "app_installs" && screen.capabilities.some((capability) => /qr/i.test(capability))) {
    fit *= 1.15;
    reasons.push("Supports QR codes for installs");
  }
  const quality = Math.max(0, Math.min(1, (screen.score / 100) * (screen.uptime / 100)));
  if (screen.uptime >= 99.5) reasons.push(`Uptime ${screen.uptime.toFixed(1)}%`);
  return { screen, fit: Math.min(1, fit), quality, reasons, areaMatch };
}

function capacitySpendAed(screen: InventoryScreen, flightDays: number): number {
  const impressions = screen.footfall * PLANNING_ASSUMPTIONS.impressionsPerFootfallAtFullShare * PLANNING_ASSUMPTIONS.maxShareOfVoice * flightDays;
  return (impressions / 1000) * screen.cpm;
}

function rankFor(strategy: PlanOption["strategy"], scored: ScoredScreen[]): ScoredScreen[] {
  const value = (item: ScoredScreen) => {
    const impressionsPerAed = 1000 / item.screen.cpm;
    if (strategy === "reach") return Math.sqrt(item.fit) * item.quality * impressionsPerAed * Math.log10(10 + item.screen.footfall);
    if (strategy === "fit") return item.fit * item.fit * item.quality;
    return item.fit * item.quality * impressionsPerAed;
  };
  return [...scored].sort((a, b) => value(b) - value(a) || a.screen.id.localeCompare(b.screen.id));
}

/** Integer percentages that add up to exactly 100 (largest remainder method). */
export function toPercentages(amounts: number[]): number[] {
  const total = amounts.reduce((sum, amount) => sum + amount, 0);
  if (total <= 0) return amounts.map(() => 0);
  const raw = amounts.map((amount) => (amount / total) * 100);
  const floors = raw.map(Math.floor);
  let remainder = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = raw.map((value, index) => ({ index, fraction: value - Math.floor(value) })).sort((a, b) => b.fraction - a.fraction);
  for (const { index } of order) {
    if (remainder <= 0) break;
    floors[index] += 1;
    remainder -= 1;
  }
  return floors;
}

function allocate(ranked: ScoredScreen[], strategy: PlanOption["strategy"], budget: number, flightDays: number) {
  const { maxScreensPerPlan, minScreensPerPlan, minSpendPerScreenAed } = PLANNING_ASSUMPTIONS;
  const affordable = Math.max(minScreensPerPlan, Math.floor(budget / minSpendPerScreenAed));
  const chosen = ranked.slice(0, Math.min(maxScreensPerPlan, affordable, ranked.length));
  const weightOf = (item: ScoredScreen, index: number) => {
    const base = strategy === "fit" ? item.fit * item.quality : strategy === "reach" ? item.screen.footfall * item.quality : item.fit / item.screen.cpm;
    return Math.max(0.0001, base) / (1 + index * 0.08);
  };
  const caps = chosen.map((item) => capacitySpendAed(item.screen, flightDays));
  const spend = chosen.map(() => 0);
  let remaining = budget;
  let open = chosen.map((_, index) => index);
  // Water-filling: share what is left by weight, never above a screen's capacity.
  for (let round = 0; round < 20 && remaining > 0.5 && open.length; round += 1) {
    const totalWeight = open.reduce((sum, index) => sum + weightOf(chosen[index], index), 0);
    let used = 0;
    for (const index of open) {
      const share = (remaining * weightOf(chosen[index], index)) / totalWeight;
      const room = caps[index] - spend[index];
      const add = Math.min(share, room);
      spend[index] += add;
      used += add;
    }
    remaining -= used;
    open = open.filter((index) => caps[index] - spend[index] > 0.5);
  }
  // Drop screens that ended up below the minimum worth booking and give their spend to the rest.
  const keep = chosen.map((_, index) => index).filter((index) => spend[index] >= minSpendPerScreenAed || chosen.length <= minScreensPerPlan);
  const dropped = chosen.map((_, index) => index).filter((index) => !keep.includes(index));
  let freed = dropped.reduce((sum, index) => sum + spend[index], 0);
  for (const index of keep) {
    if (freed <= 0) break;
    const add = Math.min(freed, caps[index] - spend[index]);
    spend[index] += add;
    freed -= add;
  }
  return keep.map((index) => ({ item: chosen[index], spend: Math.round(spend[index] * 100) / 100 }));
}

const LABELS: Record<PlanOption["strategy"], string> = {
  reach: "Most people reached",
  fit: "Closest to your brief",
  efficiency: "Lowest cost per thousand",
};

export function buildPlans(brief: StructuredBrief, inventory: InventoryScreen[], today = new Date()): { plans: PlanOption[]; excluded: number; bookable: number } {
  const bookable = inventory.filter(isBookable);
  const scored = bookable.map((screen) => scoreScreen(screen, brief));
  const plans: PlanOption[] = [];
  const strategies: PlanOption["strategy"][] = ["reach", "fit", "efficiency"];
  for (const strategy of strategies) {
    if (!brief.budgetAed || !scored.length) break;
    let pool = scored;
    if (strategy === "fit" && brief.areas.length) {
      const inArea = scored.filter((item) => item.areaMatch);
      if (inArea.length >= PLANNING_ASSUMPTIONS.minScreensPerPlan) pool = inArea;
    }
    const allocation = allocate(rankFor(strategy, pool), strategy, brief.budgetAed, brief.flightDays);
    if (!allocation.length) continue;
    const percentages = toPercentages(allocation.map((entry) => entry.spend));
    const lines: PlanLine[] = allocation.map((entry, index) => {
      const { screen } = entry.item;
      const impressions = Math.round((entry.spend / screen.cpm) * 1000);
      const fullShareImpressionsPerDay = screen.footfall * PLANNING_ASSUMPTIONS.impressionsPerFootfallAtFullShare;
      const shareOfVoice = Math.min(1, impressions / brief.flightDays / fullShareImpressionsPerDay);
      const loopsPerDay = (PLANNING_ASSUMPTIONS.operatingHoursPerDay * 3600) / PLANNING_ASSUMPTIONS.loopSeconds;
      const spotsPerLoop = PLANNING_ASSUMPTIONS.loopSeconds / PLANNING_ASSUMPTIONS.spotSeconds;
      return {
        screenId: screen.id,
        screenName: screen.name,
        location: screen.location,
        screenNameAr: screen.nameAr ?? null,
        locationAr: screen.locationAr ?? null,
        category: screen.category,
        allocationPercent: percentages[index],
        spendAed: entry.spend,
        cpm: screen.cpm,
        impressions,
        playsPerDay: Math.max(1, Math.round(loopsPerDay * spotsPerLoop * shareOfVoice)),
        permitLeadDays: permitLeadDays(screen),
        reasons: entry.item.reasons.slice(0, 3),
      };
    });
    const totalSpend = Math.round(lines.reduce((sum, line) => sum + line.spendAed, 0) * 100) / 100;
    const impressions = lines.reduce((sum, line) => sum + line.impressions, 0);
    const leadDays = Math.max(...lines.map((line) => line.permitLeadDays));
    const earliest = addWorkingDays(today, leadDays).toISOString().slice(0, 10);
    const requestedStart = brief.startDate;
    const risks: string[] = [];
    if (totalSpend < brief.budgetAed * 0.98) risks.push(`Only AED ${Math.round(totalSpend).toLocaleString("en-US")} of the AED ${Math.round(brief.budgetAed).toLocaleString("en-US")} budget fits on bookable screens; the rest is not allocated.`);
    if (requestedStart && requestedStart < earliest) risks.push(`The brief asks to start on ${requestedStart}, but these screens need until about ${earliest} for approvals.`);
    if (brief.areas.length && !lines.some((line) => brief.areas.some((area) => line.location.toLowerCase().includes(area.toLowerCase())))) risks.push("No bookable screen is in the areas the brief names; this plan uses nearby areas.");
    const orientations = new Set(allocation.map((entry) => /portrait/i.test(entry.item.screen.orientation) ? "portrait" : "landscape"));
    if (orientations.size > 1) risks.push("Mixes portrait and landscape screens, so the ad is needed in both sizes.");
    if (brief.unresolved.length) risks.push(`Not clear from the brief: ${brief.unresolved.join(", ")}.`);
    const averageCpm = impressions ? Math.round((totalSpend / impressions) * 1000 * 100) / 100 : 0;
    const why: string[] = [];
    if (strategy === "reach") why.push("Puts more of the budget on busy, well-priced screens to reach the most people.");
    if (strategy === "fit") why.push(brief.areas.length ? `Keeps the budget on screens in ${brief.areas.join(", ")} that match the audience.` : "Keeps the budget on the screens that best match the audience and objective.");
    if (strategy === "efficiency") why.push("Favours screens with the lowest cost per thousand views that still fit the brief.");
    why.push(`${lines.length} ${plural(lines.length, "screen", "screens")}, about ${impressions.toLocaleString("en-US")} views over ${brief.flightDays} ${plural(brief.flightDays, "day", "days")} at an average AED ${averageCpm} per thousand.`);
    plans.push({
      id: `${strategy}-${lines.map((line) => line.screenId).join("-")}`.slice(0, 120),
      label: LABELS[strategy],
      strategy,
      totalSpendAed: totalSpend,
      impressions,
      reachLow: Math.round(impressions / PLANNING_ASSUMPTIONS.frequencyHigh),
      reachHigh: Math.round(impressions / PLANNING_ASSUMPTIONS.frequencyLow),
      averageCpm,
      permitLeadDays: leadDays,
      earliestStart: earliest,
      lines,
      why,
      risks,
    });
  }
  // Two strategies can land on the same screens; keep only distinct plans.
  const seen = new Set<string>();
  const distinct = plans.filter((plan) => {
    const key = plan.lines.map((line) => `${line.screenId}:${Math.round(line.spendAed)}`).join("|");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { plans: distinct, excluded: inventory.length - bookable.length, bookable: bookable.length };
}
