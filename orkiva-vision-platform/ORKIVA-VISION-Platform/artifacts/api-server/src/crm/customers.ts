import type { SessionClaims } from "../auth/session";
import { listOrganizations, peopleOfOrganization, type OrganizationSummary } from "../auth/accounts";
import { clean, GovernanceError, logAction, uaeToday } from "../governance/service";
import { governanceStore, type ScreenRecord } from "../governance/store";
import { logger } from "../lib/logger";
import { commissionSettings } from "../marketplace/commission";
import type { Booking, Invoice, Listing } from "../marketplace/commerce";
import type { CompanyCheck } from "../marketplace/company-checks";
import { statusOf as checkStatusOf, type CheckStatus } from "../marketplace/company-checks";
import { isCountry, type Country } from "../marketplace/countries";
import { recordStore, type StoredRecord } from "../marketplace/records";
import { spaceOf } from "../marketplace/spaces";
import type { Ticket } from "../marketplace/assistant";
import { isManager } from "../marketplace/workflows";
import { crmStore, type CrmNoteRow, type CrmProfileRow } from "./store";

/**
 * Customer management (CRM), in two lists:
 *
 * - The ORKIVA team's list: every organization onboarded on ORKIVA (screen
 *   owners, brands, agencies and government bodies).
 * - A screen owner's list: the brands and agencies that booked its screens,
 *   read from the bookings on those screens. Nobody else's customers.
 *
 * Brands have no customers of their own. An agency books in its own name and
 * ORKIVA keeps no record of which brand client a booking was for, so agencies
 * have no list yet either; the API says so instead of showing an empty one.
 *
 * Who a customer is, their bookings, money, support and company checks are
 * read from the records that already exist. Only the stage, tags and notes
 * are kept here (crm/store.ts). Money is read, never changed.
 *
 * Which list a person sees is decided on the server from their session, never
 * from anything the browser sends.
 */

export const TEAM_LIST = "org-orkiva";

export type CustomerType = "owner" | "brand" | "agency" | "government";
export const CUSTOMER_TYPES: CustomerType[] = ["owner", "brand", "agency", "government"];

/** The stages each list uses. The team follows onboarding; a screen owner follows its repeat business. */
export const TEAM_STAGES = ["new", "onboarding", "active", "at_risk", "inactive"] as const;
export const COMPANY_STAGES = ["new", "active", "key", "at_risk", "inactive"] as const;
export type Stage = (typeof TEAM_STAGES)[number] | (typeof COMPANY_STAGES)[number];

export type AttentionReason = "inactive" | "onboarding_stuck" | "verification_waiting" | "verification_refused" | "verification_expired" | "unpaid" | "support_open";

export type Scope =
  | { level: "team"; listOwner: string }
  | { level: "company"; listOwner: string }
  | { level: "none"; companyKind: "brand" | "agency" };

export type CustomerRow = {
  id: string;
  name: string;
  type: CustomerType;
  /** Team list: the organization's own status. A screen owner's list: active if they booked in the last 90 days or have one coming. */
  status: string;
  countries: Country[];
  /** When they joined ORKIVA (team list) or first booked your screens (a screen owner's list). Null when unknown. */
  createdAt: string | null;
  lastActivityAt: string | null;
  stage: Stage;
  /** True when a person picked the stage; otherwise it is worked out from what they did. */
  stageSet: boolean;
  tags: string[];
  /** Team list only: people with an account in the organization. */
  people: number | null;
  screens: number;
  bookings: number;
  /** Of those, the ones running now or still to come: ended bookings are left out. */
  currentBookings: number;
  /** Booking value per currency: what a brand paid, or the screen time an owner sold (team list); your own screen time they booked (a screen owner's list). */
  value: Record<string, number>;
  /** Bookings or invoices past their due date and not paid. */
  overdue: number;
  /** Team list only. */
  openTickets: number;
  /** Team list only: the company check (trade licence or commercial registration). */
  check: CheckStatus | null;
  attention: AttentionReason[];
};

const DAY = 86_400_000;
const round2 = (value: number) => Math.round(value * 100) / 100;
const latest = (...values: Array<string | null | undefined>) => values.filter((v): v is string => Boolean(v)).sort().pop() ?? null;
const earliest = (...values: Array<string | null | undefined>) => values.filter((v): v is string => Boolean(v)).sort()[0] ?? null;
const ageDays = (iso: string | null, now: Date) => (iso ? (now.getTime() - Date.parse(iso)) / DAY : null);
const addValue = (value: Record<string, number>, currency: string | undefined, amount: number) => {
  const code = currency ?? "AED";
  value[code] = round2((value[code] ?? 0) + amount);
};

