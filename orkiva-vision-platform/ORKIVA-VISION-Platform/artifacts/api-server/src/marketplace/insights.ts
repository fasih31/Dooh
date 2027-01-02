import type { SessionClaims } from "../auth/session";
import { arabicOf } from "./place-names";
import { aiConfigured, askForJson, guardFor, rulesTrace } from "../ai/gateway";
import { aiBudgetLeft } from "../ai/budget";
import { family, suggestFloorPrice, type DemandSignal, type ScreenDraft } from "../ai/pricing";
import { loadInventory } from "../ai/inventory-source";
import type { AiTrace } from "../ai/types";
import { governanceStore, type ApprovalRecord, type PlayTotal, type ScreenRecord } from "../governance/store";
import { GovernanceError, ONLINE_WINDOW_MS, permitStatus, uaeToday } from "../governance/service";
import { listAlerts } from "./alerts";
import { spaceOf } from "./spaces";
import { reviewerName } from "./approval-authority";
import { loadCounts, reachFor, viewsFromPlays } from "./audience";
import { recordStore } from "./records";
import { detailsOf, isPrinted, splitOf, type Invoice, type Listing } from "./commerce";
import { listInstalls } from "./installs";
import { cpmOf } from "./audience";
import type { InventoryScreen } from "../ai/types";
import { commissionSettings } from "./commission";
import { creditedOf } from "./credit-notes";
import { PROFILES, weekendDays } from "./footfall";
import { gramsPerThousand, gridFactor, powerOf } from "./carbon";
import { COUNTRIES, countryOr, signalPlaceOf, type Country } from "./countries";
import { currentSignals } from "../ai/signals";
import type { SignalSnapshot } from "../ai/triggers-engine";
import { momentWeight, type MomentRule } from "../governance/moments";
import { regulatorCountries } from "./regulators";
import { pulledByReviewer } from "./ad-ends";
import type { Submission } from "./submissions";
import { priceHint, trackRecords, type PriceHint } from "./learning";

/**
 * Plain numbers for each space: reports for the regulator, results for
 * brands, health for screen owners and hourly prices. ORKIVA's code works
 * out every figure; the model only writes the short summary around them.
 */

