import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { COUNTRIES, isCountry, type Country } from "./countries";
import { recordStore, withLock, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";

/**
 * Which country each government office reviews ads for. A Saudi reviewer sees
 * and decides only ads booked on Saudi screens. Offices invited before
 * countries existed review the UAE.
 */
type Office = { name: string; countries: Country[] };
type RegulatorSettings = { offices: Record<string, Office>; updatedBy?: { name: string; at: string } };

const SETTING_ID = "regulator-countries";

async function load(): Promise<RegulatorSettings> {
  const found = await recordStore().get<RegulatorSettings>("setting", SETTING_ID);
  return { offices: found?.data.offices ?? {} };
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
  if (!list.length || !list.every(isCountry)) throw new GovernanceError(422, "COUNTRY_INVALID", "Pick the UAE, Saudi Arabia or Qatar");
  return [...new Set(list as Country[])];
}

export async function regulatorCountries(organizationId: string): Promise<Country[]> {
  return (await load()).offices[organizationId]?.countries ?? ["AE"];
}

/** Called when the team invites a reviewer, and the first time a reviewer opens the queue. */
export async function recordRegulator(organizationId: string, name: string, countries: Country[] | null, by: string) {
  await withLock(`setting:${SETTING_ID}`, async () => {
    const current = await load();
    if (!countries && current.offices[organizationId]) return;
    current.offices[organizationId] = { name: clean(name, 120) || current.offices[organizationId]?.name || "Government office", countries: countries ?? current.offices[organizationId]?.countries ?? ["AE"] };
    await save(current, by);
  });
}

export async function listRegulators(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team sees which office reviews which country");
  const { offices } = await load();
  return {
    countries: Object.entries(COUNTRIES).map(([code, c]) => ({ code, name: c.name, currency: c.currency, vatPercent: Math.round(c.vatRate * 10_000) / 100 })),
    offices: Object.entries(offices).map(([organizationId, office]) => ({ organizationId, ...office })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export async function setRegulatorCountries(session: SessionClaims, organizationId: string, input: Record<string, unknown>) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team changes which office reviews which country");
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