// ------------------------------------------------------------------ who sees which list

/** The organization (if any) whose screen-owner list this session reads. Decided on the server. */
async function ownsScreens(organizationId: string): Promise<boolean> {
  return (await governanceStore().listScreens()).some((screen) => screen.ownerOrganizationId === organizationId);
}

export async function scopeOf(session: SessionClaims): Promise<Scope> {
  const space = spaceOf(session);
  if (space === "team") return { level: "team", listOwner: TEAM_LIST };
  if (space === "owners") return { level: "company", listOwner: session.organizationId };
  if (space === "government") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Customer management is for the ORKIVA team and screen owners");
  // A screen owner's company owner signs in to workspace administration, which reads as a brand.
  if (session.portal === "workspace-admin" && await ownsScreens(session.organizationId)) return { level: "company", listOwner: session.organizationId };
  return { level: "none", companyKind: session.portal === "agency" ? "agency" : "brand" };
}

async function listScope(session: SessionClaims): Promise<Exclude<Scope, { level: "none" }>> {
  const scope = await scopeOf(session);
  if (scope.level === "none") throw new GovernanceError(403, "NO_CUSTOMERS", scope.companyKind === "agency"
    ? "Agencies have no customer list yet: bookings are made in the agency's own name, not for a named brand client"
    : "Brands have no customers on ORKIVA, so there is no customer list");
  return scope;
}

/** Anyone who can read a list can write notes in it. Stages and tags: the ORKIVA team, or a company's managers. */
function canChangeProfile(session: SessionClaims, scope: Exclude<Scope, { level: "none" }>): boolean {
  return scope.level === "team" || isManager(session);
}

// ------------------------------------------------------------------ the data both lists read

type Snapshot = {
  now: Date;
  organizations: OrganizationSummary[];
  screens: ScreenRecord[];
  listings: Array<StoredRecord<Listing>>;
  bookings: Array<StoredRecord<Booking>>;
  invoices: Map<string, StoredRecord<Invoice>>;
  tickets: Array<StoredRecord<Ticket>>;
  checks: Array<StoredRecord<CompanyCheck>>;
  offices: Record<string, { name: string; countries: Country[] }>;
};

async function snapshot(level: "team" | "company"): Promise<Snapshot> {
  const records = recordStore();
  const team = level === "team";
  const organizations = await listOrganizations().catch((error) => {
    logger.warn({ event: "crm.organizations_failed", err: error }, "Could not read organizations for customer management");
    return [] as OrganizationSummary[];
  });
  const [screens, listings, bookings, invoices, tickets, checks, offices] = await Promise.all([
    governanceStore().listScreens(),
    team ? records.list<Listing>("listing", { limit: "all" }) : Promise.resolve([]),
    records.list<Booking>("booking", { limit: "all" }),
    records.list<Invoice>("invoice", { limit: "all" }),
    team ? records.list<Ticket>("support", { limit: "all" }) : Promise.resolve([]),
    team ? records.list<CompanyCheck>("company_check", { limit: "all" }) : Promise.resolve([]),
    team ? records.get<{ offices?: Record<string, { name: string; countries: Country[] }> }>("setting", "regulator-countries") : Promise.resolve(null),
  ]);
  return {
    now: new Date(), organizations, screens, listings, bookings,
    invoices: new Map(invoices.map((row) => [row.id, row])),
    tickets, checks: checks.filter((row) => !row.id.startsWith("file:")),
    offices: offices?.data.offices ?? {},
  };
}

const overdueInvoice = (invoice: StoredRecord<Invoice> | undefined, now: Date) =>
  Boolean(invoice && invoice.status === "due" && uaeToday(now) > invoice.data.dueOn);

function typeOf(org: OrganizationSummary | undefined, id: string, ownsScreen: boolean, isOffice: boolean): CustomerType {
  const kind = org?.kind ?? "";
  const portals = org?.portals ?? [];
  if (kind === "publisher") return "owner";
  if (kind === "agency") return "agency";
  if (kind === "advertiser") return "brand";
  if (kind === "authority" || isOffice || id.startsWith("org-gov-")) return "government";
  if (portals.includes("publisher") || ownsScreen) return "owner";
  if (portals.includes("agency")) return "agency";
  return "brand";
}

// ------------------------------------------------------------------ the ORKIVA team's list

type TeamExtra = {
  onboarding: Array<{ id: string; done: boolean; at: string | null }>;
};

/**
 * A booking that is running now or still to come: waiting for approval, or booked with its last day
 * not yet passed. Released and ended bookings are left out. The web app counts the same way (currentBookings).
 */
export const isCurrentBooking = (row: StoredRecord<Booking>, now: Date) =>
  row.status === "held" || (row.status === "confirmed" && Date.parse(row.data.to) >= now.getTime());