const DAY_MS = 86_400_000;
const hours = (ms: number) => Math.round((ms / 3_600_000) * 10) / 10;
/** Picks the word for a count: the first for exactly one, the second otherwise. */
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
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
  const numbers = JSON.stringify(facts);
  const answer = await askForJson<{ summary: string; tips: string[] }>({
    feature,
    system: `${system} ${NUMBERS_NOTE}`,
    prompt: `<numbers>\n${numbers}\n</numbers>`,
    schema: SUMMARY_SCHEMA,
    maxTokens: 2_000,
    // Names in the figures were typed by people (screens, areas, ads), so they are checked as input.
    guard: guardFor(session, [numbers]),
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
    recordStore().list<Listing>("listing", { limit: "all" }), recordStore().list<Invoice>("invoice", { limit: "all" }), commissionSettings(),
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
  // Only what the reviewer took off counts as pulled: a brand cancelling, or a refund, ends an approval too.
  const pulled = new Set<string>();
  for (const approval of approvals) if (approval.status === "pulled" && inPeriod(approval.pulledAt) && await pulledByReviewer(approval)) pulled.add(approval.tid);
  for (const approval of approvals) {
    const areas = new Set(approval.claims.screens.map((id) => areaOf.get(id)).filter((area): area is string => Boolean(area)));
    for (const area of areas) {
      if (inPeriod(approval.issuedAt)) row(area).approvalsIssued += 1;
      if (pulled.has(approval.tid)) row(area).approvalsPulled += 1;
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
    approvalsPulled: pulled.size,
    plays: sum((r) => r.plays), violations: sum((r) => r.violations), playHours: Math.round(sum((r) => r.playHours) * 10) / 10, alerts: sum((r) => r.alerts),
  };
  const fee = Number(process.env["ORKIVA_APPROVAL_FEE_AED"]);
  const fees = Number.isFinite(fee) && fee > 0 ? { perApprovalAed: fee, totalAed: fee * totalsRow.approvalsIssued } : null;
  // Money: what advertising on these screens earned in the period, and the government's part of it.
  const paidAt = (row: (typeof invoiceRows)[number]) => (row.data as Invoice & { payment?: { at?: string } }).payment?.at ?? row.updatedAt;
  const revenue = countries.map((country) => {
    const mine = invoiceRows.filter((row) => countryOr(row.data.country) === country);
    const paid = mine.filter((row) => row.status === "paid" && inPeriod(paidAt(row)));
    // After refunds: money that went back to a brand earned nobody anything.
    const split = paid.map(splitOf);
    const add = (pick: (row: ReturnType<typeof splitOf>) => number) => Math.round(split.reduce((t, r) => t + pick(r), 0) * 100) / 100;
    return {
      country, countryName: COUNTRIES[country].name, currency: COUNTRIES[country].currency,
      bookingsPaid: split.filter((row) => !row.fullyRefunded).length,
      refundedAed: Math.round(paid.reduce((t, row) => t + creditedOf(row.data), 0) * 100) / 100,
      screenTimeAed: add((r) => r.screenTimeAed), toOwnersAed: add((r) => r.ownersAed), platformFeesAed: add((r) => r.platformFeesAed),
      governmentAed: add((r) => r.governmentAed), vatAed: add((r) => r.vatAed),
      dueAed: Math.round(mine.filter((row) => row.status === "due").reduce((t, row) => t + row.data.totalAed, 0) * 100) / 100,
      governmentPercent: commission.governmentPercent[country] ?? 0,
      ownersKeepPercent: Math.round((100 - commission.ownerPercent) * 100) / 100,
    };
  });
  const tips: string[] = [];
  const unchecked = totalsRow.permitsUnchecked;
  if (unchecked > 0) tips.push(`${unchecked} ${plural(unchecked, "screen is", "screens are")} waiting for a permit check, so brands can't book ${plural(unchecked, "it", "them")} yet.`);
  const noPermit = totalsRow.permitsExpired + totalsRow.permitsMissing;
  if (noPermit > 0) tips.push(`${noPermit} ${plural(noPermit, "screen has", "screens have")} no valid permit, so nothing can be approved for ${plural(noPermit, "it", "them")}.`);
  const ending = totalsRow.permitsExpiringSoon;
  if (ending > 0) tips.push(`${ending} ${plural(ending, "permit ends", "permits end")} in the next 30 days.`);
  const unapproved = totalsRow.violations;
  if (unapproved > 0) tips.push(`${unapproved} ${plural(unapproved, "play", "plays")} had no valid approval. Open Live view to see which ${plural(unapproved, "screen", "screens")}.`);
  const fallback = {
    // Figures as labels, so the sentence reads right for any count.
    summary: `Screens: ${totalsRow.screens}. Areas: ${areas.length}. Ads approved in ${range.days === 1 ? "the last day" : `the last ${range.days} days`}: ${totalsRow.approvalsIssued}. Ads pulled: ${totalsRow.approvalsPulled}. Recorded plays: ${totalsRow.plays}. Plays without approval: ${totalsRow.violations}.${revenue.filter((r) => r.bookingsPaid).map((r) => ` Bookings paid ${r.currency} ${r.screenTimeAed.toLocaleString("en-US")} for screen time; the government's share is ${r.currency} ${r.governmentAed.toLocaleString("en-US")}.`).join("")}`,
    tips,
  };
  const written = await summarise(session, "government_report", "You write a short summary of a city's digital screen activity for a government regulator, then up to three things worth checking.", { period: range, totals: totalsRow, areas: areas.slice(0, 30), fees, revenue }, fallback);
  return { period: range, countries, totals: totalsRow, areas, fees, revenue, ...written };
}

// ------------------------------------------------------------------ ads waiting for their moment

/**
 * Says whether an ad is off a screen's list right now because of its moment
 * ("only after iftar", "paused during prayer times"), so a screen that plays
 * nothing for that reason isn't reported as broken. Readings are taken once for
 * each place.
 */
function momentWatch(listings: Map<string, Listing>, screens: Map<string, ScreenRecord>) {
  const readings = new Map<string, Promise<SignalSnapshot | null>>();
  return async (ad: ApprovalRecord, screenId: string): Promise<boolean> => {
    const rule = ad.claims.moment as MomentRule | undefined;
    if (!rule) return false;
    const place = signalPlaceOf({ country: screens.get(screenId)?.country, ...listings.get(screenId) });
    const key = `${place.timeZone} ${place.latitude} ${place.longitude}`;
    let reading = readings.get(key);
    if (!reading) { reading = currentSignals(new Date(), place).catch(() => null); readings.set(key, reading); }
    return momentWeight(rule, await reading) === 0;
  };
}

// ------------------------------------------------------------------ brand results

export async function brandResults(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Results are for brands and agencies");
  const range = period(input);
  const store = governanceStore();
  // Only this brand's ads and the screens they were booked on are read, however big the marketplace is.
  const ads = await store.listApprovalsForCreatives((await store.listCreatives(session.organizationId)).map((creative) => creative.id));
  const bookedOn = [...new Set(ads.flatMap((ad) => ad.claims.screens))];
  const totals = ads.length ? await store.playTotals({ from: range.from, to: range.to, tids: ads.map((ad) => ad.tid) }) : [];
  const byDay = ads.length ? await store.playsByDay({ from: range.from, to: range.to, tids: ads.map((ad) => ad.tid) }) : [];
  // Every play on the same screens in the period, so each ad's share of screen time can be shown.
  const everyone = ads.length ? (await store.playTotals({ from: range.from, to: range.to, screenIds: bookedOn })).filter((total) => total.outcome === "played") : [];
  const screenName = await store.getScreens(bookedOn);
  const listings = new Map([...await recordStore().getMany<Listing>("listing", bookedOn)].map(([id, row]) => [id, row.data]));
  const counts = await loadCounts(new Date(), bookedOn);
  const jobs = await listInstalls(session);
  // Approved ads whose bill is still to pay don't play yet: they are shown as waiting for payment, not as running.
  const unpaid = new Set((await recordStore().list<Invoice>("invoice", { organizationId: session.organizationId, statuses: ["due", "pending"], limit: 500 }))
    .map((row) => row.data.submissionId).filter((id): id is string => Boolean(id)));
  const sent = new Map((await recordStore().list<Submission>("submission", { organizationId: session.organizationId, limit: "all" })).map((row) => [row.id, row]));
  // People who saw each play: the screen's audience while the spot shows. An estimate, said so on the page.
  const viewsOf = async (screenId: string, plays: number, durationMs: number) => {
    const screen = screenName.get(screenId);
    if (!screen) return 0;
    const details = detailsOf(listings.get(screenId));
    return viewsFromPlays(await reachFor(screen, listings.get(screenId)?.audience, details.openHours, new Date(), counts), plays, durationMs, details.spotSeconds, details.openHours);
  };
  // Energy for the seconds the ad actually played, from proof of play, at each screen's power and its country's grid.
  const carbonFor = (played: PlayTotal[], views: number) => {
    if (!played.length) return null;
    let kWh = 0; let kgCo2e = 0;
    for (const total of played) {
      const screen = screenName.get(total.screenId);
      if (!screen) continue;
      const details = detailsOf(listings.get(total.screenId));
      if (isPrinted(details)) continue;
      const energy = (powerOf(screen, details).watts * total.durationMs) / 3_600_000 / 1000;
      kWh += energy; kgCo2e += energy * gridFactor(listings.get(total.screenId)?.country ?? screen.country).kgPerKwh;
    }
    return { kWh: Math.round(kWh * 100) / 100, kgCo2e: Math.round(kgCo2e * 100) / 100, gramsPerThousandViews: gramsPerThousand(kgCo2e, views) };
  };
  const offMoment = momentWatch(listings, screenName);
  const byAd = await Promise.all(ads.map(async (ad) => {
    const own = totals.filter((total) => total.tid === ad.tid);
    const played = own.filter((total) => total.outcome === "played");
    const perScreen = (await Promise.all(played.map(async (total) => ({ screenId: total.screenId, name: screenName.get(total.screenId)?.name ?? total.screenId, area: screenName.get(total.screenId)?.area ?? "", nameAr: screenName.get(total.screenId)?.nameAr ?? null, plays: total.plays, hours: hours(total.durationMs), views: await viewsOf(total.screenId, total.plays, total.durationMs) }))))
      .sort((a, b) => b.plays - a.plays);
    const now = Date.now();
    // "pulled" is the reviewer's act alone; the brand's own cancel or a refund reads as cancelled.
    const submission = ad.claims.permitRef ? sent.get(ad.claims.permitRef) : undefined;
    const ended = ad.status === "pulled" ? (submission?.status === "cancelled" && !submission.data.pulled ? "cancelled" : "pulled") : null;
    const state = ended ?? (Date.parse(ad.claims.validTo) <= now ? "finished" : Date.parse(ad.claims.validFrom) > now ? "scheduled" : "running");
    const awaitingPayment = !ended && state !== "finished" && Boolean(ad.claims.permitRef && unpaid.has(ad.claims.permitRef));
    // Running, but not in any screen's list now because its moment isn't on.
    const waitingForMoment = state === "running" && !awaitingPayment && Boolean(ad.claims.moment)
      && (await Promise.all(ad.claims.screens.map((id) => offMoment(ad, id)))).every(Boolean);
    const ownJobs = jobs.filter((job) => job.data.submissionId === ad.claims.permitRef && job.status !== "cancelled");
    const posters = ownJobs.length ? { boards: ownJobs.length, up: ownJobs.filter((job) => job.status === "up").length, daysOnDisplay: ownJobs.reduce((sum, job) => sum + job.daysOnDisplay, 0) } : null;
    return {
      tid: ad.tid, title: ad.claims.title, state, awaitingPayment, ...(waitingForMoment ? { waitingForMoment, moment: (ad.claims.moment as MomentRule).description } : {}), validFrom: ad.claims.validFrom, validTo: ad.claims.validTo,
      screensBooked: ad.claims.screens.length, screensPlayed: perScreen.length,
      plays: played.reduce((sum, total) => sum + total.plays, 0),
      views: perScreen.reduce((sum, row) => sum + row.views, 0),
      hours: hours(played.reduce((sum, total) => sum + total.durationMs, 0)),
      lastPlayedAt: played.map((total) => total.lastPlayedAt).sort().at(-1) ?? null,
      pullReason: ended === "pulled" ? ad.pullReason : null, topScreens: perScreen.slice(0, 5), posters,
      daily: byDay.filter((row) => row.tid === ad.tid).map(({ date, plays }) => ({ date, plays })),
      shareOfScreenTime: shareOf(played, everyone, ad.claims.screens),
      carbon: carbonFor(played, perScreen.reduce((sum, row) => sum + row.views, 0)),
    };
  })).then((rows) => rows.sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title)));
  const plays = byAd.reduce((sum, ad) => sum + ad.plays, 0);
  const views = byAd.reduce((sum, ad) => sum + ad.views, 0);
  const tips: string[] = [];
  const isRunning = (ad: { state: string; awaitingPayment: boolean }) => ad.state === "running" && !ad.awaitingPayment;
  const silent = byAd.filter((ad) => isRunning(ad) && !ad.waitingForMoment && ad.plays === 0 && (!ad.posters || ad.posters.boards < ad.screensBooked));
  if (silent.length) tips.push(`${silent.length} running ${plural(silent.length, "ad has", "ads have")} no plays yet. The screens may be offline; we can check with the owners.`);
  const waiting = byAd.filter((ad) => ad.waitingForMoment && ad.plays === 0).length;
  if (waiting) tips.push(waiting === 1 ? "1 running ad is waiting for its moment, so it has no plays yet." : `${waiting} running ads are waiting for their moments, so they have no plays yet.`);
  const pulled = byAd.filter((ad) => ad.state === "pulled");
  if (pulled.length) tips.push(`${pulled.length} ${plural(pulled.length, "ad was", "ads were")} taken off the screens by ${reviewerName()}. ${plural(pulled.length, "The reason is listed under the ad.", "Their reasons are listed under each ad.")}`);
  const best = byAd.find((ad) => ad.topScreens.length);
  if (best?.topScreens[0]) tips.push(`${best.topScreens[0].name} played "${best.title}" the most. Similar screens nearby may be worth adding.`);
  const running = byAd.filter(isRunning).length;
  const toPay = byAd.filter((ad) => ad.awaitingPayment).length;
  if (toPay) tips.unshift(toPay === 1 ? "1 approved ad starts once its bill is paid." : `${toPay} approved ads start once their bills are paid.`);
  const runningText = byAd.length === 1
    ? (running ? "Your approved ad is running." : "Your approved ad isn't running right now.")
    : `${running} of your ${byAd.length} approved ads ${plural(running, "is", "are")} running.`;
  const fallback = {
    // Figures as labels, so the sentence reads right for any count.
    summary: byAd.length
      ? `${runningText} Plays in ${range.days === 1 ? "the last day" : `the last ${range.days} days`}: ${plays}. Hours on screen: ${hours(byAd.reduce((sum, ad) => sum + ad.hours * 3_600_000, 0))}.${views ? ` Estimated views: ${views.toLocaleString("en-US")}.` : ""}`
      : "You have no approved ads yet. Send an ad for approval to see results here.",
    tips,
  };
  const written = await summarise(session, "brand_weekly_summary", "You write a short weekly summary of a brand's ads on digital screens in the UAE, then up to three practical tips for next week.", { period: range, ads: byAd.slice(0, 20) }, fallback);
  return { period: range, totals: { ads: byAd.length, running, plays, views, hours: hours(byAd.reduce((sum, ad) => sum + ad.hours * 3_600_000, 0)) }, ads: byAd, ...written };
}

