import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { recordStore, type StoredRecord, withLock } from "./records";
import { spaceOf } from "./spaces";

/**
 * ORKIVA earns on both sides of each booking:
 *
 * - From screen owners: a share of what their screens earn (the owner
 *   commission), taken before their payout.
 * - From brands and agencies: a service fee added to their bill as its own line
 *   (the brand fee). VAT is charged on it like on the screen time.
 *
 * The ORKIVA team sets both rates on the website. A deal agreed with one owner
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
  updatedBy: { name: string; at: string } | null;
};

const MAX_PERCENT = 50;
const SETTING_ID = "commission";

const envPercent = (name: string, fallback: number) => {
  const value = Number(process.env[name] ?? fallback);
  return Number.isFinite(value) && value >= 0 && value <= MAX_PERCENT ? value : fallback;
};

/** The starting rates before the team sets any: 15% from owners, 5% from brands. */
export const defaultCommission = (): CommissionSettings => ({
  ownerPercent: envPercent("ORKIVA_PLATFORM_FEE_PERCENT", 15),
  brandPercent: envPercent("ORKIVA_BRAND_FEE_PERCENT", 5),
  deals: [],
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
  return found ? { ...defaultCommission(), ...found.data, deals: found.data.deals ?? [] } : defaultCommission();
}

/** The share ORKIVA keeps from what this owner's screens earn, as a fraction. */
export async function ownerRateFor(organizationId: string, settings?: CommissionSettings): Promise<number> {
  const current = settings ?? await commissionSettings();
  const deal = current.deals.find((row) => row.kind === "owner" && row.organizationId === organizationId);
  return (deal ? deal.percent : current.ownerPercent) / 100;
}

/** The service fee added to this brand's bill, as a fraction of the screen time. */
export async function brandRateFor(organizationId: string, settings?: CommissionSettings): Promise<number> {
  const current = settings ?? await commissionSettings();
  const deal = current.deals.find((row) => row.kind === "brand" && row.organizationId === organizationId);
  return (deal ? deal.percent : current.brandPercent) / 100;
}

/** What each side sees: the team sees everything, owners and brands only their own rate. */
export async function commissionFor(session: SessionClaims) {
  const settings = await commissionSettings();
  const space = spaceOf(session);
  if (space === "team") return settings;
  if (space === "owners") {
    const deal = settings.deals.find((row) => row.kind === "owner" && row.organizationId === session.organizationId);
    return { ownerPercent: deal?.percent ?? settings.ownerPercent, ownDeal: Boolean(deal) };
  }
  if (space === "brands") {
    const deal = settings.deals.find((row) => row.kind === "brand" && row.organizationId === session.organizationId);
    return { brandPercent: deal?.percent ?? settings.brandPercent, ownDeal: Boolean(deal) };
  }
  throw new GovernanceError(403, "ROLE_FORBIDDEN", "Commission rates are for owners, brands and the ORKIVA team");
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

function teamOnly(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team sets commission rates");
}

/** The team changes the standard rates. New bookings use them; existing bills keep theirs. */
export async function setCommission(session: SessionClaims, input: Record<string, unknown>) {
  teamOnly(session);
  return withLock(`setting:${SETTING_ID}`, async () => {
    const current = await commissionSettings();
    const ownerPercent = input.ownerPercent === undefined ? current.ownerPercent : percentOf(input.ownerPercent, "owner commission");
    const brandPercent = input.brandPercent === undefined ? current.brandPercent : percentOf(input.brandPercent, "brand fee");
    return save(session, { ...current, ownerPercent, brandPercent }, "commission.rates_changed",
      { ownerPercent: { from: current.ownerPercent, to: ownerPercent }, brandPercent: { from: current.brandPercent, to: brandPercent } });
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
