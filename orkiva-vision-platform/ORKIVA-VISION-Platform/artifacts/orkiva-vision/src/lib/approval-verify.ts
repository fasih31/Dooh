import type { ApprovalClaims } from './governance-client';

/**
 * Checks a regulator approval on the screen itself, with the browser's own
 * Ed25519 support. Mirrors the server's rules (governance/token.ts).
 */

const b64urlToBytes = (value: string): Uint8Array => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

export async function canVerifyHere(): Promise<boolean> {
  try {
    if (!globalThis.crypto?.subtle) return false;
    const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']) as CryptoKeyPair;
    const data = new TextEncoder().encode('orkiva');
    const sig = await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, data);
    return await crypto.subtle.verify({ name: 'Ed25519' }, pair.publicKey, sig, data);
  } catch {
    return false;
  }
}

export async function importSigningKey(x: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x, ext: true }, { name: 'Ed25519' }, false, ['verify']);
}

export async function verifyToken(token: string, key: CryptoKey): Promise<ApprovalClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'ogt1') return null;
  const [prefix, payload, signature] = parts as [string, string, string];
  try {
    const ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, b64urlToBytes(signature) as BufferSource, new TextEncoder().encode(`${prefix}.${payload}`));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload))) as ApprovalClaims;
    return claims.tid && claims.creativeSha256 && Array.isArray(claims.screens) ? claims : null;
  } catch {
    return null;
  }
}

export async function sha256HexOf(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const minutes = (hhmm: string) => {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

/** Why the approval does not allow a play here and now, or null if it does. */
export function playBlockedReason(claims: ApprovalClaims, screenId: string, at = new Date()): string | null {
  if (!claims.screens.includes(screenId)) return 'not approved for this screen';
  const time = at.getTime();
  if (time < Date.parse(claims.validFrom)) return 'not started yet';
  if (time >= Date.parse(claims.validTo)) return 'ended';
  if (claims.dailyHours) {
    const start = minutes(claims.dailyHours.start);
    const end = minutes(claims.dailyHours.end);
    if (start === null || end === null) return 'unreadable hours';
    const local = new Date(time + (claims.utcOffsetMinutes ?? 240) * 60_000);
    const now = local.getUTCHours() * 60 + local.getUTCMinutes();
    const inside = start < end ? now >= start && now < end : now >= start || now < end;
    if (!inside) return `outside ${claims.dailyHours.start} to ${claims.dailyHours.end} ${claims.utcOffsetMinutes === undefined ? 'UAE' : 'local'} time`;
  }
  return null;
}

/**
 * How long, in milliseconds, the approval keeps allowing plays from this
 * moment: until its end date or the close of today's approved hours,
 * whichever comes first. Assumes it allows a play now.
 */
export function msUntilPlayEnds(claims: ApprovalClaims, at = new Date()): number {
  const time = at.getTime();
  let remaining = Date.parse(claims.validTo) - time;
  if (claims.dailyHours) {
    const end = minutes(claims.dailyHours.end);
    if (end === null) return 0;
    const day = 86_400_000;
    const localMs = (((time + (claims.utcOffsetMinutes ?? 240) * 60_000) % day) + day) % day;
    const untilEnd = (end * 60_000 - localMs + day) % day;
    remaining = Math.min(remaining, untilEnd);
  }
  return Math.max(0, remaining);
}

export type ScreenAlert = {
  aid: string; kind: 'alert'; severity: 'emergency' | 'warning' | 'information'; headline: string; message: string; headlineAr?: string; messageAr?: string;
  screens: string[]; validFrom: string; validTo: string; issuedBy: { name: string; organization: string };
};

/** Checks an emergency message ("oga1") with the same pinned regulator key. */
export async function verifyAlertToken(token: string, key: CryptoKey): Promise<ScreenAlert | null> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'oga1') return null;
  const [prefix, payload, signature] = parts as [string, string, string];
  try {
    const ok = await crypto.subtle.verify({ name: 'Ed25519' }, key, b64urlToBytes(signature) as BufferSource, new TextEncoder().encode(`${prefix}.${payload}`));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload))) as ScreenAlert;
    return claims.kind === 'alert' && claims.aid && Array.isArray(claims.screens) ? claims : null;
  } catch {
    return null;
  }
}