/** An ad's share of everything played on its screens: its seconds over all seconds played there. */
function shareOf(own: PlayTotal[], everyone: PlayTotal[], screens: string[]): number | null {
  const on = new Set(screens);
  const all = everyone.filter((total) => on.has(total.screenId)).reduce((sum, total) => sum + total.durationMs, 0);
  if (!all) return null;
  const mine = own.filter((total) => on.has(total.screenId)).reduce((sum, total) => sum + total.durationMs, 0);
  return Math.round((mine / all) * 1000) / 1000;
}

// ------------------------------------------------------------------ screen health

/** "info" says what is going on and needs nothing done. */
export type HealthReason = { code: string; level: "problem" | "attention" | "info"; text: string; fix: string };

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

export function healthReasons(screen: ScreenRecord, approvals: ApprovalRecord[], totals: PlayTotal[], now = new Date(), printed = false, waitingTids: ReadonlySet<string> = new Set()): HealthReason[] {
  const reasons: HealthReason[] = [];
  const seen = screen.lastSeenAt ? Date.parse(screen.lastSeenAt) : null;
  // A printed billboard has no player: only its permit matters here. Its posters are tracked as print jobs.
  if (printed) return permitReasons(screen, now);
  if (seen === null) reasons.push({ code: "never_connected", level: "problem", text: "This screen has never connected.", fix: "Open the player page on the screen and enter its player key." });
  else if (now.getTime() - seen >= ONLINE_WINDOW_MS) {
    const minutes = Math.round((now.getTime() - seen) / 60_000);
    reasons.push({ code: "offline", level: minutes > 60 ? "problem" : "attention", text: `Offline for ${minutes >= 120 ? `${Math.round(minutes / 60)} hours` : `${minutes} ${plural(minutes, "minute", "minutes")}`}.`, fix: "Check the screen has power and internet, then reload the player." });
  }
  if (screen.lastReport?.canVerify === false) reasons.push({ code: "cannot_verify", level: "problem", text: "The player can't check approval signatures, so it plays nothing.", fix: "Use a current browser on the screen; it needs Ed25519 support." });
  reasons.push(...permitReasons(screen, now));
  const active = approvals.filter((a) => a.status === "active" && a.claims.screens.includes(screen.id) && Date.parse(a.claims.validFrom) <= now.getTime() && Date.parse(a.claims.validTo) > now.getTime());
  const own = totals.filter((total) => total.screenId === screen.id);
  const playedRecently = own.some((total) => total.outcome === "played" && now.getTime() - Date.parse(total.lastPlayedAt) < DAY_MS);
  const waiting = active.filter((a) => waitingTids.has(a.tid)).length;
  const due = active.length - waiting;
  if (waiting && !playedRecently) reasons.push({ code: "waiting_moment", level: "info", text: waiting === 1 ? "1 ad is waiting for its moment." : `${waiting} ads are waiting for their moments.`, fix: "Nothing to do. It plays by itself when its moment comes." });
  if (due && !playedRecently && seen !== null) reasons.push({ code: "no_plays", level: "attention", text: `${due} approved ${plural(due, "ad", "ads")} but no plays in the last 24 hours.`, fix: "Check the player is open full screen and not paused." });
  const violations = own.filter((total) => total.outcome === "violation").reduce((sum, total) => sum + total.plays, 0);
  if (violations) reasons.push({ code: "violations", level: "problem", text: `${violations} ${plural(violations, "play", "plays")} this week had no valid approval.`, fix: "Only play ads through the ORKIVA player; the regulator sees these." });
  return reasons;
}

