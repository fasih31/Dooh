import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chainAuditEntry, GENESIS_HASH, verifyAuditChain, type AuditContent } from "./audit-chain";
import { buildApprovalMessage, maskPhone, normalizePhone } from "./approval-messaging";
import { evaluatePassport } from "./passport";
import { BUY_PACKAGES, calculateFees, customMediaFils } from "./pricing";
import { signReceipt, verifyReceiptSignature } from "./proof-of-play";
import { MemoryGrowthStore, StoreConflictError } from "./store";

describe("AED pricing", () => {
  it("shows every fee and the lines add up to the total", () => {
    for (const item of BUY_PACKAGES) {
      const fees = calculateFees(item.mediaFils);
      assert.deepEqual(fees.lines.map((line) => line.key), ["media", "platform", "measurement", "payment", "vat"]);
      assert.equal(fees.lines.reduce((sum, line) => sum + line.amountFils, 0), fees.totalFils);
      assert.equal(fees.subtotalFils + fees.taxFils, fees.totalFils);
      assert.ok(fees.lines.every((line) => line.label.ar && line.basis.ar), "every line has Arabic text");
    }
  });

  it("prices the starter package exactly", () => {
    const fees = calculateFees(29_900);
    const amount = (key: string) => fees.lines.find((line) => line.key === key)!.amountFils;
    assert.equal(amount("platform"), 2_990);
    assert.equal(amount("measurement"), 1_000); // 3% is 897, so the AED 10 minimum applies
    assert.equal(amount("payment"), 100 + Math.floor(((29_900 + 2_990 + 1_000) * 250 + 5_000) / 10_000));
    assert.equal(amount("vat"), Math.floor((fees.subtotalFils * 500 + 5_000) / 10_000));
  });

  it("prices custom selections by weeks", () => {
    assert.equal(customMediaFils([15_000, 20_000], 3), 105_000);
    assert.throws(() => customMediaFils([15_000], 0));
  });
});

describe("Screen Passport", () => {
  const base = { name: "Lobby", placement: "Lobby", orientation: "landscape", resolution: "1920x1080", sizeInches: 50, dailyImpressions: 300, operatingHours: "08:00-22:00", audienceTags: ["fitness"], latitude: 25.08, longitude: 55.14, photoUrl: null };
  it("needs an approved venue and a connected player to list", () => {
    const passport = evaluatePassport({ ...base, playerConnected: false, venueApproved: true });
    assert.equal(passport.listable, false);
    assert.ok(passport.blockers.some((blocker) => blocker.includes("Player")));
  });
  it("lists a complete screen", () => {
    const passport = evaluatePassport({ ...base, playerConnected: true, venueApproved: true });
    assert.equal(passport.score, 90);
    assert.equal(passport.listable, true);
  });
  it("only credits locations inside the UAE", () => {
    const passport = evaluatePassport({ ...base, latitude: 51.5, longitude: -0.12, playerConnected: true, venueApproved: true });
    assert.equal(passport.checks.find((check) => check.key === "location")!.passed, false);
  });
});

describe("proof-of-play receipts", () => {
  const payload = { receiptId: "rcpt-1", screenId: "scr-1", orderId: "ord-1", creativeId: "cr-1", playerId: "p-1", playedAt: "2026-12-10T10:00:00.000Z", durationMs: 15_000, nonce: "nonce-0001", previousSignature: null };
  it("verifies a signed receipt", () => {
    const receipt = signReceipt(payload);
    assert.equal(verifyReceiptSignature(receipt).signatureValid, true);
  });
  it("detects any change", () => {
    const receipt = signReceipt(payload);
    assert.equal(verifyReceiptSignature({ ...receipt, durationMs: 30_000 }).signatureValid, false);
    assert.equal(verifyReceiptSignature({ ...receipt, previousSignature: "x" }).signatureValid, false);
  });
  it("rejects receipts signed with another key", () => {
    const other = signReceipt(payload, { ORKIVA_POP_SIGNING_KEY: "another-signing-key-that-is-long-enough-123456" } as NodeJS.ProcessEnv);
    assert.equal(verifyReceiptSignature(other).signatureValid, false);
  });
  it("still verifies receipts from a rotated-out key", () => {
    const oldKey = "previous-signing-key-that-is-long-enough-1234567";
    const old = signReceipt(payload, { ORKIVA_POP_SIGNING_KEY: oldKey, ORKIVA_POP_KEY_ID: "k-old" } as NodeJS.ProcessEnv);
    const environment = { ORKIVA_POP_SIGNING_KEY: "current-signing-key-that-is-long-enough-12345678", ORKIVA_POP_KEY_ID: "k-new", ORKIVA_POP_PREVIOUS_KEYS: `k-old:${oldKey}` } as NodeJS.ProcessEnv;
    assert.equal(verifyReceiptSignature(old, environment).signatureValid, true);
  });
});

