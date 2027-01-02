import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, verify, type KeyObject } from "node:crypto";
import { logger } from "../lib/logger";
import { publicKeyFromRaw } from "./token";

/**
 * The approval signing key. In production it must come from
 * ORKIVA_APPROVAL_SIGNING_KEY (an Ed25519 private key in PKCS#8 PEM, or that
 * PEM base64-encoded), ideally held in a UAE key service. Elsewhere a key is
 * made at start-up, so approvals issued before a restart stop verifying.
 *
 * A planned change: the new key goes into ORKIVA_APPROVAL_SIGNING_KEY and the old
 * key's PUBLIC part into ORKIVA_APPROVAL_PREVIOUS_KEYS, so what the old key signed
 * still verifies until it ends. See "Changing the approval signing key" in docs/TECHNICAL.md.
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
  const kid = kidOf(publicRaw);
  cached = { privateKey, publicKey, publicRaw, kid, ephemeral };
  return cached;
}

const kidOf = (publicRaw: string) => createHash("sha256").update(publicRaw).digest("hex").slice(0, 16);

/** A key ORKIVA signed approvals with before, kept only for checking them. `endorsement`: its signature over the key in use now. */
type PreviousKey = { kid: string; publicKey: KeyObject; publicRaw: string; endorsement?: string };

/** What a previous key signs to vouch for the next one, so a screen that trusts the old key can trust the new one. */
export const endorsementText = (next: { kid: string; publicRaw: string }) => `orkiva-signing-key:v1:${next.kid}:${next.publicRaw}`;

let previous: PreviousKey[] | null = null;

/**
 * ORKIVA_APPROVAL_PREVIOUS_KEYS: a JSON list of { "kid", "x", "endorsement" }, where x is the public key (base64url,
 * 32 bytes), or just the x values with commas between. kid and endorsement may be left out. An entry that can't be
 * read, or whose endorsement doesn't match, is left out and written to the log: it must never stop the screens.
 */
export function previousKeys(): PreviousKey[] {
  if (previous) return previous;
  const configured = process.env["ORKIVA_APPROVAL_PREVIOUS_KEYS"]?.trim();
  const out: PreviousKey[] = [];
  if (configured) {
    const current = signingKey();
    let entries: unknown[] = [];
    try { entries = configured.startsWith("[") ? (JSON.parse(configured) as unknown[]) : configured.split(",").map((x) => x.trim()).filter(Boolean); }
    catch { logger.error({ event: "governance.previous_keys_unreadable" }, "ORKIVA_APPROVAL_PREVIOUS_KEYS is not valid JSON, so no earlier approval key is accepted"); }
    for (const entry of entries) {
      const row = (typeof entry === "string" ? { x: entry } : entry && typeof entry === "object" ? entry : {}) as { kid?: unknown; x?: unknown; endorsement?: unknown };
      const x = typeof row.x === "string" ? row.x.trim() : "";
      const kid = kidOf(x);
      try {
        if (Buffer.from(x, "base64url").length !== 32 || (row.kid !== undefined && row.kid !== kid)) throw new Error("not an Ed25519 public key with that kid");
        if (kid === current.kid || out.some((key) => key.kid === kid)) continue;
        const publicKey = publicKeyFromRaw(x);
        const endorsement = typeof row.endorsement === "string" ? row.endorsement.trim() : "";
        const vouched = Boolean(endorsement) && verify(null, Buffer.from(endorsementText(current)), publicKey, Buffer.from(endorsement, "base64url"));
        if (endorsement && !vouched) logger.error({ event: "governance.endorsement_invalid", kid }, "A previous approval key's endorsement doesn't match the key in use, so it isn't published");
        out.push({ kid, publicKey, publicRaw: x, ...(vouched ? { endorsement } : {}) });
      } catch {
        logger.error({ event: "governance.previous_key_invalid", kid: typeof row.kid === "string" ? row.kid.slice(0, 20) : kid }, "A previous approval key could not be read and is ignored");
      }
    }
  }
  previous = out;
  return out;
}

/** The key an approval says it was signed with, when ORKIVA knows it; the key in use otherwise, which then refuses it. */
export function keyForToken(token: string): KeyObject {
  const current = signingKey();
  try {
    const { kid } = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as { kid?: unknown };
    return previousKeys().find((key) => key.kid === kid)?.publicKey ?? current.publicKey;
  } catch { return current.publicKey; }
}

/**
 * Every key a screen may check approvals with, the one in use first. Each previous key that vouched for the one in
 * use is listed on it under `endorsements`. Undefined when no previous key is set: the playlist is then as it always was.
 */
export function publishedKeys() {
  const earlier = previousKeys();
  if (!earlier.length) return undefined;
  const current = signingKey();
  const endorsements = earlier.flatMap((key) => (key.endorsement ? [{ by: key.kid, signature: key.endorsement }] : []));
  return [
    { alg: "Ed25519" as const, kid: current.kid, x: current.publicRaw, current: true, ...(endorsements.length ? { endorsements } : {}) },
    ...earlier.map((key) => ({ alg: "Ed25519" as const, kid: key.kid, x: key.publicRaw, current: false })),
  ];
}

/** For tests. */
export function resetSigningKeyForTests(): void {
  cached = null;
  previous = null;
}