function teamRows(data: Snapshot, profiles: Map<string, CrmProfileRow>): Array<CustomerRow & TeamExtra> {
  const { now } = data;
  const accounts = new Map(data.organizations.map((org) => [org.id, org]));
  const ids = new Set<string>([
    ...data.organizations.filter((org) => org.kind !== "platform").map((org) => org.id),
    ...data.screens.map((screen) => screen.ownerOrganizationId),
    ...data.bookings.map((row) => row.organizationId),
    ...data.checks.map((row) => row.id),
    ...Object.keys(data.offices),
  ]);
  const listed = new Set(data.listings.map((row) => row.id));
  const rows: Array<CustomerRow & TeamExtra> = [];
  for (const id of ids) {
    if (!id || id.startsWith("org-orkiva") || id === "orkiva") continue;
    const org = accounts.get(id);
    const screens = data.screens.filter((screen) => screen.ownerOrganizationId === id);
    const office = data.offices[id];
    const type = typeOf(org, id, screens.length > 0, Boolean(office));
    const ownBookings = data.bookings.filter((row) => row.organizationId === id && (row.status === "held" || row.status === "confirmed"));
    const onScreens = data.bookings.filter((row) => !row.data.inSignoff && (row.status === "held" || row.status === "confirmed") && row.data.lines.some((line) => line.ownerOrganizationId === id));
    const asBuyer = type === "brand" || type === "agency";
    const check = data.checks.find((row) => row.id === id) ?? null;
    const tickets = data.tickets.filter((row) => row.organizationId === id);
    const value: Record<string, number> = {};
    let overdue = 0;
    let paidAt: string | null = null;
    if (asBuyer) {
      for (const booking of ownBookings) {
        const invoice = booking.data.invoiceId ? data.invoices.get(booking.data.invoiceId) : undefined;
        if (invoice?.status === "paid") { addValue(value, invoice.data.currency, invoice.data.totalAed); paidAt = earliest(paidAt, invoice.data.payment?.at ?? invoice.updatedAt); }
        if (overdueInvoice(invoice, now)) overdue += 1;
      }
    } else if (type === "owner") {
      for (const booking of onScreens) {
        const invoice = booking.data.invoiceId ? data.invoices.get(booking.data.invoiceId) : undefined;
        if (invoice?.status !== "paid") continue;
        for (const line of booking.data.lines) if (line.ownerOrganizationId === id) addValue(value, invoice.data.currency, line.amountAed);
      }
    }
    const bookings = asBuyer ? ownBookings : type === "owner" ? onScreens : [];
    const countries = [...new Set<Country>([
      ...(check && isCountry(check.data.country) ? [check.data.country] : []),
      ...screens.map((screen) => screen.country).filter(isCountry),
      ...(asBuyer ? bookings.map((row) => row.data.country).filter(isCountry) : []),
      ...(office?.countries ?? []).filter(isCountry),
    ])];
    const createdAt = org?.createdAt ?? earliest(...screens.map((s) => s.registeredAt), ...ownBookings.map((b) => b.createdAt), check?.createdAt, ...tickets.map((t) => t.createdAt));
    const lastActivityAt = latest(
      ...bookings.map((b) => b.createdAt), ...tickets.map((t) => t.createdAt), check?.updatedAt, ...screens.map((s) => s.registeredAt),
    );
    const checkStatus = type === "government" ? null : check ? checkStatusOf(check, now) : "missing";
    const people = org?.people ?? null;
    const onboarding: TeamExtra["onboarding"] = type === "government"
      ? [{ id: "account", done: (people ?? 0) > 0, at: createdAt }, { id: "countries", done: Boolean(office), at: null }]
      : type === "owner"
        ? [
          { id: "account", done: (people ?? 0) > 0 || screens.length > 0, at: createdAt },
          { id: "company_check", done: checkStatus === "verified", at: check?.data.decision?.at ?? null },
          { id: "screen", done: screens.length > 0, at: earliest(...screens.map((s) => s.registeredAt)) },
          { id: "permit", done: screens.some((s) => s.permitReview === "accepted"), at: earliest(...screens.map((s) => s.permitReviewedAt)) },
          { id: "listed", done: screens.some((s) => listed.has(s.id)), at: null },
          { id: "first_booking", done: onScreens.length > 0, at: earliest(...onScreens.map((b) => b.createdAt)) },
        ]
        : [
          { id: "account", done: (people ?? 0) > 0 || ownBookings.length > 0, at: createdAt },
          { id: "company_check", done: checkStatus === "verified", at: check?.data.decision?.at ?? null },
          { id: "first_booking", done: ownBookings.length > 0, at: earliest(...ownBookings.map((b) => b.createdAt)) },
          { id: "first_payment", done: paidAt !== null, at: paidAt },
        ];
    const onboarded = onboarding.every((step) => step.done);
    const quietDays = ageDays(lastActivityAt ?? createdAt, now);
    const autoStage: Stage = type === "government" ? "active"
      : !onboarded ? (onboarding.filter((s) => s.done).length <= 1 && (ageDays(createdAt, now) ?? 0) <= 14 ? "new" : "onboarding")
        : quietDays !== null && quietDays > 90 ? "inactive" : "active";
    const profile = profiles.get(id);
    const attention: AttentionReason[] = [];
    if (type !== "government" && onboarded && quietDays !== null && quietDays > 60) attention.push("inactive");
    if (type !== "government" && !onboarded && (ageDays(createdAt, now) ?? 0) > 14) attention.push("onboarding_stuck");
    if (checkStatus === "waiting" && (ageDays(check?.updatedAt ?? null, now) ?? 0) > 3) attention.push("verification_waiting");
    if (checkStatus === "refused") attention.push("verification_refused");
    if (checkStatus === "expired") attention.push("verification_expired");
    if (overdue > 0) attention.push("unpaid");
    const openTickets = tickets.filter((t) => t.status === "open").length;
    if (openTickets > 0) attention.push("support_open");
    rows.push({
      id, type, attention, onboarding, people, overdue, openTickets, countries, createdAt, lastActivityAt, value,
      name: org?.name ?? screens[0]?.ownerOrganizationName ?? ownBookings[0]?.data.brandName ?? check?.data.organizationName ?? office?.name ?? id,
      status: org?.status ?? "active",
      stage: (profile?.stage as Stage | null) ?? autoStage,
      stageSet: Boolean(profile?.stage),
      tags: profile?.tags ?? [],
      screens: screens.length,
      bookings: bookings.length,
      currentBookings: bookings.filter((row) => isCurrentBooking(row, now)).length,
      check: checkStatus,
    });
  }
  return rows;
}

