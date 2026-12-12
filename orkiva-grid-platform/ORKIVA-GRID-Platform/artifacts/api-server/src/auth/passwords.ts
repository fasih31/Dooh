import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/**
 * Password hashing with scrypt from Node's own crypto, so no native module is
 * needed on the host. Stored as `scrypt$N$r$p$salt$hash` (base64url) so the
 * cost can be raised later without breaking existing accounts.
 */
const N = 1 << 15;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAX_MEMORY = 128 * N * R * 2;

function derive(password: string, salt: Buffer, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, { N: n, r, p, maxmem: Math.max(MAX_MEMORY, 128 * n * r * 2) }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, R, P);
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

/** A fixed hash to compare against when an account doesn't exist, so the answer takes the same time. */
let dummyHash: Promise<string> | null = null;
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(18).toString("base64url"));
  return dummyHash;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  const encoded = stored || (await dummyPasswordHash());
  const [scheme, n, r, p, salt, hash] = encoded.split("$");
  if (scheme !== "scrypt" || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"), Number(n), Number(r), Number(p));
  return Boolean(stored) && actual.length === expected.length && timingSafeEqual(actual, expected);
}

const COMMON = new Set([
  "password", "password1", "password123", "passw0rd", "123456789", "1234567890", "12345678910", "qwertyuiop", "qwerty123",
  "iloveyou", "welcome123", "letmein123", "admin12345", "abc1234567", "1q2w3e4r5t", "football123", "baseball123",
  "orkiva1234", "orkivagrid", "dubai12345", "changeme123", "11111111111", "0000000000", "aaaaaaaaaa",
]);

/** Returns a plain reason the password can't be used, or null when it's fine. */
export function passwordProblem(password: string, email: string, name = ""): string | null {
  if (typeof password !== "string" || password.length < 10) return "Use at least 10 characters for your password.";
  if (password.length > 200) return "Use a password shorter than 200 characters.";
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || new Set(lower).size < 4) return "That password is too easy to guess. Try a longer phrase.";
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  if (local.length >= 4 && lower.includes(local)) return "Your password can't contain your email address.";
  const firstName = name.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  if (firstName.length >= 4 && lower === firstName + lower.slice(firstName.length) && lower.length - firstName.length < 6) return "That password is too close to your name.";
  return null;
}
