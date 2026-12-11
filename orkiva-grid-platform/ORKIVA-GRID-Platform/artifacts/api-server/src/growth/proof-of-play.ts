import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { canonicalJson } from "./canonical";

/**
 * Signed proof-of-play receipts.
 *
 * Every accepted play produces a receipt whose canonical payload is signed with
 * HMAC-SHA256 under a server-held key. Each receipt also carries the signature
 * of the previous receipt for the same screen, so a screen's receipts form a
 * chain: removing or editing one breaks the next one's link.
 *
 * Keys: ORKIVA_POP_SIGNING_KEY (current, at least 32 bytes) and optional
 * ORKIVA_POP_PREVIOUS_KEYS ("keyId:secret,keyId:secret") so receipts signed
 * before a rotation still verify. The key id defaults to a fingerprint of the
 * key, so it is safe to show.
 */

export const RECEIPT_VERSION = "orkiva.pop.v1";
export const RECEIPT_ALGORITHM = "HMAC-SHA256";
const DEV_KEY = "orkiva-grid-reference-proof-of-play-key-not-for-production";

export type ReceiptPayload = {
  receiptId: string;
  screenId: string;
  orderId: string;
  creativeId: string;
  playerId: string;
  playedAt: string;
  durationMs: number;
  nonce: string;
  previousSignature: string | null;
};

export type SignedReceipt = ReceiptPayload & {
  version: typeof RECEIPT_VERSION;
  algorithm: typeof RECEIPT_ALGORITHM;
  keyId: string;
  signature: string;
};

type SigningKey = { keyId: string; secret: string };

function fingerprint(secret: string): string {
  return `k-${createHash("sha256").update(secret).digest("hex").slice(0, 12)}`;
}

export function popKeyConfigurationError(environment: NodeJS.ProcessEnv = process.env): string | null {
  const production = environment["NODE_ENV"] === "production" && environment["ORKIVA_REFERENCE_BUILD"] !== "true";
  const configured = environment["ORKIVA_POP_SIGNING_KEY"] ?? "";
  if (!configured) return production ? "ORKIVA_POP_SIGNING_KEY is required in production" : null;
  if (Buffer.byteLength(configured, "utf8") < 32) return "ORKIVA_POP_SIGNING_KEY must contain at least 32 bytes";
  return null;
}

function currentKey(environment: NodeJS.ProcessEnv = process.env): SigningKey {
  const error = popKeyConfigurationError(environment);
  if (error) throw new Error(error);
  const secret = environment["ORKIVA_POP_SIGNING_KEY"] || DEV_KEY;
  return { keyId: environment["ORKIVA_POP_KEY_ID"]?.trim() || fingerprint(secret), secret };
}

function knownKeys(environment: NodeJS.ProcessEnv = process.env): SigningKey[] {
  const keys = [currentKey(environment)];
  for (const entry of (environment["ORKIVA_POP_PREVIOUS_KEYS"] ?? "").split(",")) {
    const separator = entry.indexOf(":");
    if (separator <= 0) continue;
    const keyId = entry.slice(0, separator).trim();
    const secret = entry.slice(separator + 1).trim();
    if (keyId && Buffer.byteLength(secret, "utf8") >= 32) keys.push({ keyId, secret });
  }
  return keys;
}

export function canonicalReceiptPayload(payload: ReceiptPayload, keyId: string): string {
  return canonicalJson({
    version: RECEIPT_VERSION,
    algorithm: RECEIPT_ALGORITHM,
    keyId,
    receiptId: payload.receiptId,
    screenId: payload.screenId,
    orderId: payload.orderId,
    creativeId: payload.creativeId,
    playerId: payload.playerId,
    playedAt: payload.playedAt,
    durationMs: payload.durationMs,
    nonce: payload.nonce,
    previousSignature: payload.previousSignature,
  });
}

export function signReceipt(payload: ReceiptPayload, environment: NodeJS.ProcessEnv = process.env): SignedReceipt {
  const key = currentKey(environment);
  const signature = createHmac("sha256", key.secret).update(canonicalReceiptPayload(payload, key.keyId)).digest("base64url");
  return { ...payload, version: RECEIPT_VERSION, algorithm: RECEIPT_ALGORITHM, keyId: key.keyId, signature };
}

export type ReceiptVerification = { signatureValid: boolean; keyKnown: boolean; reason?: string };

export function verifyReceiptSignature(receipt: Omit<SignedReceipt, "version" | "algorithm"> & { algorithm?: string; version?: string }, environment: NodeJS.ProcessEnv = process.env): ReceiptVerification {
  if (receipt.algorithm && receipt.algorithm !== RECEIPT_ALGORITHM) return { signatureValid: false, keyKnown: false, reason: "Unsupported algorithm" };
  if (receipt.version && receipt.version !== RECEIPT_VERSION) return { signatureValid: false, keyKnown: false, reason: "Unsupported receipt version" };
  const key = knownKeys(environment).find((candidate) => candidate.keyId === receipt.keyId);
  if (!key) return { signatureValid: false, keyKnown: false, reason: "Signing key is not recognised" };
  const expected = createHmac("sha256", key.secret).update(canonicalReceiptPayload(receipt, key.keyId)).digest();
  let supplied: Buffer;
  try { supplied = Buffer.from(receipt.signature, "base64url"); } catch { return { signatureValid: false, keyKnown: true, reason: "Signature is malformed" }; }
  const valid = supplied.length === expected.length && timingSafeEqual(supplied, expected);
  return valid ? { signatureValid: true, keyKnown: true } : { signatureValid: false, keyKnown: true, reason: "Signature does not match the receipt contents" };
}