// ------------------------------------------------------------------ a screen owner's list

/** Bookings on this owner's screens, as the owner sees them: after the brand's sign-off, with only the owner's own lines. */
function bookingsOnScreens(data: Snapshot, owner: string) {
  return data.bookings
    .filter((row) => !row.data.inSignoff && row.organizationId !== owner)
    .map((row) => ({ ...row, data: { ...row.data, lines: row.data.lines.filter((line) => line.ownerOrganizationId === owner) } }))
    .filter((row) => row.data.lines.length > 0);
}

function companyRows(data: Snapshot, owner: string, profiles: Map<string, CrmProfileRow>): CustomerRow[] {
  const { now } = data;
  const accounts = new Map(data.organizations.map((org) => [org.id, org]));
  const byCustomer = new Map<string, Array<StoredRecord<Booking>>>();
  for (const row of bookingsOnScreens(data, owner)) byCustomer.set(row.organizationId, [...(byCustomer.get(row.organizationId) ?? []), row]);
  const rows: CustomerRow[] = [];
  for (const [id, all] of byCustomer) {
    const live = all.filter((row) => row.status === "held" || row.status === "confirmed");
    const value: Record<string, number> = {};
    let overdue = 0;
    for (const row of live) {
      if (row.status !== "confirmed") continue;
      for (const line of row.data.lines) addValue(value, row.data.currency, line.amountAed);
      const invoice = row.data.invoiceId ? data.invoices.get(row.data.invoiceId) : undefined;
      if (overdueInvoice(invoice, now)) overdue += 1;
    }
    const newest = all.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
    const createdAt = earliest(...all.map((row) => row.createdAt));
    const lastActivityAt = latest(...all.map((row) => row.createdAt));
    const upcoming = live.some((row) => row.data.to >= now.toISOString());
    const quietDays = ageDays(lastActivityAt, now) ?? 0;
    const active = upcoming || quietDays <= 90;
    const autoStage: Stage = !active ? "inactive" : (ageDays(createdAt, now) ?? 0) <= 30 ? "new" : "active";
    const attention: AttentionReason[] = [];
    if (!active) attention.push("inactive");
    if (overdue > 0) attention.push("unpaid");
    const profile = profiles.get(id);
    const kind = accounts.get(id)?.kind;
    rows.push({
      id, name: newest.data.brandName, type: kind === "agency" ? "agency" : "brand",
      status: active ? "active" : "inactive",
      countries: [...new Set(all.map((row) => row.data.country).filter(isCountry))],
      createdAt, lastActivityAt,
      stage: (profile?.stage as Stage | null) ?? autoStage, stageSet: Boolean(profile?.stage), tags: profile?.tags ?? [],
      people: null, screens: new Set(live.flatMap((row) => row.data.lines.map((line) => line.screenId))).size,
      bookings: live.length, currentBookings: live.filter((row) => isCurrentBooking(row, now)).length, value, overdue, openTickets: 0, check: null, attention,
    });
  }
  return rows;
}

