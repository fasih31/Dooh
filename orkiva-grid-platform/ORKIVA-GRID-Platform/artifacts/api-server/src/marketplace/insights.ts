import type { SessionClaims } from "../auth/session";
import { aiConfigured, askForJson, rulesTrace } from "../ai/gateway";
import { aiBudgetLeft } from "../ai/budget";
import { family, suggestFloorPrice, type ScreenDraft } from "../ai/pricing";
import { loadInventory } from "../ai/inventory-source";
import type { AiTrace } from "../ai/types";
import { governanceStore, type ApprovalRecord, type PlayTotal, type ScreenRecord } from "../governance/store";
import { GovernanceError, ONLINE_WINDOW_MS, permitStatus, uaeToday } from "../governance/service";
import { listAlerts } from "./alerts";
import { spaceOf } from "./spaces";
import { loadCounts, reachFor, viewsFromPlays } from "./audience";
import { recordStore } from "./records";
import { detailsOf, isPrinted, splitOf, type Invoice, type Listing } from "./commerce";
import { listInstalls } from "./installs";
import { cpmOf } from "./audience";
import type { InventoryScreen } from "../ai/types";
import { commissionSettings } from "./commission";
import { COUNTRIES, countryOr, type Country } from "./countries";
import { regulatorCountries } from "./regulators";

/**
 * Plain numbers for each space: reports for the regulator, results for
 * brands, health for screen owners and hourly prices. ORKIVA's code works
 * out every figure; the model only writes the short summary around them.
 */

const DAY_MS = 86_400_000;
const hours = (ms: number) => Math.round((ms / 3_600_000) * 10) / 10;
const SUMMARY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "tips"],
  properties: { summary: { type: "string" }, tips: { type: "array", items: { type: "string" } } },
};
const NUMBERS_NOTE = "Use only the numbers given. Do not invent figures, names or causes. Write short plain sentences a busy person can read on a phone.";

async function summarise(session: SessionClaims, feature: string, system: string, facts: unknown, fallback: { summary: string; tips: string[] }) {
  if (!aiConfigured() || !aiBudgetLeft(session)) {
    return { ...fallback, ai: rulesTrace(feature, aiConfigured() ? "AI budget for this period is used up; rules used." : "ORKIVA's built-in engine, using only the platform's own data.") };
  }
  const answer = await askForJson<{ summary: string; tips: string[] }>({
    feature,
    system: `${system} ${NUMBERS_NOTE}`,
    prompt: `<numbers>\n${JSON.stringify(facts)}\n</numbers>`,
    schema: SUMMARY_SCHEMA,
    maxTokens: 2_000,
  });
  if (!answer.value || typeof answer.value.summary !== "string") return { ...fallback, ai: answer.trace };
  return {
    summary: answer.value.summary.slice(0, 600),
    tips: (answer.value.tips ?? []).filter((tip) => typeof tip === "string").slice(0, 4).map((tip) => tip.slice(0, 200)),
    ai: answer.trace,
  };
}

function period(input: { days?: unknown; from?: unknown; to?: unknown }, now = new Date()) {
  const days = Math.min(366, Math.max(1, Math.round(Number(input.days) || 7)));
  // Screens may report plays up to two minutes ahead of the server's clock, so "now" reaches that far.
  const to = typeof input.to === "string" && !Number.isNaN(Date.parse(input.to)) ? new Date(input.to) : new Date(now.getTime() + 120_000);
  const from = typeof input.from === "string" && !Number.isNaN(Date.parse(input.from)) ? new Date(input.from) : new Date(to.getTime() - days * DAY_MS);
  if (from >= to) throw new GovernanceError(422, "PERIOD_INVALID", "The start of the period must be before its end");
  return { from: from.toISOString(), to: to.toISOString(), days: Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY_MS)) };
}

// ------------------------------------------------------------------ government reports

export type AreaRow = {
  area: string;
  screens: number;
  online: number;
  permits: { valid: number; expiringSoon: number; expired: number; missing: number; unchecked: number; refused: number };
  approvalsIssued: number;
  approvalsPulled: number;
  plays: number;
  violations: number;
  playHours: number;
  alerts: number;
};

