import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen } from "../../governance/service";
import { permitsToCheck, readPermitDetails } from "../../governance/permits";
import { setRecordStoreForTests } from "../../marketplace/records";
import { readCompanyDocument, sendCompanyCheck } from "../../marketplace/company-checks";
import { documentText, scannedPages, stopOcr, westernDigits } from "../document-text";
import { authorityIn, companyNameIn, companyNumberIn, expiryIn, permitNumberIn } from "../document-fields";
import { textImage } from "./text-image";

// These tests run the real OCR engine on pictures of text drawn here.
process.env["ORKIVA_OCR"] = "on";
process.env["ORKIVA_COMPANY_CHECKS"] = "on";
after(() => stopOcr());
beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
});

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const owner = session({ sub: "usr-publisher", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });

const permitPhoto = textImage(["ROADS AND TRANSPORT AUTHORITY", "ADVERTISING PERMIT", "PERMIT NO: RTA-ADV-2026-00451", "VALID UNTIL: 30/06/2027"], 4, 2);
const licencePhoto = textImage(["DEPARTMENT OF ECONOMY AND TOURISM", "COMMERCIAL LICENSE", "TRADE NAME: MARINA MEDIA TRADING LLC", "LICENSE NO: 1234567", "EXPIRY DATE: 11/03/2027"], 5, 3);
const dataUrl = (bytes: Buffer) => `data:image/png;base64,${bytes.toString("base64")}`;

test("a photo of a permit fills in its number and expiry date", async () => {
  const read = await readPermitDetails({ name: "permit.png", dataUrl: dataUrl(permitPhoto) });
  assert.equal(read.readable, true);
  assert.match(String(read.permitRef), /ADV-2026-00451$/);
  assert.equal(read.expiresOn, "2027-06-30");
  assert.match(read.note, /from the photo/);
});

test("the reviewer sees whether the number on a photo matches what the owner typed", async () => {
  await registerScreen(owner, { name: "Bridge", area: "Deira", permitRef: "RTA-ADV-2026-00451", permitExpiresOn: "2027-06-30", permitFile: { name: "permit.png", dataUrl: dataUrl(permitPhoto) } }, false);
  const [permit] = (await permitsToCheck(regulator)).permits;
  const check = permit!.checks.find((c) => c.id === "number-in-file")!;
  assert.equal(check.ok, true);
  assert.match(check.detail, /read from the photo or scan/);
});

test("a photo of a trade licence fills in the number, date, name and issuer", async () => {
  const read = await readCompanyDocument(brand, { country: "AE", file: { name: "licence.png", mimeType: "image/png", dataBase64: licencePhoto.toString("base64") } });
  assert.deepEqual(
    { number: read.number, expiresOn: read.expiresOn, legalName: read.legalName, authority: read.authority, readable: read.readable },
    { number: "1234567", expiresOn: "2027-03-11", legalName: "MARINA MEDIA TRADING LLC", authority: "Dubai Department of Economy and Tourism", readable: true },
  );
});

test("the team's checks say whether the number typed is on the licence", async () => {
  const sent = await sendCompanyCheck(brand, {
    country: "AE", legalName: "Marina Media Trading LLC", number: "1234567", authority: "Dubai Department of Economy and Tourism", expiresOn: "2027-03-11",
    file: { name: "licence.png", mimeType: "image/png", dataBase64: licencePhoto.toString("base64") },
  });
  const check = sent.check!.checks.find((c) => c.name === "Number on the document");
  assert.equal(check?.passed, true);
  assert.equal(check?.blocking, false, "it only helps the reviewer, it never blocks");
});

test("a picture with no words, or OCR switched off, leaves the fields to the person", async () => {
  const blank = textImage(["   "], 4, 0);
  assert.equal((await documentText({ mime: "image/png", bytes: blank }, () => "")).source, "none");
  process.env["ORKIVA_OCR"] = "off";
  try {
    const read = await readPermitDetails({ name: "p.png", dataUrl: dataUrl(textImage(["PERMIT NO: AB-123"], 4, 2)) });
    assert.equal(read.readable, false);
    assert.match(read.note, /switched off/);
  } finally {
    process.env["ORKIVA_OCR"] = "on";
  }
});

test("the text rules read Gulf documents in either script", () => {
  assert.equal(westernDigits("١٢٣٤ ۵۶"), "1234 56");
  assert.equal(expiryIn("Issue Date: 01/02/2025 Expiry Date: 31/01/2028"), "2028-01-31");
  assert.equal(expiryIn("تاريخ الانتهاء 2028/05/09"), "2028-05-09");
  assert.equal(companyNumberIn("Commercial Registration No. 1010123456", "SA"), "1010123456");
  assert.equal(companyNumberIn("CR 9010123456", "SA"), null, "Saudi numbers start with 1 to 7");
  assert.equal(companyNumberIn("Licence No: CN-1234567", "AE"), "CN-1234567");
  assert.equal(companyNameIn("Trade Name: Gulf Screens FZE\nLegal Type: FZE"), "Gulf Screens FZE");
  assert.equal(authorityIn("وزارة التجارة", "SA"), "Ministry of Commerce");
  assert.equal(permitNumberIn("Permit No: DM-ADV-20431"), "DM-ADV-20431");
});

test("a scanned PDF's JPEG pages are found, largest first", () => {
  const jpeg = (size: number) => Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(size, 7), Buffer.from([0xff, 0xd9])]);
  const pdf = Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj <</Type /XObject /Subtype /Image /Filter /DCTDecode /Length 3004>> stream\n"), jpeg(3000), Buffer.from("\nendstream endobj\n"),
    Buffer.from("2 0 obj <</Filter /DCTDecode /Width 10>> stream\r\n"), jpeg(5000), Buffer.from("\r\nendstream endobj\n"),
    Buffer.from("3 0 obj <</Filter /DCTDecode>> stream\n"), jpeg(100), Buffer.from("\nendstream endobj\n%%EOF"),
  ]);
  const pages = scannedPages(pdf);
  assert.deepEqual(pages.map((p) => p.length), [5004, 3004], "tiny images such as logos are left out");
  assert.equal(pages[0]![pages[0]!.length - 1], 0xd9);
});
