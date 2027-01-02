import type { SessionClaims } from "../auth/session";
import { governanceStore } from "../governance/store";
import { clean, GovernanceError } from "../governance/service";
import { dayStart, localDate } from "./availability";
import type { Invoice } from "./commerce";
import { countryOr } from "./countries";
import { creditedOf } from "./credit-notes";
import { recordStore } from "./records";
import { refundAmountNow, type RefundRequest } from "./refunds";
import { spaceOf } from "./spaces";

/**
 * The refund checker.
 *
 * When a brand says their ad didn't play as booked, the ORKIVA team used to
 * work out an amount by hand. This reads the play records that each screen's
 * player sent for that ad and suggests one, with the reasons:
 *
 * - a "dark day" is a whole day that has passed with no plays at all on a
 *   screen: that day is suggested back in full;
 * - a "short day" is a day with fewer than half the plays the screen managed
 *   on its usual day for this ad: half that day is suggested back.
 *
 * Only days that have fully passed are judged, and a screen that was paused is
 * judged only up to the pause, since its unused days were already given back.
 * Printed billboards have no players, so they are left to the install photo.
 * The amount includes the service fee and VAT and never goes over what is left
 * on the bill. The team still decides; this is a suggestion.
 *
 * It runs inside ORKIVA on the play records it already keeps, with plain
 * counting, and calls no outside service.
 */

const DAY = 86_400_000;
const SHORT_SHARE = 0.5;
const MIN_DAYS_FOR_USUAL = 3;
const MAX_ENTRIES = 200_000;
const round2 = (value: number) => Math.round(value * 100) / 100;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

export type ScreenCheck = {
  screenId: string; screenName: string; screenNameAr?: string | null; printed: boolean;
  daysChecked: number; daysPlayed: number; plays: number; usualPlays: number | null;
  darkDays: string[]; shortDays: string[]; pausedOn: string | null;
  suggestedAed: number; note: string;
};
export type RefundCheck = {
  requestId: string; invoiceId: string; currency: string; checkedAt: string; checkedThrough: string | null;
  totalAed: number; creditedAed: number; remainingAed: number;
  suggestedAed: number; summary: string; screens: ScreenCheck[];
  /** What the unused days are worth right now (see refundAmountNow): the default when the team approves. Null when they set the amount. */
  amountNowAed: number | null;
};

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Plays per screen per local day for every version of the ad, from the tamper-evident play log. */
async function playsByDay(submissionId: string, country: ReturnType<typeof countryOr>, from: number, until: number) {
  const store = governanceStore();
  const tids = (await store.listApprovals()).filter((approval) => approval.claims.permitRef === submissionId).map((approval) => approval.tid);
  const counts = new Map<string, Map<string, number>>();
  let seen = 0;
  for (const tid of tids) {
    let after: number | undefined;
    for (;;) {
      const page = await store.listLedger({ tid, afterSeq: after, limit: 5_000, order: "asc" });
      for (const entry of page) {
        if (entry.outcome !== "played") continue;
        const at = Date.parse(entry.playedAt);
        if (at < from || at >= until) continue;
        const day = localDate(at, country);
        const screen = counts.get(entry.screenId) ?? new Map<string, number>();
        screen.set(day, (screen.get(day) ?? 0) + 1);
        counts.set(entry.screenId, screen);
      }
      seen += page.length;
      if (page.length < 5_000 || seen >= MAX_ENTRIES) break;
      after = page.at(-1)!.seq;
    }
  }
  return counts;
}