export async function governmentReport(session: SessionClaims, input: Record<string, unknown>) {
  const space = spaceOf(session);
  if (space !== "government" && space !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Reports are for the regulator and the ORKIVA team");
  const range = period(input);
  const store = governanceStore();
  const [allScreens, allApprovals, allTotals, allAlerts, listingRows, invoiceRows, commission] = await Promise.all([
    store.listScreens(), store.listApprovals(), store.playTotals({ from: range.from, to: range.to }), listAlerts(500),
    recordStore().list<Listing>("listing", { limit: 5_000 }), recordStore().list<Invoice>("invoice", { limit: 5_000 }), commissionSettings(),
  ]);
  // A regulator sees only its own country's screens, ads and money. The ORKIVA team sees every country.
  const countries: Country[] = space === "government" ? await regulatorCountries(session.organizationId) : (Object.keys(COUNTRIES) as Country[]);
  const countryOfScreen = new Map(listingRows.map((row) => [row.id, countryOr(row.data.country)]));
  const inScope = (screenId: string) => countries.includes(countryOfScreen.get(screenId) ?? "AE");
  const screens = allScreens.filter((screen) => inScope(screen.id));
  const approvals = allApprovals.filter((approval) => approval.claims.screens.some(inScope));
  const totals = allTotals.filter((total) => inScope(total.screenId));
  const alerts = allAlerts.filter((alert) => alert.data.claims.screens.some(inScope));
  const now = new Date();
  const soon = uaeToday(new Date(now.getTime() + 30 * DAY_MS));
  const areaOf = new Map(screens.map((screen) => [screen.id, screen.area]));
  const rows = new Map<string, AreaRow>();
  const row = (area: string) => {
    let found = rows.get(area);
    if (!found) {
      found = { area, screens: 0, online: 0, permits: { valid: 0, expiringSoon: 0, expired: 0, missing: 0, unchecked: 0, refused: 0 }, approvalsIssued: 0, approvalsPulled: 0, plays: 0, violations: 0, playHours: 0, alerts: 0 };
      rows.set(area, found);
    }
    return found;
  };
  for (const screen of screens) {
    const r = row(screen.area);
    r.screens += 1;
    if (screen.lastSeenAt && now.getTime() - Date.parse(screen.lastSeenAt) < ONLINE_WINDOW_MS) r.online += 1;
    const status = permitStatus(screen, now);
    if (status === "valid") {
      if (screen.permitExpiresOn && screen.permitExpiresOn <= soon) r.permits.expiringSoon += 1;
      else r.permits.valid += 1;
    } else r.permits[status] += 1;
  }
  const inPeriod = (at: string | null) => Boolean(at && at >= range.from && at <= range.to);
  for (const approval of approvals) {
    const areas = new Set(approval.claims.screens.map((id) => areaOf.get(id)).filter((area): area is string => Boolean(area)));
    for (const area of areas) {
      if (inPeriod(approval.issuedAt)) row(area).approvalsIssued += 1;
      if (approval.status === "pulled" && inPeriod(approval.pulledAt)) row(area).approvalsPulled += 1;
    }
  }
  for (const total of totals) {
    const area = areaOf.get(total.screenId);
    if (!area) continue;
    const r = row(area);
    if (total.outcome === "played") { r.plays += total.plays; r.playHours += total.durationMs; }
    else r.violations += total.plays;
  }
  for (const alert of alerts) {
    if (!inPeriod(alert.createdAt)) continue;
    const areas = new Set(alert.data.claims.screens.map((id) => areaOf.get(id)).filter((area): area is string => Boolean(area)));
    for (const area of areas) row(area).alerts += 1;
  }
  const areas = [...rows.values()].map((r) => ({ ...r, playHours: hours(r.playHours) })).sort((a, b) => b.screens - a.screens || a.area.localeCompare(b.area));
  const sum = (pick: (r: AreaRow) => number) => areas.reduce((total, r) => total + pick(r), 0);
  const totalsRow = {
    screens: sum((r) => r.screens), online: sum((r) => r.online),
    permitsValid: sum((r) => r.permits.valid), permitsExpiringSoon: sum((r) => r.permits.expiringSoon),
    permitsExpired: sum((r) => r.permits.expired), permitsMissing: sum((r) => r.permits.missing),
    permitsUnchecked: sum((r) => r.permits.unchecked), permitsRefused: sum((r) => r.permits.refused),
    // One approval can cover several areas, so the totals count each approval once.
    approvalsIssued: approvals.filter((a) => inPeriod(a.issuedAt)).length,
    approvalsPulled: approvals.filter((a) => a.status === "pulled" && inPeriod(a.pulledAt)).length,
    plays: sum((r) => r.plays), violations: sum((r) => r.violations), playHours: Math.round(sum((r) => r.playHours) * 10) / 10, alerts: sum((r) => r.alerts),
  };
  const fee = Number(process.env["ORKIVA_APPROVAL_FEE_AED"]);
  const fees = Number.isFinite(fee) && fee > 0 ? { perApprovalAed: fee, totalAed: fee * totalsRow.approvalsIssued } : null;
  // Money: what advertising on these screens earned in the period, and the government's part of it.
  const paidAt = (row: (typeof invoiceRows)[number]) => (row.data as Invoice & { payment?: { at?: string } }).payment?.at ?? row.updatedAt;
  const revenue = countries.map((country) => {
    const mine = invoiceRows.filter((row) => countryOr(row.data.country) === country);
    const paid = mine.filter((row) => row.status === "paid" && inPeriod(paidAt(row)));
    const split = paid.map(splitOf);
    const add = (pick: (row: ReturnType<typeof splitOf>) => number) => Math.round(split.reduce((t, r) => t + pick(r), 0) * 100) / 100;
    return {
      country, countryName: COUNTRIES[country].name, currency: COUNTRIES[country].currency,
      bookingsPaid: paid.length,
      screenTimeAed: add((r) => r.screenTimeAed), toOwnersAed: add((r) => r.ownersAed), platformFeesAed: add((r) => r.platformFeesAed),
      governmentAed: add((r) => r.governmentAed), vatAed: add((r) => r.vatAed),
      dueAed: Math.round(mine.filter((row) => row.status === "due").reduce((t, row) => t + row.data.totalAed, 0) * 100) / 100,
      governmentPercent: commission.governmentPercent[country] ?? 0,
      ownersKeepPercent: Math.round((100 - commission.ownerPercent) * 100) / 100,
    };
  });
  const tips: string[] = [];
  if (totalsRow.permitsUnchecked > 0) tips.push(`${totalsRow.permitsUnchecked} screens are waiting for a permit check, so brands can't book them yet.`);
  if (totalsRow.permitsExpired + totalsRow.permitsMissing > 0) tips.push(`${totalsRow.permitsExpired + totalsRow.permitsMissing} screens have no valid permit, so nothing can be approved for them.`);
  if (totalsRow.permitsExpiringSoon > 0) tips.push(`${totalsRow.permitsExpiringSoon} permits end in the next 30 days.`);
  if (totalsRow.violations > 0) tips.push(`${totalsRow.violations} plays had no valid approval. Open Live view to see which screens.`);
  const fallback = {
    summary: `${totalsRow.screens} screens in ${areas.length} areas. ${totalsRow.approvalsIssued} ads approved and ${totalsRow.approvalsPulled} pulled in the last ${range.days} days, with ${totalsRow.plays} recorded plays and ${totalsRow.violations} plays without approval.${revenue.filter((r) => r.bookingsPaid).map((r) => ` Bookings paid ${r.currency} ${r.screenTimeAed.toLocaleString("en-US")} for screen time; the government's share is ${r.currency} ${r.governmentAed.toLocaleString("en-US")}.`).join("")}`,
    tips,
  };
  const written = await summarise(session, "government_report", "You write a short summary of a city's digital screen activity for a government regulator, then up to three things worth checking.", { period: range, totals: totalsRow, areas: areas.slice(0, 30), fees, revenue }, fallback);
  return { period: range, countries, totals: totalsRow, areas, fees, revenue, ...written };
}

// ------------------------------------------------------------------ brand results

export async function brandResults(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Results are for brands and agencies");
  const range = period(input);
  const store = governanceStore();
  const [creatives, approvals, screens] = await Promise.all([store.listCreatives(session.organizationId), store.listApprovals(), store.listScreens()]);
  const mine = new Set(creatives.filter((creative) => creative.organizationId === session.organizationId).map((creative) => creative.id));
  const ads = approvals.filter((approval) => mine.has(approval.claims.creativeId));
  const totals = ads.length ? await store.playTotals({ from: range.from, to: range.to, tids: ads.map((ad) => ad.tid) }) : [];
  const screenName = new Map(screens.map((screen) => [screen.id, screen]));
  const listings = new Map((await recordStore().list<Listing>("listing", { limit: 2_000 })).map((row) => [row.id, row.data]));
  const counts = await loadCounts();
  const jobs = await listInstalls(session);
  // People who saw each play: the screen's audience while the spot shows. An estimate, said so on the page.
  const viewsOf = async (screenId: string, plays: number, durationMs: number) => {
    const screen = screenName.get(screenId);
    if (!screen) return 0;
    const details = detailsOf(listings.get(screenId));
    return viewsFromPlays(await reachFor(screen, listings.get(screenId)?.audience, details.openHours, new Date(), counts), plays, durationMs, details.spotSeconds, details.openHours);
  };
  const byAd = await Promise.all(ads.map(async (ad) => {
    const own = totals.filter((total) => total.tid === ad.tid);
    const played = own.filter((total) => total.outcome === "played");
    const perScreen = (await Promise.all(played.map(async (total) => ({ screenId: total.screenId, name: screenName.get(total.screenId)?.name ?? total.screenId, area: screenName.get(total.screenId)?.area ?? "", plays: total.plays, hours: hours(total.durationMs), views: await viewsOf(total.screenId, total.plays, total.durationMs) }))))
      .sort((a, b) => b.plays - a.plays);
    const now = Date.now();
    const state = ad.status === "pulled" ? "pulled" : Date.parse(ad.claims.validTo) <= now ? "finished" : Date.parse(ad.claims.validFrom) > now ? "scheduled" : "running";
    const ownJobs = jobs.filter((job) => job.data.submissionId === ad.claims.permitRef && job.status !== "cancelled");
    const posters = ownJobs.length ? { boards: ownJobs.length, up: ownJobs.filter((job) => job.status === "up").length, daysOnDisplay: ownJobs.reduce((sum, job) => sum + job.daysOnDisplay, 0) } : null;
    return {
      tid: ad.tid, title: ad.claims.title, state, validFrom: ad.claims.validFrom, validTo: ad.claims.validTo,
      screensBooked: ad.claims.screens.length, screensPlayed: perScreen.length,
      plays: played.reduce((sum, total) => sum + total.plays, 0),
      views: perScreen.reduce((sum, row) => sum + row.views, 0),
      hours: hours(played.reduce((sum, total) => sum + total.durationMs, 0)),
      lastPlayedAt: played.map((total) => total.lastPlayedAt).sort().at(-1) ?? null,
      pullReason: ad.pullReason, topScreens: perScreen.slice(0, 5), posters,
    };
  })).then((rows) => rows.sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title)));
  const plays = byAd.reduce((sum, ad) => sum + ad.plays, 0);
  const views = byAd.reduce((sum, ad) => sum + ad.views, 0);
  const tips: string[] = [];
  const silent = byAd.filter((ad) => ad.state === "running" && ad.plays === 0 && (!ad.posters || ad.posters.boards < ad.screensBooked));
  if (silent.length) tips.push(`${silent.length} running ads have no plays yet. The screens may be offline; we can check with the owners.`);
  const pulled = byAd.filter((ad) => ad.state === "pulled");
  if (pulled.length) tips.push(`${pulled.length} ads were pulled by the regulator. Their reasons are listed under each ad.`);
  const best = byAd.find((ad) => ad.topScreens.length);
  if (best?.topScreens[0]) tips.push(`${best.topScreens[0].name} played "${best.title}" the most. Similar screens nearby may be worth adding.`);
  const fallback = {
    summary: byAd.length
      ? `${byAd.filter((ad) => ad.state === "running").length} of your ${byAd.length} approved ads are running. Together they played ${plays} times for ${hours(byAd.reduce((sum, ad) => sum + ad.hours * 3_600_000, 0))} hours in the last ${range.days} days${views ? `, seen an estimated ${views.toLocaleString("en-US")} times` : ""}.`
      : "You have no approved ads yet. Send an ad for approval to see results here.",
    tips,
  };
  const written = await summarise(session, "brand_weekly_summary", "You write a short weekly summary of a brand's ads on digital screens in the UAE, then up to three practical tips for next week.", { period: range, ads: byAd.slice(0, 20) }, fallback);
  return { period: range, totals: { ads: byAd.length, running: byAd.filter((ad) => ad.state === "running").length, plays, views, hours: hours(byAd.reduce((sum, ad) => sum + ad.hours * 3_600_000, 0)) }, ads: byAd, ...written };
}

