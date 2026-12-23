import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { registerScreen, reviewPermit, uaeToday } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { listInvoices, ownerEarnings, payInvoice, setListing } from "../commerce";
import { bulkScreens, parseCsv, TEMPLATE_HEADER } from "../bulk-screens";
import { availabilityFor, closeDays, freeDaysFor, freeScreensByDay, MAX_FREE_RANGE_DAYS, openDays, screenCalendar } from "../availability";
import { decideRefund, listRefunds, refundEstimate, requestRefund } from "../refunds";
import { issueCreditNote } from "../credit-notes";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-mall", name: "Mall Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Mall" });
const otherOwner = session({ sub: "usr-road", name: "Road Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-road", organizationName: "Road Media" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-other", name: "Omar", role: "Campaign Manager", portal: "advertiser", organizationId: "org-other", organizationName: "Other Brand" });
const team = session({ sub: "usr-admin", name: "Ava", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const DAY = 86_400_000;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * DAY).toISOString();
const dayIn = (days: number) => uaeToday(new Date(startedAt + days * DAY));

function png(tag = "picture") {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head, 0);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(1920, 16); head.writeUInt32BE(1080, 20);
  return `data:image/png;base64,${Buffer.concat([head, Buffer.from(tag)]).toString("base64")}`;
}

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

async function listed(name: string, dailyAed = 500, slots = 1) {
  const made = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: dayIn(300) }, false);
  await reviewPermit(regulator, made.screen.id, { decision: "accept" });
  await setListing(owner, made.screen.id, { dailyAed, slots });
  return made.screen.id;
}

async function paidAd(screens: string[], from: string, to: string, title = "Winter sale") {
  const sent = await submitAd(brand, { title, dataUrl: png(title), screens, validFrom: from, validTo: to });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const invoice = (await listInvoices(brand)).find((row) => row.data.submissionId === sent.id)!;
  await payInvoice(brand, invoice.id);
  return { submissionId: sent.id, invoiceId: invoice.id };
}

