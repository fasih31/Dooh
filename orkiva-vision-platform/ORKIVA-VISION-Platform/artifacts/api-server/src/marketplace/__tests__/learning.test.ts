import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore, type PlayTotal } from "../../governance/store";
import { GovernanceError, registerScreen, reviewPermit } from "../../governance/service";
import type { LedgerFields } from "../../governance/ledger";
import { recordStore, setRecordStoreForTests, type StoredRecord } from "../records";
import { setListing, type Booking, type Invoice } from "../commerce";
import {
  atLeast, blendedScore, clearLearningCache, confidenceOf, deliveryConfidenceOf, deliveryRate, learningBookings, learningFor, MAX_PLANNER_POINTS,
  ownerLessons, plannerLine, plannerPoints, playShareOf, playsPerDay, priceHint, shrink, trackRecord, type LearningBooking, type LearningScreen, type TrackRecord,
} from "../learning";
import { pastDelivery } from "../forecast";
import { demandFactor, suggestFloorPrice } from "../../ai/pricing";
import type { InventoryScreen } from "../../ai/types";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";

const DAY = 86_400_000;
const NOW = new Date("2026-12-01T12:00:00Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const screen = (over: Partial<LearningScreen> = {}): LearningScreen => ({
  id: "scr-a", ownerOrganizationId: "org-owner", country: "AE", printed: false, slots: 4, spotSeconds: 15, openHours: null,
  listedAt: ago(200), counted: null, countedDays: 0, prior: 20_000, ...over,
});
const booking = (brandId: string, fromAgo: number, toAgo: number, over: Partial<LearningBooking> = {}): LearningBooking => ({
  brandId, from: ago(fromAgo), to: ago(toAgo), dayShare: 1, tids: [`tid-${brandId}-${fromAgo}`],
  lines: [{ screenId: "scr-a", playFrom: ago(fromAgo), playTo: null }], ...over,
});
const played = (tid: string, plays: number, screenId = "scr-a"): PlayTotal => ({ screenId, tid, outcome: "played", plays, durationMs: plays * 15_000, lastPlayedAt: ago(1) });

// ------------------------------------------------------------------ pure parts

test("shrinkage pulls thin data toward neutral, so one good booking can't jump a screen to the top", () => {
  assert.equal(shrink(1, 0), 0.5, "no evidence is neutral");
  assert.equal(shrink(0, 0), 0.5);
  const one = shrink(1, 1);
  const many = shrink(0.9, 20);
  assert.ok(one > 0.5 && one < 0.6, `one booking barely moves it (${one})`);
  assert.ok(many > one, "many good bookings beat one perfect booking");
  assert.ok(shrink(1, 1_000) > 0.99, "with lots of evidence the data speaks for itself");
  assert.ok(shrink(0, 5) === 0.25, "halfway at K pieces of evidence");
  assert.equal(shrink(2, 1_000_000) <= 1, true, "raw values are clamped");
  // The blended score agrees: one perfect booking against twelve near-perfect ones.
  const single = blendedScore({ deliveryRate: 1, bookedShare: 0.1, rebookRate: 0, violations: 0, bookings: 1, deliveryDays: 7 });
  const steady = blendedScore({ deliveryRate: 0.98, bookedShare: 0.8, rebookRate: 0.5, violations: 0, bookings: 12, deliveryDays: 84 });
  assert.ok(steady > single, `${steady} > ${single}`);
  assert.equal(blendedScore({ deliveryRate: null, bookedShare: null, rebookRate: null, violations: 0, bookings: 0, deliveryDays: 0 }), 0.5);
});

test("confidence grows with bookings and days of plays", () => {
  assert.equal(confidenceOf(0, 0), "none");
  assert.equal(confidenceOf(1, 3), "low");
  assert.equal(confidenceOf(4, 14), "medium");
  assert.equal(confidenceOf(12, 60), "high");
  assert.equal(deliveryConfidenceOf(0, 0), "none");
  assert.equal(deliveryConfidenceOf(1, 30), "low", "one booking is not enough to trust the delivery figure");
  assert.equal(deliveryConfidenceOf(3, 21), "medium");
  assert.equal(deliveryConfidenceOf(6, 40), "high");
  assert.ok(atLeast("high", "medium") && !atLeast("low", "medium"));
});

