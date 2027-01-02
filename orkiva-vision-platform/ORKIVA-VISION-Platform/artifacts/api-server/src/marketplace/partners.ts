import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { organizationSuspended } from "../auth/organizations";
import type { SessionClaims } from "../auth/session";
import { clean, GovernanceError, logAction } from "../governance/service";
import { recordStore, withLock, type StoredRecord } from "./records";
import { isOrkivaAdministrator, spaceOf } from "./spaces";
import { COUNTRIES } from "./countries";
import { bookableScreens, submitAd, type Submission } from "./submissions";
import { shownSummary } from "../ai/content-rules";

/**
 * Programmatic selling. A demand partner (a DSP or an exchange) gets an API key
 * from the ORKIVA team, reads the screens as an OpenRTB 2.6 / OpenOOH style
 * feed with a floor price per 1000 views, and sends orders. An order becomes a
 * normal ad: it goes through the UAE content check and waits for the
 * regulator like any other, so programmatic money can't skip approval.
 *
 * What this does not do yet is real-time bidding on each play: that needs a
 * signed agreement with an exchange and their bid endpoint. The feed and the
 * order API are the parts an exchange integrates with first.
 */

export type Partner = {
  name: string;
  contactEmail: string;
  /** The partner's own billing organisation; its orders and invoices sit here. */
  billingOrganizationId: string;
  keyPrefix: string;
  keyHash: string;
  createdBy: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
};

const hashKey = (secret: string) => createHash("sha256").update(secret).digest("hex");
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

function teamOnly(session: SessionClaims) {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team manages programmatic partners");
}

const view = (row: StoredRecord<Partner>) => ({
  id: row.id, name: row.data.name, contactEmail: row.data.contactEmail, keyPrefix: row.data.keyPrefix,
  status: row.data.revokedAt ? "revoked" : "active", createdAt: row.createdAt, revokedAt: row.data.revokedAt, lastUsedAt: row.data.lastUsedAt,
});

export async function listPartners(session: SessionClaims) {
  teamOnly(session);
  return (await recordStore().list<Partner>("partner", { limit: 200 })).map(view);
}

/** Who may issue a partner key (any team member may still revoke one); the partner list carries it as canCreate for the web. */
export function canCreatePartners(session: Pick<SessionClaims, "role" | "organizationId">): boolean {
  return spaceOf(session) === "team" && isOrkivaAdministrator(session);
}