async function rowsFor(scope: Exclude<Scope, { level: "none" }>) {
  const [data, profiles] = await Promise.all([snapshot(scope.level), crmStore().profiles(scope.listOwner)]);
  const byId = new Map(profiles.map((p) => [p.customerId, p]));
  const rows = scope.level === "team" ? teamRows(data, byId) : companyRows(data, scope.listOwner, byId);
  return { data, rows };
}

// ------------------------------------------------------------------ dashboard

const monthOf = (iso: string) => new Date(Date.parse(iso) + 4 * 3_600_000).toISOString().slice(0, 7);
const countBy = <T>(rows: T[], key: (row: T) => string | string[]) => {
  const out: Record<string, number> = {};
  for (const row of rows) for (const k of [key(row)].flat()) out[k] = (out[k] ?? 0) + 1;
  return out;
};

export type ActivityItem = { at: string; kind: "joined" | "booking" | "paid" | "ticket" | "check_sent" | "check_decided" | "screen" | "note" | "stage" | "tags"; customerId: string; name: string; label?: string; by?: string; status?: string };

export async function crmDashboard(session: SessionClaims) {
  const scope = await scopeOf(session);
  if (scope.level === "none") return { level: "none" as const, companyKind: scope.companyKind };
  const { data, rows } = await rowsFor(scope);
  const month = uaeToday(data.now).slice(0, 7);
  const value: Record<string, number> = {};
  for (const row of rows) if (scope.level === "company" || row.type === "brand" || row.type === "agency") for (const [c, v] of Object.entries(row.value)) addValue(value, c, v);
  const names = new Map(rows.map((row) => [row.id, row.name]));
  const notes = await crmStore().recentNotes(scope.listOwner, 10);
  const recent: ActivityItem[] = [
    ...notes.filter((n) => names.has(n.customerId)).map((n): ActivityItem => ({ at: n.createdAt, kind: n.kind, customerId: n.customerId, name: names.get(n.customerId)!, by: n.authorName, label: n.kind === "note" ? n.body.slice(0, 140) : n.body })),
    ...(scope.level === "team" ? data.bookings : bookingsOnScreens(data, scope.listOwner))
      .filter((b) => names.has(b.organizationId)).map((b): ActivityItem => ({ at: b.createdAt, kind: "booking", customerId: b.organizationId, name: names.get(b.organizationId)!, label: b.data.title, status: b.status })),
    ...(scope.level === "team" ? [
      ...data.tickets.filter((t) => names.has(t.organizationId)).map((t): ActivityItem => ({ at: t.createdAt, kind: "ticket", customerId: t.organizationId, name: names.get(t.organizationId)!, label: t.data.subject, status: t.status })),
      ...rows.filter((r) => r.createdAt).map((r): ActivityItem => ({ at: r.createdAt!, kind: "joined", customerId: r.id, name: r.name })),
    ] : []),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15);
  const attention = rows.filter((row) => row.attention.length > 0)
    .sort((a, b) => b.attention.length - a.attention.length || a.name.localeCompare(b.name))
    .slice(0, 20).map(({ id, name, type, attention: reasons }) => ({ id, name, type, reasons }));
  return {
    level: scope.level,
    totals: {
      customers: rows.length,
      newThisMonth: rows.filter((row) => row.createdAt && monthOf(row.createdAt) === month).length,
      needingAttention: rows.filter((row) => row.attention.length > 0).length,
      // For the team each booking belongs to a brand and to an owner; it is counted once, on the buyer's side, like the value above.
      bookings: rows.reduce((sum, row) => sum + (scope.level === "company" || row.type === "brand" || row.type === "agency" ? row.bookings : 0), 0),
      openTickets: rows.reduce((sum, row) => sum + row.openTickets, 0),
      overdue: rows.reduce((sum, row) => sum + row.overdue, 0),
    },
    byType: countBy(rows, (row) => row.type),
    byStatus: countBy(rows, (row) => row.status),
    byStage: countBy(rows, (row) => row.stage),
    byCountry: countBy(rows, (row) => row.countries.length ? row.countries : ["unknown"]),
    byAttention: countBy(rows.filter((row) => row.attention.length), (row) => row.attention),
    value,
    attention,
    recent,
    stages: scope.level === "team" ? [...TEAM_STAGES] : [...COMPANY_STAGES],
  };
}