test("delivery compares the plays recorded for the booked ads with the plays booked", () => {
  assert.equal(deliveryRate(0, 50), null, "nothing booked to play: no rate");
  assert.equal(deliveryRate(200, 150), 0.75);
  // All day on a 4-ad, 15-second rotation: 1440 plays a day; half the day booked: 720.
  assert.equal(playsPerDay(screen(), 1), 1440);
  assert.equal(playsPerDay(screen(), 0.5), 720);
  assert.equal(playsPerDay(screen({ openHours: { start: "10:00", end: "22:00" } }), 1), 720, "a screen on for 12 hours");
  assert.equal(playsPerDay(screen({ printed: true }), 1), 0, "printed boards have no plays");

  const bookings = [
    booking("brand-1", 30, 20),
    booking("brand-2", 18, 8),
    // Approved but never paid, so it was never due to play.
    booking("brand-3", 40, 35, { lines: [{ screenId: "scr-a", playFrom: null, playTo: null }] }),
  ];
  const plays = [
    played("tid-brand-1-30", 14_400),
    played("tid-brand-2-18", 7_200),
    // Another screen's plays and an approval that isn't one of these bookings don't count.
    played("tid-brand-1-30", 99_999, "scr-b"),
    played("tid-other", 5_000),
    { screenId: "scr-a", tid: null, outcome: "violation", plays: 3, durationMs: 0, lastPlayedAt: ago(2) } as PlayTotal,
  ];
  const record = trackRecord(screen(), bookings, plays, NOW);
  assert.equal(record.bookings, 3);
  assert.equal(record.playedBookings, 2);
  assert.equal(record.expectedPlays, 1440 * 20);
  assert.equal(record.deliveredPlays, 21_600);
  assert.equal(record.deliveryRate, 0.75);
  assert.equal(record.deliveryDays, 20);
  assert.equal(record.violations, 3);
  assert.equal(record.deliveryConfidence, "medium");

  // A screen paused part-way is only expected to play until it was paused.
  const paused = trackRecord(screen(), [booking("brand-1", 30, 20, { lines: [{ screenId: "scr-a", playFrom: ago(30), playTo: ago(25) }] })], [played("tid-brand-1-30", 7_200)], NOW);
  assert.equal(paused.expectedPlays, 1440 * 5);
  assert.equal(paused.deliveryRate, 1);
});

test("demand counts booked days, brands and brands that came back", () => {
  const bookings = [booking("a", 90, 60), booking("b", 60, 40), booking("a", 40, 20), booking("c", 20, 0), booking("c", 70, 65)];
  const record = trackRecord(screen(), bookings, [], NOW);
  assert.equal(record.bookings, 5);
  assert.equal(record.brands, 3);
  assert.equal(record.rebookers, 2);
  assert.equal(record.rebookRate, 0.67);
  assert.equal(record.days, 90);
  assert.ok(record.bookedShare! >= 0.95, `booked nearly every day (${record.bookedShare})`);
  // Bookings on other screens or outside the 90 days don't count.
  const other = trackRecord(screen(), [booking("a", 200, 150), { ...booking("b", 20, 10), lines: [{ screenId: "scr-z", playFrom: null, playTo: null }] }], [], NOW);
  assert.equal(other.bookings, 0);
  assert.equal(other.confidence, "none");
  assert.equal(other.score, 0.5);
  // A screen listed three days ago hasn't had time to be booked.
  assert.equal(trackRecord(screen({ listedAt: ago(3) }), [], [], NOW).bookedShare, null);
  // A counter's figure is compared with the figure used before.
  assert.equal(trackRecord(screen({ counted: 24_000, countedDays: 10 }), [], [], NOW).audienceRatio, 1.2);
  assert.equal(trackRecord(screen({ counted: 24_000, countedDays: 2 }), [], [], NOW).audienceRatio, null, "too few counted days");
});

const record = (over: Partial<TrackRecord>): TrackRecord => ({
  screenId: "scr-a", days: 90, bookings: 0, brands: 0, rebookers: 0, rebookRate: null, bookedDays: 0, bookedShare: 0, playedBookings: 0,
  expectedPlays: 0, deliveredPlays: 0, deliveryDays: 0, deliveryRate: null, violations: 0, audienceRatio: null, countedDays: 0,
  confidence: "none", deliveryConfidence: "none", score: 0.5, ...over,
});

