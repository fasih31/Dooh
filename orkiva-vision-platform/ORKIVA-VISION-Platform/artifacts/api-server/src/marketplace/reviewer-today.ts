import type { SessionClaims } from "../auth/session";
import { governanceStore } from "../governance/store";
import { canSeeAllScreens, GovernanceError, permitStatus, renewalWaiting } from "../governance/service";
import { canReview, isRegulatorSession, regulatorDisabled, ROLE_DISABLED_MESSAGE } from "./approval-authority";
import { reviewCountriesFor, regulatorCountries } from "./regulators";
import { recordStore } from "./records";
import { countryOr } from "./countries";
import { healthReasons } from "./insights";
import { isPrinted, type Listing } from "./commerce";
import type { Submission } from "./submissions";

const DAY_MS = 86_400_000;

/**
 * The reviewer's "Today" at the top of Live view: four counts, read only.
 *
 *   adsWaiting            ads waiting for a decision in the countries this reviewer decides
 *   permitsWaiting        screen permits (new or renewals) waiting for a check there
 *   screensWithAlerts     screens the reviewer watches that need a look or a fix (as Screen health counts them)
 *   playsWithoutApproval  plays on those screens in the last 24 hours that had no valid approval
 *
 * A government office counts only its own countries, and only those where the government reviews:
 * a country on ORKIVA Verification has no government queue, so it is named in orkivaCountries instead.
 * Nothing here names a screen, an ad or a place; the tiles link to the pages that do.
 */
export async function reviewerToday(session: SessionClaims, now = new Date()) {
  if (!(await canReview(session))) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the reviewer sees this summary");
  const regulator = isRegulatorSession(session);
  // Every country of this office is on ORKIVA Verification: the office has nothing to review (as the server says everywhere).
  if (regulator && (await regulatorDisabled(session))) throw new GovernanceError(403, "ROLE_DISABLED", ROLE_DISABLED_MESSAGE);
  const decides = new Set(await reviewCountriesFor(session));
  const office = regulator ? await regulatorCountries(session.organizationId) : [];
  const store = governanceStore();
  const since = new Date(now.getTime() - DAY_MS).toISOString();
  const [screens, approvals, totals, lastDay, waiting, listings] = await Promise.all([
    store.listScreens(),
    store.listApprovals(),
    store.playTotals({ from: new Date(now.getTime() - 7 * DAY_MS).toISOString() }),
    store.playTotals({ from: since }),
    recordStore().list<Submission>("submission", { statuses: ["waiting"], limit: "all" }),
    recordStore().list<Listing>("listing", { limit: "all" }),
  ]);
  // The screens this reviewer watches: a government office its own countries' screens, ORKIVA every screen.
  const watched = canSeeAllScreens(session) ? screens : screens.filter((screen) => office.includes(screen.country));
  const watchedIds = new Set(watched.map((screen) => screen.id));
  const printed = new Set(listings.filter((row) => isPrinted(row.data.details)).map((row) => row.id));
  return {
    countries: [...decides],
    orkivaCountries: office.filter((code) => !decides.has(code)),
    adsWaiting: waiting.filter((row) => decides.has(countryOr(row.data.country))).length,
    permitsWaiting: screens.filter((screen) => decides.has(screen.country) && (permitStatus(screen, now) === "unchecked" || renewalWaiting(screen, now))).length,
    screensWithAlerts: watched.filter((screen) => healthReasons(screen, approvals, totals, now, printed.has(screen.id)).some((reason) => reason.level !== "info")).length,
    playsWithoutApproval: lastDay
      .filter((total) => total.outcome === "violation" && watchedIds.has(total.screenId))
      .reduce((sum, total) => sum + total.plays, 0),
    since,
  };
}
