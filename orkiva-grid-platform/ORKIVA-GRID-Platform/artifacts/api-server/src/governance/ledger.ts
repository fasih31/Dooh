import { canonicalJson, sha256Hex } from "./token";

/**
 * Proof-of-play record. Every entry carries the hash of the entry before it,
 * so changing, removing or reordering any past entry breaks every hash after
 * it, and the verify step shows exactly where.
 */

export const GENESIS_HASH = "0".repeat(64);

export type PlayOutcome = "played" | "violation";

export type LedgerFields = {
  screenId: string;
  tid: string | null;
  creativeSha256: string;
  playedAt: string;
  durationMs: number;
  outcome: PlayOutcome;
  reason: string | null;
  recordedAt: string;
};

export type LedgerEntry = LedgerFields & { seq: number; prevHash: string; hash: string };

export function entryHash(seq: number, prevHash: string, fields: LedgerFields): string {
  return sha256Hex(`${prevHash}\n${seq}\n${canonicalJson(fields)}`);
}

export function chainEntries(previous: { seq: number; hash: string } | null, drafts: LedgerFields[]): LedgerEntry[] {
  let seq = previous?.seq ?? 0;
  let prevHash = previous?.hash ?? GENESIS_HASH;
  return drafts.map((fields) => {
    seq += 1;
    const hash = entryHash(seq, prevHash, fields);
    const entry = { ...fields, seq, prevHash, hash };
    prevHash = hash;
    return entry;
  });
}

export type ChainCheck = { ok: true; checked: number; head: string } | { ok: false; checked: number; brokenAtSeq: number; problem: string };

export function verifyChain(entries: LedgerEntry[], start: { seq: number; hash: string } | null = null): ChainCheck {
  let expectedSeq = (start?.seq ?? 0) + 1;
  let prevHash = start?.hash ?? GENESIS_HASH;
  let checked = 0;
  for (const entry of entries) {
    if (entry.seq !== expectedSeq) return { ok: false, checked, brokenAtSeq: expectedSeq, problem: "an entry is missing or out of order" };
    if (entry.prevHash !== prevHash) return { ok: false, checked, brokenAtSeq: entry.seq, problem: "the link to the previous entry was changed" };
    const { seq, prevHash: _prev, hash, ...fields } = entry;
    const recomputed = entryHash(seq, prevHash, {
      screenId: fields.screenId, tid: fields.tid, creativeSha256: fields.creativeSha256, playedAt: fields.playedAt,
      durationMs: fields.durationMs, outcome: fields.outcome, reason: fields.reason, recordedAt: fields.recordedAt,
    });
    if (recomputed !== hash) return { ok: false, checked, brokenAtSeq: seq, problem: "the entry's content was changed after it was recorded" };
    prevHash = hash;
    expectedSeq += 1;
    checked += 1;
  }
  return { ok: true, checked, head: prevHash };
}
