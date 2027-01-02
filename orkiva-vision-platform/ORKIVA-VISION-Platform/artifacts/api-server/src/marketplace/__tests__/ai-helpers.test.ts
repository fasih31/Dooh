import { test, beforeEach } from "node:test";
import { acceptPermit } from "./support/permits";
import assert from "node:assert/strict";
import { mergeAsk, readBriefWithRules } from "../planner";
import { deflateRawSync } from "node:zlib";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { registerScreen, reviewPermit, uaeToday } from "../../governance/service";
import { recordStore, setRecordStoreForTests } from "../records";
import { decideSubmission, submitAd } from "../submissions";
import { getListing, listInvoices, payInvoice, setListing, type Invoice } from "../commerce";
import { closeDays, dayStart } from "../availability";
import { swapsFor } from "../swaps";
import { checkInvoicePlays, refundCheck } from "../refund-check";
import { requestRefund } from "../refunds";
import { bulkScreens } from "../bulk-screens";
import {
  guessDelimiter, matchHeader, readCountry, readDate, readFormat, readHours, readLength, readNumber, readPrice, readSize, readTime, readUpload,
} from "../file-reader";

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
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-other", name: "Omar", role: "Campaign Manager", portal: "advertiser", organizationId: "org-other", organizationName: "Other Brand" });
const team = session({ sub: "usr-admin", name: "Ava", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
const DAY = 86_400_000;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * DAY).toISOString();
const dayIn = (days: number) => uaeToday(new Date(startedAt + days * DAY));
/** Midnight UAE time at the start of the day `days` from now. */
const midnightIn = (days: number) => new Date(dayStart(dayIn(days), "AE")).toISOString();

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

async function listed(name: string, area: string, listing: Record<string, unknown>, country = "AE") {
  const made = await registerScreen(owner, { name, area, venue: "Mall", country, permitRef: "P-1", permitExpiresOn: dayIn(300) }, false);
  await acceptPermit(made.screen.id);
  await setListing(owner, made.screen.id, { slots: 1, ...listing, country });
  return made.screen.id;
}

async function paidAd(screens: string[], from: string, to: string, title = "Winter sale") {
  const sent = await submitAd(brand, { title, dataUrl: png(title), screens, validFrom: from, validTo: to });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const invoice = (await listInvoices(brand)).find((row) => row.data.submissionId === sent.id)!;
  await payInvoice(brand, invoice.id);
  return { submissionId: sent.id, invoiceId: invoice.id };
}

// ------------------------------------------------------------------ busy-day swaps

test("busy-day swaps offer the nearest free dates and similar free screens nearby", async () => {
  const gate = await listed("Marina Gate", "Dubai Marina", { dailyAed: 500, latitude: 25.08, longitude: 55.14 });
  const walk = await listed("Marina Walk", "Dubai Marina", { dailyAed: 450, latitude: 25.081, longitude: 55.141 });
  const jlt = await listed("JLT Cluster", "JLT", { dailyAed: 900, latitude: 25.07, longitude: 55.145 });
  const far = await listed("Deira Souk", "Deira", { dailyAed: 500, latitude: 25.27, longitude: 55.31 });
  const poster = await listed("Marina Poster", "Dubai Marina", { dailyAed: 500, latitude: 25.0805, longitude: 55.1405, format: "printed" });
  const riyadh = await listed("Olaya Tower", "Olaya", { dailyAed: 500, latitude: 24.69, longitude: 46.68 }, "SA");

  await assert.rejects(swapsFor(owner, { screens: [gate], validFrom: inDays(6), validTo: inDays(7) }), /for brands/);
  await assert.rejects(swapsFor(brand, { screens: [], validFrom: inDays(6), validTo: inDays(7) }), /at least one screen/);
  await assert.rejects(swapsFor(brand, { screens: [gate], validFrom: inDays(7), validTo: inDays(6) }), /start and an end/);

  const free = await swapsFor(otherBrand, { screens: [gate], validFrom: inDays(6), validTo: inDays(7) });
  assert.equal(free.fits, true, "nothing to swap when the dates are free");

  await paidAd([gate], inDays(5), inDays(8));
  const busy = await swapsFor(otherBrand, { screens: [gate], validFrom: inDays(6), validTo: inDays(7) });
  assert.equal(busy.fits, false);
  assert.match(busy.problem!, /fully booked/);
  assert.ok(busy.dates.length >= 2, "at least two other date windows");
  assert.deepEqual(busy.dates.slice(0, 2).map((d) => Math.abs(d.shiftDays)), [2, 2], "the nearest free windows come first");
  assert.ok(busy.dates.every((d) => Date.parse(d.validTo) - Date.parse(d.validFrom) === DAY), "same length as the brand picked");
  assert.ok(busy.dates.every((d) => d.totalAed > 0 && d.currency === "AED"));

  assert.equal(busy.swaps.length, 1);
  const options = busy.swaps[0]!.options.map((o) => o.id);
  assert.equal(options[0], walk, "the closest, most alike screen first");
  assert.ok(options.includes(jlt), "a nearby screen in another area counts");
  assert.ok(!options.includes(far), "too far away");
  assert.ok(!options.includes(poster), "a printed board is not a swap for a digital screen");
  assert.ok(!options.includes(riyadh), "another country is never offered");
  const first = busy.swaps[0]!.options[0]!;
  assert.ok(first.reasons.some((r) => /Same area/.test(r)));
  assert.ok(first.reasons.some((r) => /Costs AED 50 less a day/.test(r)));
  assert.ok(!JSON.stringify(busy).includes("Northstar"), "never says who booked the screen");

  // A screen the owner closed on those days is not offered either.
  await closeDays(owner, walk, { from: dayIn(6), to: dayIn(7), note: "Private event" });
  const closed = await swapsFor(otherBrand, { screens: [gate], validFrom: inDays(6), validTo: inDays(7) });
  assert.ok(!closed.swaps[0]!.options.some((o) => o.id === walk));
  assert.ok(!JSON.stringify(closed).includes("Private event"), "never shows the owner's note");
});

// ------------------------------------------------------------------ refund checker

test("the refund checker finds dark and short days in the play records and suggests an amount", async () => {
  const one = await listed("Lift Lobby", "Dubai Marina", { dailyAed: 500, slots: 6 });
  const two = await listed("Food Court", "Dubai Marina", { dailyAed: 300, slots: 6 });
  const ad = await paidAd([one, two], midnightIn(1), midnightIn(6));
  const invoice = (await recordStore().get<Invoice>("invoice", ad.invoiceId))!;
  const tid = (await governanceStore().listApprovals()).find((a) => a.claims.permitRef === ad.submissionId)!.tid;

  // Five whole days. Lift Lobby is dark on day 3; Food Court plays only 4 times on day 4.
  const drafts = [];
  for (let d = 1; d <= 5; d++) {
    const noon = dayStart(dayIn(d), "AE") + 12 * 3_600_000;
    for (const [screen, plays] of [[one, d === 3 ? 0 : 20], [two, d === 4 ? 4 : 20]] as const) {
      for (let i = 0; i < plays; i++) {
        drafts.push({ screenId: screen, tid, creativeSha256: "a".repeat(64), playedAt: new Date(noon + i * 60_000).toISOString(), durationMs: 10_000, outcome: "played" as const, reason: null, recordedAt: new Date(noon).toISOString() });
      }
    }
  }
  await governanceStore().appendLedger(drafts);

  const after = new Date(dayStart(dayIn(7), "AE"));
  const check = await checkInvoicePlays(invoice.data, after);
  const lobby = check.screens.find((s) => s.screenId === one)!;
  const court = check.screens.find((s) => s.screenId === two)!;
  assert.deepEqual(lobby.darkDays, [dayIn(3)]);
  assert.deepEqual(lobby.shortDays, []);
  assert.deepEqual(court.shortDays, [dayIn(4)]);
  assert.equal(lobby.daysChecked, 5);
  assert.equal(court.usualPlays, 20);
  const grossUp = (net: number) => Math.round(net * (1 + (invoice.data.brandFeeRate ?? 0)) * (1 + (invoice.data.vatRate ?? 0)) * 100) / 100;
  assert.equal(lobby.suggestedAed, grossUp(500));
  assert.equal(court.suggestedAed, grossUp(150), "half of a short day");
  assert.equal(check.suggestedAed, Math.round((grossUp(500) + grossUp(150)) * 100) / 100);
  assert.match(check.summary, /1 screen day with no plays and 1 short day, out of 10 checked/);

  // Halfway through, only the days that have passed are judged.
  const midway = await checkInvoicePlays(invoice.data, new Date(dayStart(dayIn(3), "AE")));
  assert.equal(midway.screens[0]!.daysChecked, 2);
  assert.equal(midway.suggestedAed, 0);

  // A screen paused before its dark day isn't judged after the pause: those days were already given back.
  const paused = { ...invoice.data, paused: { [one]: { at: midnightIn(2), by: "Ava", auto: false, unusedDays: 4, unusedAed: 2000, refundAed: 0, reason: "Weak" } } };
  const pausedCheck = await checkInvoicePlays(paused, after);
  assert.deepEqual(pausedCheck.screens.find((s) => s.screenId === one)!.darkDays, []);
  assert.equal(pausedCheck.screens.find((s) => s.screenId === one)!.pausedOn, dayIn(2));

  // The team reads it for a request; brands and owners can't.
  const request = await requestRefund(brand, ad.invoiceId, { reason: "not_shown", note: "Lift Lobby looked off on one of the days" });
  await assert.rejects(refundCheck(brand, request.id), /Only the ORKIVA team/);
  await assert.rejects(refundCheck(owner, request.id), /Only the ORKIVA team/);
  const now = await refundCheck(team, request.id);
  assert.equal(now.requestId, request.id);
  assert.match(now.summary, /No whole day/);
  assert.equal(now.suggestedAed, 0);
  await assert.rejects(refundCheck(team, "rf-nothing"), /not found/);
});

// ------------------------------------------------------------------ smart file reader

test("the file reader understands owners' own column names, units, dates and places", () => {
  assert.deepEqual(matchHeader("Screen Name (English)"), { field: "name", how: "exact" });
  assert.deepEqual(matchHeader("Screen name in English"), { field: "name", how: "similar" });
  assert.deepEqual(matchHeader("Lattitude"), { field: "latitude", how: "similar" });
  assert.deepEqual(matchHeader("Daily Rate"), { field: "dailyAed", how: "exact" });
  assert.equal(matchHeader("السعر اليومي")?.field, "dailyAed");
  assert.equal(matchHeader("اسم الشاشة")?.field, "name");
  assert.equal(matchHeader("Weekly rate (SAR)")?.field, "weeklyPrice");
  assert.equal(matchHeader("Notes"), null);

  assert.equal(readNumber("1,200"), 1200);
  assert.equal(readNumber("1.200,50"), 1200.5);
  assert.equal(readNumber("١٬٢٠٠"), 1200);
  assert.equal(readNumber("1.5k"), 1500);
  assert.deepEqual(readPrice("AED 8,400 per week", "dailyAed"), { perDay: 1200, currency: "AED", period: "week", changed: true });
  assert.equal(readPrice("30000", "monthlyPrice")!.perDay, 1000);
  assert.equal(readPrice("900 ر.س", "dailyAed")!.currency, "SAR");
  assert.equal(readPrice("$300", "dailyAed")!.currency, "OTHER");

  assert.equal(readLength("20 ft")!.metres, 6.1);
  assert.equal(readLength("600")!.metres, 6);
  assert.equal(readLength("4", "width (ft)")!.metres, 1.22);
  assert.deepEqual(readSize("6 x 3 m"), { width: { metres: 6, from: null }, height: { metres: 3, from: null } });
  assert.equal((readSize("20ft x 10ft") as { width: { metres: number } }).width.metres, 6.1);
  assert.deepEqual(readSize("1920x1080"), { resolution: "1920x1080" });

  assert.deepEqual(readDate("30/06/2027"), { iso: "2027-06-30", note: null });
  assert.deepEqual(readDate("06/30/2027"), { iso: "2027-06-30", note: "read month first" });
  assert.deepEqual(readDate("05/06/2027"), { iso: "2027-06-05", note: "read day first" });
  assert.equal(readDate("30 Jun 2027")!.iso, "2027-06-30");
  assert.equal(readDate("June 30, 2027")!.iso, "2027-06-30");
  assert.equal(readDate("46568")!.iso, "2027-06-30");
  assert.equal(readDate("31/02/2027"), null);

  assert.equal(readTime("8am"), "08:00");
  assert.equal(readTime("11:30 pm"), "23:30");
  assert.equal(readTime("0800"), "08:00");
  assert.deepEqual(readHours("8am - 11pm"), { from: "08:00", to: "23:00" });
  assert.equal(readHours("24/7"), "all_day");
  assert.deepEqual(readCountry("Riyadh"), { country: "SA", fromCity: true });
  assert.deepEqual(readCountry("U.A.E."), { country: "AE", fromCity: false });
  assert.equal(readCountry("قطر")!.country, "QA");
  assert.equal(readFormat("LED screen"), "digital");
  assert.equal(readFormat("Static billboard"), "printed");
  assert.equal(readFormat("hologram"), null);

  assert.equal(guessDelimiter("a;b;c\n1;2,5;3")[0], ";");
  assert.equal(guessDelimiter("a\tb\tc\n1\t2\t3")[0], "\t");
  assert.throws(() => readUpload({ file: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0, 0]).toString("base64"), fileName: "old.xls" }), /old Excel/);
  assert.throws(() => readUpload({ file: "not base64 !!" }), /didn't arrive whole/);
  assert.throws(() => readUpload({}), /Choose a CSV or Excel file/);
});