// ------------------------------------------------------------------ screen health

export type HealthReason = { code: string; level: "problem" | "attention"; text: string; fix: string };

function permitReasons(screen: ScreenRecord, now: Date): HealthReason[] {
  const reasons: HealthReason[] = [];
  const permit = permitStatus(screen, now);
  if (permit === "missing") reasons.push({ code: "permit_missing", level: "problem", text: "No permit on file, so no ad can be approved for it.", fix: "Add the permit number and expiry date." });
  else if (permit === "unchecked") reasons.push({ code: "permit_unchecked", level: "attention", text: "The permit is waiting for a government check, so brands can't book this screen yet.", fix: "Nothing to do; you'll get an email when it's checked." });
  else if (permit === "refused") reasons.push({ code: "permit_refused", level: "problem", text: `The government did not accept the permit${screen.permitReviewNote ? `: ${screen.permitReviewNote}` : "."}`, fix: "Correct the permit number or expiry date so it's checked again." });
  else if (permit === "expired") reasons.push({ code: "permit_expired", level: "problem", text: `The permit ended on ${screen.permitExpiresOn}.`, fix: "Renew the permit and update its expiry date." });
  else if (screen.permitExpiresOn && screen.permitExpiresOn <= uaeToday(new Date(now.getTime() + 30 * DAY_MS))) reasons.push({ code: "permit_expiring", level: "attention", text: `The permit ends on ${screen.permitExpiresOn}.`, fix: "Start the renewal now so ads don't stop." });
  return reasons;
}

