import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from "node:crypto";
import { logger } from "../lib/logger";

/**
 * The approval signing key. In production it must come from
 * ORKIVA_APPROVAL_SIGNING_KEY (an Ed25519 private key in PKCS#8 PEM, or that
 * PEM base64-encoded), ideally held in a UAE key service. Elsewhere a key is
 * made at start-up, so approvals issued before a restart stop verifying.
 */

type SigningKey = { privateKey: KeyObject; publicKey: KeyObject; publicRaw: string; kid: string; ephemeral: boolean };

let cached: SigningKey | null = null;

function readConfiguredKey(): KeyObject | null {
  const configured = process.env["ORKIVA_APPROVAL_SIGNING_KEY"]?.trim();
  if (!configured) return null;
  const pem = configured.includes("BEGIN") ? configured : Buffer.from(configured, "base64").toString("utf8");
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("ORKIVA_APPROVAL_SIGNING_KEY must be an Ed25519 private key");
  return key;
}

export function signingKey(): SigningKey {
  if (cached) return cached;
  let privateKey = readConfiguredKey();
  let ephemeral = false;
  if (!privateKey) {
    if (process.env["NODE_ENV"] === "production" && process.env["ORKIVA_REFERENCE_BUILD"] !== "true")
      throw new Error("ORKIVA_APPROVAL_SIGNING_KEY is required in production");
    privateKey = generateKeyPairSync("ed25519").privateKey;
    ephemeral = true;
    logger.warn({ event: "governance.ephemeral_signing_key" }, "No approval signing key configured; using a temporary key");
  }
  const publicKey = createPublicKey(privateKey);
  const jwk = publicKey.export({ format: "jwk" }) as { x?: string };
  const publicRaw = jwk.x ?? "";
  const kid = createHash("sha256").update(publicRaw).digest("hex").slice(0, 16);
  cached = { privateKey, publicKey, publicRaw, kid, ephemeral };
  return cached;
}

/** For tests. */
export function resetSigningKeyForTests(): void {
  cached = null;
}
