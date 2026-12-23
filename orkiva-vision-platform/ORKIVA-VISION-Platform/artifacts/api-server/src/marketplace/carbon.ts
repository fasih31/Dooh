/**
 * Carbon estimates for digital screens and lit billboards.
 *
 * Energy = the screen's average power x the hours it is on, and a booking's
 * share of that is the ad's share of the screen's time. CO2 = energy x the
 * country's grid factor. Every figure here is an estimate and is labelled as
 * one; an owner who knows the screen's measured power can enter it, and the
 * grid factors can be replaced with the utility's own published figures
 * through ORKIVA_GRID_KG_PER_KWH_<COUNTRY>. Nothing is sent to an outside service.
 */
import type { ScreenRecord } from "../governance/store";
import { family } from "../ai/pricing";
import { countryOr, type Country } from "./countries";
import { isPrinted, type ScreenDetails } from "./commerce";

/** Approximate national grid averages, kg CO2e per kWh. Replace with the utility's published figure where you have it. */
const GRID_DEFAULTS: Record<Country, number> = { AE: 0.41, SA: 0.57, QA: 0.49 };
/** Average draw over a day, watts per square metre of screen. Outdoor screens run much brighter. */
const W_PER_M2 = { indoor: 250, outdoor: 450 } as const;
/** Floodlights or LED strips on a lit printed board, per square metre, on for about 12 hours a night. */
const LIT_W_PER_M2 = 60;
export const LIT_HOURS = 12;
/** Typical sizes when the owner hasn't given one: a 55-inch indoor screen, a 6 x 3 m roadside screen. */
const TYPICAL_M2 = { indoor: 0.85, outdoor: 18 } as const;

export function gridFactor(country: unknown): { kgPerKwh: number; source: "set" | "default" } {
  const code = countryOr(country);
  const set = Number(process.env[`ORKIVA_GRID_KG_PER_KWH_${code}`]);
  if (Number.isFinite(set) && set > 0 && set < 2) return { kgPerKwh: set, source: "set" };
  return { kgPerKwh: GRID_DEFAULTS[code] ?? 0.5, source: "default" };
}

export type Power = { watts: number; basis: "owner" | "size" | "typical" | "unlit" };

/** A screen's average power: what the owner measured, else worked out from its size and where it is. */
export function powerOf(screen: Pick<ScreenRecord, "name" | "venue">, details: ScreenDetails): Power {
  const printed = isPrinted(details);
  if (printed && !details.lit) return { watts: 0, basis: "unlit" };
  if (details.powerW) return { watts: details.powerW, basis: "owner" };
  const place = family(`${screen.venue ?? ""} ${screen.name}`) === "outdoor" || printed ? "outdoor" : "indoor";
  const known = details.widthM && details.heightM ? details.widthM * details.heightM : null;
  const area = known ?? TYPICAL_M2[place];
  const watts = Math.round(area * (printed ? LIT_W_PER_M2 : W_PER_M2[place]));
  return { watts, basis: known ? "size" : "typical" };
}

const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;

/** Energy and CO2 for a share of a screen's on-time. */
export function carbonOf(watts: number, hoursOn: number, share: number, country: unknown) {
  const kWh = (watts * hoursOn * share) / 1000;
  const { kgPerKwh } = gridFactor(country);
  return { kWh: round(kWh, 2), kgCo2e: round(kWh * kgPerKwh, 2) };
}

/** Grams of CO2e for every 1000 views, the figure brands compare across media. */
export const gramsPerThousand = (kgCo2e: number, views: number) => (views > 0 ? round((kgCo2e * 1_000_000) / views, 1) : null);
