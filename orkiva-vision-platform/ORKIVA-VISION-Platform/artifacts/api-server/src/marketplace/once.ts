import { createHash } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { GovernanceError } from "../governance/service";
import { recordStore, withLock, type StoredRecord } from "./records";

/**
 * Runs a money-changing marketplace action once (VIS-02). Two copies of the same
 * request, at the same moment or after a restart, give one payment, payout, refund,
 * credit note or booking, and every copy gets the first answer back.
 *
 * The copy is recognised by the Idempotency-Key the client sends. When it sends
 * none, as the marketplace screens do today, a copy is the same person sending the
 * same body to the same address within DERIVED_WINDOW_MS, which is what a double
 * press, a resend or a network retry looks like.
 *
 * The key is kept in the database (an 'idempotency' record) and the action runs
 * inside a lock on that key, so a copy on another server waits for the first and
 * then answers from the record. A failed action is not kept, so it can be tried again.
 */
export const DERIVED_WINDOW_MS = 2 * 60_000;
const CLIENT_KEY = /^[A-Za-z0-9._:-]{16,128}$/;

type Outcome = { scope: string; requestHash: string; clientKey: boolean; status?: number; body?: unknown; expiresAt: string };

export type OnceResult = { status: number; body: unknown; replayed: boolean };

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

export async function runOnce(
  session: SessionClaims,
  request: { method: string; path: string; body: unknown; idempotencyKey?: string | null },
  status: number,
  work: () => Promise<unknown>,
): Promise<OnceResult> {
  const offered = request.idempotencyKey?.trim() ?? "";
  if (offered && !CLIENT_KEY.test(offered)) throw new GovernanceError(422, "IDEMPOTENCY_KEY_INVALID", "The Idempotency-Key must be 16 to 128 letters, digits or . _ : -");
  const scope = `${request.method.toUpperCase()} ${request.path}`;
  const requestHash = sha(JSON.stringify(request.body ?? null));
  const who = `${session.organizationId}\u0000${session.sub}\u0000${scope}`;
  const id = `idem-${sha(offered ? `${who}\u0000key\u0000${offered}` : `${who}\u0000body\u0000${requestHash}`).slice(0, 40)}`;
  return withLock(`once:${id}`, async () => {
    const records = recordStore();
    const found = await records.get<Outcome>("idempotency", id);
    const live = found && (found.data.clientKey || Date.parse(found.data.expiresAt) > Date.now());
    if (found && live && found.organizationId === session.organizationId) {
      if (found.data.requestHash !== requestHash) throw new GovernanceError(409, "IDEMPOTENCY_CONFLICT", "That Idempotency-Key was already used for a different request");
      if (found.status === "done") return { status: found.data.status ?? status, body: found.data.body, replayed: true };
      if (found.status === "pending") throw new GovernanceError(409, "IDEMPOTENCY_IN_PROGRESS", "This request is already being processed. Check its result before trying again.");
      // "failed": the first try did nothing lasting, so this one may run.
    }
    const at = new Date().toISOString();
    const expiresAt = new Date(Date.now() + (offered ? 24 * 60 * 60_000 : DERIVED_WINDOW_MS)).toISOString();
    const base: StoredRecord<Outcome> = {
      kind: "idempotency", id, organizationId: session.organizationId, status: "pending", createdAt: found?.createdAt ?? at, updatedAt: at,
      data: { scope, requestHash, clientKey: Boolean(offered), expiresAt },
    };
    // Reserve before any side effect. If the server stops mid-action, the pending
    // record keeps a retry from paying twice; a person checks the invoice or payout.
    await records.put(base);
    let body: unknown;
    try {
      body = await work();
    } catch (error) {
      await records.put({ ...base, status: "failed", updatedAt: new Date().toISOString() }).catch(() => undefined);
      throw error;
    }
    await records.put({ ...base, status: "done", updatedAt: new Date().toISOString(), data: { ...base.data, status, body } });
    return { status, body, replayed: false };
  });
}