export function healthReasons(screen: ScreenRecord, approvals: ApprovalRecord[], totals: PlayTotal[], now = new Date(), printed = false): HealthReason[] {
  const reasons: HealthReason[] = [];
  const seen = screen.lastSeenAt ? Date.parse(screen.lastSeenAt) : null;
  // A printed billboard has no player: only its permit matters here. Its posters are tracked as print jobs.
  if (printed) return permitReasons(screen, now);
  if (seen === null) reasons.push({ code: "never_connected", level: "problem", text: "This screen has never connected.", fix: "Open the player link on the screen and enter its device key." });
  else if (now.getTime() - seen >= ONLINE_WINDOW_MS) {
    const minutes = Math.round((now.getTime() - seen) / 60_000);
    reasons.push({ code: "offline", level: minutes > 60 ? "problem" : "attention", text: `Offline for ${minutes >= 120 ? `${Math.round(minutes / 60)} hours` : `${minutes} minutes`}.`, fix: "Check the screen has power and internet, then reload the player." });
  }
  if (screen.lastReport?.canVerify === false) reasons.push({ code: "cannot_verify", level: "problem", text: "The player can't check approval signatures, so it plays nothing.", fix: "Use a current browser on the screen; it needs Ed25519 support." });
  reasons.push(...permitReasons(screen, now));
  const active = approvals.filter((a) => a.status === "active" && a.claims.screens.includes(screen.id) && Date.parse(a.claims.validFrom) <= now.getTime() && Date.parse(a.claims.validTo) > now.getTime());
  const own = totals.filter((total) => total.screenId === screen.id);
  const playedRecently = own.some((total) => total.outcome === "played" && now.getTime() - Date.parse(total.lastPlayedAt) < DAY_MS);
  if (active.length && !playedRecently && seen !== null) reasons.push({ code: "no_plays", level: "attention", text: `${active.length} approved ads but no plays in the last 24 hours.`, fix: "Check the player is open full screen and not paused." });
  const violations = own.filter((total) => total.outcome === "violation").reduce((sum, total) => sum + total.plays, 0);
  if (violations) reasons.push({ code: "violations", level: "problem", text: `${violations} plays this week had no valid approval.`, fix: "Only play ads through the ORKIVA player; the regulator sees these." });
  return reasons;
}

