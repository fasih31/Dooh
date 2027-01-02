import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests, governanceStore } from "../../governance/store";
import { localDate } from "../availability";
import { manifestFor, pullApproval, registerScreen, reviewPermit } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { setProofStoreForTests } from "../proof-store";
import { cancelSubmission, decideSubmission, submitAd } from "../submissions";
import { listInvoices, payInvoice, quoteFor, setListing } from "../commerce";
import { advanceInstall, artworkFor, listInstalls, proofPhoto } from "../installs";
import { countsAsPerson, destinationFor, follow, linkResults, linkResultsCsv, qrFor, qrRows, readLandingUrl, setLinkSecretForTests } from "../links";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["PUBLIC_SITE_URL"] = "https://digital.orkiva.example";
setLinkSecretForTests("test-secret");

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-publisher", name: "Owner", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const otherOwner = session({ sub: "usr-other", role: "Publisher Operations User", portal: "publisher", organizationId: "org-desert", organizationName: "Desert Screens" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
const otherBrand = session({ sub: "usr-smb", role: "Campaign Manager", portal: "advertiser", organizationId: "org-harbor", organizationName: "Harbor Coffee" });
const team = session({ sub: "usr-admin", name: "Admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });

const pngOf = (text: string) => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(text)]).toString("base64")}`;
const png = pngOf("artwork");
const webm = `data:video/webm;base64,${Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3]).toString("base64")}`;
const startedAt = Date.now();
const inDays = (days: number) => new Date(startedAt + days * 86_400_000).toISOString();
const phone = { address: "203.0.113.7", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1", method: "GET" };

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  setProofStoreForTests(null);
});

async function screen(by = owner, area = "Dubai Marina") {
  const { screen: s } = await registerScreen(by, { name: `Board ${area}`, area, venue: "Highway", permitRef: "P-1", permitExpiresOn: inDays(300).slice(0, 10) }, false);
  await reviewPermit(regulator, s.id, { decision: "accept" });
  return s;
}

async function decisionTid(submissionId: string) {
  const { recordStore } = await import("../records");
  return (await recordStore().get<{ decision?: { tid?: string } }>("submission", submissionId))?.data.decision?.tid;
}

async function printedBoard(by = owner, area = "Dubai Marina") {
  const s = await screen(by, area);
  await setListing(by, s.id, { dailyAed: 500, slots: 6, format: "printed", printAed: 1200, minDays: 7, leadDays: 3, lit: true, latitude: 25.08, longitude: 55.14, widthM: 12, heightM: 4 });
  return s;
}

test("a printed board shows one poster, all day, for at least its shortest booking, after its lead time", async () => {
  const s = await printedBoard();
  const listing = (await governanceStore().getScreen(s.id))!;
  assert.ok(listing);
  await assert.rejects(quoteFor(brand, { screens: [s.id], validFrom: inDays(1), validTo: inDays(10) }), /needs 3 days to print/);
  await assert.rejects(quoteFor(brand, { screens: [s.id], validFrom: inDays(4), validTo: inDays(8) }), /at least 7 days/);
  await assert.rejects(quoteFor(brand, { screens: [s.id], validFrom: inDays(4), validTo: inDays(14), dailyHours: { start: "08:00", end: "20:00" } }), /shows your poster all day/);
  const quote = await quoteFor(brand, { screens: [s.id], validFrom: inDays(4), validTo: inDays(14) });
  assert.equal(quote.days, 10);
  assert.equal(quote.subtotalAed, 500 * 10 + 1200, "ten days plus the one-off print and put-up charge");
  assert.equal(quote.lines[0]!.format, "printed");
  assert.equal(quote.lines[0]!.printAed, 1200);
  await assert.rejects(submitAd(brand, { title: "Video", dataUrl: webm, screens: [s.id], validFrom: inDays(4), validTo: inDays(14) }), /send a picture, not a video/);
  await assert.rejects(submitAd(brand, { title: "Moment", dataUrl: png, screens: [s.id], validFrom: inDays(4), validTo: inDays(14), moment: { action: "show", text: "it's above 35°C" } }), /moments and live text/);
  await submitAd(brand, { title: "Poster", dataUrl: png, screens: [s.id], validFrom: inDays(4), validTo: inDays(14) });
  await assert.rejects(submitAd(otherBrand, { title: "Clash", dataUrl: pngOf("other"), screens: [s.id], validFrom: inDays(10), validTo: inDays(20) }), /booked for some of those dates/);
});

test("a printed booking becomes a print job: paid, printed, put up with a photo, taken down with a photo", async () => {
  const s = await printedBoard();
  const sent = await submitAd(brand, { title: "Winter sale", dataUrl: png, screens: [s.id], validFrom: inDays(4), validTo: inDays(14) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const invoice = (await listInvoices(brand)).find((row) => row.data.submissionId === sent.id);
  assert.ok(invoice!.data.dueOn <= localDate(Date.parse(inDays(1)), "AE"), "paid early enough to print: start date less the 3 lead days");
  let [job] = await listInstalls(owner, sent.id);
  assert.equal(job!.status, "awaiting_payment");
  await assert.rejects(advanceInstall(owner, job!.id, { step: "printed" }), /hasn't paid yet/);
  await assert.rejects(artworkFor(owner, job!.id), /once the brand has paid/);
  assert.equal((await listInstalls(otherOwner, sent.id)).length, 0, "another owner sees nothing");
  assert.equal((await listInstalls(otherBrand, sent.id)).length, 0);
  assert.equal((await listInstalls(brand, sent.id)).length, 1, "the brand follows its own job");

  await payInvoice(brand, invoice!.id);
  [job] = await listInstalls(owner, sent.id);
  assert.equal(job!.status, "to_print");
  assert.equal((await artworkFor(owner, job!.id)).mime, "image/png");
  await assert.rejects(advanceInstall(brand, job!.id, { step: "printed" }), /Only the board's owner/);
  await advanceInstall(owner, job!.id, { step: "printed", note: "Vinyl 12x4" });
  await assert.rejects(advanceInstall(owner, job!.id, { step: "up" }), /Add a photo/);
  await assert.rejects(advanceInstall(owner, job!.id, { step: "up", photo: "data:image/png;base64,bm90LWEtcG5n" }), /isn't a real photo/);
  const up = await advanceInstall(owner, job!.id, { step: "up", photo: pngOf(`board-photo-1-${sent.id}`), latitude: 25.0801, longitude: 55.1402 });
  assert.equal(up.status, "up");
  assert.ok((up.data.steps.at(-1)!.distanceM ?? 999) < 50, "taken next to the board's pin");
  assert.equal(up.far, false);
  assert.equal(up.data.late, undefined, "up before the start");

  const photoId = up.data.steps.at(-1)!.photoId!;
  assert.equal((await proofPhoto(brand, photoId)).mime, "image/png", "the brand sees the proof");
  assert.ok(await proofPhoto(regulator, photoId), "so does the regulator of the country");
  assert.ok(await proofPhoto(team, photoId));
  await assert.rejects(proofPhoto(otherBrand, photoId), /not found/);
  await assert.rejects(proofPhoto(otherOwner, photoId), /not found/);
  await assert.rejects(advanceInstall(owner, job!.id, { step: "down", photo: pngOf(`board-photo-2-${sent.id}`) }), /runs until/);
});

test("one photo can prove only one job", async () => {
  const a = await printedBoard();
  const b = await printedBoard(owner, "Deira");
  const sent = await submitAd(brand, { title: "Two boards", dataUrl: png, screens: [a.id, b.id], validFrom: inDays(4), validTo: inDays(14) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  await payInvoice(brand, (await listInvoices(brand)).find((row) => row.data.submissionId === sent.id)!.id);
  const [one, two] = await listInstalls(owner, sent.id);
  await advanceInstall(owner, one!.id, { step: "up", photo: pngOf(`same-photo-${sent.id}`) });
  await assert.rejects(advanceInstall(owner, two!.id, { step: "up", photo: pngOf(`same-photo-${sent.id}`) }), /already used as proof/);
  await advanceInstall(owner, two!.id, { step: "up", photo: pngOf(`another-photo-${sent.id}`) });
});

test("cancelling an approved, unpaid printed ad stops its print job", async () => {
  const s = await printedBoard();
  const sent = await submitAd(brand, { title: "Stop", dataUrl: png, screens: [s.id], validFrom: inDays(4), validTo: inDays(14) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  await cancelSubmission(brand, sent.id);
  const [job] = await listInstalls(owner, sent.id);
  assert.equal(job!.status, "cancelled");
});

test("when the regulator pulls a printed ad, nothing more goes up and a poster that is up comes down at once", async () => {
  const s = await printedBoard();
  const sent = await submitAd(brand, { title: "Pulled", dataUrl: png, screens: [s.id], validFrom: inDays(4), validTo: inDays(14) });
  await decideSubmission(regulator, sent.id, { decision: "approve" });
  await payInvoice(brand, (await listInvoices(brand)).find((row) => row.data.submissionId === sent.id)!.id);
  let [job] = await listInstalls(owner, sent.id);
  await advanceInstall(owner, job!.id, { step: "up", photo: pngOf(`pulled-up-${sent.id}`) });
  [job] = await listInstalls(owner, sent.id);
  assert.equal(job!.canTakeDown, false, "not before the last day");
  await pullApproval(regulator, (await decisionTid(sent.id))!, "Breaks the content rules");
  [job] = await listInstalls(owner, sent.id);
  assert.equal(job!.pulled, true);
  assert.equal(job!.canTakeDown, true, "it comes down now");
  const down = await advanceInstall(owner, job!.id, { step: "down", photo: pngOf(`pulled-down-${sent.id}`) });
  assert.equal(down.status, "down");

  const other = await printedBoard(owner, "Jumeirah");
  const next = await submitAd(brand, { title: "Pulled early", dataUrl: png, screens: [other.id], validFrom: inDays(4), validTo: inDays(14) });
  await decideSubmission(regulator, next.id, { decision: "approve" });
  await payInvoice(brand, (await listInvoices(brand)).find((row) => row.data.submissionId === next.id)!.id);
  await pullApproval(regulator, (await decisionTid(next.id))!, "Breaks the content rules");
  const [early] = await listInstalls(owner, next.id);
  await assert.rejects(advanceInstall(owner, early!.id, { step: "printed" }), /approval for this ad was withdrawn/);
  await assert.rejects(advanceInstall(owner, early!.id, { step: "up", photo: pngOf(`pulled-early-${next.id}`) }), /approval for this ad was withdrawn/);
});

test("a website must be a public https address", () => {
  assert.equal(readLandingUrl(""), null);
  assert.equal(readLandingUrl("northstar.example/sale"), "https://northstar.example/sale");
  assert.throws(() => readLandingUrl("http://northstar.example"), /https/);
  assert.throws(() => readLandingUrl("https://user:pass@northstar.example"), /user name or password/);
  assert.throws(() => readLandingUrl("https://127.0.0.1/admin"), /public website/);
  assert.throws(() => readLandingUrl("https://localhost"), /public website/);
  assert.throws(() => readLandingUrl("javascript:alert(1)"), /https|address/);
  assert.throws(() => readLandingUrl("https://northstar.example:8443"), /port/);
});

test("each screen gets its own short link, live only after approval, counting each phone once", async () => {
  const a = await screen();
  const b = await screen(owner, "Deira");
  await setListing(owner, a.id, { dailyAed: 300, slots: 2 });
  await setListing(owner, b.id, { dailyAed: 300, slots: 2 });
  const sent = await submitAd(brand, { title: "Scan me", dataUrl: png, screens: [a.id, b.id], validFrom: inDays(0.01), validTo: inDays(5), landingUrl: "https://northstar.example/offer?x=1" });
  assert.equal(sent.data.links?.length, 2);
  assert.equal(sent.data.qrOnScreen, true);
  const [first, second] = sent.data.links!;
  assert.notEqual(first!.code, second!.code);
  assert.equal(await follow(first!.code, phone), null, "not live before the regulator approves");
  await assert.rejects(follow("bad/../code", phone).then((r) => { if (r === null) throw new Error("not found"); }), /not found/);

  await decideSubmission(regulator, sent.id, { decision: "approve" });
  const to = await follow(first!.code, phone);
  assert.ok(to);
  const url = new URL(to!);
  assert.equal(url.host, "northstar.example");
  assert.equal(url.searchParams.get("x"), "1", "the brand's own query stays");
  assert.equal(url.searchParams.get("utm_source"), "orkiva");
  assert.equal(url.searchParams.get("utm_campaign"), sent.id);
  assert.ok(url.searchParams.get("utm_content")!.startsWith(a.id));
  await follow(first!.code, phone);
  await follow(first!.code, { ...phone, address: "198.51.100.2" });
  await follow(first!.code, { ...phone, userAgent: "WhatsApp/2.23 A" });
  await follow(first!.code, { ...phone, address: "198.51.100.9", purpose: "prefetch" });
  await follow(second!.code, { ...phone, method: "HEAD" });

  const results = await linkResults(brand, sent.id);
  const firstRow = results.screens.find((row) => row.code === first!.code)!;
  assert.equal(firstRow.scans, 2, "two phones; the repeat, the link preview and the prefetch don't count");
  assert.equal(results.totalScans, 2);
  assert.ok(firstRow.link.endsWith(`/go/${first!.code}`));
  assert.match(linkResultsCsv(results), /Scans per 1000 views/);
  await assert.rejects(linkResults(otherBrand, sent.id), /not found/);
  await assert.rejects(linkResults(owner, sent.id), /for the brand/);
  assert.match(await qrFor(brand, first!.code), /^<svg/);
  assert.match(await qrFor(owner, first!.code), /^<svg/, "the screen's owner can print it");
  await assert.rejects(qrFor(otherOwner, first!.code), /not found/);

  // The digital screen draws its own code over the ad once paid.
  await payInvoice(brand, (await listInvoices(brand)).find((row) => row.data.submissionId === sent.id)!.id);
  const manifest = await manifestFor((await governanceStore().getScreen(a.id))!);
  assert.equal(manifest.items.length, 1);
  assert.ok(manifest.items[0]!.qr?.link.endsWith(`/go/${first!.code}`));
  assert.equal(manifest.items[0]!.qr!.rows.length, manifest.items[0]!.qr!.rows[0]!.length, "a square QR code");

  // The website was approved for the ad's own dates: after its last day the code stops there too.
  const lastMoment = new Date(Date.parse(sent.data.validTo) - 60_000);
  assert.ok(await follow(first!.code, { ...phone, method: "HEAD" }, lastMoment), "still forwards on the last day");
  assert.equal(await follow(first!.code, phone, new Date(Date.parse(sent.data.validTo) + 1_000)), null, "an ended ad's code goes nowhere");

  // Once the regulator pulls the ad, its codes stop working.
  const tid = (await decisionTid(sent.id))!;
  await pullApproval(regulator, tid, "Breaks the content rules");
  assert.equal(await follow(first!.code, { ...phone, address: "198.51.100.77" }), null, "a pulled ad's code goes nowhere");
  assert.equal((await linkResults(brand, sent.id)).live, false);
  assert.equal((await linkResults(brand, sent.id)).totalScans, 2, "the pulled scan wasn't counted");
});

test("link helpers", () => {
  assert.equal(countsAsPerson(phone), true);
  assert.equal(countsAsPerson({ ...phone, userAgent: "Googlebot/2.1" }), false);
  assert.equal(countsAsPerson({ ...phone, userAgent: "" }), false);
  const rows = qrRows("https://digital.orkiva.example/go/abcdefg");
  assert.ok(rows.length >= 21 && rows.every((row) => /^[01]+$/.test(row)));
  const dest = destinationFor({ submissionId: "sub-1", screenId: "scr-1", url: "https://brand.example/?utm_source=mine", createdAt: "" }, "Dubai Marina");
  assert.equal(new URL(dest).searchParams.get("utm_source"), "mine", "a brand's own utm tag wins");
  assert.equal(new URL(dest).searchParams.get("utm_content"), "scr-1-dubai-marina");
});