export async function screenHealth(session: SessionClaims) {
  const space = spaceOf(session);
  if (space !== "owners" && space !== "team" && space !== "government") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Screen health is for screen owners");
  const store = governanceStore();
  const now = new Date();
  const [all, approvals, totals] = await Promise.all([store.listScreens(), store.listApprovals(), store.playTotals({ from: new Date(now.getTime() - 7 * DAY_MS).toISOString() })]);
  // A screen owner sees its own screens; a government office its own countries' screens, never another country's.
  const office = space === "government" ? await regulatorCountries(session.organizationId) : null;
  const screens = space === "owners" ? all.filter((screen) => screen.ownerOrganizationId === session.organizationId) : office ? all.filter((screen) => office.includes(screen.country)) : all;
  const listings = new Map((await recordStore().list<Listing>("listing", { limit: "all" })).map((row) => [row.id, row.data]));
  const printed = new Set([...listings].filter(([, listing]) => isPrinted(listing.details)).map(([id]) => id));
  const offMoment = momentWatch(listings, new Map(all.map((screen) => [screen.id, screen])));
  const withMoment = approvals.filter((ad) => ad.status === "active" && ad.claims.moment && Date.parse(ad.claims.validFrom) <= now.getTime() && Date.parse(ad.claims.validTo) > now.getTime());
  const rows = (await Promise.all(screens.map(async (screen) => {
    const waitingTids = new Set<string>();
    for (const ad of withMoment) if (ad.claims.screens.includes(screen.id) && await offMoment(ad, screen.id)) waitingTids.add(ad.tid);
    const reasons = healthReasons(screen, approvals, totals, now, printed.has(screen.id), waitingTids);
    const state = reasons.some((r) => r.level === "problem") ? "problem" : reasons.some((r) => r.level === "attention") ? "attention" : "good";
    const played = totals.filter((total) => total.screenId === screen.id && total.outcome === "played");
    return { id: screen.id, name: screen.name, area: screen.area, venue: screen.venue, ...(({ nameAr, areaAr }) => ({ nameAr, areaAr }))(arabicOf(screen)), owner: screen.ownerOrganizationName, format: printed.has(screen.id) ? "printed" : "digital", state, reasons, lastSeenAt: screen.lastSeenAt, playsThisWeek: played.reduce((sum, total) => sum + total.plays, 0) };
  }))).sort((a, b) => ["problem", "attention", "good"].indexOf(a.state) - ["problem", "attention", "good"].indexOf(b.state) || a.name.localeCompare(b.name));
  const counts = { good: rows.filter((r) => r.state === "good").length, attention: rows.filter((r) => r.state === "attention").length, problem: rows.filter((r) => r.state === "problem").length };
  const fallback = {
    summary: !rows.length ? "No screens yet. Add a screen to see its health here."
      : rows.length === 1 ? (counts.problem ? "The screen needs fixing now." : counts.attention ? "The screen needs a look." : "The screen is fine.")
        : counts.problem + counts.attention
          ? `${counts.good} of ${rows.length} screens ${plural(counts.good, "is", "are")} fine. ${counts.problem} ${plural(counts.problem, "needs", "need")} fixing now and ${counts.attention} ${plural(counts.attention, "needs", "need")} a look.`
          : `All ${rows.length} screens are fine.`,
    tips: rows.filter((r) => r.state !== "good").slice(0, 3).map((r) => `${r.name}: ${(r.reasons.find((reason) => reason.level !== "info") ?? r.reasons[0]!).fix}`),
  };
  const written = await summarise(session, "screen_health", "You explain to a screen owner in the UAE, in plain words, which of their digital screens need attention and the first thing to do for each.", { counts, screens: rows.filter((r) => r.state !== "good").slice(0, 20).map((r) => ({ name: r.name, area: r.area, reasons: r.reasons.map((reason) => reason.text) })) }, fallback);
  return { counts, screens: rows, ...written };
}

