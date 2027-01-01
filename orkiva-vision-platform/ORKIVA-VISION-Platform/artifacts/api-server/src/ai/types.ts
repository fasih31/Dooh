/**
 * Shared types for the ORKIVA AI layer.
 *
 * Rule of the platform: models reason, policy authorizes, deterministic
 * services transact. Everything in this folder that touches money, prices,
 * availability or evidence is plain, testable code. The language model is only
 * used to read words (briefs, ad copy, screen photos) and to write words.
 */

export type InventoryScreen = {
  id: string;
  name: string;
  venue: string;
  location: string;
  /** Two-letter country; the UAE when not given. */
  country?: string;
  /** Arabic for the name, venue and area, shown on Arabic pages. */
  nameAr?: string | null;
  venueAr?: string | null;
  locationAr?: string | null;
  category: string;
  imageUrl?: string | null;
  status: string;
  score: number;
  uptime: number;
  /** Daily footfall / opportunity-to-see estimate supplied by the publisher. */
  footfall: number;
  /** Cost per thousand impressions in AED. */
  cpm: number;
  orientation: string;
  resolution: string;
  /** Visible height in metres, when the owner gave it. */
  heightM?: number | null;
  verified: boolean;
  capabilities: string[];
  latitude?: number | null;
  longitude?: number | null;
  availableSlots: number;
  nextWindow?: string | null;
};

export type BriefObjective =
  | "awareness"
  | "store_visits"
  | "launch"
  | "app_installs"
  | "event"
  | "recruitment";

export type StructuredBrief = {
  objective: BriefObjective;
  objectiveText: string;
  /** Areas the buyer named, matched against screen locations. */
  areas: string[];
  /** Venue types the buyer prefers (retail, office, fitness ...). */
  venueTypes: string[];
  audience: string;
  budgetAed: number;
  flightDays: number;
  startDate: string | null;
  languages: Array<"en" | "ar">;
  orientation: "any" | "landscape" | "portrait";
  /** Words that the model or the parser could not map to anything. */
  unresolved: string[];
  source: "claude" | "rules";
};

export type PlanLine = {
  screenId: string;
  screenName: string;
  location: string;
  screenNameAr?: string | null;
  locationAr?: string | null;
  category: string;
  allocationPercent: number;
  spendAed: number;
  cpm: number;
  impressions: number;
  playsPerDay: number;
  permitLeadDays: number;
  reasons: string[];
};

export type PlanOption = {
  id: string;
  label: string;
  strategy: "reach" | "fit" | "efficiency";
  totalSpendAed: number;
  impressions: number;
  /** Unique reach is an estimate, so it is always given as a range. */
  reachLow: number;
  reachHigh: number;
  averageCpm: number;
  permitLeadDays: number;
  earliestStart: string | null;
  lines: PlanLine[];
  why: string[];
  risks: string[];
};

export type AiTrace = {
  feature: string;
  mode: "claude" | "rules";
  model: string | null;
  confidence: number;
  reason: string;
  generatedAt: string;
};