// ------------------------------------------------------------------ list, search, filters, CSV

export type ListQuery = Record<string, unknown>;
const SORTS = ["name", "createdAt", "lastActivityAt", "bookings", "value", "stage", "type"] as const;
type Sort = (typeof SORTS)[number];
const one = (value: unknown, max = 80) => (typeof value === "string" ? clean(value, max) : "");
// The Gulf currencies are pegged close to each other, so their sum only orders rows; it is never shown.
const valueSum = (row: CustomerRow) => Object.values(row.value).reduce((a, b) => a + b, 0);

function filtered(rows: CustomerRow[], query: ListQuery) {
  const q = one(query.q, 120).toLowerCase();
  const type = one(query.type);
  const status = one(query.status);
  const country = one(query.country);
  const stage = one(query.stage);
  const tag = one(query.tag, 40).toLowerCase();
  const attention = one(query.attention);
  return rows.filter((row) =>
    (!q || row.name.toLowerCase().includes(q) || row.id.toLowerCase().includes(q) || row.tags.some((t) => t.toLowerCase().includes(q)))
    && (!type || row.type === type)
    && (!status || row.status === status)
    && (!country || (country === "unknown" ? row.countries.length === 0 : row.countries.includes(country as Country)))
    && (!stage || row.stage === stage)
    && (!tag || row.tags.some((t) => t.toLowerCase() === tag))
    && (!attention || (attention === "any" ? row.attention.length > 0 : row.attention.includes(attention as AttentionReason))));
}

function sorted(rows: CustomerRow[], query: ListQuery) {
  const sort: Sort = (SORTS as readonly string[]).includes(one(query.sort)) ? (one(query.sort) as Sort) : "name";
  const dir = one(query.dir) === "desc" ? -1 : 1;
  const key = (row: CustomerRow): string | number => sort === "value" ? valueSum(row) : sort === "bookings" ? row.bookings
    : sort === "createdAt" ? row.createdAt ?? "" : sort === "lastActivityAt" ? row.lastActivityAt ?? "" : sort === "name" ? row.name.toLowerCase() : row[sort];
  return [...rows].sort((a, b) => {
    const x = key(a); const y = key(b);
    return (x < y ? -1 : x > y ? 1 : 0) * dir || a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  });
}

export async function listCustomers(session: SessionClaims, query: ListQuery) {
  const scope = await listScope(session);
  const { rows } = await rowsFor(scope);
  const matched = sorted(filtered(rows, query), query);
  const pageSize = Math.min(100, Math.max(5, Number.parseInt(one(query.pageSize), 10) || 25));
  const pages = Math.max(1, Math.ceil(matched.length / pageSize));
  const page = Math.min(pages, Math.max(1, Number.parseInt(one(query.page), 10) || 1));
  return {
    level: scope.level,
    rows: matched.slice((page - 1) * pageSize, page * pageSize),
    total: matched.length, page, pages, pageSize,
    facets: {
      types: scope.level === "team" ? CUSTOMER_TYPES : ["brand", "agency"],
      statuses: [...new Set(rows.map((row) => row.status))].sort(),
      stages: scope.level === "team" ? [...TEAM_STAGES] : [...COMPANY_STAGES],
      countries: [...new Set(rows.flatMap((row) => row.countries))].sort(),
      tags: [...new Set(rows.flatMap((row) => row.tags))].sort((a, b) => a.localeCompare(b)),
    },
  };
}

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? "" : String(value);
  // A leading = + - @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Every customer that matches the filters, as a spreadsheet. */
export async function customersCsv(session: SessionClaims, query: ListQuery): Promise<string> {
  const scope = await listScope(session);
  const { rows } = await rowsFor(scope);
  const matched = sorted(filtered(rows, query), query);
  await logAction(session, "crm.exported", scope.level === "team" ? "crm:team" : "crm:company", { list: scope.level, rows: matched.length });
  const head = ["id", "name", "type", "status", "countries", "stage", "tags", "customer_since", "last_activity", "bookings", "booking_value", "overdue", ...(scope.level === "team" ? ["people", "screens", "open_tickets", "company_check"] : ["screens_booked"]), "needs_attention"];
  const lines = matched.map((row) => [
    row.id, row.name, row.type, row.status, row.countries.join(" "), row.stage, row.tags.join("; "), row.createdAt ?? "", row.lastActivityAt ?? "", row.bookings,
    Object.entries(row.value).map(([c, v]) => `${c} ${v}`).join("; "), row.overdue,
    ...(scope.level === "team" ? [row.people ?? "", row.screens, row.openTickets, row.check ?? ""] : [row.screens]),
    row.attention.join("; "),
  ].map(csvCell).join(","));
  return [head.join(","), ...lines].join("\n") + "\n";
}

