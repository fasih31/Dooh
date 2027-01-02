import { mediaView, screenMediaMap } from "./screen-media";
import { sampleOwners } from "./sample-screens";
import { createHash, randomBytes } from "node:crypto";
import { adChanges, type AdSnapshot, type FixOf } from "./what-changed";
import { requireCompanyCheck } from "./company-checks";
import { suspendedOrganizations } from "../auth/organizations";
import type { SessionClaims } from "../auth/session";
import { aiConfigured, guardFor } from "../ai/gateway";
import { guardContextOf, guardInput } from "../ai/guard";
import { aiBudgetLeft } from "../ai/budget";
import { runContentCheck } from "../ai/content-check";
import { shownSummary, verdictFor, type ContentFinding } from "../ai/content-rules";
import type { AiTrace } from "../ai/types";
import { governanceStore, type ScreenRecord } from "../governance/store";
import { clean, GovernanceError, issueApproval, logAction, ONLINE_WINDOW_MS, permitCover, permitStatus, pullApproval, refuseAdFileSize, refusePastPermit, uploadCreative } from "../governance/service";
import { canonicalJson, sha256Hex, validDailyHours, type DailyHours } from "../governance/token";
import { readLiveLine, readMoment, refuseMomentWithoutData, type LiveLine, type MomentRule } from "../governance/moments";
import { notifyAdWaiting, notifyCancelled, notifyDecision, notifyReviewExpired } from "./notify";
import { recordStore, type StoredRecord, withLock } from "./records";
import { canConfirmFinancial, spaceOf } from "./spaces";
import { loadCounts, reachFor } from "./audience";
import { PLACES, countryOr, currencyOf, utcOffsetMinutesOf, type Country } from "./countries";
import { countrySettings } from "./country-registry";
import { recordRegulator, reviewCountriesFor } from "./regulators";
import { approvalMode, canReview, isRegulatorSession } from "./approval-authority";
import { cancelInstalls, createInstalls } from "./installs";
import { createLinks, readLandingUrl, type ShortLink } from "./links";
import { checkAd, bytesOfDataUrl, mediaFacts, refuseBanned, refuseFileProblems, slotSecondsOf, targetOf, type AdCheckFinding, type MediaFacts } from "./brand-safety";
import { arabicOf, matchesPlace } from "./place-names";
import { applyWaivers, closeSignoff, enteredReview, fireDecision, ownerWaivers, setBookingSignoff, signoffForBrand, signoffForTeam, startSignoff, willWaitForSignoff, type Signoff } from "./workflows";
import { adsBookedOn, audienceView, bookingStart, cancelBooking, confirmBooking, detailsOf, holdBooking, placeFor, priceOf, quoteBooking, readSeenPrice, refuseHigherPrice, refuseTooLate, releaseBooking, voidInvoice, type Booking, type Listing, type Quote } from "./commerce";

/**
 * A brand sends an ad to the regulator in one step. ORKIVA checks it against
 * the content rules (and with the model when it can), and the regulator then
 * approves it in one click, which issues the signed approval screens obey.
 */

export type Submission = {
  title: string;
  creativeId: string;
  mime: string;
  sha256: string;
  screens: string[];
  validFrom: string;
  validTo: string;
  dailyHours?: DailyHours;
  campaignId?: string;
  copy: string;
  /** When the ad should play: only at a moment, paused at one, or more often at one. Approved with the ad. */
  moment?: MomentRule;
  /** Short text drawn over the ad with live values, approved with the ad. */
  liveLine?: LiveLine;
  /** Country of the screens; its regulator decides. Older ads are in the UAE. */
  country?: Country;
  check: {
    verdict: "clear" | "needs_changes" | "likely_refused"; summary: string; findings: ContentFinding[]; imageText: string | null; ai: AiTrace;
    /** How the ad fits each screen (shape, length, words) and the file's own size. */
    fit?: AdCheckFinding[];
    media?: MediaFacts | null;
  };
  submittedBy: { id: string; name: string; organization: string };
  /** The booking holding these screens, and the invoice once approved. */
  bookingId?: string;
  invoiceId?: string;
  price?: { subtotalAed: number; serviceFeeAed?: number; vatAed: number; totalAed: number; days: number; currency?: string; vatRate?: number };
  /** reviewer "orkiva": decided by ORKIVA Verification while government review was switched off. */
  decision?: { by: string; name: string; at: string; note: string; tid?: string; reviewer?: "orkiva" };
  /**
   * Who ended the ad and when. expired: nobody reviewed it in time, so the held screens were released.
   * unpaid: its last day passed with the bill not paid. Ads cancelled before 2027 have no "who".
   */
  cancelled?: { by: string; name: string; at: string; expired?: boolean; who?: "brand" | "team" | "reviewer" | "system"; unpaid?: boolean };
  /** The reviewer took the approved ad off the screens: when, why, and what happened to its bill. */
  pulled?: {
    at: string; name: string; reason: string; reviewer?: "orkiva";
    bill: "none" | "cancelled" | "refund_requested" | "nothing_left" | "payment_pending";
    refundRequestId?: string;
  };
  /** The brand's website: each screen gets its own short link and QR code to it. Approved with the ad. */
  landingUrl?: string;
  /** Digital screens draw the screen's QR code in a corner of the ad. */
  qrOnScreen?: boolean;
  links?: Array<{ screenId: string; code: string }>;
  /** The same ad resized for screens of another shape. The reviewer approves every version. */
  versions?: AdVersion[];
  /** "Book again": the earlier ad this one repeats, with the same file and words on new dates. */
  repeatOf?: { id: string; title: string };
  /** A refused ad sent again: the refusal note and what changed, for the reviewer. */
  fixOf?: FixOf;
  /** On a refused ad: the ad that was sent again to fix it. */
  fixedBy?: { id: string; title: string; at: string };
  /**
   * "Ask for changes": the reviewer's request while the booking and its dates stay held. Cleared when
   * the brand sends the changed ad back; every request is kept in changeRounds for the record.
   */
  changesAsked?: { by: string; name: string; at: string; note: string; reviewer?: "orkiva" };
  changeRounds?: Array<{ by: string; name: string; at: string; note: string; sentAt?: string; reviewer?: "orkiva" }>;
  /** The brand's own sign-off, and the ORKIVA team's check, before the regulator sees the ad. See workflows.ts. */
  signoff?: Signoff;
  /** Screens whose owner's own rules were lifted by the owner's workflow for a trusted brand. Never kids protections. */
  ownerWaivers?: Array<{ screenId: string; ownerOrganizationId: string; workflowId: string }>;
  /** When the ad went to the regulator; later than createdAt when it waited for a sign-off. */
  reviewFrom?: string;
  /** Each digital screen's slot length in seconds when the ad was booked. The approval carries it so the screen stops the ad on time. */
  slotSeconds?: Record<string, number>;
  /** The ad permit's number, when the brand gave one (health, finance, property, promotions and charity ads usually need one). */
  adPermit?: string;
  /** The ages the AI plan was made for, when the brand booked from a plan. The reviewer sees when it is under 18. */
  targetAge?: TargetAge;
};

export type TargetAge = { min: number | null; max: number | null };

export type AdVersion = { creativeId: string; sha256: string; mime: string; width: number; height: number; screens: string[]; fit: "fill" | "crop" };

/** "signoff": waiting for the brand's own sign-off or the ORKIVA team's check; the regulator and owners don't see it yet. */
/** "changes": the reviewer asked for changes; the screens stay held while the brand edits the ad and sends it back. */
export type SubmissionStatus = "signoff" | "waiting" | "changes" | "approved" | "refused" | "cancelled";

