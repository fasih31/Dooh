import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { COUNTRIES, COUNTRY_IN_TEXT, isCountry, type Country } from "./countries";
import { countrySettings } from "./country-registry";
import { regulatorCountries } from "./regulators";
import { approvalMode } from "./approval-authority";
import { recordStore, type StoredRecord, withLock } from "./records";
import { canConfirmFinancial, spaceOf } from "./spaces";

/**
 * ORKIVA earns on both sides of each booking:
 *
 * - From screen owners: a share of what their screens earn (the owner
 *   commission), taken before their payout.
 * - From brands and agencies: a service fee added to their bill as its own line
 *   (the brand fee). VAT is charged on it like on the screen time.
 *
 * - To the government: a share of those two fees goes to the regulator of the
 *   country the screens are in (the government share). It comes out of
 *   ORKIVA's fees, so brands and owners pay nothing extra for it.
 *
 * The ORKIVA team sets the rates on the website. A deal agreed with one owner
 * or one brand can have its own rate. Each booking keeps the rates it was made
 * with, so changing a rate never changes a bill that already exists.
 */

export type CommissionDeal = {
  organizationId: string;
  name: string;
  kind: "owner" | "brand";
  percent: number;
  note: string;
  setBy: string;
  setAt: string;
};

export type CommissionSettings = {
  ownerPercent: number;
  brandPercent: number;
  deals: CommissionDeal[];
  /** Per country: the percent of ORKIVA's fees that goes to that country's regulator. */
  governmentPercent: Record<Country, number>;
  updatedBy: { name: string; at: string } | null;
};

const MAX_PERCENT = 50;
const SETTING_ID = "commission";

const envPercent = (name: string, fallback: number) => {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value >= 0 && value <= MAX_PERCENT ? value : fallback;
};

const envShare = (name: string, fallback: number) => {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : fallback;
};

/** The government's share of ORKIVA's fees before the team sets one: 30%, or ORKIVA_GOVERNMENT_SHARE_PERCENT(_AE/_SA/_QA). */
const defaultGovernment = (): Record<Country, number> => {
  const all = envShare("ORKIVA_GOVERNMENT_SHARE_PERCENT", 30);
  return Object.fromEntries((Object.keys(COUNTRIES) as Country[]).map((c) => [c, envShare(`ORKIVA_GOVERNMENT_SHARE_PERCENT_${c}`, all)])) as Record<Country, number>;
};

/** The starting rates before the team sets any: 15% from owners, 5% from brands, 30% of that to the government. */
export const defaultCommission = (): CommissionSettings => ({
  ownerPercent: envPercent("ORKIVA_PLATFORM_FEE_PERCENT", 15),
  brandPercent: envPercent("ORKIVA_BRAND_FEE_PERCENT", 5),
  deals: [],
  governmentPercent: defaultGovernment(),
  updatedBy: null,
});

function percentOf(value: unknown, name: string): number {
  const number = typeof value === "string" ? Number(value.replace("%", "").trim()) : Number(value);
  if (value === null || value === "" || !Number.isFinite(number) || number < 0 || number > MAX_PERCENT)
    throw new GovernanceError(422, "PERCENT_INVALID", `Give the ${name} as a number from 0 to ${MAX_PERCENT}`);
  return Math.round(number * 100) / 100;
}

export async function commissionSettings(): Promise<CommissionSettings> {
  const found = await recordStore().get<CommissionSettings>("setting", SETTING_ID);
  if (!found) return defaultCommission();
  const base = defaultCommission();
  return { ...base, ...found.data, deals: found.data.deals ?? [], governmentPercent: { ...base.governmentPercent, ...(found.data.governmentPercent ?? {}) } };
}

/**
 * The share of ORKIVA's fees that goes to this country's regulator, as a fraction, as the team set it.
 * Invoices issued while ORKIVA Verification reviews charge none; commerce.ts decides that.
 */
export async function governmentRateFor(country: Country, settings?: CommissionSettings): Promise<number> {
  const current = settings ?? await commissionSettings();
  return (current.governmentPercent[country] ?? 0) / 100;
}

function sharesOf(value: unknown, current: Record<Country, number>): Record<Country, number> {
  if (value === undefined) return current;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new GovernanceError(422, "SHARE_INVALID", "Give the government share for each country, from 0 to 100");
  const next = { ...current };
  for (const [country, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!isCountry(country)) throw new GovernanceError(422, "COUNTRY_INVALID", "Pick a country ORKIVA works in");
    const number = typeof raw === "string" ? Number(raw.replace("%", "").trim()) : Number(raw);
    if (raw === null || raw === "" || !Number.isFinite(number) || number < 0 || number > 100)
      throw new GovernanceError(422, "SHARE_INVALID", `Give the government share for ${COUNTRY_IN_TEXT[country]} as a number from 0 to 100`);
    next[country] = Math.round(number * 100) / 100;
  }
  return next;
}

/** The share ORKIVA keeps from what this owner's screens earn, as a fraction. */
export async function ownerRateFor(organizationId: string, settings?: CommissionSettings, country?: Country): Promise<number> {
  const current = settings ?? await commissionSettings();
  const deal = current.deals.find((row) => row.kind === "owner" && row.organizationId === organizationId);
  // An owner's own deal first, then the country's default (Admin settings, Countries), then the platform rate.
  return (deal ? deal.percent : (country ? countrySettings(country)?.ownerCommissionPercent : null) ?? current.ownerPercent) / 100;
}

/** The service fee added to this brand's bill, as a fraction of the screen time. */
export async function brandRateFor(organizationId: string, settings?: CommissionSettings, country?: Country): Promise<number> {
  const current = settings ?? await commissionSettings();
  const deal = current.deals.find((row) => row.kind === "brand" && row.organizationId === organizationId);
  return (deal ? deal.percent : (country ? countrySettings(country)?.brandFeePercent : null) ?? current.brandPercent) / 100;
}

