import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, deflateSync } from "node:zlib";
import { pdfText } from "../../governance/permits";
import { readXlsx } from "../../marketplace/file-reader";
import { authorityIn, companyNameIn, companyNumberIn, expiryIn, permitNumberIn } from "../../ocr/document-fields";
import { documentText, scannedPages } from "../../ocr/document-text";
import { createSession, rememberIdentity, switchSessionPerspective, type DemoIdentity } from "../../auth/session";

/** Files and requests made to do harm: each must be answered quickly and safely. */

const quickly = <T>(what: string, work: () => T): T => {
  const started = performance.now();
  const value = work();
  const took = performance.now() - started;
  assert.ok(took < 1_500, `${what} took ${Math.round(took)} ms`);
  return value;
};

/** A zip with these files, as Excel makes one. */
function zip(files: Record<string, string>): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, "utf8");
    const packed = deflateRawSync(raw);
    const title = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(title.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, title, packed);
    central.push(entry, title);
    offset += 30 + title.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}
const pdf = (stream: Buffer | string) => Buffer.concat([Buffer.from("%PDF-1.4\n1 0 obj <<>> stream\n"), Buffer.from(stream as string), Buffer.from("\nendstream endobj")]);

test("a permit PDF is still read as before", () => {
  assert.equal(pdfText(pdf(deflateSync(Buffer.from("BT (Permit DM-2027-1) Tj (valid until 2027-06-30 \\(UAE\\)) Tj ET")))), "Permit DM-2027-1 valid until 2027-06-30 (UAE)");
  assert.equal(pdfText(pdf("BT (Plain text) Tj ET")), "Plain text");
});

test("a PDF made to keep the server busy is answered at once", () => {
  for (const [what, body] of [
    ["open brackets", "(".repeat(1_900_000)], ["escapes", "(" + "\\".repeat(1_900_000)], ["bracket pairs", "()".repeat(900_000)], ["spaces", `(${" ".repeat(1_900_000)})`],
  ] as const) quickly(`a stream of ${what}`, () => pdfText(pdf(deflateSync(Buffer.from(body)))));
  quickly("many stream marks with no end", () => pdfText(Buffer.from("stream\n".repeat(1_000_000))));
  quickly("stream words with no line", () => pdfText(Buffer.from("stream ".repeat(1_000_000))));
  quickly("forty packed streams", () => pdfText(Buffer.concat(Array.from({ length: 60 }, () => pdf(deflateSync(Buffer.alloc(1_900_000, 40)))))));
  quickly("picture dictionaries with no picture", () => scannedPages(Buffer.from("<< /DCTDecode ".repeat(500_000))));
  quickly("dictionary marks", () => scannedPages(Buffer.from("<<".repeat(3_000_000))));
});

test("an Excel file is still read as before, and one made to keep the server busy is answered at once", () => {
  const book = (sheet: string, strings = "<sst/>") => zip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="My screens" sheetId="1" r:id="rId7"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="styles.xml"/><Relationship Id="rId7" Type="x" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/worksheets/sheet2.xml": sheet, "xl/sharedStrings.xml": strings,
  });
  const table = readXlsx(book(
    '<worksheet><cols><col min="1"/></cols><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Walk &amp; Talk</t></is></c><c r="B2"/><c r="C2"><v>450</v></c></row></sheetData></worksheet>',
    '<sst><si><t>Name</t></si><si><r><t>Price </t></r><r><t xml:space="preserve">a day</t></r></si></sst>'));
  assert.deepEqual(table.rows, [["Name", "", "Price a day"], ["Walk & Talk", "", "450"]]);
  assert.match(table.readAs, /My screens/);
  for (const [what, xml] of [["rows never closed", "<row>".repeat(1_500_000)], ["rows never ended", "<row ".repeat(1_500_000)], ["cells never closed", `<row>${"<c>".repeat(1_500_000)}</row>`]] as const)
    quickly(what, () => readXlsx(book(xml)));
  quickly("strings never closed", () => readXlsx(book("<sheetData/>", "<si>".repeat(1_500_000))));
  quickly("a workbook of sheet tags", () => readXlsx(zip({ "xl/workbook.xml": '<sheet name="'.repeat(600_000), "xl/worksheets/sheet1.xml": "<row/>" })));
});

test("words made to slow the form filling down are read at once", () => {
  for (const text of ["permit no ".repeat(2_000), "20".repeat(10_000), "1/".repeat(10_000), " ".repeat(20_000), "A ".repeat(10_000), "expiry date: ".repeat(1_500), "company name: ".repeat(1_400), "LLC ".repeat(5_000), "-".repeat(20_000), "صلاحية ".repeat(2_800)]) {
    quickly(`dates in ${text.slice(0, 12)}`, () => expiryIn(text));
    quickly(`permit number in ${text.slice(0, 12)}`, () => permitNumberIn(text));
    quickly(`company number in ${text.slice(0, 12)}`, () => companyNumberIn(text, "AE"));
    quickly(`company name in ${text.slice(0, 12)}`, () => companyNameIn(text));
    quickly(`authority in ${text.slice(0, 12)}`, () => authorityIn(text, "AE"));
  }
});

test("a small picture that opens into gigabytes is refused before it is opened", async () => {
  const head = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head);
  head.writeUInt32BE(13, 8); head.write("IHDR", 12, "latin1"); head.writeUInt32BE(40_000, 16); head.writeUInt32BE(40_000, 20); head[24] = 8; head[25] = 2;
  const before = process.env["ORKIVA_OCR"];
  process.env["ORKIVA_OCR"] = "on";
  const read = await documentText({ mime: "image/png", bytes: head }, pdfText);
  process.env["ORKIVA_OCR"] = before;
  assert.deepEqual([read.source, read.text], ["none", ""]);
  assert.match(read.note ?? "", /too large/);
});

test("switching role never makes a session last longer than two hours from the sign-in", () => {
  const person: DemoIdentity = {
    sub: "usr-two-roles", email: "two@synthetic.example", name: "Two Roles", initials: "TR", password: "", role: "Campaign Manager", portal: "advertiser", organizationId: "org-two", organizationName: "Two", homePath: "/",
  };
  rememberIdentity(person);
  const signedInAt = Math.floor(Date.now() / 1000) - 3_600;
  const first = createSession(person, undefined, signedInAt).session;
  assert.equal(first.exp, signedInAt + 7_200);
  const next = switchSessionPerspective(first, first.activePerspectiveId)!.session;
  assert.equal(next.exp, first.exp);
});