export async function screenHealth(session: SessionClaims) {
  const space = spaceOf(session);
  if (space !== "owners" && space !== "team" && space !== "government") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Screen health is for screen owners");
  const store = governanceStore();
  const now = new Date();
  const [all, approvals, totals] = await Promise.all([store.listScreens(), store.listApprovals(), store.playTotals({ from: new Date(now.getTime() - 7 * DAY_MS).toISOString() })]);
  const screens = space === "owners" ? all.filter((screen) => screen.ownerOrganizationId === session.organizationId) : all;
  const printed = new Set((await recordStore().list<Listing>("listing", { limit: 2_000 })).filter((row) => isPrinted(row.data.details)).map((row) => row.id));
  const rows = screens.map((screen) => {
    const reasons = healthReasons(screen, approvals, totals, now, printed.has(screen.id));
    const state = reasons.some((r) => r.level === "problem") ? "problem" : reasons.length ? "attention" : "good";
    const played = totals.filter((total) => total.screenId === screen.id && total.outcome === "played");
    return { id: screen.id, name: screen.name, area: screen.area, owner: screen.ownerOrganizationName, format: printed.has(screen.id) ? "printed" : "digital", state, reasons, lastSeenAt: screen.lastSeenAt, playsThisWeek: played.reduce((sum, total) => sum + total.plays, 0) };
  }).sort((a, b) => ["problem", "attention", "good"].indexOf(a.state) - ["problem", "attention", "good"].indexOf(b.state) || a.name.localeCompare(b.name));
  const counts = { good: rows.filter((r) => r.state === "good").length, attention: rows.filter((r) => r.state === "attention").length, problem: rows.filter((r) => r.state === "problem").length };
  const fallback = {
    summary: rows.length ? (counts.problem + counts.attention ? `${counts.good} of ${rows.length} screens are fine. ${counts.problem} need fixing now and ${counts.attention} need a look.` : `All ${rows.length} screens are fine.`) : "No screens yet. Add a screen to see its health here.",
    tips: rows.filter((r) => r.state !== "good").slice(0, 3).map((r) => `${r.name}: ${r.reasons[0]!.fix}`),
  };
  const written = await summarise(session, "screen_health", "You explain to a screen owner in the UAE, in plain words, which of their digital screens need attention and the first thing to do for each.", { counts, screens: rows.filter((r) => r.state !== "good").slice(0, 20).map((r) => ({ name: r.name, area: r.area, reasons: r.reasons.map((reason) => reason.text) })) }, fallback);
  return { counts, screens: rows, ...written };
}