const csvOf = (rows: string[][]) => [TEMPLATE_HEADER, ...rows].map((row) => row.map((cell) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(",")).join("\r\n");
const row = (over: Record<string, string>) => TEMPLATE_HEADER.map((column) => over[column] ?? "");

test("the CSV reader handles quotes, commas, line breaks and a byte order mark", () => {
  const rows = parseCsv('﻿name,area\r\n"Mall, Gate 2","Line ""A""\nB"\n\n,\nlast,row');
  assert.deepEqual(rows, [["name", "area"], ["Mall, Gate 2", 'Line "A"\nB'], ["last", "row"]]);
});

test("owners check a whole file first, and it adds every screen or none", async () => {
  await assert.rejects(bulkScreens(brand, { csv: "name,area,price per day\nA,B,100" }), /for screen owners/);
  await assert.rejects(bulkScreens(owner, { csv: "name,area\nA,B" }), /price per day/);
  await assert.rejects(bulkScreens(owner, { csv: "" }), /Choose a CSV/);

  await registerScreen(owner, { name: "Lift Lobby", area: "Dubai Marina", venue: "Mall" }, false);
  const bad = csvOf([
    row({ name: "Gate 1", area: "Deira", "price per day": "AED 1,200", "permit number": "P-9", "permit expiry": dayIn(200) }),
    row({ name: "Gate 1", area: "Deira", "price per day": "800" }),
    row({ name: "Lift Lobby", area: "Dubai Marina", "price per day": "800" }),
    row({ name: "Riyadh Tower", area: "Olaya", country: "Saudi Arabia", "price per day": "900" }),
    row({ name: "Old permit", area: "Deira", "price per day": "900", "permit number": "P-2", "permit expiry": dayIn(-3) }),
    row({ name: "Half permit", area: "Deira", "price per day": "900", "permit number": "P-3" }),
    row({ name: "Odd", area: "Deira", "price per day": "900", format: "hologram" }),
    row({ name: "Cheap", area: "Deira", "price per day": "2" }),
  ]);
  const checked = await bulkScreens(owner, { csv: bad, dryRun: false });
  assert.equal(checked.ready, false);
  assert.deepEqual(checked.added, [], "nothing is added while any row has a problem");
  const problems = Object.fromEntries(checked.rows.map((r) => [r.row, r.problems.join(" | ")]));
  assert.equal(problems[2], "");
  assert.match(problems[3]!, /Same name and area as row 2/);
  assert.match(problems[4]!, /already have a screen called Lift Lobby/);
  assert.match(problems[5]!, /./, "a Saudi screen needs its place on the map");
  assert.match(problems[6]!, /already expired/);
  assert.match(problems[7]!, /both the permit number and its expiry/);
  assert.match(problems[8]!, /digital or printed/);
  assert.match(problems[9]!, /./, "the price must be in range");
  assert.ok(checked.rows.find((r) => r.row === 3)!.warnings.some((w) => /No permit yet/.test(w)));
  assert.equal((await governanceStore().listScreens()).length, 1);

  const good = csvOf([
    row({ name: "Gate 1", area: "Deira", "price per day": "AED 1,200", slots: "4", "permit number": "P-9", "permit expiry": dayIn(200) }),
    row({ name: "Gate 2", area: "Deira", "price per day": "800", format: "printed", "width m": "6", "height m": "3" }),
    row({ name: "Riyadh Tower", area: "Olaya", country: "SA", latitude: "24.69", longitude: "46.68", "price per day": "900" }),
  ]);
  const dry = await bulkScreens(owner, { csv: good });
  assert.equal(dry.ready, true);
  assert.deepEqual(dry.added, [], "a check adds nothing");
  assert.equal((await governanceStore().listScreens()).length, 1);

  const done = await bulkScreens(owner, { csv: good, dryRun: false });
  assert.deepEqual(done.added.map((r) => r.name), ["Gate 1", "Gate 2", "Riyadh Tower"]);
  assert.ok(done.added.every((r) => r.deviceKey.length > 10), "each screen's player key comes back once");
  const screens = await governanceStore().listScreens();
  assert.equal(screens.length, 4);
  const gate = screens.find((s) => s.name === "Gate 1")!;
  assert.equal(gate.permitRef, "P-9");
  assert.equal(gate.ownerOrganizationId, owner.organizationId);

  const again = await bulkScreens(owner, { csv: good });
  assert.equal(again.ready, false, "the same file twice would make duplicates");
  const fine = await bulkScreens(otherOwner, { csv: good });
  assert.equal(fine.ready, true, "another owner's screens don't clash");
});

test("an owner closes days, brands can't book them, and the days open again", async () => {
  const lobby = await listed("Lift Lobby");
  await assert.rejects(closeDays(brand, lobby, { from: dayIn(5), to: dayIn(6) }), /Only the screen's owner/);
  await assert.rejects(closeDays(otherOwner, lobby, { from: dayIn(5), to: dayIn(6) }), /not one of yours/);
  await assert.rejects(closeDays(owner, lobby, { from: dayIn(-2), to: dayIn(1) }), /passed/);
  await assert.rejects(closeDays(owner, lobby, { from: dayIn(6), to: dayIn(5) }), /on or after/);
  await assert.rejects(closeDays(owner, lobby, { from: "next week" }), /like 2027-01-20/);
  await assert.rejects(closeDays(owner, lobby, { from: dayIn(2), to: dayIn(500) }), /at most a year/);

  const block = await closeDays(owner, lobby, { from: dayIn(5), to: dayIn(6), note: "Mall repainting" });
  await assert.rejects(closeDays(owner, lobby, { from: dayIn(6), to: dayIn(8) }), /already closed/);
  await assert.rejects(submitAd(brand, { title: "Sale", dataUrl: png(), screens: [lobby], validFrom: inDays(4), validTo: inDays(7) }), (error: { code?: string }) => error.code === "SCREEN_CLOSED");
  const before = await submitAd(brand, { title: "Before", dataUrl: png("b"), screens: [lobby], validFrom: inDays(1), validTo: inDays(3) });
  assert.equal(before.status, "waiting");
  await assert.rejects(closeDays(owner, lobby, { from: dayIn(2), to: dayIn(2) }), (error: { code?: string }) => error.code === "DAYS_BOOKED");

  const month = dayIn(5).slice(0, 7);
  const calendar = await screenCalendar(owner, lobby, month);
  const fifth = calendar.days.find((d) => d.date === dayIn(5))!;
  assert.equal(fifth.closed?.note, "Mall repainting");
  assert.deepEqual(calendar.blocks.map((b) => [b.from, b.to]), [[dayIn(5), dayIn(6)]]);
  await assert.rejects(screenCalendar(brand, lobby, month), /not one of yours/);
  const teamView = await screenCalendar(team, lobby, month);
  assert.equal(teamView.days.length, calendar.days.length);

  await openDays(owner, lobby, block.id);
  const later = await submitAd(brand, { title: "Later", dataUrl: png("l"), screens: [lobby], validFrom: inDays(5), validTo: inDays(6) });
  assert.equal(later.status, "waiting");
});

test("brands see which days are free, some or full, without other brands' details", async () => {
  const lobby = await listed("Lift Lobby");
  const road = await listed("Bridge Screen");
  await paidAd([lobby], inDays(3), inDays(4), "Taken");
  await closeDays(owner, road, { from: dayIn(10), to: dayIn(10), note: "Private event for Acme" });
  await assert.rejects(availabilityFor(owner, { screens: [lobby] }), /for brands/);
  await assert.rejects(availabilityFor(brand, { screens: [] }), /at least one/);

  const months = [...new Set([dayIn(3), dayIn(10), dayIn(20)].map((d) => d.slice(0, 7)))];
  const days = (await Promise.all(months.map((month) => availabilityFor(brand, { screens: [lobby, road], month })))).flatMap((r) => r.days);
  const on = (date: string) => days.find((d) => d.date === date)!;
  assert.equal(on(dayIn(3)).state, "some");
  assert.deepEqual(on(dayIn(3)).notFree, ["Lift Lobby"]);
  assert.equal(on(dayIn(10)).state, "some");
  assert.deepEqual(on(dayIn(10)).notFree, ["Bridge Screen"]);
  assert.equal(on(dayIn(20)).state, "free");
  assert.ok(days.filter((d) => d.date < dayIn(0)).every((d) => d.state === "past"));
  assert.ok(!JSON.stringify(days).includes("Acme"), "an owner's note never reaches brands");
  assert.ok(!JSON.stringify(days).includes("Taken"), "another brand's ad never shows");

  const single = await availabilityFor(brand, { screens: [lobby], month: dayIn(3).slice(0, 7) });
  assert.equal(single.days.find((d) => d.date === dayIn(3))!.state, "full");
});

test("one request counts the free screens on each day, for the date picker and the public site", async () => {
  const lobby = await listed("Lift Lobby");
  const road = await listed("Bridge Screen", 500, 2);
  const hidden = await listed("Paused Screen");
  await setListing(owner, hidden, { dailyAed: 500, slots: 1, paused: true });
  await paidAd([lobby], inDays(3), inDays(4), "Taken");
  await closeDays(owner, road, { from: dayIn(10), to: dayIn(10), note: "Private event for Acme" });

  // Asking is checked: real dates, in order, not too long, not too many screens.
  await assert.rejects(freeScreensByDay({ from: "soon", to: dayIn(2) }), (e: { code?: string }) => e.code === "DATES_INVALID");
  await assert.rejects(freeScreensByDay({ from: dayIn(5), to: dayIn(2) }), (e: { code?: string }) => e.code === "DATES_INVALID");
  await assert.rejects(freeScreensByDay({ from: dayIn(1), to: dayIn(1 + MAX_FREE_RANGE_DAYS) }), (e: { code?: string }) => e.code === "DATES_TOO_LONG");
  await assert.rejects(freeScreensByDay({ from: dayIn(900), to: dayIn(901) }), (e: { code?: string }) => e.code === "DATES_OUT_OF_RANGE");
  await assert.rejects(freeScreensByDay({ from: dayIn(1), screens: Array.from({ length: 401 }, (_, i) => `scr-${i}`) }), (e: { code?: string }) => e.code === "SCREENS_TOO_MANY");
  const longest = await freeScreensByDay({ from: dayIn(1), to: dayIn(MAX_FREE_RANGE_DAYS) });
  assert.equal(longest.days.length, MAX_FREE_RANGE_DAYS);

  const reply = await freeScreensByDay({ from: dayIn(2), to: dayIn(11) });
  // Only screen ids and whole counts come back: no prices, bookings, owners or notes.
  assert.deepEqual(Object.keys(reply).sort(), ["days", "free", "from", "full", "to", "today", "total"]);
  assert.deepEqual(Object.keys(reply.days[0]!).sort(), ["date", "free", "past"]);
  const text = JSON.stringify(reply);
  for (const secret of ["Acme", "Taken", "Marina Mall", "500", "dailyAed", "latitude", "owner"]) assert.ok(!text.includes(secret), `${secret} stays private`);
  assert.equal(reply.total, 2, "a paused screen is not counted");
  const on = (date: string) => reply.days.find((d) => d.date === date)!.free;
  assert.equal(on(dayIn(2)), 2);
  assert.equal(on(dayIn(3)), 1, "the lobby's one slot is taken");
  assert.equal(on(dayIn(10)), 1, "the bridge is closed that day");
  assert.deepEqual(reply.free, [], "neither is free on every day");
  assert.deepEqual(reply.full.sort(), [lobby, road].sort());

  const later = await freeScreensByDay({ from: dayIn(20), to: dayIn(21), screens: `${lobby},${hidden}` });
  assert.deepEqual(later.free, [lobby], "a list of ids narrows the count, and only bookable screens count");
  assert.equal((await freeScreensByDay({ from: dayIn(20), country: "SA" })).total, 0);

  await assert.rejects(freeDaysFor(owner, { from: dayIn(2) }), /for brands/);
  assert.equal((await freeDaysFor(brand, { from: dayIn(3), to: dayIn(3), screens: [lobby, road] })).days[0]!.free, 1);
});

test("a refund before the ad starts cancels it, frees the screen and pays the owner nothing", async () => {
  const lobby = await listed("Lift Lobby", 1000);
  const ad = await paidAd([lobby], inDays(5), inDays(8));
  await assert.rejects(requestRefund(owner, ad.invoiceId, { reason: "cancel" }), /Only the brand/);
  await assert.rejects(requestRefund(otherBrand, ad.invoiceId, { reason: "cancel" }), /not found/);
  await assert.rejects(requestRefund(brand, ad.invoiceId, { reason: "other", note: "bad" }), /Say what went wrong/);

  const estimate = await refundEstimate(brand, ad.invoiceId);
  assert.equal(estimate.beforeStart, true);
  const invoice = (await recordStore().get<{ totalAed: number }>("invoice", ad.invoiceId))!;
  assert.equal(estimate.suggestedAed, invoice.data.totalAed, "before the start, all of it comes back");

  const asked = await requestRefund(brand, ad.invoiceId, { reason: "cancel", note: "Launch moved" });
  assert.equal(asked.status, "open");
  await assert.rejects(requestRefund(brand, ad.invoiceId, { reason: "cancel" }), /already asked/);
  assert.equal((await listRefunds(brand)).length, 1);
  assert.equal((await listRefunds(otherBrand)).length, 0);
  assert.equal((await listRefunds(team)).length, 1);
  await assert.rejects(listRefunds(owner), /brands and the ORKIVA team/);
  await assert.rejects(decideRefund(brand, asked.id, { decision: "approve" }), /Only the ORKIVA team/);

  const approved = await decideRefund(team, asked.id, { decision: "approve" });
  assert.equal(approved.status, "approved");
  assert.equal(approved.data.decision?.amountAed, invoice.data.totalAed);
  assert.match(String(approved.data.decision?.creditNoteNumber), /CN/);
  await assert.rejects(decideRefund(team, asked.id, { decision: "refuse", note: "changed my mind" }), /already approved/);

  const submission = (await recordStore().get("submission", ad.submissionId))!;
  assert.equal(submission.status, "cancelled");
  const earnings = await ownerEarnings(owner);
  assert.equal(earnings.totals.grossAed, 0, "the owner earns nothing for an ad that never ran");
  const rebooked = await submitAd(brand, { title: "Rebooked", dataUrl: png("r"), screens: [lobby], validFrom: inDays(5), validTo: inDays(8) });
  assert.equal(rebooked.status, "waiting", "the days are free again");
  await assert.rejects(requestRefund(brand, ad.invoiceId, { reason: "cancel" }), /already been given back/);
});

test("a refund on a running ad gives back the whole days left and stops it on every screen", async () => {
  const lobby = await listed("Lift Lobby", 1000);
  const road = await listed("Bridge Screen", 500);
  const ad = await paidAd([lobby, road], new Date(startedAt - 3_600_000).toISOString(), inDays(10));
  const estimate = await refundEstimate(brand, ad.invoiceId);
  assert.equal(estimate.beforeStart, false);
  assert.equal(estimate.lines.length, 2);
  assert.ok(estimate.lines.every((line) => line.unusedDays >= 8 && line.unusedDays <= 10));
  assert.ok(estimate.suggestedAed > 0 && estimate.suggestedAed < estimate.remaining);

  const asked = await requestRefund(brand, ad.invoiceId, { reason: "cancel" });
  await assert.rejects(decideRefund(team, asked.id, { decision: "approve", amountAed: estimate.remaining + 100 }), /At most/);
  await decideRefund(team, asked.id, { decision: "approve" });
  const invoice = (await recordStore().get<{ paused?: Record<string, { unusedDays: number }> }>("invoice", ad.invoiceId))!;
  assert.deepEqual(Object.keys(invoice.data.paused ?? {}).sort(), [lobby, road].sort());
  const earnings = await ownerEarnings(owner);
  assert.ok(earnings.totals.grossAed > 0 && earnings.totals.grossAed < 1500 * 10, "the owner keeps only the days that ran");
  await assert.rejects(requestRefund(brand, ad.invoiceId, { reason: "cancel" }), /no whole days left|nothing left|already been given back/);
  // The refund already gave these days back, so a per-screen credit note can't give them back again.
  await assert.rejects(issueCreditNote(team, ad.invoiceId, { screenId: lobby }), /already issued/);
});

test("the team can refuse a refund with a reason, and an unpaid bill can't ask", async () => {
  const lobby = await listed("Lift Lobby");
  const sent = await submitAd(brand, { title: "Unpaid", dataUrl: png("u"), screens: [lobby], validFrom: inDays(2), validTo: inDays(4) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const unpaid = (await listInvoices(brand)).find((row) => row.data.submissionId === sent.id)!;
  await assert.rejects(requestRefund(brand, unpaid.id, { reason: "cancel" }), /isn't paid yet|only for paid/i);

  const ad = await paidAd([lobby], inDays(6), inDays(7), "Paid");
  const asked = await requestRefund(brand, ad.invoiceId, { reason: "not_shown", note: "The screen was dark on the first day" });
  assert.equal(asked.data.suggestedAed, null);
  await assert.rejects(decideRefund(team, asked.id, { decision: "refuse" }), /Say why/);
  await assert.rejects(decideRefund(team, asked.id, { decision: "approve" }), /above zero/, "a non-cancel refund needs an amount");
  const refused = await decideRefund(team, asked.id, { decision: "refuse", note: "Play logs show it ran" });
  assert.equal(refused.status, "refused");
  const again = await requestRefund(brand, ad.invoiceId, { reason: "other", note: "Asking again with photos" });
  const partial = await decideRefund(team, again.id, { decision: "approve", amountAed: 100 });
  assert.equal(partial.data.decision?.amountAed, 100);
  const submission = (await recordStore().get("submission", ad.submissionId))!;
  assert.notEqual(submission.status, "cancelled", "a partial refund doesn't stop the ad");
});
