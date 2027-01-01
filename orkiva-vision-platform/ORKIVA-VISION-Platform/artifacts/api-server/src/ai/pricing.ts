import type { InventoryScreen } from "./types";

/**
 * Floor-price suggestion for a new screen, from comparable verified screens.
 * The owner always sets the final price; this only shows what similar screens
 * charge and why the suggestion sits where it does.
 */

export type ScreenDraft = {
  category: string;
  location: string;
  footfall: number;
  uptime?: number;
  resolution?: string;
  orientation?: string;
};

export function family(category: string): string {
  const lower = category.toLowerCase();
  if (/transit|airport|metro/.test(lower)) return "transit";
  if (/luxury|premium/.test(lower)) return "luxury";
  if (/office|business/.test(lower)) return "office";
  if (/fitness|gym/.test(lower)) return "fitness";
  if (/retail|mall/.test(lower)) return "retail";
  return /outdoor|roadside|road|highway|billboard|plaza/.test(lower) ? "outdoor" : "indoor";
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const index = (sorted.length - 1) * p;
  const low = Math.floor(index);
  const high = Math.ceil(index);
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
}

export type FloorPriceSuggestion = {
  suggestedCpm: number;
  rangeLow: number;
  rangeHigh: number;
  comparables: Array<{ id: string; name: string; location: string; cpm: number; footfall: number }>;
  adjustments: string[];
  basis: "same area and type" | "same type" | "whole network" | "own price" | "none";
};

/**
 * How often the owner's own screen was booked lately (from marketplace/learning.ts). A screen booked
 * on most days can ask a little more; one rarely booked, a little less. Small and capped, and only
 * when there is data behind it.
 */
export type DemandSignal = { bookedShare: number; confidence: "none" | "low" | "medium" | "high"; days: number; bookings: number };
const DEMAND_STEP: Record<DemandSignal["confidence"], number> = { none: 0, low: 0.04, medium: 0.07, high: 0.1 };

export function demandFactor(demand: DemandSignal | undefined): number {
  if (!demand || demand.days < 14) return 1;
  const step = DEMAND_STEP[demand.confidence] ?? 0;
  if (demand.bookedShare >= 0.8 && demand.bookings >= 3) return Math.round((1 + step) * 100) / 100;
  if (demand.bookedShare <= 0.2 && demand.days >= 30) return Math.round((1 - step) * 100) / 100;
  return 1;
}

export function suggestFloorPrice(draft: ScreenDraft, inventory: InventoryScreen[], demand?: DemandSignal): FloorPriceSuggestion {
  const verified = inventory.filter((screen) => screen.verified && screen.cpm > 0);
  const sameFamily = verified.filter((screen) => family(screen.category) === family(draft.category));
  const sameArea = sameFamily.filter((screen) => screen.location.toLowerCase() === draft.location.toLowerCase());
  const [pool, basis]: [InventoryScreen[], FloorPriceSuggestion["basis"]] =
    sameArea.length >= 2 ? [sameArea, "same area and type"] : sameFamily.length >= 2 ? [sameFamily, "same type"] : verified.length ? [verified, "whole network"] : [[], "none"];
  if (!pool.length) return { suggestedCpm: 0, rangeLow: 0, rangeHigh: 0, comparables: [], adjustments: ["No verified screens to compare with yet; set the price by hand."], basis };
  const cpms = pool.map((screen) => screen.cpm).sort((a, b) => a - b);
  const footfalls = pool.map((screen) => screen.footfall).sort((a, b) => a - b);
  let cpm = percentile(cpms, 0.5);
  const adjustments: string[] = [`Median of ${pool.length} comparable ${pool.length === 1 ? "screen" : "screens"} (${basis}): AED ${cpm.toFixed(2)} per thousand.`];
  const medianFootfall = percentile(footfalls, 0.5);
  if (draft.footfall > 0 && medianFootfall > 0) {
    // Busier screens earn a modest premium; capped so one figure cannot swing the price.
    const factor = Math.max(0.85, Math.min(1.15, 1 + 0.15 * Math.log2(draft.footfall / medianFootfall)));
    if (Math.abs(factor - 1) >= 0.01) adjustments.push(`${factor > 1 ? "Busier" : "Quieter"} than comparable screens: ${factor > 1 ? "+" : ""}${Math.round((factor - 1) * 100)}%.`);
    cpm *= factor;
  }
  if (draft.resolution && /3840|4096|2160/.test(draft.resolution)) {
    cpm *= 1.05;
    adjustments.push("4K screen: +5%.");
  }
  const byDemand = demandFactor(demand);
  if (byDemand !== 1 && demand) {
    cpm *= byDemand;
    const share = Math.round(demand.bookedShare * 100);
    const change = Math.round(Math.abs(byDemand - 1) * 100);
    adjustments.push(byDemand > 1
      ? `Booked on ${share}% of days lately, so the suggestion is ${change}% higher.`
      : `Booked on ${share}% of days lately, so the suggestion is ${change}% lower.`);
  }
  if (draft.uptime !== undefined && draft.uptime < 98) {
    cpm *= 0.93;
    adjustments.push("Uptime below 98%: -7% until it improves.");
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    suggestedCpm: round(cpm),
    rangeLow: round(Math.min(cpm, percentile(cpms, 0.25))),
    rangeHigh: round(Math.max(cpm, percentile(cpms, 0.75))),
    comparables: pool.slice(0, 6).map((screen) => ({ id: screen.id, name: screen.name, location: screen.location, cpm: screen.cpm, footfall: screen.footfall })),
    adjustments,
    basis,
  };
}

export type SlotPackage = { id: string; label: string; hours: string; days: string; discountPercent: number; cpm: number; note: string };

/**
 * Packages that sell the hours a screen usually has left over. Discounts are
 * defaults the owner can change before publishing.
 */
export function packageUnsoldSlots(floorCpm: number, category: string): SlotPackage[] {
  if (floorCpm <= 0) return [];
  const round = (value: number) => Math.round(value * 100) / 100;
  const office = /office|business/i.test(category);
  const packages: SlotPackage[] = [
    { id: "early", label: "Early mornings", hours: "06:00-10:00", days: "Every day", discountPercent: 20, cpm: round(floorCpm * 0.8), note: "Quiet hours that rarely sell at full price." },
    office
      ? { id: "weekend", label: "Weekends", hours: "All day", days: "Saturday and Sunday", discountPercent: 30, cpm: round(floorCpm * 0.7), note: "Office screens see fewer people at weekends." }
      : { id: "weekday-day", label: "Weekday daytime", hours: "10:00-16:00", days: "Monday to Friday", discountPercent: 15, cpm: round(floorCpm * 0.85), note: "Fills the slower part of the working week." },
    { id: "late", label: "Late nights", hours: "22:00-02:00", days: "Thursday to Saturday", discountPercent: 10, cpm: round(floorCpm * 0.9), note: "Good for dining, delivery and entertainment brands." },
  ];
  return packages;
}

export const PASSPORT_REQUIRED_FIELDS = ["name", "venue", "location", "category", "orientation", "resolution", "widthM", "heightM", "footfall", "operatingHours", "photos"] as const;

export function passportCompleteness(passport: Record<string, unknown>): { percent: number; missing: string[] } {
  const missing = PASSPORT_REQUIRED_FIELDS.filter((field) => {
    const value = passport[field];
    if (Array.isArray(value)) return value.length === 0;
    return value === undefined || value === null || value === "" || value === 0;
  });
  return { percent: Math.round(((PASSPORT_REQUIRED_FIELDS.length - missing.length) / PASSPORT_REQUIRED_FIELDS.length) * 100), missing: [...missing] };
}