// ------------------------------------------------------------------ hourly pricing

/** How busy each kind of venue is through the day, as a share of its busiest hour. */
const PROFILES: Record<string, { weekday: number[]; weekend: number[] }> = {
  retail: { weekday: curve([[0, 0.1], [9, 0.3], [11, 0.55], [14, 0.65], [17, 0.85], [19, 1], [21, 0.9], [23, 0.35]]), weekend: curve([[0, 0.15], [9, 0.3], [11, 0.65], [14, 0.9], [17, 1], [20, 1], [22, 0.75], [23, 0.45]]) },
  transit: { weekday: curve([[0, 0.15], [5, 0.25], [7, 1], [9, 0.8], [12, 0.5], [16, 0.75], [18, 1], [20, 0.6], [23, 0.25]]), weekend: curve([[0, 0.2], [7, 0.3], [10, 0.6], [14, 0.7], [18, 0.75], [21, 0.55], [23, 0.3]]) },
  office: { weekday: curve([[0, 0.05], [6, 0.15], [8, 0.9], [9, 1], [12, 0.85], [13, 0.9], [17, 0.85], [19, 0.3], [23, 0.05]]), weekend: curve([[0, 0.05], [10, 0.15], [14, 0.2], [18, 0.15], [23, 0.05]]) },
  fitness: { weekday: curve([[0, 0.05], [5, 0.5], [7, 0.9], [9, 0.5], [12, 0.45], [17, 0.9], [19, 1], [21, 0.6], [23, 0.15]]), weekend: curve([[0, 0.05], [7, 0.5], [9, 0.9], [11, 0.8], [16, 0.6], [19, 0.6], [23, 0.15]]) },
  luxury: { weekday: curve([[0, 0.05], [10, 0.4], [13, 0.6], [17, 0.8], [20, 1], [22, 0.6], [23, 0.2]]), weekend: curve([[0, 0.1], [10, 0.5], [13, 0.8], [17, 1], [20, 1], [22, 0.7], [23, 0.3]]) },
  outdoor: { weekday: curve([[0, 0.2], [6, 0.45], [8, 0.95], [10, 0.7], [13, 0.65], [17, 1], [19, 0.9], [22, 0.5], [23, 0.3]]), weekend: curve([[0, 0.3], [8, 0.4], [11, 0.7], [16, 0.85], [19, 1], [22, 0.75], [23, 0.45]]) },
  indoor: { weekday: curve([[0, 0.1], [8, 0.4], [12, 0.7], [17, 0.85], [19, 1], [22, 0.6], [23, 0.25]]), weekend: curve([[0, 0.15], [10, 0.5], [14, 0.85], [18, 1], [21, 0.85], [23, 0.4]]) },
};