test("the planner moves a screen by at most a tenth of its score and says why in neutral words", () => {
  assert.equal(plannerPoints(undefined), 0);
  assert.equal(plannerPoints(record({ score: 0.9, confidence: "none" })), 0, "no data, no change");
  assert.equal(plannerPoints(record({ score: 1, confidence: "high" })), MAX_PLANNER_POINTS);
  assert.equal(plannerPoints(record({ score: 0, confidence: "high" })), -MAX_PLANNER_POINTS);
  const good = record({ confidence: "high", deliveryConfidence: "high", deliveryRate: 0.98, playedBookings: 12, score: 0.8 });
  assert.equal(plannerLine(good), "Played 98% of booked plays across 12 bookings.");
  assert.equal(plannerLine(record({ ...good, deliveryRate: 1.3 })), "Played all of its booked plays across 12 bookings.");
  const poor = record({ confidence: "medium", deliveryConfidence: "medium", deliveryRate: 0.55, playedBookings: 4, score: 0.3 });
  assert.equal(plannerLine(poor), "Ranked lower because recent bookings here played fewer ads than planned.");
  assert.equal(plannerLine(record({ confidence: "medium", rebookers: 3, brands: 5, score: 0.6 })), "Booked again by 3 brands.");
  assert.equal(plannerLine(record({ confidence: "low", deliveryConfidence: "low", deliveryRate: 0.4, playedBookings: 1 })), null, "one booking doesn't earn a line");
});

test("owners get plain lessons and a price hint from demand, as a suggestion only", () => {
  const busy = record({ bookings: 6, brands: 3, rebookers: 2, bookedShare: 0.9, confidence: "medium", deliveryRate: 0.97, playedBookings: 5, deliveryConfidence: "medium", violations: 2, audienceRatio: 1.15 });
  const lessons = ownerLessons(busy);
  assert.deepEqual(lessons, [
    "Played 97% of booked plays across 5 bookings.",
    "Booked again by 2 brands.",
    "Booked on 90% of days in the last 90 days.",
    "2 plays had no valid approval in the last 90 days.",
    "The people counter shows 15% more people than the figure used before.",
  ]);
  assert.ok(lessons.every((line) => !/[–—]| - /.test(line)), "no dashes in what people read");
  assert.deepEqual(ownerLessons(record({})), ["No bookings in the last 90 days yet, so the AI uses the usual estimate for this screen."]);

  assert.deepEqual(priceHint(busy, 400, "AED"), { kind: "raise", low: 440, high: 500, currency: "AED", text: "You could ask more: AED 440 to 500 a day." });
  const quiet = record({ bookings: 1, brands: 1, bookedShare: 0.07, days: 70, confidence: "low" });
  assert.equal(priceHint(quiet, 1500, "SAR")!.text, "A lower price could fill more days: SAR 1,200 to 1,350 a day.");
  assert.equal(priceHint(record({ bookings: 2, bookedShare: 0.5, confidence: "low" }), 400, "AED")!.kind, "keep");
  assert.equal(priceHint(record({ days: 5, bookedShare: null }), 400, "AED")!.kind, "wait");
  assert.equal(priceHint(busy, null, "AED"), null, "no price, no hint");

  // The floor price nudges a little with demand, and says so.
  const inventory: InventoryScreen[] = [1, 2, 3].map((n) => ({ id: `c${n}`, name: `C${n}`, venue: "Mall", location: "Dubai Marina", category: "Mall", imageUrl: null, status: "live", score: 0, uptime: 100,
    footfall: 20_000, cpm: 10 * n, orientation: "", resolution: "", verified: true, capabilities: [], latitude: null, longitude: null, availableSlots: 4 }));
  const draft = { category: "Mall", location: "Dubai Marina", footfall: 20_000 };
  const plain = suggestFloorPrice(draft, inventory);
  const wanted = suggestFloorPrice(draft, inventory, { bookedShare: 0.9, confidence: "high", days: 90, bookings: 8 });
  assert.equal(wanted.suggestedCpm, Math.round(plain.suggestedCpm * 1.1 * 100) / 100);
  assert.ok(wanted.adjustments.includes("Booked on 90% of days lately, so the suggestion is 10% higher."));
  assert.equal(demandFactor({ bookedShare: 0.05, confidence: "medium", days: 60, bookings: 1 }), 0.93);
  assert.equal(demandFactor({ bookedShare: 0.95, confidence: "low", days: 10, bookings: 4 }), 1, "too new to judge");
  assert.equal(demandFactor(undefined), 1);
});

