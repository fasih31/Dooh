import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { COUNTRIES, isCountry, type Country } from "./countries";
import { recordStore, withLock, type StoredRecord } from "./records";
import { isOrkivaAdministrator, spaceOf } from "./spaces";
import { canReview, countriesReviewedBy, isRegulatorSession, isTeamReviewer, setOfficeCountryLookup } from "./approval-authority";
import { governanceStore } from "../governance/store";
import { countryOr } from "./countries";

/**
 * Which country each government office reviews ads for. A Saudi reviewer sees
 * and decides only ads booked on Saudi screens. An office with no country on
 * record reviews nothing until the team gives it one.
 */
type Office = { name: string; countries: Country[] };
type RegulatorSettings = { offices: Record<string, Office>; updatedBy?: { name: string; at: string } };

const SETTING_ID = "regulator-countries";

/** The self-serve demo's two sample offices (auth/session.ts demoIdentities): one reviews the UAE, the other Saudi Arabia. The tests use the same two. */
const DEMO_OFFICES: Record<string, Office> = process.env["ORKIVA_REFERENCE_BUILD"] === "true" || process.env["NODE_ENV"] === "test"
  ? { "org-demo-authority": { name: "Demo Advertising Authority", countries: ["AE"] }, "org-demo-authority-sa": { name: "Demo Saudi Advertising Authority", countries: ["SA"] } }
  : {};

async function load(): Promise<RegulatorSettings> {
  const found = await recordStore().get<RegulatorSettings>("setting", SETTING_ID);
  return { offices: { ...DEMO_OFFICES, ...(found?.data.offices ?? {}) } };
}

async function save(next: RegulatorSettings, by: string) {
  const at = new Date().toISOString();
  const existing = await recordStore().get<RegulatorSettings>("setting", SETTING_ID);
  const record: StoredRecord<RegulatorSettings> = {
    kind: "setting", id: SETTING_ID, organizationId: "orkiva", status: "active",
    createdAt: existing?.createdAt ?? at, updatedAt: at,
    data: { offices: next.offices, updatedBy: { name: by, at } },
  };
  await recordStore().put(record);
}

/** Reads a list of countries from a form. At least one, each one we sell in. */
export function readCountries(input: unknown): Country[] {
  const list = Array.isArray(input) ? input : typeof input === "string" && input ? [input] : ["AE"];
  if (!list.length || !list.every(isCountry)) throw new GovernanceError(422, "COUNTRY_INVALID", "Pick a country ORKIVA works in");
  return [...new Set(list as Country[])];
}

export async function regulatorCountries(organizationId: string): Promise<Country[]> {
  return (await load()).offices[organizationId]?.countries ?? [];
}

/**
 * The countries this person may review right now: a government office its own countries, ORKIVA
 * Verification (while switched on) every country, anyone else none. The one check for the marketplace.
 */
export async function reviewCountriesFor(session: Pick<SessionClaims, "role" | "organizationId">): Promise<Country[]> {
  if (!(await canReview(session))) return [];
  // Each country names its own reviewer, or follows the platform-wide switch.
  if (isRegulatorSession(session)) {
    const government = await countriesReviewedBy("government");
    return (await regulatorCountries(session.organizationId)).filter((c) => government.includes(c));
  }
  if (isTeamReviewer(session)) return countriesReviewedBy("orkiva");
  return [];
}

setOfficeCountryLookup(regulatorCountries);

/**
 * Whether a government office may open an ad's file: its own, or one sent for review in a country it
 * reviews (main file, resized versions or the refused file it replaces), or approved for its countries' screens.
 */
export async function officeSeesCreative(session: Pick<SessionClaims, "role" | "organizationId">, creativeId: string, ownerOrganizationId: string): Promise<boolean> {
  if (ownerOrganizationId === session.organizationId) return true;
  if (!isRegulatorSession(session)) return false;
  const countries = await regulatorCountries(session.organizationId);
  type Sent = { country?: unknown; creativeId?: string; versions?: Array<{ creativeId: string }>; fixOf?: { before?: { creativeId?: string } } };
  for (const row of await recordStore().list<Sent>("submission", { limit: "all" })) {
    const files = [row.data.creativeId, ...(row.data.versions ?? []).map((v) => v.creativeId), row.data.fixOf?.before?.creativeId];
    if (files.includes(creativeId) && countries.includes(countryOr(row.data.country))) return true;
  }
  const store = governanceStore();
  const screens = new Map((await store.listScreens()).map((screen) => [screen.id, screen.country]));
  return (await store.listApprovals()).some((approval) =>
    (approval.claims.creativeId === creativeId || (approval.claims.versions ?? []).some((v) => v.creativeId === creativeId))
    && approval.claims.screens.some((id) => countries.includes(screens.get(id) ?? "AE")));
}

/**
 * Called when the team invites a reviewer, and the first time a reviewer opens the queue. An office that wasn't on
 * record then is added with no country, so the team sees it in the list and can choose.
 */
export async function recordRegulator(organizationId: string, name: string, countries: Country[] | null, by: string) {
  await withLock(`setting:${SETTING_ID}`, async () => {
    const current = await load();
    if (!countries && current.offices[organizationId]) return;
    current.offices[organizationId] = { name: clean(name, 120) || current.offices[organizationId]?.name || "Government office", countries: countries ?? current.offices[organizationId]?.countries ?? [] };
    await save(current, by);
  });
}

/**
 * The office a new reviewer joins: the one picked from the list, or none for a new office. A new office may not
 * take the name of one already here, or the same office's people would be split between two.
 */
export async function officeFor(organizationId: unknown, name: unknown): Promise<{ organizationId: string; name: string } | null> {
  const { offices } = await load();
  const id = clean(organizationId, 80);
  if (id) {
    if (!offices[id]) throw new GovernanceError(404, "OFFICE_NOT_FOUND", "That government office was not found");
    return { organizationId: id, name: offices[id].name };
  }
  const same = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
  const wanted = same(clean(name, 120));
  if (wanted && Object.values(offices).some((office) => same(office.name) === wanted)) throw new GovernanceError(409, "OFFICE_EXISTS", "This government office is already here. Pick it from the list.");
  return null;
}

export async function listRegulators(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team sees which office reviews which country");
  const { offices } = await load();
  return {
    countries: Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.name, currency: c.currency, vatPercent: Math.round(c.vatRate * 10_000) / 100 })),
    offices: Object.entries(offices).map(([organizationId, office]) => ({ organizationId, ...office })).sort((a, b) => a.name.localeCompare(b.name)),
    canChange: canSetRegulatorCountries(session),
  };
}

/** Who may change which office reviews which country; the web reads it as canChange to show the controls or a read-only view. */
export function canSetRegulatorCountries(session: Pick<SessionClaims, "role" | "organizationId">): boolean {
  return spaceOf(session) === "team" && isOrkivaAdministrator(session);
}

export async function setRegulatorCountries(session: SessionClaims, organizationId: string, input: Record<string, unknown>) {
  // Which office reviews which country decides who may approve ads, so only a Super Admin changes it (as with inviting reviewers).
  if (!canSetRegulatorCountries(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only an ORKIVA Super Admin changes which office reviews which country");
  const id = clean(organizationId, 80);
  const countries = readCountries(input.countries);
  await withLock(`setting:${SETTING_ID}`, async () => {
    const current = await load();
    const office = current.offices[id];
    if (!office) throw new GovernanceError(404, "OFFICE_NOT_FOUND", "That government office was not found");
    current.offices[id] = { ...office, countries };
    await save(current, session.name);
  });
  await logAction(session, "regulator.countries", id, { countries });
  return listRegulators(session);
}