/** How many times a reviewer may ask for changes on one ad before it must be approved or refused. */
export const MAX_CHANGE_ROUNDS = 3;

const MAX_DAYS = 366;

/** The ad permit number as a brand typed it. Empty: none given. */
function readAdPermit(value: unknown): string | undefined {
  const number = clean(value, 60).replace(/\s+/g, " ").trim();
  if (!number) return undefined;
  if (number.length < 3 || !/^[\p{L}\p{N}][\p{L}\p{N} ./_#()-]*$/u.test(number)) throw new GovernanceError(422, "AD_PERMIT_INVALID", "Write the ad permit's number as it is on the permit, with letters and digits");
  return number;
}

function readTargetAge(value: unknown): TargetAge | undefined {
  if (!value || typeof value !== "object") return undefined;
  const age = (n: unknown) => (Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 120 ? (n as number) : null);
  const { min, max } = value as Record<string, unknown>;
  const target = { min: age(min), max: age(max) };
  return target.min === null && target.max === null ? undefined : target;
}
/** Planned for anyone under 18, in part or in whole. */
export const aimedAtMinors = (age: TargetAge | undefined): boolean => Boolean(age && ((age.min !== null && age.min < 18) || (age.max !== null && age.max < 18)));

/**
 * Screens a brand may pick: listed by their owner, open for bookings, with a valid permit.
 * With a search, only screens whose name, area or venue matches it, in English or Arabic.
 */
export async function bookableScreens(query?: unknown) {
  const now = new Date();
  const listings = new Map((await recordStore().list<Listing>("listing", { statuses: ["active"], limit: "all" })).map((row) => [row.id, row.data]));
  const counts = await loadCounts(now);
  const media = await screenMediaMap();
  const screens = await governanceStore().listScreens();
  const samples = await sampleOwners(screens);
  const suspended = await suspendedOrganizations();
  const taken = await adsBookedOn(screens.map((screen) => screen.id), now, new Date(now.getTime() + 86_400_000));
  const rows = await Promise.all(screens
    // A country switched off (Admin settings, Countries) takes no new bookings, so its screens aren't offered.
    .filter((screen) => permitStatus(screen, now) === "valid" && !suspended.has(screen.ownerOrganizationId) && listings.has(screen.id) && !listings.get(screen.id)!.paused && matchesPlace(query, screen)
      && countrySettings(countryOr(listings.get(screen.id)!.country ?? screen.country))?.status !== "off")
    .map(async (screen) => {
      const listing = listings.get(screen.id)!;
      const reach = await reachFor(screen, listing.audience, detailsOf(listing).openHours, now, counts);
      return { id: screen.id, name: screen.name, area: screen.area, venue: screen.venue, ...arabicOf(screen), owner: screen.ownerOrganizationName, sample: samples.has(screen.ownerOrganizationId), dailyAed: listing.dailyAed, slots: listing.slots,
        // As on the map: slots free over the next day, where it stands (near its area's centre when it isn't pinned), and whether its player is on.
        freeSlots: Math.max(0, listing.slots - (taken.get(screen.id) ?? 0)), place: placeFor(screen, listing),
        online: Boolean(screen.lastSeenAt && now.getTime() - Date.parse(screen.lastSeenAt) < ONLINE_WINDOW_MS),
        latitude: listing.latitude, longitude: listing.longitude, country: countryOr(listing.country), currency: currencyOf(listing.country), details: detailsOf(listing), ...audienceView(reach, listing), ...mediaView(media.get(screen.id)) };
    }));
  return rows
    .sort((a, b) => a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
}

export async function submitAd(session: SessionClaims, input: Record<string, unknown>, extra: Pick<Submission, "repeatOf"> = {}): Promise<StoredRecord<Submission>> {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only brands and agencies send ads for approval");
  await requireCompanyCheck(session, "brand");
  const store = governanceStore();
  const screens = Array.isArray(input.screens) ? [...new Set(input.screens.map((id) => clean(id, 20)).filter(Boolean))] : [];
  if (!screens.length || screens.length > 500) throw new GovernanceError(422, "SCREENS_REQUIRED", "Pick at least one screen, and at most 500");
  const now = new Date();
  const booked: ScreenRecord[] = [];
  const registered = await store.getScreens(screens);
  for (const id of screens) {
    const screen = registered.get(id);
    if (!screen) throw new GovernanceError(422, "SCREEN_NOT_FOUND", "That screen is not registered");
    if (permitStatus(screen, now) !== "valid") throw new GovernanceError(422, "SCREEN_PERMIT", `${screen.name} has no valid permit, so ads can't be approved for it`);
    booked.push(screen);
  }
  const wantedFrom = new Date(clean(input.validFrom, 40) || now.toISOString());
  const validTo = new Date(clean(input.validTo, 40));
  if (Number.isNaN(wantedFrom.getTime()) || Number.isNaN(validTo.getTime())) throw new GovernanceError(422, "WINDOW_INVALID", "Give the start and end dates");
  // Never in the past: a start from earlier today becomes now, and is priced from now.
  const validFrom = await bookingStart(screens, wantedFrom, now);
  if (validTo <= validFrom || validTo <= now) throw new GovernanceError(422, "WINDOW_INVALID", "The end must be after the start and in the future");
  if (validTo.getTime() - validFrom.getTime() > MAX_DAYS * 86_400_000) throw new GovernanceError(422, "WINDOW_TOO_LONG", "An ad can run for at most one year per approval");
  // No day past the end of a screen's permit. quoteBooking checks it again under the lock.
  for (const screen of booked) refusePastPermit(screen, validTo, now);
  const rawHours = input.dailyHours as Partial<DailyHours> | undefined;
  const dailyHours = rawHours?.start && rawHours.end ? { start: clean(rawHours.start, 5), end: clean(rawHours.end, 5) } : undefined;
  if (!validDailyHours(dailyHours)) throw new GovernanceError(422, "HOURS_INVALID", "Hours must look like 07:00 and 23:00, and differ");
  const copy = clean(input.copy, 600);
  const title = clean(input.title, 120);
  const moment = readMoment(input.moment);
  const liveLine = readLiveLine(input.liveLine);
  const landingUrl = readLandingUrl(input.landingUrl);
  // A refused ad sent again with changes: the reviewer sees what changed. With no new file, the old one is kept.
  const fixing = await refusedAdToFix(session, input.fixes);
  let dataUrl: unknown = input.dataUrl;
  if (fixing && typeof dataUrl !== "string") {
    const old = await store.getCreative(fixing.data.creativeId);
    if (!old || old.organizationId !== session.organizationId) throw new GovernanceError(410, "FIX_FILE_GONE", "The refused ad's file is no longer stored. Add the file again.");
    dataUrl = `data:${old.mime};base64,${old.bytes.toString("base64")}`;
  }
  const adPermit = input.adPermit === undefined && fixing ? fixing.data.adPermit : readAdPermit(input.adPermit);
  const targetAge = input.targetAge === undefined && fixing ? fixing.data.targetAge : readTargetAge(input.targetAge);
  // A fixed ad that keeps its moment keeps its words too, so the reviewer isn't told it changed.
  const oldMoment = fixing?.data.moment;
  if (moment && oldMoment && moment.action === oldMoment.action && JSON.stringify(moment.conditions) === JSON.stringify(oldMoment.conditions)) moment.description = oldMoment.description;
  // Price it and check every screen has room before anything is uploaded.
  const seen = readSeenPrice(input);
  const quote: Quote = await quoteBooking(screens, validFrom, validTo, dailyHours, session.organizationId);
  refuseHigherPrice(quote, seen);
  const printed = quote.lines.filter((line) => line.format === "printed");
  if (printed.length) {
    const names = printed.map((line) => line.screenName).join(", ");
    if (typeof dataUrl === "string" && /^data:video\//.test(dataUrl)) throw new GovernanceError(422, "PRINTED_NEEDS_PICTURE", `${names} ${printed.length === 1 ? "is a printed billboard" : "are printed billboards"}, so send a picture, not a video`);
    if (moment || liveLine) throw new GovernanceError(422, "PRINTED_NO_MOMENTS", `${names} ${printed.length === 1 ? "is a printed billboard" : "are printed billboards"}, so moments and live text can't be used. Book printed boards in a separate ad.`);
  }

  // A moment with nothing to read it from would be paid for and never play.
  const timeZone = PLACES[countryOr(quote.country)]?.timeZone ?? "Asia/Dubai";
  const localDay = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  refuseMomentWithoutData(moment, liveLine, localDay(validFrom), localDay(validTo));

  const versions = await readAdVersions(session, input.versions, screens, quote);
  // The screen owners' own rules, checked before anything is uploaded.
  const file = bytesOfDataUrl(dataUrl);
  // A file over the limit is refused first, with how to make it smaller.
  if (file) refuseAdFileSize(file.bytes.length, file.mime);
  const media = file ? mediaFacts(file.bytes, file.mime) : null;
  const screenMedia = new Map<string, MediaFacts>();
  for (const version of versions) for (const id of version.screens) screenMedia.set(id, { kind: "image", width: version.width, height: version.height, seconds: null, bytes: 0 });
  const adWords = [title, copy, liveLine?.template ?? ""].filter(Boolean).join(" \n ");
  const ownerCheckRaw = await checkAd({ screens, text: adWords, media, screenMedia });
  // Alcohol, tobacco, gambling and the like can't run on any public screen here, whatever an owner accepts.
  refuseBanned(ownerCheckRaw);
  // An owner's own workflow may accept a trusted brand past the owner's own rules, but only once the ad check is clear.
  const adFacts = { title, copy, validFrom: validFrom.toISOString(), validTo: validTo.toISOString(), country: quote.country, moment: moment ?? undefined, liveLine: liveLine ?? undefined };
  // A file the screens can't play (too long for the slot, an unplayable encoding, unreadable, too small) is refused
  // before anything else, whatever the owners' workflows say: no waiver makes a screen play it.
  refuseFileProblems(ownerCheckRaw);
  const ownerCheck = applyWaivers(ownerCheckRaw, await ownerWaivers(session.organizationId, { ...adFacts, check: { verdict: "clear", imageText: null } }, quote.lines, quote.currency, ownerCheckRaw));
  refuseBlocked(ownerCheck.blockedScreens);
  const fixOf = fixing ? await fixDetails(fixing, {
    title, copy, sha256: file ? createHash("sha256").update(file.bytes).digest("hex") : "", creativeId: "", mime: file?.mime ?? "",
    screens: await screenNames(screens), validFrom: validFrom.toISOString(), validTo: validTo.toISOString(), dailyHours,
    landingUrl: landingUrl ?? undefined, moment: moment?.description, liveLine: liveLine?.template, adPermit,
  }, clean(input.fixNote, 300)) : undefined;

  const creative = await uploadCreative(session, { title, dataUrl });
  const photo = /^image\/(png|jpeg|webp)$/.test(creative.mime) && typeof dataUrl === "string"
    ? [{ mediaType: creative.mime as "image/png" | "image/jpeg" | "image/webp", data: dataUrl.replace(/^data:[^,]+,/, "") }]
    : [];
  const contentInput = { headline: copy || title, body: [copy && copy !== title ? title : "", liveLine?.template ?? ""].filter(Boolean).join(" ") || undefined, flightStart: validFrom.toISOString().slice(0, 10), flightEnd: validTo.toISOString().slice(0, 10), country: quote.country, forMinors: aimedAtMinors(targetAge) };
  // The ORKIVA guardrails decide whether the ad's words may go to a model at all. A block
  // doesn't stop the submission: the rule pack and the regulator still check the ad.
  const guarded = await guardInput(guardContextOf(session), "content_check", { headline: contentInput.headline, body: contentInput.body ?? "" });
  const useModel = guarded.ok && aiConfigured() && aiBudgetLeft(session) && (photo.length === 0 || photo[0]!.data.length < 5 * 1024 * 1024 * 1.37);
  const checked = await runContentCheck(
    contentInput,
    {
      photo: useModel ? photo : [],
      useModel,
      skipReason: !guarded.ok ? "The safety check kept this ad's words away from the model; rule pack only." : aiConfigured() ? "AI budget for this period is used up; rule pack only." : "ORKIVA's built-in checks, run on the platform.",
      guard: guardFor(session, [contentInput.headline, contentInput.body ?? ""], { inputChecked: true }),
    },
  );
  const verdict = verdictFor(checked.findings);
  // Words read from the picture itself count too.
  const fitRaw = checked.imageText ? await checkAd({ screens, text: `${adWords} \n ${checked.imageText}`, media, screenMedia }) : ownerCheckRaw;
  refuseBanned(fitRaw);
  const checkedFacts = { ...adFacts, check: { verdict: verdict.verdict, imageText: checked.imageText } };
  const waivers = await ownerWaivers(session.organizationId, checkedFacts, quote.lines, quote.currency, fitRaw);
  const fitCheck = applyWaivers(fitRaw, waivers);
  refuseBlocked(fitCheck.blockedScreens);
  // Will the brand's or the ORKIVA team's workflows hold it for a sign-off? If so, owners don't see the booking yet.
  const waits = await willWaitForSignoff(session.organizationId, checkedFacts, quote.lines, quote.currency, quote.totalAed);
  const slotSeconds = await slotSecondsOf(screens);
  const at = now.toISOString();
  const record: StoredRecord<Submission> = {
    kind: "submission",
    id: `sub-${randomBytes(6).toString("hex")}`,
    organizationId: session.organizationId,
    status: "waiting",
    createdAt: at,
    updatedAt: at,
    data: {
      title: creative.title, creativeId: creative.id, mime: creative.mime, sha256: creative.sha256, screens,
      validFrom: validFrom.toISOString(), validTo: validTo.toISOString(), dailyHours,
      campaignId: clean(input.campaignId, 80) || undefined, copy,
      ...(moment ? { moment } : {}),
      ...(liveLine ? { liveLine } : {}),
      ...(landingUrl ? { landingUrl, qrOnScreen: input.qrOnScreen !== false && printed.length < quote.lines.length } : {}),
      country: quote.country,
      check: { ...verdict, findings: checked.findings, imageText: checked.imageText, ai: checked.trace, fit: fitCheck.findings, media },
      ...(versions.length ? { versions } : {}),
      ...(extra.repeatOf ? { repeatOf: extra.repeatOf } : {}),
      ...(fixOf ? { fixOf } : {}),
      ...(waivers.length ? { ownerWaivers: waivers } : {}),
      ...(Object.keys(slotSeconds).length ? { slotSeconds } : {}),
      ...(adPermit ? { adPermit } : {}),
      ...(targetAge ? { targetAge } : {}),
      submittedBy: { id: session.sub, name: session.name, organization: session.organizationName },
    },
  };
  // The early quote fails fast before the upload; the hold checks again under a lock.
  const { booking, quote: held } = await holdBooking(session, record.id, creative.title, { screens, from: validFrom, to: validTo, dailyHours }, { inSignoff: waits, seen });
  record.data.bookingId = booking.id;
  record.data.price = { subtotalAed: held.subtotalAed, serviceFeeAed: held.serviceFeeAed, vatAed: held.vatAed, totalAed: held.totalAed, days: held.days, currency: held.currency, vatRate: held.vatRate };
  if (landingUrl) record.data.links = await createLinks(record.id, session.organizationId, screens, landingUrl);
  // The brand's sign-off and the ORKIVA team's check come before the regulator. With none, the ad goes straight to review.
  try {
    await startSignoff(session, record, held.lines);
  } catch (error) {
    await releaseBooking(booking.id);
    throw error;
  }
  if ((record.status === "signoff") !== waits) await setBookingSignoff(booking.id, record.status === "signoff");
  await recordStore().put(record);
  if (fixing) await recordStore().put({ ...fixing, updatedAt: at, data: { ...fixing.data, fixedBy: { id: record.id, title: record.data.title, at } } });
  await logAction(session, "submission.sent", record.id, { screens: screens.length, verdict: verdict.verdict, fixes: fixing?.id ?? null, signoff: record.status === "signoff" });
  if (record.status === "waiting") await enteredReview(record);
  return record;
}

/** The refused ad a brand is fixing: its own, and refused. */
async function refusedAdToFix(session: SessionClaims, raw: unknown): Promise<StoredRecord<Submission> | null> {
  const id = clean(raw, 40);
  if (!id) return null;
  const found = await recordStore().get<Submission>("submission", id);
  if (!found || found.organizationId !== session.organizationId) throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "The refused ad was not found");
  if (found.status !== "refused") throw new GovernanceError(409, "FIX_NOT_REFUSED", "Only a refused ad can be fixed and sent again");
  return found;
}

async function screenNames(ids: string[]) {
  const screens = await governanceStore().getScreens(ids);
  return ids.map((id) => ({ id, name: screens.get(id)?.name ?? id }));
}

async function fixDetails(refused: StoredRecord<Submission>, after: AdSnapshot, brandNote: string): Promise<FixOf> {
  const old = refused.data;
  const before: AdSnapshot = {
    title: old.title, copy: old.copy, sha256: old.sha256, creativeId: old.creativeId, mime: old.mime, screens: await screenNames(old.screens),
    validFrom: old.validFrom, validTo: old.validTo, dailyHours: old.dailyHours, landingUrl: old.landingUrl, moment: old.moment?.description, liveLine: old.liveLine?.template, adPermit: old.adPermit,
  };
  const changes = adChanges(before, after, PLACES[countryOr(old.country)].timeZone);
  if (!changes.length) throw new GovernanceError(422, "FIX_NOTHING_CHANGED", "Nothing is different from the refused ad. Change what the regulator asked for, then send it.");
  return {
    id: refused.id, title: old.title, note: old.decision?.note ?? "", refusedBy: old.decision?.name ?? "", refusedAt: old.decision?.at ?? refused.updatedAt,
    before: { creativeId: old.creativeId, mime: old.mime }, changes, sameFile: before.sha256 === after.sha256, ...(brandNote ? { brandNote } : {}),
  };
}

/** A brand uploads a resized version of its ad before sending it. Pictures only. */
export async function uploadAdVersion(session: SessionClaims, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only brands and agencies upload ads");
  if (typeof input.dataUrl !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(input.dataUrl.slice(0, 40))) throw new GovernanceError(415, "VERSION_TYPE", "A resized version must be a PNG, JPEG or WebP picture");
  const creative = await uploadCreative(session, { title: clean(input.title, 120) || "Resized version", dataUrl: input.dataUrl });
  const stored = await governanceStore().getCreative(creative.id);
  const facts = stored ? mediaFacts(stored.bytes, stored.mime) : null;
  return { id: creative.id, sha256: creative.sha256, mime: creative.mime, width: facts?.width ?? null, height: facts?.height ?? null };
}

const sameShape = (a: { width: number; height: number }, b: { width: number; height: number }) => Math.abs(Math.log((a.width / a.height) / (b.width / b.height))) < 0.04;

/** Versions the brand made for some screens: its own pictures, shaped like each screen they're for, digital screens only, each screen once. */
async function readAdVersions(session: SessionClaims, input: unknown, screens: string[], quote: Quote): Promise<AdVersion[]> {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > 12) throw new GovernanceError(422, "VERSIONS_INVALID", "Send at most 12 resized versions");
  const store = governanceStore();
  const printed = new Set(quote.lines.filter((line) => line.format === "printed").map((line) => line.screenId));
  const taken = new Set<string>();
  const out: AdVersion[] = [];
  for (const raw of input as Array<Record<string, unknown>>) {
    const creative = await store.getCreative(clean(raw?.creativeId, 40));
    if (!creative || creative.organizationId !== session.organizationId || !creative.mime.startsWith("image/")) throw new GovernanceError(422, "VERSION_NOT_FOUND", "A resized version was not found. Upload it again.");
    const facts = mediaFacts(creative.bytes, creative.mime);
    if (!facts.width || !facts.height) throw new GovernanceError(422, "VERSION_UNREADABLE", "A resized version couldn't be read");
    const ids = Array.isArray(raw.screens) ? [...new Set(raw.screens.map((id) => clean(id, 20)).filter(Boolean))] : [];
    if (!ids.length) throw new GovernanceError(422, "VERSION_SCREENS", "Say which screens each version is for");
    for (const id of ids) {
      if (!screens.includes(id) || taken.has(id)) throw new GovernanceError(422, "VERSION_SCREENS", "Each version must be for screens you picked, each screen once");
      if (printed.has(id)) throw new GovernanceError(422, "VERSION_PRINTED", "Printed billboards use the full-size print file, not a resized version");
      const listing = await recordStore().get<Listing>("listing", id);
      const target = targetOf(detailsOf(listing?.data));
      if (target && !sameShape({ width: facts.width, height: facts.height }, target)) {
        const name = listing?.data.screenName ?? quote.lines.find((line) => line.screenId === id)?.screenName;
        throw new GovernanceError(422, "VERSION_SHAPE", name ? `A resized version doesn't match the shape of ${name}` : "A resized version doesn't match the shape of its screen");
      }
      taken.add(id);
    }
    out.push({ creativeId: creative.id, sha256: creative.sha256, mime: creative.mime, width: facts.width, height: facts.height, screens: ids, fit: raw.fit === "crop" ? "crop" : "fill" });
  }
  return out;
}

function refuseBlocked(blocked: Array<{ name: string; reasons: string[] }>) {
  if (!blocked.length) return;
  const lines = blocked.slice(0, 5).map((screen) => `${screen.name}: ${screen.reasons[0]}`).join("; ");
  const more = blocked.length > 5 ? ` and ${blocked.length - 5} more` : "";
  throw new GovernanceError(422, "OWNER_RULES", `${blocked.length === 1 ? "One screen doesn't" : `${blocked.length} screens don't`} accept this ad. ${lines}${more}. Remove ${blocked.length === 1 ? "it" : "them"} and send again.`);
}

/**
 * A short mark of exactly what the reviewer looks at: the files, the words, the website, the moment, the screens and
 * the dates. Two readings with the same mark show the same ad.
 */
export function versionOf(data: Submission): string {
  return sha256Hex(canonicalJson([data.sha256, data.title, data.copy, data.landingUrl ?? null, data.liveLine ?? null, data.moment ?? null, data.adPermit ?? null,
    (data.versions ?? []).map((version) => [version.sha256, version.screens]), data.screens, data.validFrom, data.validTo, data.dailyHours ?? null])).slice(0, 16);
}

/** The ad a reviewer decides on must be the one they were looking at. Sent as `version`, or as `seen: { sha256, updatedAt }`; neither means no check. */
function refuseOtherVersion(found: StoredRecord<Submission>, input: Record<string, unknown>) {
  const seen = (input.seen && typeof input.seen === "object" ? input.seen : {}) as Record<string, unknown>;
  const differs = (value: unknown, now: string) => typeof value === "string" && value !== "" && value !== now;
  if (differs(input.version, versionOf(found.data)) || differs(seen.sha256, found.data.sha256)
    || (typeof seen.updatedAt === "string" && seen.updatedAt && Date.parse(seen.updatedAt) !== Date.parse(found.updatedAt)))
    throw new GovernanceError(409, "VERSION_CHANGED", "This ad changed while you were looking at it. Check the new version, then decide.");
}

/** Newest first, each with its version mark (see versionOf). */
export async function listSubmissions(session: SessionClaims, statuses?: SubmissionStatus[]) {
  return (await submissionsFor(session, statuses)).map((row) => ({ ...row, version: versionOf(row.data as Submission) }));
}

async function submissionsFor(session: SessionClaims, statuses?: SubmissionStatus[]) {
  const space = spaceOf(session);
  if (space === "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Screen owners see approved ads on their screens, not the queue");
  const rows = await recordStore().list<Submission>("submission", {
    organizationId: space === "brands" ? session.organizationId : undefined,
    statuses,
    limit: 300,
  });
  if (space === "brands") return rows.map(({ data: { ownerWaivers: _waivers, ...data }, ...row }) => ({ ...row, data: { ...withShownSummary(data), signoff: signoffForBrand(data.signoff) } }));
  const placesFor = await reviewPlaces();
  if (space !== "government") return rows.map((row) => ({ ...row, data: { ...withShownSummary(row.data), signoff: signoffForTeam(row.data.signoff), places: placesFor(row.data.screens) } }));
  // Each government office sees the ads for the countries it reviews, once the brand's sign-off and the team's check are done.
  // While ORKIVA Verification reviews, a government office has no queue.
  if (!(await canReview(session))) throw new GovernanceError(403, "ROLE_DISABLED", "Government review is switched off. ORKIVA Verification reviews ads for now.");
  await recordRegulator(session.organizationId, session.organizationName, null, session.name);
  const countries = await reviewCountriesFor(session);
  return rows
    .filter((row) => row.status !== "signoff" && countries.includes(countryOr(row.data.country)))
    .map(({ data: { signoff: _signoff, ownerWaivers: _waivers, ...data }, ...row }) => ({ ...row, data: { ...withShownSummary(data), places: placesFor(data.screens) } }));
}

/** Where an ad would show, for the people who review it: the first screens by name, area and kind of place. */
const PLACES_SHOWN = 10;
async function reviewPlaces() {
  const screens = new Map((await governanceStore().listScreens()).map((screen) => [screen.id, screen]));
  return (ids: string[]) => ids.slice(0, PLACES_SHOWN).flatMap((id) => {
    const screen = screens.get(id);
    return screen ? [{ id, name: screen.name, area: screen.area, venue: screen.venue, ...arabicOf(screen) }] : [];
  });
}

/** The content check's summary in today's wording (older ads keep the old words on record). */
function withShownSummary<T extends { check?: { summary: string } }>(data: T): T {
  return data.check ? { ...data, check: { ...data.check, summary: shownSummary(data.check.summary) } } : data;
}

/**
 * "Book again": the same ad, on the same screens, on new dates. The file,
 * words, hours, moments, QR link and resized versions are reused, so nothing
 * is uploaded again. It is a new order: the content check runs again, the
 * regulator approves it again, and it is paid before it plays, like any ad.
 * Screens that can't be booked any more (no valid permit, unlisted, paused)
 * are left out and named.
 */
export async function repeatAd(session: SessionClaims, id: string, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only brands and agencies book ads");
  const found = await recordStore().get<Submission>("submission", clean(id, 40));
  if (!found || found.organizationId !== session.organizationId) throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "That ad was not found");
  if (found.data.pulled) throw new GovernanceError(409, "REPEAT_PULLED", "The reviewer took this ad off the screens. Change it and send it as a new ad.");
  if (found.status === "refused") throw new GovernanceError(409, "REPEAT_REFUSED", "This ad wasn't approved. Change it and send it as a new ad.");
  if (found.status === "waiting") throw new GovernanceError(409, "REPEAT_WAITING", "This ad is still waiting for review. Book it again once it's decided.");
  if (found.status === "changes") throw new GovernanceError(409, "REPEAT_CHANGES", "The reviewer asked for changes to this ad. Send the changes first.");
  if (found.status === "signoff") throw new GovernanceError(409, "REPEAT_SIGNOFF", "This ad is still waiting for your team's sign-off. Book it again once it's decided.");
  const creative = await governanceStore().getCreative(found.data.creativeId);
  if (!creative || creative.organizationId !== session.organizationId) throw new GovernanceError(410, "REPEAT_FILE_GONE", "The ad's file is no longer stored. Send it as a new ad.");
  const open = new Set((await bookableScreens()).map((screen) => screen.id));
  const kept = found.data.screens.filter((screenId) => open.has(screenId));
  const left = found.data.screens.filter((screenId) => !open.has(screenId));
  if (!kept.length) throw new GovernanceError(422, "REPEAT_NO_SCREENS", "None of this ad's screens can be booked right now. Pick new screens and send it as a new ad.");
  const versions = (found.data.versions ?? [])
    .map((version) => ({ creativeId: version.creativeId, fit: version.fit, screens: version.screens.filter((screenId) => kept.includes(screenId)) }))
    .filter((version) => version.screens.length > 0);
  const record = await submitAd(session, {
    title: found.data.title,
    copy: found.data.copy,
    dataUrl: `data:${creative.mime};base64,${creative.bytes.toString("base64")}`,
    screens: kept,
    validFrom: input.validFrom,
    validTo: input.validTo,
    dailyHours: found.data.dailyHours,
    campaignId: found.data.campaignId,
    moment: found.data.moment,
    liveLine: found.data.liveLine,
    landingUrl: found.data.landingUrl,
    qrOnScreen: found.data.qrOnScreen,
    adPermit: found.data.adPermit,
    targetAge: found.data.targetAge,
    seenTotalAed: input.seenTotalAed, seenCurrency: input.seenCurrency,
    ...(versions.length ? { versions } : {}),
  }, { repeatOf: { id: found.id, title: found.data.title } });
  const names = new Map((await governanceStore().listScreens()).map((screen) => [screen.id, screen]));
  await logAction(session, "submission.repeated", record.id, { from: found.id, screens: kept.length, leftOut: left.length });
  return { submission: record, leftOut: left.map((screenId) => ({ id: screenId, name: names.get(screenId)?.name ?? screenId, nameAr: names.get(screenId)?.nameAr ?? null })) };
}

/**
 * A brand cancels its own ad. While it waits for the regulator, the held slots
 * are released. Once approved, it can be cancelled on any date as long as the
 * bill isn't paid, since an unpaid ad never plays: the approval is pulled, the
 * slots are released and the bill is cancelled. The ORKIVA team's finance and
 * administrators can do the same for an approved, unpaid ad. A paid ad is
 * cancelled and refunded from Bills.
 */
export async function cancelSubmission(session: SessionClaims, id: string) {
  return withLock(`submission:${clean(id, 40)}`, () => cancelSubmissionNow(session, id));
}

async function cancelSubmissionNow(session: SessionClaims, id: string) {
  const team = canConfirmFinancial(session);
  if (!team && spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the brand that sent an ad can cancel it");
  const records = recordStore();
  const found = await records.get<Submission>("submission", clean(id, 40));
  if (!found || (!team && found.organizationId !== session.organizationId)) throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "That ad was not found");
  if (found.status === "cancelled") throw new GovernanceError(409, "ALREADY_CANCELLED", "This ad is already cancelled");
  if (found.status === "refused") throw new GovernanceError(409, "ALREADY_REFUSED", "This ad was refused, so nothing is booked or charged");
  const wasApproved = found.status === "approved";
  if (team && !wasApproved) throw new GovernanceError(409, "STILL_IN_REVIEW", "This ad is still waiting for its decision, so the brand can cancel it");
  // Refused when it was paid, whatever the date.
  await voidInvoice(session, wasApproved ? found.data.invoiceId : undefined);
  const voided = wasApproved && Boolean(found.data.invoiceId);
  // Free of charge and with no bill, an ad that has started may be on screen: only unpaid bills can be dropped at any time.
  if (wasApproved && !voided && Date.parse(found.data.validFrom) <= Date.now())
    throw new GovernanceError(409, "ALREADY_STARTED", "This ad has already started. Ask the ORKIVA team from Help to stop it.");
  if (wasApproved && found.data.decision?.tid) {
    try { await pullApproval(session, found.data.decision.tid, team ? "Cancelled by the ORKIVA team because it wasn't paid" : "Cancelled by the brand before it was paid"); }
    catch (error) { if ((error as { code?: string }).code !== "APPROVAL_NOT_ACTIVE") throw error; }
  }
  const lines = await cancelBooking(found.data.bookingId);
  if (wasApproved) await cancelInstalls(session, found.id);
  const at = new Date().toISOString();
  const updated: StoredRecord<Submission> = { ...found, status: "cancelled", updatedAt: at, data: { ...found.data, cancelled: { by: session.sub, name: session.name, at, who: team ? "team" : "brand" } } };
  if (found.status === "signoff" && updated.data.signoff) {
    // Its sign-off steps close too, so nobody is asked to sign a cancelled ad.
    updated.data.signoff = { ...updated.data.signoff, state: "cancelled", endedAt: at };
    await closeSignoff(updated);
  }
  await records.put(updated);
  await logAction(session, "submission.cancelled", found.id, { wasApproved, invoiceVoided: voided });
  await notifyCancelled(updated, lines, wasApproved, voided);
  return updated;
}

/**
 * The ORKIVA team approved a refund on a paid ad that hasn't started: the
 * approval is pulled, the slots go back on sale and the ad is cancelled.
 */
export async function cancelPaidBeforeStart(session: SessionClaims, submissionId: string | null) {
  if (!submissionId) return;
  await withLock(`submission:${submissionId}`, async () => {
    const records = recordStore();
    const found = await records.get<Submission>("submission", submissionId);
    if (!found || found.status !== "approved") return;
    if (found.data.decision?.tid) {
      try { await pullApproval(session, found.data.decision.tid, "Cancelled with a refund before it started"); }
      catch (error) { if ((error as { code?: string }).code !== "APPROVAL_NOT_ACTIVE") throw error; }
    }
    const lines = await cancelBooking(found.data.bookingId);
    await cancelInstalls(session, found.id);
    const at = new Date().toISOString();
    const updated: StoredRecord<Submission> = { ...found, status: "cancelled", updatedAt: at, data: { ...found.data, cancelled: { by: session.sub, name: session.name, at, who: "team" } } };
    await records.put(updated);
    await logAction(session, "submission.cancelled", found.id, { wasApproved: true, refunded: true });
    await notifyCancelled(updated, lines, true, false);
  });
}

export async function decideSubmission(session: SessionClaims, id: string, input: Record<string, unknown>) {
  // One decision at a time per ad, so two regulators can't both approve it,
  // or approve and refuse it, at the same moment.
  return withLock(`submission:${clean(id, 40)}`, () => decideSubmissionNow(session, id, input));
}

async function decideSubmissionNow(session: SessionClaims, id: string, input: Record<string, unknown>) {
  // The government reviewer, or the ORKIVA team while ORKIVA Verification is switched on.
  if (!(await canReview(session))) throw new GovernanceError(403, isRegulatorSession(session) ? "ROLE_DISABLED" : "ROLE_FORBIDDEN", isRegulatorSession(session)
    ? "Government review is switched off. ORKIVA Verification reviews ads for now."
    : (await approvalMode()) === "government" ? "The government reviewer approves or refuses ads" : "Only the reviewer approves or refuses ads");
  const decision = input.decision === "approve" ? "approve" : input.decision === "refuse" ? "refuse" : input.decision === "changes" ? "changes" : null;
  if (!decision) throw new GovernanceError(422, "DECISION_INVALID", "Choose approve, ask for changes or refuse");
  const note = clean(input.note, 400);
  if (decision === "refuse" && note.length < 5) throw new GovernanceError(422, "NOTE_REQUIRED", "Say why the ad is refused, so the brand can fix it");
  if (decision === "changes" && note.length < 5) throw new GovernanceError(422, "NOTE_REQUIRED", "Say what to change, so the brand can fix it");
  const records = recordStore();
  const found = await records.get<Submission>("submission", clean(id, 40));
  // An ad still waiting for the brand's sign-off or the team's check isn't the regulator's yet.
  if (!found || found.status === "signoff") throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "That submission was not found");
  if (!(await reviewCountriesFor(session)).includes(countryOr(found.data.country)))
    throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "That submission was not found");
  // Each screen's own country counts as well, so an office never decides for a screen another office looks after.
  const offices = await reviewCountriesFor(session);
  const screens = await governanceStore().getScreens(found.data.screens);
  for (const screen of screens.values()) {
    if (!offices.includes(countryOr(screen.country))) throw new GovernanceError(403, "COUNTRY_FORBIDDEN", `${screen.name} is registered in a country your office doesn't review`);
  }
  if (found.status !== "waiting") throw new GovernanceError(409, "ALREADY_DECIDED", found.status === "changes" ? "Changes were already asked for. The brand is fixing the ad." : `This ad was already ${found.status}`);
  refuseOtherVersion(found, input);
  const at = new Date().toISOString();
  if (decision === "changes") return askForChanges(session, found, note, at);
  let tid: string | undefined;
  if (decision === "approve") {
    // Nothing is signed or billed for dates that are over, or that a screen's permit no longer covers.
    await refuseTooLate(found.data.bookingId);
    for (const screen of screens.values()) {
      const cover = permitStatus(screen) === "valid" ? permitCover(screen) : null;
      if (cover && Date.parse(found.data.validTo) > cover.until + 60_000)
        throw new GovernanceError(409, "SCREEN_PERMIT_ENDS", `${screen.name}'s permit ends on ${cover.lastDay}, before this ad does. ${screen.permitReview === "pending" ? "Its new permit is waiting for you: check that first, then this ad." : "Refuse the ad and say so, and the brand can book other dates."}`);
    }
    const approval = await issueApproval(session, {
      creativeId: found.data.creativeId, screens: found.data.screens,
      // An approval cannot start in the past; a late decision starts now.
      validFrom: found.data.validFrom > at ? found.data.validFrom : at,
      validTo: found.data.validTo, dailyHours: found.data.dailyHours, campaignId: found.data.campaignId, permitRef: found.id,
      moment: found.data.moment, liveLine: found.data.liveLine, utcOffsetMinutes: utcOffsetMinutesOf(found.data.country),
      versions: found.data.versions?.map((version) => ({ creativeId: version.creativeId, screens: version.screens })),
      slotSeconds: found.data.slotSeconds,
    });
    tid = approval.tid;
  }
  let invoiceId: string | undefined;
  let invoice: Awaited<ReturnType<typeof confirmBooking>> = null;
  if (decision === "approve") invoiceId = (invoice = await confirmBooking(session, found.data.bookingId))?.id;
  else await releaseBooking(found.data.bookingId);
  const updated: StoredRecord<Submission> = {
    ...found,
    status: decision === "approve" ? "approved" : "refused",
    updatedAt: at,
    data: {
      ...found.data, invoiceId,
      // Approved after its start: it runs from now, and only those days are billed.
      ...(invoice && invoice.data.from > found.data.validFrom ? { validFrom: invoice.data.from, price: priceOf(invoice.data, Math.max(...invoice.data.lines.map((line) => line.days))) } : {}),
      decision: { by: session.sub, name: session.name, at, note, tid, ...(isRegulatorSession(session) ? {} : { reviewer: "orkiva" as const }) },
    },
  };
  await records.put(updated);
  if (decision === "approve") await createInstalls(session, updated, invoice);
  await logAction(session, `submission.${updated.status}`, found.id, { tid: tid ?? null, note: note || null });
  await notifyDecision(updated, invoice, invoice?.data.lines ?? []);
  await fireDecision(updated);
  return updated;
}

