import type { BriefObjective, StructuredBrief } from "./types";

/**
 * Combines what the model read from a brief with the deterministic parser.
 * Figures the brief states (budget, length, start date), as read by the
 * deterministic parser and passed in as `stated`, always win. Model suggestions never determine material financial or schedule fields.
 */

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

/** Material figures are provided by the deterministic parser, never inferred by the model. */
export type StatedFigures = { budgetAed: number | null; flightDays: number | null; startDate: string | null };

export function mergeBrief(stated: StatedFigures, rules: StructuredBrief, model: ModelBrief | null, locations: string[], _today = new Date()): StructuredBrief {
  if (!model || typeof model !== "object" || typeof model.objective !== "string" ||
      typeof model.audience !== "string" || typeof model.orientation !== "string" ||
      ![model.areas, model.venueTypes, model.languages, model.unresolved].every(
        (values) => Array.isArray(values) && values.length <= 100 && values.every((value) => typeof value === "string" && value.length <= 1000),
      )) return rules;
  const known = new Map(locations.map((location) => [location.toLowerCase(), location]));
  const modelAreas = model.areas.map((area) => known.get(area.trim().toLowerCase())).filter((area): area is string => Boolean(area));
  const budgetAed = stated.budgetAed ?? rules.budgetAed;
  const flightDays = stated.flightDays ?? rules.flightDays;
  const unresolved = [...new Set([...model.unresolved.map((item) => item.slice(0, 80)).slice(0, 6), ...(!budgetAed ? ["budget"] : []), ...(stated.flightDays === null ? ["flightDays"] : []), ...(stated.startDate === null ? ["startDate"] : [])])];
  return {
    objective: OBJECTIVES.includes(model.objective as BriefObjective) ? (model.objective as BriefObjective) : rules.objective,
    objectiveText: rules.objectiveText,
    areas: [...new Set([...rules.areas, ...modelAreas])],
    venueTypes: [...new Set([...rules.venueTypes, ...model.venueTypes.filter((venue) => VENUE_TYPES.includes(venue))])],
    audience: model.audience.slice(0, 160) || rules.audience,
    budgetAed,
    flightDays,
    startDate: stated.startDate ?? rules.startDate,
    languages: model.languages.length ? (model.languages.filter((language) => language === "en" || language === "ar") as Array<"en" | "ar">) : rules.languages,
    orientation: model.orientation === "landscape" || model.orientation === "portrait" ? model.orientation : rules.orientation,
    unresolved,
    source: "claude",
  };
}