const b64 = (text: string) => Buffer.from(text, "utf8").toString("base64");

test("a messy owner file with a title row, semicolons, weekly prices and feet is read and imported", async () => {
  const messy = [
    "Gulf Screens inventory;;;;;;;;",
    "",
    "Screen Name;Neighbourhood;Weekly Rate (AED);Size (ft);Operating Hours;Licence No;Licence Expiry;GPS;Notes",
    `Mall Gate;Dubai Marina;8.400;20 x 10;8am - 11pm;P-77;${dayIn(200).split("-").reverse().join("/")};25.08, 55.14;by the escalator`,
    "Olaya Board;Olaya, Riyadh;SAR 6,300;12x6;24/7;;;24.69 46.68;",
  ].join("\n");
  const checked = await bulkScreens(owner, { file: `data:text/csv;base64,${b64(messy)}`, fileName: "inventory.csv" });
  assert.equal(checked.ready, true, JSON.stringify(checked.rows));
  assert.equal(checked.understood.readAs, "Text split by semicolons");
  assert.equal(checked.understood.headerRow, 2);
  assert.equal(checked.understood.skippedRows, 1);
  assert.deepEqual(checked.understood.columns.map((c) => c.label), ["Screen name", "Area", "Price per week", "Width and height", "Hours on", "Permit number", "Permit expiry", "Latitude and longitude"]);
  assert.match(checked.ignored!, /Notes/);
  const gate = checked.rows[0]!;
  assert.equal(gate.row, 3);
  assert.ok(gate.read.some((r) => /read as 1,200 a day/.test(r)), gate.read.join(" | "));
  assert.ok(gate.read.some((r) => /read as 6.1 x 3.05 m/.test(r)), gate.read.join(" | "));
  const olaya = checked.rows[1]!;
  assert.ok(olaya.read.some((r) => /Saudi Arabia/.test(r)), olaya.read.join(" | "));

  const done = await bulkScreens(owner, { file: b64(messy), fileName: "inventory.csv", dryRun: false });
  assert.equal(done.added.length, 2);
  const screens = await governanceStore().listScreens();
  const mall = screens.find((s) => s.name === "Mall Gate")!;
  assert.equal(mall.permitRef, "P-77");
  assert.equal(mall.permitExpiresOn, dayIn(200));
  const mallListing = (await getListing(mall.id))!.data;
  assert.equal(mallListing.dailyAed, 1200);
  assert.equal(mallListing.details?.widthM, 6.1);
  assert.deepEqual(mallListing.details?.openHours, { start: "08:00", end: "23:00" });
  assert.equal(mallListing.latitude, 25.08);
  const saudi = screens.find((s) => s.name === "Olaya Board")!;
  const saudiListing = (await getListing(saudi.id))!.data;
  assert.equal(saudiListing.country, "SA");
  assert.equal(saudiListing.dailyAed, 900);

  // A price in the wrong currency for the country is a problem, not a guess.
  const wrong = await bulkScreens(owner, { csv: "name,area,country,price\nDoha Wall,West Bay,Qatar,AED 500" });
  assert.equal(wrong.ready, false);
  assert.match(wrong.rows[0]!.problems.join(" "), /priced in QAR/);
});

