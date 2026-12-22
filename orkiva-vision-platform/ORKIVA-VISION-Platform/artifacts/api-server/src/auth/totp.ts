import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Codes from an authenticator app (RFC 6238 TOTP): HMAC-SHA-1, 6 digits, a new
 * code every 30 seconds. A code from the step before or after the current one
 * is accepted too, for a phone clock that is a little off. Which step matched
 * is returned, so the caller can refuse the same code a second time.
 */
export const TOTP_ISSUER = "Orkiva Vision";
export const TOTP_PERIOD = 30;
export const TOTP_DIGITS = 6;
export const TOTP_WINDOW = 1;
export const RECOVERY_CODE_COUNT = 10;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error("Not a base32 key");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** RFC 4226 HOTP, as many digits as asked (6 here; 8 for the RFC's own test values). */
export function hotp(secret: Buffer, counter: number, digits = TOTP_DIGITS): string {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", secret).update(message).digest();
  const offset = mac[mac.length - 1]! & 15;
  const binary = ((mac[offset]! & 127) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export const stepAt = (timeMs: number) => Math.floor(timeMs / 1000 / TOTP_PERIOD);

export function totpAt(secret: Buffer, timeMs: number, digits = TOTP_DIGITS): string {
  return hotp(secret, stepAt(timeMs), digits);
}

/** The step the code belongs to (now, one before or one after), or null when it matches none. */
export function verifyTotp(secret: Buffer, code: string, timeMs: number): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = stepAt(timeMs);
  let matched: number | null = null;
  // Every step in the window is checked, so the time taken says nothing about which one matched.
  for (let step = now - TOTP_WINDOW; step <= now + TOTP_WINDOW; step += 1) {
    if (step < 0) continue;
    if (timingSafeEqual(Buffer.from(hotp(secret, step)), Buffer.from(code)) && matched === null) matched = step;
  }
  return matched;
}

export function newTotpSecret(): Buffer {
  return randomBytes(20);
}

/** The address an authenticator app opens: otpauth://totp/Orkiva%20Vision:person@example.com?secret=... */
export function otpauthUri(secret: Buffer, email: string): string {
  const label = `${encodeURIComponent(TOTP_ISSUER)}:${encodeURIComponent(email)}`;
  const params = new URLSearchParams({ secret: base32Encode(secret), issuer: TOTP_ISSUER, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_PERIOD) });
  return `otpauth://totp/${label}?${params.toString().replace(/\+/g, "%20")}`;
}

/** Ten one-time recovery codes like "k7rq2-mx4vt". Only their hashes are kept. */
export function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const text = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
    return `${text.slice(0, 5)}-${text.slice(5)}`;
  });
}

export const normalizeRecoveryCode = (code: unknown) => (typeof code === "string" ? code.toLowerCase().replace(/[^a-z0-9]/g, "") : "");

export function recoveryCodeHash(accountId: string, code: string): string {
  return createHash("sha256").update(`recovery:${accountId}:${normalizeRecoveryCode(code)}`).digest("hex");
}