/** The check for one bill, judged as of `at`. Exported for tests. */
export async function checkInvoicePlays(invoice: Invoice, at = new Date()): Promise<Omit<RefundCheck, "requestId" | "invoiceId" | "amountNowAed">> {
  const country = countryOr(invoice.country);
  const currency = invoice.currency ?? "AED";
  const start = Date.parse(invoice.from);
  const end = Date.parse(invoice.to);
  const credited = creditedOf(invoice);
  const remaining = round2(invoice.totalAed - credited);
  const grossUp = (net: number) => round2(net * (1 + (invoice.brandFeeRate ?? 0)) * (1 + (invoice.vatRate ?? 0)));
  const firstDay = localDate(start, country);
  const lastDay = localDate(end - 1, country);
  const today = localDate(at.getTime(), country);
  // Only days that have fully passed, up to the end of the booking, and that the booking covers at least half of.
  const days: string[] = [];
  const cover = new Map<string, number>();
  for (let day = firstDay; day <= lastDay && day < today; day = addDays(day, 1)) {
    const open = dayStart(day, country);
    const share = (Math.min(end, open + DAY) - Math.max(start, open)) / DAY;
    if (share < 0.5) continue;
    days.push(day);
    cover.set(day, share);
  }
  const plays = invoice.submissionId && days.length ? await playsByDay(invoice.submissionId, country, start, Math.min(end, at.getTime())) : new Map<string, Map<string, number>>();

  const screens: ScreenCheck[] = invoice.lines.map((line) => {
    const printed = line.format === "printed";
    const paused = invoice.paused?.[line.screenId];
    const pausedOn = paused ? localDate(Date.parse(paused.at), country) : null;
    const base = { screenId: line.screenId, screenName: line.screenName, screenNameAr: line.screenNameAr ?? null, printed, pausedOn };
    if (printed) {
      return { ...base, daysChecked: 0, daysPlayed: 0, plays: 0, usualPlays: null, darkDays: [], shortDays: [], suggestedAed: 0, note: "A printed billboard has no player, so check its install photo instead." };
    }
    const judged = days.filter((day) => !pausedOn || day < pausedOn);
    const perDay = plays.get(line.screenId) ?? new Map<string, number>();
    // Plays scaled to a whole day, so a booking that starts at noon isn't judged short on its first day.
    const fullDay = (day: string) => (perDay.get(day) ?? 0) / (cover.get(day) ?? 1);
    const counts = judged.map((day) => perDay.get(day) ?? 0);
    const played = judged.filter((day) => (perDay.get(day) ?? 0) > 0).map(fullDay);
    const usual = played.length >= MIN_DAYS_FOR_USUAL ? median(played) : null;
    const darkDays = judged.filter((day) => (perDay.get(day) ?? 0) === 0);
    const shortDays = usual === null ? [] : judged.filter((day) => (perDay.get(day) ?? 0) > 0 && fullDay(day) < usual * SHORT_SHARE);
    const dayNet = (line.amountAed - (line.printAed ?? 0)) / Math.max(1, line.days);
    const net = Math.min(line.amountAed - (line.printAed ?? 0), dayNet * (darkDays.length + shortDays.length * 0.5));
    const total = counts.reduce((sum, count) => sum + count, 0);
    const note = !judged.length
      ? (pausedOn && pausedOn <= firstDay ? "Paused before it started." : "No whole day has passed yet.")
      : !darkDays.length && !shortDays.length
        ? `Played on every day checked${usual === null ? "" : `, about ${Math.round(usual)} ${Math.round(usual) === 1 ? "play" : "plays"} a day`}.`
        : [
          darkDays.length ? `${darkDays.length} ${darkDays.length === 1 ? "day" : "days"} with no plays` : "",
          shortDays.length ? `${shortDays.length} ${shortDays.length === 1 ? "day" : "days"} under half its usual ${Math.round(usual!)} plays` : "",
        ].filter(Boolean).join(", ") + ".";
    return { ...base, daysChecked: judged.length, daysPlayed: played.length, plays: total, usualPlays: usual === null ? null : Math.round(usual), darkDays, shortDays, suggestedAed: grossUp(net), note };
  });

  const suggested = round2(Math.min(Math.max(0, remaining), screens.reduce((sum, row) => sum + row.suggestedAed, 0)));
  const dark = screens.reduce((sum, row) => sum + row.darkDays.length, 0);
  const short = screens.reduce((sum, row) => sum + row.shortDays.length, 0);
  const checked = screens.reduce((sum, row) => sum + row.daysChecked, 0);
  const summary = !checked
    ? "No whole day of this ad has passed yet, so there are no play records to judge."
    : !dark && !short
      ? checked === 1
        ? "The play records show the ad played on the 1 screen day checked."
        : `The play records show the ad played on every screen on all ${checked} screen days checked.`
      : `The play records show ${dark} screen ${dark === 1 ? "day" : "days"} with no plays and ${short} short ${short === 1 ? "day" : "days"}, out of ${checked} checked.`;
  return {
    currency, checkedAt: at.toISOString(), checkedThrough: days.at(-1) ?? null,
    totalAed: invoice.totalAed, creditedAed: round2(credited), remainingAed: remaining, suggestedAed: suggested, summary, screens,
  };
}

/** The ORKIVA team: what the play records say about a refund request. */
export async function refundCheck(session: SessionClaims, requestId: string): Promise<RefundCheck> {
  if (spaceOf(session) !== "team") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team checks refunds against play records");
  const request = await recordStore().get<RefundRequest>("refund_request", clean(requestId, 40));
  if (!request) throw new GovernanceError(404, "REFUND_NOT_FOUND", "That refund request was not found");
  const invoice = await recordStore().get<Invoice>("invoice", request.data.invoiceId);
  if (!invoice) throw new GovernanceError(404, "INVOICE_NOT_FOUND", "The bill for this request was not found");
  return { requestId: request.id, invoiceId: invoice.id, amountNowAed: request.status === "open" ? refundAmountNow(request, invoice.data) : null, ...(await checkInvoicePlays(invoice.data)) };
}