// ------------------------------------------------------------------ ask for changes

/**
 * The reviewer's third decision. The booking, its screens and dates stay held and nothing is charged;
 * the brand gets an email and a task, edits the ad and sends it back to the same queue with one press.
 * It's recorded like the other decisions: in the audit log, and on the ad for the reviewer's trail.
 */
async function askForChanges(session: SessionClaims, found: StoredRecord<Submission>, note: string, at: string) {
  const rounds = found.data.changeRounds ?? [];
  if (rounds.length >= MAX_CHANGE_ROUNDS) throw new GovernanceError(409, "CHANGES_LIMIT", `Changes were asked for ${MAX_CHANGE_ROUNDS} times already. Approve or refuse this ad.`);
  const asked = { by: session.sub, name: session.name, at, note, ...(isRegulatorSession(session) ? {} : { reviewer: "orkiva" as const }) };
  const updated: StoredRecord<Submission> = {
    ...found, status: "changes", updatedAt: at,
    data: { ...found.data, changesAsked: asked, changeRounds: [...rounds, asked] },
  };
  await recordStore().put(updated);
  await logAction(session, "submission.changes_asked", found.id, { note, round: rounds.length + 1 });
  await notifyDecision(updated, null, []);
  return updated;
}

/**
 * The brand sends the changed ad back. The screens, dates and hours stay as booked (they're still held);
 * the file, name, words, website and live text can change. The checks run again, the reviewer sees what
 * changed next to their note, and the ad goes back to the same queue.
 */
