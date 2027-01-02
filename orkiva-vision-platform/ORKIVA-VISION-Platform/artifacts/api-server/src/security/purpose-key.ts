import { hkdfSync } from "node:crypto";

/**
 * A key of its own for each use of ORKIVA_SESSION_SECRET, so something signed for one purpose (the state of a
 * Microsoft sign-in) can never pass as another (a session). The label is part of the key: changing it ends
 * everything signed with it.
 */
export type KeyPurpose = "session" | "oidc-state" | "uaepass-state";

const derived = new Map<string, Buffer>();
export function purposeKey(secret: string, purpose: KeyPurpose): Buffer {
  const id = `${purpose}\u0000${secret}`;
  let key = derived.get(id);
  if (!key) {
    key = Buffer.from(hkdfSync("sha256", secret, "orkiva-vision", `orkiva:${purpose}:v1`, 32));
    derived.set(id, key);
  }
  return key;
}
