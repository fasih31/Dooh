import { test } from "node:test";
import assert from "node:assert/strict";
import { invoiceNumberOf, shortInvoiceId } from "../invoice-number";
import { emails } from "../../email/templates";

test("a bill is named by its e-invoice number, and an old one by a short form of its id", () => {
  assert.equal(invoiceNumberOf({ id: "inv-2026-741c78879c49187c", data: { einvoice: { number: "AE-2026-000012" } } }), "AE-2026-000012");
  assert.equal(invoiceNumberOf({ id: "inv-2026-741c78879c49187c", data: {} }), "INV-741C7887");
  assert.equal(shortInvoiceId("inv-1f2e3d"), "INV-1F2E3D");
});

test("the approval and receipt emails show the invoice number, not the internal id", () => {
  const approved = emails.adApproved("a@x.example", "Brunch", { number: "AE-2026-000012", totalAed: 1050, currency: "AED" });
  assert.match(approved.text, /Invoice: AE-2026-000012/);
  const receipt = emails.paymentReceipt("a@x.example", "SA-2026-000004", 2300, "REF-1", "Bank transfer", "SAR");
  assert.equal(receipt.subject, "Payment received for invoice SA-2026-000004");
  assert.match(receipt.text, /Invoice: SA-2026-000004/);
  assert.doesNotMatch(receipt.text, /inv-/);
});