describe("audit hash chain", () => {
  const content = (index: number): AuditContent => ({ id: `aud-${index}`, organizationId: "org-a", actorType: index % 2 ? "ai" : "human", actorId: "x", actorLabel: "X", action: "test", resourceType: "thing", resourceId: "t-1", details: { index }, occurredAt: new Date(2026, 0, index + 1).toISOString() });
  const build = () => {
    const entries = [];
    let previous = null;
    for (let index = 0; index < 5; index += 1) { previous = chainAuditEntry(previous, content(index)); entries.push(previous); }
    return entries;
  };
  it("starts from the genesis hash and verifies", () => {
    const entries = build();
    assert.equal(entries[0]!.previousHash, GENESIS_HASH);
    assert.equal(verifyAuditChain(entries).valid, true);
  });
  it("finds an edited entry", () => {
    const entries = build();
    entries[2] = { ...entries[2]!, details: { index: 99 } };
    const result = verifyAuditChain(entries);
    assert.equal(result.valid, false);
    assert.equal(result.brokenAtSeq, 3);
  });
  it("finds a removed entry", () => {
    const entries = build();
    entries.splice(1, 1);
    assert.equal(verifyAuditChain(entries).valid, false);
  });
});

describe("approval messages", () => {
  it("normalizes UAE mobile numbers and refuses bad ones", () => {
    assert.equal(normalizePhone("050 123 4567"), "+971501234567");
    assert.equal(normalizePhone("00971501234567"), "+971501234567");
    assert.equal(normalizePhone("+971 4 123 4567"), null);
    assert.equal(normalizePhone("12345"), null);
    assert.equal(maskPhone("+971501234567"), "+971 ••• •• 567");
  });
  it("writes the message in Arabic or English and says nothing is booked yet", () => {
    const input = { businessName: "Harbor Coffee", packageName: { en: "Starter", ar: "باقة الحي" }, screens: 3, weeks: 1, startWeek: "2026-12-14", totalFils: 36_000, approvalUrl: "https://example.test/approve/x", expiresAt: "2026-12-12T10:00:00.000Z" };
    const arabic = buildApprovalMessage({ ...input, locale: "ar" });
    assert.match(arabic, /لن يتم الحجز قبل موافقتك/);
    assert.match(arabic, /٣٦٠٫٠٠|٣٦٠/);
    assert.match(buildApprovalMessage({ ...input, locale: "en" }), /Nothing is booked until you approve/);
  });
});

describe("memory store", () => {
  it("books weeks all-or-nothing", async () => {
    const store = new MemoryGrowthStore();
    await store.setAvailability("scr-2", "2026-12-21", "blocked");
    await assert.rejects(store.bookWeeks(["scr-1", "scr-2"], ["2026-12-14", "2026-12-21"], "ord-1"), StoreConflictError);
    const rows = await store.listAvailability(["scr-1"], "2026-12-14", "2026-12-21");
    assert.equal(rows.length, 0, "nothing was booked for scr-1");
  });
  it("refuses a duplicate play and chains receipts per screen", async () => {
    const store = new MemoryGrowthStore();
    const make = (nonce: string) => (previousSignature: string | null) => {
      const signed = signReceipt({ receiptId: `r-${nonce}`, screenId: "scr-1", orderId: "o", creativeId: "c", playerId: "p", playedAt: "2026-12-10T10:00:00.000Z", durationMs: 15_000, nonce, previousSignature });
      return { id: signed.receiptId, screenId: "scr-1", orderId: "o", organizationId: "org", publisherOrganizationId: "pub", creativeId: "c", playerId: "p", playedAt: signed.playedAt, durationMs: 15_000, nonce, previousSignature, keyId: signed.keyId, algorithm: "HMAC-SHA256" as const, signature: signed.signature, receivedAt: signed.playedAt };
    };
    const first = await store.appendReceipt("scr-1", make("nonce-aaaa"));
    const second = await store.appendReceipt("scr-1", make("nonce-bbbb"));
    assert.equal(first.previousSignature, null);
    assert.equal(second.previousSignature, first.signature);
    await assert.rejects(store.appendReceipt("scr-1", make("nonce-aaaa")), StoreConflictError);
  });
  it("lets an approval link be used once", async () => {
    const store = new MemoryGrowthStore();
    const link = await store.createApprovalLink({ id: "l1", orderId: "o1", organizationId: "org", tokenHash: "h", channel: "whatsapp", recipientMasked: "x", locale: "en", status: "pending", expiresAt: new Date(Date.now() + 60_000).toISOString(), decidedAt: null, decidedByLabel: null, createdBy: "u", createdAt: new Date().toISOString() });
    const now = new Date().toISOString();
    assert.ok(await store.decideApprovalLink(link.id, "approved", "A", now));
    assert.equal(await store.decideApprovalLink(link.id, "declined", "B", now), null);
  });
});