test("the forecast uses past delivery only with enough data, and never promises more than booked", () => {
  assert.deepEqual(pastDelivery(undefined), { factor: 1, spread: 1, used: false });
  assert.equal(pastDelivery({ deliveryRate: 0.7, deliveryConfidence: "low" }).used, false);
  assert.deepEqual(pastDelivery({ deliveryRate: 0.7, deliveryConfidence: "medium" }), { factor: 0.7, spread: 0.9, used: true });
  assert.deepEqual(pastDelivery({ deliveryRate: 1.4, deliveryConfidence: "high" }), { factor: 1, spread: 0.8, used: true });
  assert.equal(pastDelivery({ deliveryRate: 0.1, deliveryConfidence: "high" }).factor, 0.5);
});

// ------------------------------------------------------------------ from the store, and who sees what

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-mall", name: "Mall Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const rival = session({ sub: "usr-rival", name: "Rival Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-rival", organizationName: "Rival Screens" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const team = session({ sub: "usr-admin", name: "Ops", role: "ORKIVA Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  clearLearningCache();
});

async function listed(who: SessionClaims, name: string) {
  const { screen } = await registerScreen(who, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: new Date(Date.now() + 300 * DAY).toISOString().slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(who, screen.id, { dailyAed: 400, slots: 4, spotSeconds: 15 });
  return screen;
}

async function pastBooking(id: string, brandId: string, brandName: string, screenIds: string[], fromAgo: number, toAgo: number, paid = false) {
  const now = Date.now();
  const from = new Date(now - fromAgo * DAY).toISOString();
  const to = new Date(now - toAgo * DAY).toISOString();
  const lines = screenIds.map((screenId) => ({ screenId, screenName: screenId, area: "Dubai Marina", ownerOrganizationId: "x", ownerName: "x", dailyAed: 400, days: fromAgo - toAgo, amountAed: 400 * (fromAgo - toAgo) }));
  const row: StoredRecord<Booking> = {
    kind: "booking", id, organizationId: brandId, status: "confirmed", createdAt: from, updatedAt: from,
    data: { submissionId: `sub-${id}`, title: `${brandName} spring sale`, brandName, from, to, days: fromAgo - toAgo, dayShare: 1, lines, subtotalAed: 400 * lines.length * (fromAgo - toAgo) },
  };
  await recordStore().put(row);
  if (paid) {
    const invoice = { kind: "invoice", id: `inv-${id}`, organizationId: brandId, status: "paid", createdAt: from, updatedAt: from,
      data: { bookingId: id, submissionId: `sub-${id}`, title: row.data.title, brandName, from, to, lines, subtotalAed: row.data.subtotalAed, vatAed: 0, totalAed: row.data.subtotalAed, feeRate: 0.15, issuedAt: from, dueOn: from.slice(0, 10), payment: { provider: "test", reference: "r", live: false, at: from, by: brandName } } } as StoredRecord<Invoice>;
    await recordStore().put(invoice);
  }
}

test("each space sees only what it may: owners their screens, brands counts only, staff a summary", async () => {
  const mine = await listed(owner, "Atrium Screen");
  const theirs = await listed(rival, "Rival Screen");
  // Other brands booked both screens; one of them came back.
  await pastBooking("bk-1", "org-secret-brand", "Secret Perfumes", [mine.id, theirs.id], 60, 46);
  await pastBooking("bk-2", "org-secret-brand", "Secret Perfumes", [mine.id], 40, 26);
  await pastBooking("bk-3", "org-hidden-cars", "Hidden Cars", [mine.id], 20, 6, true);

  // Plays recorded under the paid booking's approval.
  const store = governanceStore();
  await store.insertApproval({ tid: "tid-bk-3", token: "t", status: "active", issuedBy: "r", issuedAt: new Date().toISOString(), pulledBy: null, pulledAt: null, pullReason: null,
    claims: { tid: "tid-bk-3", kid: "k", creativeId: "c", creativeSha256: "s", title: "Hidden Cars", screens: [mine.id], validFrom: new Date(Date.now() - 20 * DAY).toISOString(), validTo: new Date(Date.now() - 6 * DAY).toISOString(), permitRef: "sub-bk-3", issuedBy: { name: "r", organization: "o" }, issuedAt: new Date().toISOString() } });
  const drafts: LedgerFields[] = Array.from({ length: 50 }, (_, i) => ({ screenId: mine.id, tid: "tid-bk-3", creativeSha256: "s", playedAt: new Date(Date.now() - 10 * DAY + i * 60_000).toISOString(), durationMs: 15_000, outcome: "played", reason: null, recordedAt: new Date().toISOString() }));
  await store.appendLedger(drafts);

  // Owners: their own screens only, in detail, without any brand's name.
  const ownerView = await learningFor(owner) as { screens: Array<{ id: string; bookings: number; brands: number; rebookers: number; deliveredPlays: number; lessons: string[]; priceHint: unknown }> };
  assert.deepEqual(ownerView.screens.map((row) => row.id), [mine.id]);
  const atrium = ownerView.screens[0]!;
  assert.equal(atrium.bookings, 3);
  assert.equal(atrium.brands, 2);
  assert.equal(atrium.rebookers, 1);
  assert.equal(atrium.deliveredPlays, 50);
  assert.ok(atrium.lessons.includes("Booked again by 1 brand."));
  assert.ok(atrium.priceHint, "a price hint comes with it");
  const ownerJson = JSON.stringify(ownerView);
  for (const secret of ["Secret Perfumes", "Hidden Cars", "org-secret-brand", "org-hidden-cars", "spring sale", "Rival Screen", theirs.id, "org-rival"]) {
    assert.equal(ownerJson.includes(secret), false, `owners never see ${secret}`);
  }
  // Another owner's screen reads as not found, the same as a missing one.
  await assert.rejects(learningFor(owner, { screenId: theirs.id }), (e: unknown) => e instanceof GovernanceError && e.status === 404);
  await assert.rejects(learningFor(owner, { screenId: "../etc/passwd" }), (e: unknown) => e instanceof GovernanceError && e.code === "SCREEN_INVALID");
  await assert.rejects(learningFor(owner, { screenId: ["a"] }), (e: unknown) => e instanceof GovernanceError && e.code === "SCREEN_INVALID");
  const one = await learningFor(owner, { screenId: mine.id }) as { screens: unknown[] };
  assert.equal(one.screens.length, 1);

  // Brands: counts and rates only. No brand, owner, booking or organisation id from anyone else.
  const brandView = await learningFor(brand);
  const brandJson = JSON.stringify(brandView);
  for (const secret of ["Secret Perfumes", "Hidden Cars", "org-secret-brand", "org-hidden-cars", "spring sale", "org-marina", "org-rival", "Marina Mall", "Rival Screens", "sub-bk", "bk-1", "tid-bk-3", "priceHint", "rebookers\":"]) {
    assert.equal(brandJson.includes(secret), false, `brands never see ${secret}`);
  }
  await assert.rejects(learningFor(brand, { screenId: mine.id }), (e: unknown) => e instanceof GovernanceError && e.status === 403);

  // Staff and regulators: a platform summary with no screen or company named.
  const teamView = await learningFor(team) as { platform: { screens: number }; lessons: string[] };
  assert.equal(teamView.platform.screens, 2);
  const govView = await learningFor(regulator) as { platform: { screens: number } };
  assert.equal(govView.platform.screens, 2, "both screens are in the regulator's country");
  for (const view of [teamView, govView]) {
    const json = JSON.stringify(view);
    for (const secret of ["Secret Perfumes", "Hidden Cars", "org-secret-brand", "Atrium Screen", mine.id, "org-marina"]) assert.equal(json.includes(secret), false, `the summary never names ${secret}`);
  }
  await assert.rejects(learningFor(regulator, { screenId: mine.id }), (e: unknown) => e instanceof GovernanceError && e.status === 403);
  const teamOne = await learningFor(team, { screenId: mine.id }) as { screens: unknown[] };
  assert.equal(teamOne.screens.length, 1, "the team can look at one screen in detail");
});

test("stored bookings become learning rows: only confirmed ones, paid ones play, paused screens stop", () => {
  const base = { organizationId: "org-b", createdAt: ago(10), updatedAt: ago(10) };
  const lines = [{ screenId: "scr-a", screenName: "A", area: "x", ownerOrganizationId: "o", ownerName: "o", dailyAed: 1, days: 1, amountAed: 1 }];
  const data = { submissionId: "sub-1", title: "t", brandName: "Brand", from: ago(10), to: ago(5), days: 5, dayShare: 1, lines, subtotalAed: 5 };
  const rows = [
    { ...base, kind: "booking", id: "b1", status: "confirmed", data },
    { ...base, kind: "booking", id: "b2", status: "released", data },
  ] as Array<StoredRecord<Booking>>;
  const invoices = [{ ...base, kind: "invoice", id: "i1", status: "paid", data: { bookingId: "b1", payment: { at: ago(9) }, paused: { "scr-a": { at: ago(7) } } } }] as unknown as Array<StoredRecord<Invoice>>;
  const approvals = [{ tid: "tid-1", claims: { permitRef: "sub-1" } }, { tid: "tid-2", claims: { permitRef: "sub-other" } }] as never;
  const out = learningBookings(rows, invoices, approvals);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0]!.tids, ["tid-1"]);
  assert.deepEqual(out[0]!.lines, [{ screenId: "scr-a", playFrom: ago(9), playTo: ago(7) }]);
  assert.equal("brandName" in out[0]!, false, "the brand's name is not carried");
});

test("short bookings expect plays for their real hours, not the quarter-day price floor", () => {
  // A one-hour booking is priced as a quarter of a day, but only plays for one hour.
  assert.equal(playShareOf({ submissionId: null, dayShare: 0.25, hoursShare: 1 / 24 }), 1 / 24);
  const oneHour = Math.floor(3_600 / (6 * 10));
  assert.equal(playsPerDay(screen({ slots: 6, spotSeconds: 10 }), playShareOf({ submissionId: null, dayShare: 0.25, hoursShare: 1 / 24 })), oneHour);
  assert.equal(oneHour, 60);
  // Older bookings without the real share read the ad's daily hours.
  const hours = new Map([["sub-1", { start: "20:00", end: "21:00" }]]);
  assert.equal(playShareOf({ submissionId: "sub-1", dayShare: 0.25 }, hours), 1 / 24);
  // Ads booked all day keep the full day, and with nothing to go on the priced share stays.
  assert.equal(playShareOf({ submissionId: "sub-2", dayShare: 1 }, new Map([["sub-2", undefined]])), 1);
  assert.equal(playShareOf({ submissionId: "sub-3", dayShare: 0.5 }), 0.5);
  // Stored rows carry the real share through.
  const base = { organizationId: "org-b", createdAt: ago(10), updatedAt: ago(10) };
  const lines = [{ screenId: "scr-a", screenName: "A", area: "x", ownerOrganizationId: "o", ownerName: "o", dailyAed: 1, days: 1, amountAed: 1 }];
  const rows = [{ ...base, kind: "booking", id: "b1", status: "confirmed", data: { submissionId: "sub-1", title: "t", brandName: "B", from: ago(10), to: ago(5), days: 5, dayShare: 0.25, lines, subtotalAed: 5 } }] as Array<StoredRecord<Booking>>;
  assert.equal(learningBookings(rows, [], [], hours)[0]!.dayShare, 1 / 24);
});

test("the planner nudges a screen with a strong record and tells the brand why, without naming anyone", async () => {
  const { planCampaign } = await import("../planner");
  const steady = await listed(owner, "Marina Walk entrance");
  const fresh = await listed(owner, "Marina Walk food court");
  // Three brands booked the steady screen over the last 90 days, two of them twice.
  const runs: Array<[string, number, number]> = [["org-a", 88, 74], ["org-b", 72, 58], ["org-a", 56, 42], ["org-c", 40, 26], ["org-b", 24, 10]];
  for (const [index, [brandId, from, to]] of runs.entries()) await pastBooking(`bk-p${index}`, brandId, `Brand ${index}`, [steady.id], from, to);
  const result = await planCampaign(brand, { brief: "Sports drink for gym goers in Dubai Marina, budget 20,000 AED for a week" });
  const all = result.plans.flatMap((plan) => plan.screens);
  const row = all.find((s) => s.id === steady.id);
  assert.ok(row, "the steady screen is in a plan");
  assert.equal(row!.learned, "Booked again by 2 brands.");
  const other = all.find((s) => s.id === fresh.id);
  if (other) assert.equal(other.learned, undefined, "no line without data");
  assert.equal(JSON.stringify(result).includes("Brand 0"), false);
});