// ------------------------------------------------------------------ one customer

async function findCustomer(session: SessionClaims, rawId: string) {
  const scope = await listScope(session);
  const id = clean(rawId, 80);
  const { data, rows } = await rowsFor(scope);
  const row = rows.find((r) => r.id === id);
  // Not on this list: the same answer whether it exists elsewhere or not.
  if (!row) throw new GovernanceError(404, "CUSTOMER_NOT_FOUND", "That customer was not found");
  return { scope, data, row };
}

export async function customerProfile(session: SessionClaims, rawId: string) {
  const { scope, data, row } = await findCustomer(session, rawId);
  const team = scope.level === "team";
  const notes = await crmStore().notes(scope.listOwner, row.id, 200);
  const asBuyer = row.type === "brand" || row.type === "agency";
  const bookingRows = team
    ? (asBuyer ? data.bookings.filter((b) => b.organizationId === row.id)
      : row.type === "owner" ? data.bookings.filter((b) => !b.data.inSignoff && b.data.lines.some((l) => l.ownerOrganizationId === row.id)).map((b) => ({ ...b, data: { ...b.data, lines: b.data.lines.filter((l) => l.ownerOrganizationId === row.id) } })) : [])
    : bookingsOnScreens(data, scope.listOwner).filter((b) => b.organizationId === row.id);
  const bookings = bookingRows.slice(0, 50).map((b) => {
    const invoice = b.data.invoiceId ? data.invoices.get(b.data.invoiceId) : undefined;
    const ownLines = !(team && asBuyer);
    const payment = !invoice ? null : invoice.status === "paid" ? "paid" : invoice.status === "due" ? (overdueInvoice(invoice, data.now) ? "overdue" : "due") : invoice.status;
    return {
      id: b.id, title: b.data.title, status: b.status, from: b.data.from, to: b.data.to, createdAt: b.createdAt, currency: b.data.currency ?? "AED",
      amount: ownLines ? round2(b.data.lines.reduce((s, l) => s + l.amountAed, 0)) : invoice ? invoice.data.totalAed : round2(b.data.subtotalAed + (b.data.serviceFeeAed ?? 0)),
      screens: b.data.lines.length, payment,
    };
  });
  const tickets = team ? data.tickets.filter((t) => t.organizationId === row.id).slice(0, 50).map((t) => ({ id: t.id, subject: t.data.subject, status: t.status, createdAt: t.createdAt, updatedAt: t.updatedAt })) : null;
  let contacts: Array<{ name: string; email: string; roles: string[] }> | null = null;
  let deals: { kind: "owner" | "brand"; standardPercent: number; ownPercent: number | null; note: string | null; setBy: string | null; setAt: string | null } | null = null;
  if (team) {
    contacts = await peopleOfOrganization(row.id).then((people) => people.map((p) => ({ name: p.name, email: p.email, roles: p.roles }))).catch(() => []);
    if (row.type !== "government") {
      const settings = await commissionSettings();
      const kind = row.type === "owner" ? "owner" : "brand";
      const deal = settings.deals.find((d) => d.kind === kind && d.organizationId === row.id);
      deals = { kind, standardPercent: kind === "owner" ? settings.ownerPercent : settings.brandPercent, ownPercent: deal?.percent ?? null, note: deal?.note || null, setBy: deal?.setBy ?? null, setAt: deal?.setAt ?? null };
    }
  }
  const check = team ? data.checks.find((c) => c.id === row.id) : undefined;
  const screens = team ? data.screens.filter((s) => s.ownerOrganizationId === row.id) : [];
  const activity: ActivityItem[] = [
    ...notes.map((n): ActivityItem => ({ at: n.createdAt, kind: n.kind, customerId: row.id, name: row.name, by: n.authorName, label: n.body })),
    ...bookingRows.map((b): ActivityItem => ({ at: b.createdAt, kind: "booking", customerId: row.id, name: row.name, label: b.data.title, status: b.status })),
    ...(team ? [
      ...(row.createdAt ? [{ at: row.createdAt, kind: "joined" as const, customerId: row.id, name: row.name }] : []),
      ...bookingRows.flatMap((b) => { const inv = b.data.invoiceId ? data.invoices.get(b.data.invoiceId) : undefined; return asBuyer && inv?.status === "paid" && inv.data.payment?.at ? [{ at: inv.data.payment.at, kind: "paid" as const, customerId: row.id, name: row.name, label: b.data.title }] : []; }),
      ...(tickets ?? []).map((t): ActivityItem => ({ at: t.createdAt, kind: "ticket", customerId: row.id, name: row.name, label: t.subject, status: t.status })),
      ...(check ? [{ at: check.data.sentBy.at, kind: "check_sent" as const, customerId: row.id, name: row.name }] : []),
      ...(check?.data.decision ? [{ at: check.data.decision.at, kind: "check_decided" as const, customerId: row.id, name: row.name, status: check.status, by: check.data.decision.by }] : []),
      ...screens.map((s): ActivityItem => ({ at: s.registeredAt, kind: "screen", customerId: row.id, name: row.name, label: s.name })),
    ] : []),
  ].filter((item) => item.at).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 150);
  const { onboarding, ...customer } = row as CustomerRow & Partial<TeamExtra>;
  return {
    level: scope.level,
    customer,
    onboarding: onboarding ?? null,
    stages: team ? [...TEAM_STAGES] : [...COMPANY_STAGES],
    canEdit: { notes: true, profile: canChangeProfile(session, scope) },
    contacts,
    deals,
    bookings,
    support: tickets,
    screens: team ? screens.map((s) => ({ id: s.id, name: s.name, area: s.area, country: s.country, permit: s.permitReview })) : null,
    notes: notes.filter((n) => n.kind === "note").map(noteView),
    activity,
  };
}

