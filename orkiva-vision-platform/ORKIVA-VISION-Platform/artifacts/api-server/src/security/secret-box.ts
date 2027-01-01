import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Small secrets kept encrypted in the database (the key behind a
 * person's authenticator app, and a screen owner's bank account for payouts). AES-256-GCM, a fresh 12-byte nonce for every
 * value, and the owner's id as associated data, so a value copied onto
 * another account doesn't open.
 *
 * The key is ORKIVA_TOTP_KEY: 32 random bytes, base64 (openssl rand -base64 32).
 * On the live site (NODE_ENV=production) there is no fallback: without the key
 * nobody can turn on an authenticator app or save a bank account. Outside production, and in the demo
 * (ORKIVA_REFERENCE_BUILD=true: sample data in memory, gone at the next restart), a key is derived
 * from the session secret, so they work without setup.
 */
const VERSION = "v1";

export class SecretBoxUnavailable extends Error {
  constructor() { super("ORKIVA_TOTP_KEY is missing or is not 32 bytes of base64"); }
}

function configuredKey(): Buffer | null {
  const raw = process.env["ORKIVA_TOTP_KEY"]?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length === 32 ? key : null;
}

function key(): Buffer | null {
  const configured = configuredKey();
  if (configured) return configured;
  if (process.env["NODE_ENV"] === "production" && process.env["ORKIVA_REFERENCE_BUILD"] !== "true") return null;
  return createHash("sha256").update(`orkiva-dev-totp-key|${process.env["ORKIVA_SESSION_SECRET"] ?? "local"}`).digest();
}

/** True when secrets can be sealed and opened: the key is set, or this isn't the live site. */
export function secretBoxReady(): boolean {
  return key() !== null;
}

export function seal(plain: Buffer, owner: string): string {
  const k = key();
  if (!k) throw new SecretBoxUnavailable();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  cipher.setAAD(Buffer.from(owner, "utf8"));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}

/** The sealed value, or throws: SecretBoxUnavailable without a key, any other error when it doesn't open. */
export function open(sealed: string, owner: string): Buffer {
  const k = key();
  if (!k) throw new SecretBoxUnavailable();
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || body === undefined) throw new Error("Sealed value has an unknown format");
  const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(owner, "utf8"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]);
}