/** What each side sees: the team sees everything, owners and brands only their own rate. */
export async function commissionFor(session: SessionClaims) {
  const settings = await commissionSettings();
  const space = spaceOf(session);
  // While ORKIVA Verification reviews, new invoices carry no government share (see commerce.ts confirmBooking).
  if (space === "team") return { ...settings, governmentShareCharged: (await approvalMode()) === "government", canChange: canSetCommission(session) };
  if (space === "owners") {
    const deal = settings.deals.find((row) => row.kind === "owner" && row.organizationId === session.organizationId);
    return { ownerPercent: deal?.percent ?? settings.ownerPercent, ownDeal: Boolean(deal) };
  }
  if (space === "brands") {
    const deal = settings.deals.find((row) => row.kind === "brand" && row.organizationId === session.organizationId);
    return { brandPercent: deal?.percent ?? settings.brandPercent, ownDeal: Boolean(deal) };
  }
  if (space === "government") {
    const countries = await regulatorCountries(session.organizationId);
    return { governmentPercent: Object.fromEntries(countries.map((c) => [c, settings.governmentPercent[c] ?? 0])), ownerPercent: settings.ownerPercent, brandPercent: settings.brandPercent };
  }
  throw new GovernanceError(403, "ROLE_FORBIDDEN", "Commission rates are for owners, brands, regulators and the ORKIVA team");
}

async function save(session: SessionClaims, next: CommissionSettings, action: string, detail: Record<string, unknown>) {
  const at = new Date().toISOString();
  const existing = await recordStore().get<CommissionSettings>("setting", SETTING_ID);
  const record: StoredRecord<CommissionSettings> = {
    kind: "setting", id: SETTING_ID, organizationId: "orkiva", status: "active",
    createdAt: existing?.createdAt ?? at, updatedAt: at,
    data: { ...next, updatedBy: { name: session.name, at } },
  };
  await recordStore().put(record);
  await logAction(session, action, SETTING_ID, detail);
  return record.data;
}

/** Who may change the rates and company deals; the team's view carries it as canChange so the web shows the controls or a read-only view. */
export function canSetCommission(session: Pick<SessionClaims, "role" | "organizationId">): boolean {
  return spaceOf(session) === "team" && canConfirmFinancial(session);
}

function teamOnly(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team sets commission rates");
  // Rates are money: a Super Admin or an ORKIVA finance administrator sets them, not every team member.
  if (!canSetCommission(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only an ORKIVA Super Admin or finance administrator sets commission rates");
}

/** The team changes the standard rates. New bookings use them; existing bills keep theirs. */
export async function setCommission(session: SessionClaims, input: Record<string, unknown>) {
  teamOnly(session);
  return withLock(`setting:${SETTING_ID}`, async () => {
    const current = await commissionSettings();
    const ownerPercent = input.ownerPercent === undefined ? current.ownerPercent : percentOf(input.ownerPercent, "owner commission");
    const brandPercent = input.brandPercent === undefined ? current.brandPercent : percentOf(input.brandPercent, "brand fee");
    const governmentPercent = sharesOf(input.governmentPercent, current.governmentPercent);
    return save(session, { ...current, ownerPercent, brandPercent, governmentPercent }, "commission.rates_changed",
      { ownerPercent: { from: current.ownerPercent, to: ownerPercent }, brandPercent: { from: current.brandPercent, to: brandPercent }, governmentPercent: { from: current.governmentPercent, to: governmentPercent } });
  });
}

/** The team gives one owner or one brand its own rate, for a deal agreed with them. */
export async function setCommissionDeal(session: SessionClaims, organizationId: string, input: Record<string, unknown>) {
  teamOnly(session);
  const id = clean(organizationId, 80);
  const kind = input.kind === "owner" || input.kind === "brand" ? input.kind : null;
  if (!id) throw new GovernanceError(422, "ORGANIZATION_REQUIRED", "Pick the owner or brand this rate is for");
  if (!kind) throw new GovernanceError(422, "KIND_REQUIRED", "Say whether this rate is for an owner or a brand");
  const percent = percentOf(input.percent, kind === "owner" ? "owner commission" : "brand fee");
  const name = clean(input.name, 120) || id;
  const note = clean(input.note, 200);
  return withLock(`setting:${SETTING_ID}`, async () => {
    const current = await commissionSettings();
    const at = new Date().toISOString();
    const deals = current.deals.filter((row) => !(row.organizationId === id && row.kind === kind));
    deals.push({ organizationId: id, name, kind, percent, note, setBy: session.name, setAt: at });
    deals.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
    return save(session, { ...current, deals }, "commission.deal_set", { organizationId: id, kind, percent });
  });
}

/** The deal ends and that owner or brand goes back to the standard rate. */
export async function removeCommissionDeal(session: SessionClaims, organizationId: string, kind: string) {
  teamOnly(session);
  const id = clean(organizationId, 80);
  if (kind !== "owner" && kind !== "brand") throw new GovernanceError(422, "KIND_REQUIRED", "Say whether this rate is for an owner or a brand");
  return withLock(`setting:${SETTING_ID}`, async () => {
    const current = await commissionSettings();
    const deals = current.deals.filter((row) => !(row.organizationId === id && row.kind === kind));
    if (deals.length === current.deals.length) throw new GovernanceError(404, "DEAL_NOT_FOUND", "That organization has no rate of its own");
    return save(session, { ...current, deals }, "commission.deal_removed", { organizationId: id, kind });
  });
}
