import type { BriefObjective, StructuredBrief } from "./types";

/**
 * Combines what the model read from a brief with the deterministic parser.
 * Figures the brief states (budget, length, start date), as read by the
 * deterministic parser and passed in as `stated`, always win; the model only fills gaps, and only with values ORKIVA can check.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
function isoDate(value: unknown): string | null {
  return typeof value === "string" && ISO_DATE.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
}

export const OBJECTIVES: BriefObjective[] = ["awareness", "store_visits", "launch", "app_installs", "event", "recruitment"];
export const VENUE_TYPES = ["Retail", "Office", "Fitness", "Transit", "Luxury", "Hospitality", "Community", "Culture", "Entertainment", "Events"];

export type ModelBrief = {
  objective: string;
  areas: string[];
  venueTypes: string[];
  audience: string;
  budgetAed: number | null;
  flightDays: number | null;
  startDate: string | null;
  languages: string[];
  orientation: string;
  unresolved: string[];
};

export const BRIEF_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["objective", "areas", "venueTypes", "audience", "budgetAed", "flightDays", "startDate", "languages", "orientation", "unresolved"],
  properties: {
    objective: { type: "string", enum: OBJECTIVES },
    areas: { type: "array", items: { type: "string" } },
    venueTypes: { type: "array", items: { type: "string", enum: VENUE_TYPES } },
    audience: { type: "string" },
    budgetAed: { type: ["number", "null"] },
    flightDays: { type: ["integer", "null"] },
    startDate: { type: ["string", "null"] },
    languages: { type: "array", items: { type: "string", enum: ["en", "ar"] } },
    orientation: { type: "string", enum: ["any", "landscape", "portrait"] },
    unresolved: { type: "array", items: { type: "string" } },
  },
};

/** The parser's figures win wherever the brief states them; the model fills the gaps. */
export type StatedFigures = { budgetAed: number | null; flightDays: number | null; startDate: string | null };

export function mergeBrief(stated: StatedFigures, rules: StructuredBrief, model: ModelBrief | null, locations: string[], today = new Date()): StructuredBrief {
  if (!model) return rules;
  const known = new Map(locations.map((location) => [location.toLowerCase(), location]));
  const modelAreas = model.areas.map((area) => known.get(area.trim().toLowerCase())).filter((area): area is string => Boolean(area));
  const statedBudget = stated.budgetAed;
  const modelBudget = model.budgetAed !== null && model.budgetAed >= 500 && model.budgetAed <= 10_000_000 ? Math.round(model.budgetAed) : null;
  const budgetAed = statedBudget ?? modelBudget ?? rules.budgetAed;
  const todayIso = today.toISOString().slice(0, 10);
  const modelStart = isoDate(model.startDate) && String(model.startDate) >= todayIso ? model.startDate : null;
  const flightDays = stated.flightDays ?? (model.flightDays && model.flightDays >= 1 && model.flightDays <= 365 ? model.flightDays : rules.flightDays);
  const unresolved = [...new Set([...model.unresolved.map((item) => item.slice(0, 80)).slice(0, 6), ...(budgetAed ? [] : ["budget"])])];
  return {
    objective: OBJECTIVES.includes(model.objective as BriefObjective) ? (model.objective as BriefObjective) : rules.objective,
    objectiveText: rules.objectiveText,
    areas: [...new Set([...rules.areas, ...modelAreas])],
    venueTypes: [...new Set([...rules.venueTypes, ...model.venueTypes.filter((venue) => VENUE_TYPES.includes(venue))])],
    audience: model.audience.slice(0, 160) || rules.audience,
    budgetAed,
    flightDays,
    startDate: stated.startDate ?? modelStart,
    languages: model.languages.length ? (model.languages.filter((language) => language === "en" || language === "ar") as Array<"en" | "ar">) : rules.languages,
    orientation: model.orientation === "landscape" || model.orientation === "portrait" ? model.orientation : rules.orientation,
    unresolved,
    source: "claude",
  };
}