// ------------------------------------------------------------------ hourly pricing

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
  const listings = new Map((await recordStore().list<Listing>("listing", { limit: "all" })).map((row) => [row.id, row.data]));
  const counts = await loadCounts(new Date());
  const out: InventoryScreen[] = [];
  for (const screen of screens) {
    const listing = listings.get(screen.id);
    if (!listing || listing.paused || screen.permitReview !== "accepted" || countryOr(listing.country ?? screen.country) !== country) continue;
    const reach = await reachFor(screen, listing.audience, detailsOf(listing).openHours, new Date(), counts);
    const cpm = listing.audience?.cpmAed ?? cpmOf(listing.dailyAed, reach.dailyViews / Math.max(1, listing.slots));
    if (!cpm || !Number.isFinite(cpm)) continue;
    out.push({ id: screen.id, name: screen.name, venue: screen.venue, location: screen.area, ...(({ nameAr, areaAr, venueAr }) => ({ nameAr, venueAr, locationAr: areaAr }))(arabicOf(screen)), category: screen.venue || "indoor", imageUrl: null, status: "live", score: 0, uptime: 100,
      footfall: reach.dailyViews, cpm, orientation: "", resolution: "", verified: true, capabilities: [], latitude: null, longitude: null, availableSlots: listing.slots });
  }
  return out;
}

