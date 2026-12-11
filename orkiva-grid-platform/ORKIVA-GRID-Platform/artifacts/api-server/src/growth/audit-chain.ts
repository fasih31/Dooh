import { createHash } from "node:crypto";
import { canonicalJson } from "./canonical";

export const GENESIS_HASH = "0".repeat(64);

export type AuditActorType = "human" | "ai" | "device" | "approval_link" | "system";

export type AuditContent = {
  id: string;
  organizationId: string;
  actorType: AuditActorType;
  actorId: string;
  actorLabel: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details: Record<string, unknown>;
  occurredAt: string;
};

export type AuditEntry = AuditContent & { seq: number; previousHash: string; hash: string };

export function hashAuditEntry(seq: number, previousHash: string, content: AuditContent): string {
  return createHash("sha256")
    .update(`${previousHash}\n${canonicalJson({ seq, ...content })}`)
    .digest("hex");
}

export function chainAuditEntry(previous: Pick<AuditEntry, "seq" | "hash"> | null, content: AuditContent): AuditEntry {
  const seq = (previous?.seq ?? 0) + 1;
  const previousHash = previous?.hash ?? GENESIS_HASH;
  return { ...content, seq, previousHash, hash: hashAuditEntry(seq, previousHash, content) };
}

export type ChainVerification = { valid: boolean; entries: number; headHash: string; brokenAtSeq?: number; reason?: string };

/** Verifies a full chain in sequence order, starting from the genesis hash. */
export function verifyAuditChain(entries: AuditEntry[]): ChainVerification {
  let previousHash = GENESIS_HASH;
  let expectedSeq = 1;
  for (const entry of entries) {
    if (entry.seq !== expectedSeq) return { valid: false, entries: entries.length, headHash: previousHash, brokenAtSeq: entry.seq, reason: `Expected entry ${expectedSeq} but found ${entry.seq}` };
    if (entry.previousHash !== previousHash) return { valid: false, entries: entries.length, headHash: previousHash, brokenAtSeq: entry.seq, reason: "Link to the previous entry does not match" };
    const { seq, previousHash: _previous, hash, ...content } = entry;
    if (hashAuditEntry(seq, previousHash, content) !== hash) return { valid: false, entries: entries.length, headHash: previousHash, brokenAtSeq: entry.seq, reason: "Entry contents were changed after they were recorded" };
    previousHash = hash;
    expectedSeq += 1;
  }
  return { valid: true, entries: entries.length, headHash: previousHash };
}