function curve(points: Array<[number, number]>): number[] {
  const out: number[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    const after = points.findIndex(([h]) => h >= hour);
    if (after === -1) { out.push(points.at(-1)![1]); continue; }
    const [h1, v1] = points[after]!;
    if (h1 === hour || after === 0) { out.push(v1); continue; }
    const [h0, v0] = points[after - 1]!;
    out.push(v0 + ((v1 - v0) * (hour - h0)) / (h1 - h0));
  }
  return out;
}

export type HourPrice = { hour: number; busy: number; cpm: number; band: "peak" | "normal" | "quiet" };

/** Busy hours cost up to 30% more than the floor; quiet hours up to 35% less. */
export function hourlyPrices(baseCpm: number, profile: number[], adjustPercent: Record<string, number> = {}): HourPrice[] {
  const round = (value: number) => Math.round(value * 100) / 100;
  return profile.map((busy, hour) => {
    const band = busy >= 0.8 ? "peak" : busy >= 0.4 ? "normal" : "quiet";
    const factor = 0.65 + 0.65 * busy;
    const nudge = 1 + Math.max(-10, Math.min(10, adjustPercent[band] ?? 0)) / 100;
    return { hour, busy: Math.round(busy * 100) / 100, cpm: round(baseCpm * factor * nudge), band };
  });
}

const PRICING_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["explanation", "peakPercent", "normalPercent", "quietPercent"],
  properties: {
    explanation: { type: "string" },
    peakPercent: { type: "number" },
    normalPercent: { type: "number" },
    quietPercent: { type: "number" },
  },
};

/** Listed screens with an accepted permit in one country, as pricing comparables (price per 1,000 views from the owner's own price). */
async function marketComparables(screens: ScreenRecord[], country: Country): Promise<InventoryScreen[]> {
  const listings = new Map((await recordStore().list<Listing>("listing", { limit: 2_000 })).map((row) => [row.id, row.data]));
  const counts = await loadCounts(new Date());
  const out: InventoryScreen[] = [];
  for (const screen of screens) {
    const listing = listings.get(screen.id);
    if (!listing || listing.paused || screen.permitReview !== "accepted" || countryOr(listing.country ?? screen.country) !== country) continue;
    const reach = await reachFor(screen, listing.audience, detailsOf(listing).openHours, new Date(), counts);
    const cpm = listing.audience?.cpmAed ?? cpmOf(listing.dailyAed, reach.dailyViews / Math.max(1, listing.slots));
    if (!cpm || !Number.isFinite(cpm)) continue;
    out.push({ id: screen.id, name: screen.name, venue: screen.venue, location: screen.area, category: screen.venue || "indoor", imageUrl: null, status: "live", score: 0, uptime: 100,
      footfall: reach.dailyViews, cpm, orientation: "", resolution: "", verified: true, capabilities: [], latitude: null, longitude: null, availableSlots: listing.slots });
  }
  return out;
}