/** Makes a partner and returns its key once. Only a hash of the key is kept. */
export async function createPartner(session: SessionClaims, input: Record<string, unknown>) {
  teamOnly(session);
  // A partner key can book screens and send ads, so only a Super Admin issues one. Any team member may still revoke one.
  if (!canCreatePartners(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only an ORKIVA Super Admin creates partner keys");
  const name = clean(input.name, 80);
  const contactEmail = clean(input.contactEmail, 254).toLowerCase();
  if (name.length < 2) throw new GovernanceError(422, "PARTNER_NAME", "Give the partner's name");
  if (!EMAIL.test(contactEmail)) throw new GovernanceError(422, "PARTNER_EMAIL", "Give a contact email for the partner");
  const id = `ptn-${randomBytes(5).toString("hex")}`;
  const secret = randomBytes(24).toString("base64url");
  const key = `opk_${id}.${secret}`;
  const at = new Date().toISOString();
  const row: StoredRecord<Partner> = {
    kind: "partner", id, organizationId: `org-dsp-${id.slice(4)}`, status: "active", createdAt: at, updatedAt: at,
    data: { name, contactEmail, billingOrganizationId: `org-dsp-${id.slice(4)}`, keyPrefix: key.slice(0, 18), keyHash: hashKey(secret), createdBy: session.sub, revokedAt: null, lastUsedAt: null },
  };
  await recordStore().put(row);
  await logAction(session, "partner.created", id, { name });
  return { partner: view(row), key };
}

export async function revokePartner(session: SessionClaims, id: string) {
  teamOnly(session);
  return withLock(`partner:${id}`, async () => {
    const row = await recordStore().get<Partner>("partner", clean(id, 40));
    if (!row) throw new GovernanceError(404, "PARTNER_NOT_FOUND", "No partner with that id");
    if (!row.data.revokedAt) {
      const at = new Date().toISOString();
      row.data.revokedAt = at;
      row.status = "revoked";
      row.updatedAt = at;
      await recordStore().put(row);
      await logAction(session, "partner.revoked", row.id, { name: row.data.name });
    }
    return view(row);
  });
}

/** Checks "Partner opk_<id>.<secret>" and returns the partner, or null. */
export async function authenticatePartner(header: string | undefined): Promise<StoredRecord<Partner> | null> {
  // "Partner" is ours; "Bearer" is what most ad platforms send by default.
  const match = /^(?:Partner|Bearer) (opk_(ptn-[0-9a-f]{10})\.([A-Za-z0-9_-]{32}))$/.exec(header ?? "");
  if (!match) return null;
  const row = await recordStore().get<Partner>("partner", match[2]!);
  if (!row || row.data.revokedAt) return null;
  const given = Buffer.from(hashKey(match[3]!), "hex");
  const stored = Buffer.from(row.data.keyHash, "hex");
  if (given.length !== stored.length || !timingSafeEqual(given, stored)) return null;
  if (await organizationSuspended(row.data.billingOrganizationId)) return null;
  const now = new Date();
  // Note use at most once an hour, so a busy partner doesn't write on every call.
  if (!row.data.lastUsedAt || now.getTime() - Date.parse(row.data.lastUsedAt) > 3_600_000) {
    await withLock(`partner:${row.id}`, async () => {
      const latest = await recordStore().get<Partner>("partner", row.id);
      if (latest && !latest.data.revokedAt) await recordStore().put({ ...latest, data: { ...latest.data, lastUsedAt: now.toISOString() } });
    }).catch(() => undefined);
  }
  return row;
}

/** The partner acts as a brand in its own billing organisation. */
function partnerSession(partner: StoredRecord<Partner>): SessionClaims {
  return {
    sub: `partner:${partner.id}`, email: partner.data.contactEmail, name: `${partner.data.name} (programmatic)`, initials: "PG",
    role: "Campaign Manager", portal: "advertiser" as SessionClaims["portal"], organizationId: partner.data.billingOrganizationId, organizationName: partner.data.name,
    homePath: "/", activePerspectiveId: "partner", profile: "Operator" as SessionClaims["profile"], perspectives: [], sessionId: `partner:${partner.id}`, authTime: 0, issuedAt: 0, exp: 0,
  };
}

/** OpenOOH venue taxonomy names for our venue words (closest match). */
function openOohVenue(venue: string): string {
  const v = venue.toLowerCase();
  if (/airport|terminal/.test(v)) return "transit.airports";
  if (/metro|station|tram|bus/.test(v)) return "transit.train_stations";
  if (/highway|road|street|billboard|bridge/.test(v)) return "outdoor.roadside";
  if (/mall|shopping|souk|outlet/.test(v)) return "retail.malls";
  if (/hotel|resort/.test(v)) return "point_of_care.hotels";
  if (/office|tower|business/.test(v)) return "office_buildings.office_buildings";
  if (/gym|fitness/.test(v)) return "entertainment.gyms";
  if (/stadium|arena/.test(v)) return "entertainment.sports_entertainment";
  if (/restaurant|cafe|café|coffee/.test(v)) return "retail.restaurants";
  return "outdoor.other";
}

/** The inventory feed: one OpenRTB 2.6 style "dooh" object per open screen, with its floor. */
export async function partnerInventory() {
  const screens = await bookableScreens();
  return {
    ver: "2.6",
    cur: "AED",
    curnote: "Each screen's floor is in its own currency, given as bidfloorcur.",
    tmax: null,
    note: "Prices are per 1000 views (CPM) in each screen's currency, before VAT and the ORKIVA service fee. Orders go through the content check and the reviewing authority for the screen's country before they play.",
    dooh: screens.map((screen) => {
      const [w, h] = /^(\d{2,5})x(\d{2,5})$/.test(screen.details.resolution) ? screen.details.resolution.split("x").map(Number) : [null, null];
      return {
        id: screen.id,
        name: screen.name,
        venuetype: [openOohVenue(screen.venue)],
        venuetax: 1,
        publisher: { name: screen.owner },
        geo: { country: COUNTRIES[screen.country].iso3, region: screen.area, lat: screen.latitude, lon: screen.longitude },
        format: { w, h, orientation: screen.details.orientation, spotsec: screen.details.spotSeconds, mimes: ["image/png", "image/jpeg", "image/webp", "video/mp4", "video/webm"] },
        openhours: screen.details.openHours,
        audience: { dailyimps: screen.dailyViews, source: screen.audienceSource },
        deal: { bidfloor: screen.cpmAed, bidfloorcur: screen.currency, dailyprice: screen.dailyAed, slots: screen.slots },
      };
    }),
  };
}

type PartnerOrder = Record<string, unknown> & { externalId?: unknown; bidCpm?: unknown };

/** An order from a partner. It is checked against each screen's floor, then sent like any ad. */
export async function partnerOrder(partner: StoredRecord<Partner>, input: PartnerOrder) {
  const externalId = clean(input.externalId, 60);
  if (!externalId) throw new GovernanceError(422, "EXTERNAL_ID", "Send externalId, your own id for this order");
  const screens = Array.isArray(input.screens) ? input.screens.map((id) => clean(id, 20)) : [];
  if (input.bidCpm !== undefined) {
    const bid = Number(input.bidCpm);
    if (!Number.isFinite(bid) || bid <= 0) throw new GovernanceError(422, "BID_INVALID", "bidCpm must be a positive number per 1000 views, in the currency of the screens");
    const floors = new Map((await bookableScreens()).map((screen) => [screen.id, screen.cpmAed]));
    const under = screens.filter((id) => (floors.get(id) ?? 0) > bid);
    if (under.length) throw new GovernanceError(422, "BELOW_FLOOR", `The bid is under the floor for ${under.length} screen${under.length === 1 ? "" : "s"}: ${under.slice(0, 5).join(", ")}`);
  }
  // A retry of the same order returns the first one. The lock stops two copies
  // racing past the lookup, and the index row keeps the answer however many
  // orders the partner has sent since.
  const indexId = `${partner.id}:${createHash("sha256").update(externalId).digest("hex").slice(0, 32)}`;
  return withLock(`partner-order:${indexId}`, async () => {
    const index = await recordStore().get<{ submissionId: string; externalId: string }>("partner-order", indexId);
    const known = index ? await recordStore().get<Submission>("submission", index.data.submissionId) : null;
    if (known && known.organizationId === partner.data.billingOrganizationId) return orderView(known);
    const submission = await submitAd(partnerSession(partner), { ...input, screens, campaignId: `partner:${externalId}` });
    const at = new Date().toISOString();
    await recordStore().put({ kind: "partner-order", id: indexId, organizationId: partner.data.billingOrganizationId, status: "active", createdAt: at, updatedAt: at, data: { submissionId: submission.id, externalId } });
    return orderView(submission);
  });
}

export async function partnerOrderStatus(partner: StoredRecord<Partner>, id: string) {
  const row = await recordStore().get<Submission>("submission", clean(id, 40));
  if (!row || row.organizationId !== partner.data.billingOrganizationId) throw new GovernanceError(404, "ORDER_NOT_FOUND", "No order with that id");
  return orderView(row);
}

function orderView(row: StoredRecord<Submission>) {
  return {
    id: row.id,
    externalId: row.data.campaignId?.replace(/^partner:/, "") ?? null,
    status: row.status,
    check: { verdict: row.data.check.verdict, summary: shownSummary(row.data.check.summary) },
    screens: row.data.screens,
    validFrom: row.data.validFrom, validTo: row.data.validTo,
    price: row.data.price ?? null,
    decision: row.data.decision ? { at: row.data.decision.at, note: row.data.decision.note } : null,
    invoiceId: row.data.invoiceId ?? null,
  };
}