const noteView = (n: CrmNoteRow) => ({ id: n.id, kind: n.kind, body: n.body, by: n.authorName, at: n.createdAt });

export async function addCustomerNote(session: SessionClaims, rawId: string, input: Record<string, unknown>) {
  const { scope, row } = await findCustomer(session, rawId);
  const body = typeof input.body === "string" ? input.body.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim().slice(0, 2000) : "";
  if (body.length < 2) throw new GovernanceError(422, "NOTE_REQUIRED", "Write a note first");
  const note = await crmStore().addNote({ listOwner: scope.listOwner, customerId: row.id, kind: "note", body, authorId: session.sub, authorName: session.name });
  await logAction(session, "crm.note_added", row.id, { list: scope.level });
  return { note: noteView(note) };
}

const TAG_MAX = 12;
function readTags(value: unknown): string[] {
  if (!Array.isArray(value)) throw new GovernanceError(422, "TAGS_INVALID", "Give the tags as a list");
  const tags: string[] = [];
  for (const raw of value) {
    const tag = clean(raw, 30).replace(/[,;]/g, " ").replace(/\s+/g, " ").trim();
    if (tag && !tags.some((t) => t.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  if (tags.length > TAG_MAX) throw new GovernanceError(422, "TAGS_TOO_MANY", `Use at most ${TAG_MAX} tags`);
  return tags;
}

/** A person sets the stage (or clears it, to go back to the worked-out one) and the tags. */
export async function updateCustomer(session: SessionClaims, rawId: string, input: Record<string, unknown>) {
  const { scope, row } = await findCustomer(session, rawId);
  if (!canChangeProfile(session, scope)) throw new GovernanceError(403, "CRM_MANAGERS_ONLY", "Only managers in your company can change a customer's stage or tags");
  const stages: readonly string[] = scope.level === "team" ? TEAM_STAGES : COMPANY_STAGES;
  const current = await crmStore().profile(scope.listOwner, row.id);
  let stage = current?.stage ?? null;
  let tags = current?.tags ?? [];
  if (input.stage !== undefined) {
    if (input.stage === null || input.stage === "") stage = null;
    else if (typeof input.stage === "string" && stages.includes(input.stage)) stage = input.stage;
    else throw new GovernanceError(422, "STAGE_INVALID", "Pick one of the stages on the list");
  }
  if (input.tags !== undefined) tags = readTags(input.tags);
  const stageChanged = stage !== (current?.stage ?? null);
  const tagsChanged = tags.join("\u0000") !== (current?.tags ?? []).join("\u0000");
  if (!stageChanged && !tagsChanged) return { customer: { ...row, stage: (stage as Stage | null) ?? row.stage, tags } };
  await crmStore().saveProfile({ listOwner: scope.listOwner, customerId: row.id, stage, tags, updatedBy: session.sub });
  const author = { listOwner: scope.listOwner, customerId: row.id, authorId: session.sub, authorName: session.name };
  if (stageChanged) {
    await crmStore().addNote({ ...author, kind: "stage", body: stage ?? "auto" });
    await logAction(session, "crm.stage_changed", row.id, { list: scope.level, from: current?.stage ?? null, to: stage });
  }
  if (tagsChanged) {
    await crmStore().addNote({ ...author, kind: "tags", body: tags.join(", ") });
    await logAction(session, "crm.tags_changed", row.id, { list: scope.level, count: tags.length });
  }
  const refreshed = (await rowsFor(scope)).rows.find((r) => r.id === row.id) ?? row;
  return { customer: refreshed };
}