/** A small .xlsx made by hand: one sheet with shared and inline strings and a number. */
function xlsx(rows: Array<Array<string | number>>) {
  const shared: string[] = [];
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const sheetRows = rows.map((row, r) => `<row r="${r + 1}">${row.map((cell, c) => {
    const ref = `${String.fromCharCode(65 + c)}${r + 1}`;
    if (typeof cell === "number") return `<c r="${ref}"><v>${cell}</v></c>`;
    if (r === 0) { shared.push(cell); return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`; }
    return `<c r="${ref}" t="inlineStr"><is><t>${escape(cell)}</t></is></c>`;
  }).join("")}</row>`).join("");
  const files: Record<string, string> = {
    "xl/workbook.xml": '<workbook xmlns:r="r"><sheets><sheet name="Screens" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml": `<sst>${shared.map((s) => `<si><t>${escape(s)}</t></si>`).join("")}</sst>`,
    "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheetRows}</sheetData></worksheet>`,
  };
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, "utf8");
    const packed = deflateRawSync(raw);
    const nameBytes = Buffer.from(name, "utf8");
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(nameBytes.length, 28); entry.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

test("an Excel file is read from its first sheet, with Arabic headers and an Excel date", async () => {
  const serial = Math.round((Date.parse(`${dayIn(200)}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / DAY);
  const file = xlsx([
    ["اسم الشاشة", "المنطقة", "السعر اليومي", "نوع الشاشة", "رقم التصريح", "تاريخ انتهاء التصريح"],
    ["Marina Mall LED", "Dubai Marina", 750, "LED", "P-12", serial],
    ["Bridge Banner", "Al Barsha", "AED 400", "Static billboard", "", ""],
  ]);
  const checked = await bulkScreens(owner, { file: file.toString("base64"), fileName: "screens.xlsx" });
  assert.equal(checked.ready, true, JSON.stringify(checked.rows));
  assert.equal(checked.understood.readAs, 'Excel sheet "Screens"');
  assert.deepEqual(checked.rows.map((r) => r.name), ["Marina Mall LED", "Bridge Banner"]);
  assert.ok(checked.rows[0]!.read.some((r) => /Excel date/.test(r)));
  const done = await bulkScreens(owner, { file: file.toString("base64"), fileName: "screens.xlsx", dryRun: false });
  assert.equal(done.added.length, 2);
  const banner = (await governanceStore().listScreens()).find((s) => s.name === "Bridge Banner")!;
  assert.equal((await getListing(banner.id))!.data.details?.format, "printed");
  assert.equal((await governanceStore().listScreens()).find((s) => s.name === "Marina Mall LED")!.permitExpiresOn, dayIn(200));

  // A broken zip is refused plainly.
  await assert.rejects(bulkScreens(owner, { file: Buffer.concat([file.subarray(0, 40), Buffer.alloc(10)]).toString("base64"), fileName: "screens.xlsx" }), /couldn't be read/);
});


test("model-only campaign budget, currency, territory and dates never override rules", () => {
 const rules = readBriefWithRules("Launch new product", null, new Date("2026-12-01T00:00:00Z"));
 const model = { product:"A product", ageMin:null, ageMax:null, interests:[], places:[], country:"SA", budget:9876543, budgetCurrency:"SAR", days:300, startOn:"2027-10-03", cities:["Riyadh"], notForMinors:null };
 const merged = mergeAsk(rules, model, "Launch new product", null);
 assert.equal(merged.budget, rules.budget);
 assert.equal(merged.country, rules.country);
 assert.equal(merged.days, rules.days);
 assert.equal(merged.startOn, rules.startOn);
 assert.deepEqual(merged.cities, rules.cities);
 assert.equal(mergeAsk(rules, {...model, places:null} as unknown as typeof model, "Launch new product", null), rules);
});