export async function sendChanges(session: SessionClaims, id: string, input: Record<string, unknown>) {
  return withLock(`submission:${clean(id, 40)}`, () => sendChangesNow(session, id, input));
}

async function sendChangesNow(session: SessionClaims, id: string, input: Record<string, unknown>) {
  if (spaceOf(session) !== "brands") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the brand that sent an ad can send changes");
  const records = recordStore();
  const found = await records.get<Submission>("submission", clean(id, 40));
  if (!found || found.organizationId !== session.organizationId) throw new GovernanceError(404, "SUBMISSION_NOT_FOUND", "That ad was not found");
  if (found.status !== "changes" || !found.data.changesAsked) throw new GovernanceError(409, "CHANGES_NOT_ASKED", "No changes were asked for on this ad");
  const old = found.data;
  const store = governanceStore();
  const title = input.title === undefined ? old.title : clean(input.title, 120);
  if (!title) throw new GovernanceError(422, "TITLE_REQUIRED", "Give the ad a name");
  const copy = input.copy === undefined ? old.copy : clean(input.copy, 600);
  const landingUrl = input.landingUrl === undefined ? old.landingUrl ?? null : readLandingUrl(input.landingUrl);
  if (old.landingUrl && !landingUrl) throw new GovernanceError(422, "LINK_REQUIRED", "This ad's QR codes are already made. Give the website, changed if needed.");
  const liveLine = input.liveLine === undefined ? old.liveLine ?? null : readLiveLine(input.liveLine);
  const adPermit = input.adPermit === undefined ? old.adPermit : readAdPermit(input.adPermit);
  const booking = old.bookingId ? await records.get<Booking>("booking", old.bookingId) : null;
  const lines = booking?.data.lines ?? [];
  const printed = lines.filter((line) => line.format === "printed");
  const newFile = typeof input.dataUrl === "string" ? bytesOfDataUrl(input.dataUrl) : null;
  if (typeof input.dataUrl === "string" && !newFile) throw new GovernanceError(415, "FILE_INVALID", "Add the ad as a picture or a video");
  if (printed.length && newFile && /^video\//.test(newFile.mime)) throw new GovernanceError(422, "PRINTED_NEEDS_PICTURE", `${printed.map((line) => line.screenName).join(", ")} ${printed.length === 1 ? "is a printed billboard" : "are printed billboards"}, so send a picture, not a video`);
  if (printed.length && liveLine && !old.liveLine) throw new GovernanceError(422, "PRINTED_NO_MOMENTS", "Printed billboards can't show live text");
  if (newFile) refuseAdFileSize(newFile.bytes.length, newFile.mime);
  let dataUrl = typeof input.dataUrl === "string" ? input.dataUrl : null;
  if (!dataUrl) {
    const creative = await store.getCreative(old.creativeId);
    if (!creative || creative.organizationId !== session.organizationId) throw new GovernanceError(410, "FIX_FILE_GONE", "The ad's file is no longer stored. Add the file again.");
    dataUrl = `data:${creative.mime};base64,${creative.bytes.toString("base64")}`;
  }
  const file = bytesOfDataUrl(dataUrl)!;
  const sha256 = createHash("sha256").update(file.bytes).digest("hex");
  const sameFile = sha256 === old.sha256;
  // Resized versions were made from the old picture, so a new file plays as it is until it's booked again with versions.
  const versions = sameFile ? old.versions ?? [] : [];
  const media = mediaFacts(file.bytes, file.mime);
  const screenMedia = new Map<string, MediaFacts>();
  for (const version of versions) for (const screenId of version.screens) screenMedia.set(screenId, { kind: "image", width: version.width, height: version.height, seconds: null, bytes: 0 });
  const adWords = [title, copy, liveLine?.template ?? ""].filter(Boolean).join(" \n ");
  const currency = old.price?.currency ?? "AED";
  const ownerCheckRaw = await checkAd({ screens: old.screens, text: adWords, media, screenMedia });
  refuseBanned(ownerCheckRaw);
  refuseFileProblems(ownerCheckRaw);
  const adFacts = { title, copy, validFrom: old.validFrom, validTo: old.validTo, country: countryOr(old.country), moment: old.moment, liveLine: liveLine ?? undefined };
  refuseBlocked(applyWaivers(ownerCheckRaw, await ownerWaivers(session.organizationId, { ...adFacts, check: { verdict: "clear", imageText: null } }, lines, currency, ownerCheckRaw)).blockedScreens);
  const after: AdSnapshot = {
    title, copy, sha256, creativeId: "", mime: file.mime, screens: await screenNames(old.screens), validFrom: old.validFrom, validTo: old.validTo, dailyHours: old.dailyHours,
    landingUrl: landingUrl ?? undefined, moment: old.moment?.description, liveLine: liveLine?.template, adPermit,
  };
  const before: AdSnapshot = {
    title: old.title, copy: old.copy, sha256: old.sha256, creativeId: old.creativeId, mime: old.mime, screens: after.screens, validFrom: old.validFrom, validTo: old.validTo,
    dailyHours: old.dailyHours, landingUrl: old.landingUrl, moment: old.moment?.description, liveLine: old.liveLine?.template, adPermit: old.adPermit,
  };
  const changes = adChanges(before, after, PLACES[countryOr(old.country)].timeZone);
  if (!changes.length) throw new GovernanceError(422, "FIX_NOTHING_CHANGED", "Nothing is different yet. Change what the reviewer asked for, then send it.");

  const creative = sameFile ? { id: old.creativeId, title, mime: old.mime, sha256: old.sha256 } : await uploadCreative(session, { title, dataUrl });
  const photo = !sameFile && /^image\/(png|jpeg|webp)$/.test(creative.mime) ? [{ mediaType: creative.mime as "image/png" | "image/jpeg" | "image/webp", data: dataUrl.replace(/^data:[^,]+,/, "") }] : [];
  const contentInput = { headline: copy || title, body: [copy && copy !== title ? title : "", liveLine?.template ?? ""].filter(Boolean).join(" ") || undefined, flightStart: old.validFrom.slice(0, 10), flightEnd: old.validTo.slice(0, 10), country: countryOr(old.country), forMinors: aimedAtMinors(old.targetAge) };
  const guarded = await guardInput(guardContextOf(session), "content_check", { headline: contentInput.headline, body: contentInput.body ?? "" });
  const useModel = guarded.ok && aiConfigured() && aiBudgetLeft(session) && (photo.length === 0 || photo[0]!.data.length < 5 * 1024 * 1024 * 1.37);
  const checked = await runContentCheck(contentInput, {
    photo: useModel ? photo : [],
    useModel,
    skipReason: !guarded.ok ? "The safety check kept this ad's words away from the model; rule pack only." : aiConfigured() ? "AI budget for this period is used up; rule pack only." : "ORKIVA's built-in checks, run on the platform.",
    guard: guardFor(session, [contentInput.headline, contentInput.body ?? ""], { inputChecked: true }),
  });
  const verdict = verdictFor(checked.findings);
  const fitRaw = checked.imageText ? await checkAd({ screens: old.screens, text: `${adWords} \n ${checked.imageText}`, media, screenMedia }) : ownerCheckRaw;
  refuseBanned(fitRaw);
  const waivers = await ownerWaivers(session.organizationId, { ...adFacts, check: { verdict: verdict.verdict, imageText: checked.imageText } }, lines, currency, fitRaw);
  const fitCheck = applyWaivers(fitRaw, waivers);
  refuseBlocked(fitCheck.blockedScreens);

  const at = new Date().toISOString();
  const asked = old.changesAsked!;
  const brandNote = clean(input.fixNote, 300);
  let links = old.links;
  if (landingUrl && landingUrl !== old.landingUrl) {
    if (links?.length) {
      for (const link of links) {
        const row = await records.get<ShortLink>("link", link.code);
        if (row && row.data.submissionId === found.id) await records.put({ ...row, updatedAt: at, data: { ...row.data, url: landingUrl } });
      }
    } else links = await createLinks(found.id, session.organizationId, old.screens, landingUrl);
  }
  const { changesAsked: _asked, versions: _versions, ownerWaivers: _waived, liveLine: _live, landingUrl: _landing, qrOnScreen: _qr, adPermit: _permit, signoff: _signed, ...kept } = old;
  const updated: StoredRecord<Submission> = {
    ...found, status: "waiting", updatedAt: at,
    data: {
      ...kept,
      title: creative.title, creativeId: creative.id, mime: creative.mime, sha256: creative.sha256, copy,
      ...(liveLine ? { liveLine } : {}),
      ...(adPermit ? { adPermit } : {}),
      ...(landingUrl ? { landingUrl, qrOnScreen: old.qrOnScreen ?? (printed.length < lines.length), links } : {}),
      ...(versions.length ? { versions } : {}),
      ...(waivers.length ? { ownerWaivers: waivers } : {}),
      check: { ...verdict, findings: checked.findings, imageText: checked.imageText, ai: checked.trace, fit: fitCheck.findings, media },
      fixOf: {
        id: found.id, title: old.title, note: asked.note, refusedBy: asked.name, refusedAt: asked.at, asked: true,
        before: { creativeId: old.creativeId, mime: old.mime }, changes, sameFile, ...(brandNote ? { brandNote } : {}),
      },
      changeRounds: (old.changeRounds ?? []).map((round, index, all) => (index === all.length - 1 ? { ...round, sentAt: at } : round)),
      reviewFrom: at,
      ...(old.signoff ? { signoff: old.signoff } : {}),
    },
  };
  // What a manager or the ORKIVA team signed was the ad before these changes. New words or a new file are signed off
  // again before the reviewer sees them, by someone other than whoever sends them now.
  if (!sameFile || title !== old.title || copy !== old.copy || (liveLine?.template ?? "") !== (old.liveLine?.template ?? "") || (landingUrl ?? "") !== (old.landingUrl ?? "")) {
    const draft: StoredRecord<Submission> = { ...updated, data: { ...updated.data, submittedBy: { id: session.sub, name: session.name, organization: session.organizationName } } };
    await startSignoff(session, draft, lines);
    updated.status = draft.status;
    updated.data.signoff = draft.data.signoff;
    if (draft.status === "signoff") await setBookingSignoff(old.bookingId, true);
  }
  await records.put(updated);
  await logAction(session, "submission.changes_sent", found.id, { changes: changes.map((c) => c.what), sameFile, round: (old.changeRounds ?? []).length, signoff: updated.status === "signoff" });
  if (updated.status === "waiting") await notifyAdWaiting(updated);
  return updated;
}

// ------------------------------------------------------------------ ads nobody reviewed in time

/** How long an ad may wait for review before its held screens go back on sale. */
export const REVIEW_WAIT_DAYS = 7;

/**
 * Ads waiting for review hold their screens. One that waited REVIEW_WAIT_DAYS, or whose
 * last day has passed, is cancelled: the held screens go back on sale, nothing is charged
 * and the brand is told. Run it from the hourly sweep.
 */
export async function expireWaitingReviews(at = new Date()): Promise<{ expired: number }> {
  const records = recordStore();
  let expired = 0;
  for (const row of await records.list<Submission>("submission", { statuses: ["waiting"], limit: "all" })) {
    if (!reviewOverdue(row, at)) continue;
    await withLock(`submission:${row.id}`, async () => {
      const found = await records.get<Submission>("submission", row.id);
      if (!found || found.status !== "waiting" || !reviewOverdue(found, at)) return;
      const lines = await cancelBooking(found.data.bookingId);
      const when = at.toISOString();
      const updated: StoredRecord<Submission> = { ...found, status: "cancelled", updatedAt: when, data: { ...found.data, cancelled: { by: "system-review-expiry", name: "Not reviewed in time", at: when, expired: true, who: "system" } } };
      await records.put(updated);
      await logAction(REVIEW_SWEEP, "submission.review_expired", found.id, { waitedSince: found.data.reviewFrom ?? found.createdAt, screens: lines.length });
      await notifyReviewExpired(updated);
      expired += 1;
    }).catch(() => undefined);
  }
  return { expired };
}

function reviewOverdue(row: StoredRecord<Submission>, at: Date): boolean {
  const since = Date.parse(row.data.reviewFrom ?? row.createdAt);
  return Date.parse(row.data.validTo) <= at.getTime() || at.getTime() - since >= REVIEW_WAIT_DAYS * 86_400_000;
}

const REVIEW_SWEEP: SessionClaims = {
  sub: "system-review-expiry", email: "review-expiry@orkiva.invalid", name: "Review expiry", initials: "RE", role: "System", portal: "admin",
  organizationId: "", organizationName: "ORKIVA", homePath: "/", activePerspectiveId: "system", profile: "Operator", perspectives: [], sessionId: "system", authTime: 0, issuedAt: 0, exp: 0,
};