export async function hourlyPricing(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "owners" && spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Suggested prices are for screen owners");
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
  let country: Country = typeof input.country === "string" && input.country in COUNTRIES ? input.country as Country : countryOr(mostOwn);
  // Pricing one of the owner's own screens: how often it was booked lately nudges the floor, and a price hint comes back.
  let demand: DemandSignal | undefined;
  let hint: PriceHint | null = null;
  let ownCpm = 0;
  if (input.screenId !== undefined && input.screenId !== null && input.screenId !== "") {
    if (typeof input.screenId !== "string" || !/^[\w-]{1,40}$/.test(input.screenId)) throw new GovernanceError(422, "SCREEN_INVALID", "That screen id is not valid. Pick a screen from the list.");
    const screen = screens.find((row) => row.id === input.screenId);
    if (!screen || (spaceOf(session) === "owners" && screen.ownerOrganizationId !== session.organizationId)) throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is not one of yours");
    const listing = (await recordStore().get<Listing>("listing", screen.id))?.data;
    // A screen is priced in its own country: that country's money, weekend and comparable screens.
    country = countryOr(listing?.country ?? screen.country);
    if (listing) {
      const reach = await reachFor(screen, listing.audience, detailsOf(listing).openHours, new Date());
      ownCpm = listing.audience?.cpmAed ?? cpmOf(listing.dailyAed, reach.dailyViews / Math.max(1, listing.slots)) ?? 0;
    }
    const record = (await trackRecords()).get(screen.id);
    if (record && record.bookedShare !== null) {
      demand = { bookedShare: record.bookedShare, confidence: record.confidence, days: record.days, bookings: record.bookings };
      hint = priceHint(record, listing?.dailyAed ?? null, COUNTRIES[country].currency);
    }
  }
  const currency = COUNTRIES[country].currency;
  const listed = await marketComparables(screens, country);
  // Without a database the demo's reference set is compared with too; the listed screens are already in "listed".
  const reference = country === "AE" ? await loadInventory() : null;
  const inventory = reference?.source === "reference" ? reference.screens : [];
  const compared = [...listed, ...inventory];
  let floor = suggestFloorPrice(draft, compared, demand);
  // One or two screens of other kinds say nothing about this one: an office lobby can cost five times a roadside
  // screen. Then the suggestion starts from the owner's own price, or is left to the owner.
  if (floor.basis === "none" || (floor.basis === "whole network" && compared.length < 3)) {
    const own = Number.isFinite(ownCpm) && ownCpm > 0 ? Math.round(ownCpm * 100) / 100 : 0;
    floor = { suggestedCpm: own, rangeLow: own, rangeHigh: own, comparables: [], basis: own ? "own price" : "none", adjustments: [own
      ? "There are too few similar screens in this country to compare with yet, so this starts from your own price now."
      : "There are too few similar screens in this country to compare with yet, so set the price by hand."] };
  }
  floor.adjustments = floor.adjustments.map((line) => line.replace(/\bAED\b/g, currency));
  const kind = family(draft.category);
  const profile = PROFILES[kind] ?? PROFILES["indoor"]!;
  let adjust: Record<string, number> = {};
  let explanation = `Prices follow how busy ${kind} screens usually are through the day. Busy hours cost more than the floor and quiet hours less, so more hours sell. Weekends are ${weekendDays(country).includes(5) ? "Friday and Saturday" : "Saturday and Sunday"}.`;
  let trace: AiTrace = rulesTrace("hourly_pricing", aiConfigured() ? "AI budget for this period is used up; rules used." : "ORKIVA's built-in engine, using only the platform's own data.");
  if (floor.suggestedCpm > 0 && aiConfigured() && aiBudgetLeft(session)) {
    const numbers = JSON.stringify({ screen: draft, venueType: kind, floor, weekdayBusy: profile.weekday, weekendBusy: profile.weekend });
    const answer = await askForJson<{ explanation: string; peakPercent: number; normalPercent: number; quietPercent: number }>({
      feature: "hourly_pricing",
      system: `You help a screen owner in ${COUNTRIES[country].name} price digital screen time by hour, in ${currency}. ORKIVA has already set a floor price and a busy-hours curve. You may nudge each band by -10 to +10 percent if the venue type and area justify it, and explain the prices in two or three plain sentences. ${NUMBERS_NOTE}`,
      prompt: `<numbers>\n${numbers}\n</numbers>`,
      schema: PRICING_SCHEMA,
      maxTokens: 1_500,
      guard: guardFor(session, [numbers]),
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
    country, currency, weekendDays: weekendDays(country),
    floor,
    weekday: hourlyPrices(floor.suggestedCpm, profile.weekday, applied),
    weekend: hourlyPrices(floor.suggestedCpm, profile.weekend, applied),
    adjustPercent: applied,
    explanation,
    priceHint: hint,
    note: "These are suggestions. You set the final prices.",
    ai: trace,
  };
}