export async function hourlyPricing(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "owners" && spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "AI pricing is for screen owners");
  const draft: ScreenDraft = {
    category: String(input.category ?? "Retail / Indoor").slice(0, 80),
    location: String(input.location ?? "").slice(0, 80),
    footfall: Math.max(0, Number(input.footfall) || 0),
    resolution: typeof input.resolution === "string" ? input.resolution.slice(0, 20) : undefined,
    uptime: Number.isFinite(Number(input.uptime)) && input.uptime !== undefined ? Number(input.uptime) : undefined,
  };
  if (!draft.location) throw new GovernanceError(422, "PRICING_FIELDS", "Say where the screen is");
  // Compare with the listed screens of the owner's country; the older inventory table is UAE only.
  const screens = await governanceStore().listScreens();
  const own = screens.filter((screen) => screen.ownerOrganizationId === session.organizationId);
  const mostOwn = own.length ? [...own.reduce((m, sc) => m.set(sc.country, (m.get(sc.country) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1])[0]![0] : "AE";
  const country: Country = typeof input.country === "string" && input.country in COUNTRIES ? input.country as Country : countryOr(mostOwn);
  const currency = COUNTRIES[country].currency;
  const listed = await marketComparables(screens, country);
  const inventory = country === "AE" ? (await loadInventory()).screens : [];
  const floor = suggestFloorPrice(draft, [...listed, ...inventory]);
  floor.adjustments = floor.adjustments.map((line) => line.replace(/\bAED\b/g, currency));
  const kind = family(draft.category);
  const profile = PROFILES[kind] ?? PROFILES["indoor"]!;
  let adjust: Record<string, number> = {};
  let explanation = `Prices follow how busy ${kind} screens usually are through the day. Busy hours cost more than the floor and quiet hours less, so more hours sell. Weekends are Saturday and Sunday.`;
  let trace: AiTrace = rulesTrace("hourly_pricing", aiConfigured() ? "AI budget for this period is used up; rules used." : "ORKIVA's built-in engine, using only the platform's own data.");
  if (floor.suggestedCpm > 0 && aiConfigured() && aiBudgetLeft(session)) {
    const answer = await askForJson<{ explanation: string; peakPercent: number; normalPercent: number; quietPercent: number }>({
      feature: "hourly_pricing",
      system: `You help a screen owner in ${COUNTRIES[country].name} price digital screen time by hour, in ${currency}. ORKIVA has already set a floor price and a busy-hours curve. You may nudge each band by -10 to +10 percent if the venue type and area justify it, and explain the prices in two or three plain sentences. ${NUMBERS_NOTE}`,
      prompt: `<numbers>\n${JSON.stringify({ screen: draft, venueType: kind, floor, weekdayBusy: profile.weekday, weekendBusy: profile.weekend })}\n</numbers>`,
      schema: PRICING_SCHEMA,
      maxTokens: 1_500,
    });
    trace = answer.trace;
    if (answer.value) {
      adjust = { peak: answer.value.peakPercent, normal: answer.value.normalPercent, quiet: answer.value.quietPercent };
      if (typeof answer.value.explanation === "string" && answer.value.explanation.trim()) explanation = answer.value.explanation.slice(0, 600);
    }
  }
  const clamp = (value: number | undefined) => Math.max(-10, Math.min(10, Number.isFinite(value) ? Number(value) : 0));
  const applied = { peak: clamp(adjust.peak), normal: clamp(adjust.normal), quiet: clamp(adjust.quiet) };
  return {
    venueType: kind,
    country, currency,
    floor,
    weekday: hourlyPrices(floor.suggestedCpm, profile.weekday, applied),
    weekend: hourlyPrices(floor.suggestedCpm, profile.weekend, applied),
    adjustPercent: applied,
    explanation,
    note: "These are suggestions. You set the final prices.",
    ai: trace,
  };
}
