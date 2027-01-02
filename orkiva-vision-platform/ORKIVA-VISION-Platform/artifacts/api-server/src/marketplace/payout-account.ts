import type { SessionClaims } from "../auth/session";
import { AccountError, confirmSensitiveAction } from "../auth/accounts";
import { clean, GovernanceError, logAction } from "../governance/service";
import { open, seal, secretBoxReady } from "../security/secret-box";
import { notifyPayoutAccountChanged } from "./notify";
import { recordStore, type StoredRecord, withLock } from "./records";
import { canConfirmFinancial, managesCompany, spaceOf } from "./spaces";

/**
 * The bank account a screen owner is paid to.
 *
 * The account name, bank and IBAN are kept sealed (security/secret-box.ts), tied to the owner's company,
 * so they can't be read from the database or moved to another company. Only the IBAN's country and last
 * four characters are kept readable. The owner sees the IBAN masked; only people who may confirm money
 * movement open it in full, and each time is written to the activity log, as is every change.
 *
 * Without the sealing key nothing is stored: payouts can't be set up yet, and the page says so.
 */

type Account = { accountName: string; bankName: string; iban: string };
type Stored = { sealed: string; tail: string; updatedBy: { id: string; name: string; at: string }; replacedAt?: string };
export type PayoutAccountView = { ready: boolean; canChange?: boolean; account: { accountName: string; bankName: string; iban: string; updatedBy: string; updatedAt: string } | null };

const NOT_READY = "Payouts can't be set up yet. ORKIVA has to finish setting up how bank accounts are kept safe.";
const recordId = (organizationId: string) => `payout-account:${organizationId}`;
const sealedFor = (organizationId: string) => `payout-account:${organizationId}`;

/** IBAN lengths: the Gulf and the countries owners most often bank in. Any other country is checked by its check digits. */
const IBAN_LENGTH: Record<string, number> = { AE: 23, SA: 24, QA: 29, BH: 22, KW: 30, OM: 23, JO: 30, LB: 28, EG: 29, TR: 26, PK: 24, GB: 22, FR: 27, DE: 22, IT: 27, ES: 24, NL: 18, CH: 21 };

/** Checks an IBAN's shape, its length for the country and its two check digits (ISO 13616, mod 97). */
export function validIban(value: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/u.test(value)) return false;
  const length = IBAN_LENGTH[value.slice(0, 2)];
  if (length && value.length !== length) return false;
  const digits = (value.slice(4) + value.slice(0, 4)).replace(/[A-Z]/gu, (letter) => String(letter.charCodeAt(0) - 55));
  let rest = 0;
  for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

const tailOf = (iban: string) => `${iban.slice(0, 2)} •••• ${iban.slice(-4)}`;
const find = (organizationId: string) => recordStore().get<Stored>("setting", recordId(organizationId));

function unseal(organizationId: string, stored: Stored): Account {
  try { return JSON.parse(open(stored.sealed, sealedFor(organizationId)).toString("utf8")) as Account; }
  catch { throw new GovernanceError(409, "PAYOUT_ACCOUNT_UNREADABLE", "The saved bank account can't be opened. Enter it again."); }
}

function ownersOnly(session: SessionClaims) {
  if (spaceOf(session) !== "owners") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only screen owners have a bank account for payouts here");
}

function masked(organizationId: string, row: StoredRecord<Stored> | null): PayoutAccountView {
  if (!row || !secretBoxReady()) return { ready: secretBoxReady(), account: null };
  let names = { accountName: "", bankName: "" };
  // An account that no longer opens counts as none, so the page asks for it again.
  try { names = unseal(organizationId, row.data); } catch { return { ready: true, account: null }; }
  return { ready: true, account: { accountName: names.accountName, bankName: names.bankName, iban: row.data.tail, updatedBy: row.data.updatedBy.name, updatedAt: row.data.updatedBy.at } };
}

/** The owner's own account, with the IBAN masked. */
export async function myPayoutAccount(session: SessionClaims): Promise<PayoutAccountView> {
  ownersOnly(session);
  return { ...masked(session.organizationId, await find(session.organizationId)), canChange: managesCompany(session) };
}

export async function setMyPayoutAccount(session: SessionClaims, input: Record<string, unknown>): Promise<PayoutAccountView> {
  ownersOnly(session);
  // Whoever changes this decides where the company's money goes, so it takes the owner or an administrator, and their password again.
  if (!managesCompany(session)) throw new GovernanceError(403, "OWNER_ADMIN_ONLY", "Only your company's owner or administrators can change the bank account");
  if (!secretBoxReady()) throw new GovernanceError(503, "PAYOUTS_NOT_READY", NOT_READY);
  const accountName = clean(input.accountName, 120).replace(/\s+/gu, " ");
  const bankName = clean(input.bankName, 120).replace(/\s+/gu, " ");
  const iban = clean(input.iban, 60).replace(/[\s-]/gu, "").toUpperCase();
  if (accountName.length < 2) throw new GovernanceError(422, "ACCOUNT_NAME_REQUIRED", "Give the account name, as it is at the bank");
  if (bankName.length < 2) throw new GovernanceError(422, "BANK_NAME_REQUIRED", "Give the name of the bank");
  if (!validIban(iban)) throw new GovernanceError(422, "IBAN_INVALID", "That IBAN isn't right. Check every letter and number against your bank statement.");
  try { await confirmSensitiveAction(session, input.password); } catch (error) {
    if (error instanceof AccountError) throw new GovernanceError(error.status, error.code, error.message);
    throw error;
  }
  const id = recordId(session.organizationId);
  const view = await withLock(id, async () => {
    const existing = await find(session.organizationId);
    const at = new Date().toISOString();
    const account: Account = { accountName, bankName, iban };
    const record: StoredRecord<Stored> = {
      kind: "setting", id, organizationId: session.organizationId, status: "active", createdAt: existing?.createdAt ?? at, updatedAt: at,
      data: { sealed: seal(Buffer.from(JSON.stringify(account), "utf8"), sealedFor(session.organizationId)), tail: tailOf(iban), updatedBy: { id: session.sub, name: session.name, at }, ...(existing ? { replacedAt: at } : {}) },
    };
    await recordStore().put(record);
    // The log says that it changed and to which ending, never the account itself.
    await logAction(session, existing ? "payout-account.changed" : "payout-account.added", session.organizationId, { ending: iban.slice(-4) });
    return { ...masked(session.organizationId, record), canChange: true };
  });
  await notifyPayoutAccountChanged(session.organizationId, session.name, tailOf(iban));
  return view;
}

/** For a payout request: the account must be there and open. Returns what the request keeps of it. */
export async function requirePayoutAccount(organizationId: string): Promise<{ tail: string; savedAt: string }> {
  if (!secretBoxReady()) throw new GovernanceError(503, "PAYOUTS_NOT_READY", NOT_READY);
  const row = await find(organizationId);
  if (!row) throw new GovernanceError(409, "PAYOUT_ACCOUNT_REQUIRED", "Add the bank account for your payouts first");
  unseal(organizationId, row.data);
  return { tail: row.data.tail, savedAt: row.data.updatedBy.at };
}

/** The end of the account on file now, for the team's payout list. */
export async function payoutAccountTail(organizationId: string): Promise<{ tail: string; savedAt: string; replacedAt?: string } | null> {
  const row = await find(organizationId);
  return row ? { tail: row.data.tail, savedAt: row.data.updatedBy.at, ...(row.data.replacedAt ? { replacedAt: row.data.replacedAt } : {}) } : null;
}

/** A replaced account stays marked for this long, also for a payout asked for after the change. */
const RECENT_CHANGE_MS = 7 * 86_400_000;
/** True when finance should check with the owner first: the account changed since the payout was asked for, or was replaced in the last week. */
export function accountNeedsCheck(current: { savedAt: string; replacedAt?: string } | null, asked: { savedAt: string } | undefined, at = Date.now()): boolean {
  if (!current) return false;
  return Boolean(asked && asked.savedAt !== current.savedAt) || Boolean(current.replacedAt && at - Date.parse(current.replacedAt) < RECENT_CHANGE_MS);
}

/** Used when a person's account is deleted and there is no database (privacy/erasure.ts does the same in SQL). */
export async function removePayoutAccountsBy(identityId: string) {
  for (const row of await recordStore().list<Partial<Stored>>("setting", { limit: "all" }))
    if (row.id.startsWith("payout-account:") && row.data.updatedBy?.id === identityId) await recordStore().remove?.("setting", row.id);
}

/** The full account behind one payout, for the person who sends the money. Every look is logged first. */
export async function payoutAccountFor(session: SessionClaims, payoutId: string) {
  if (!canConfirmFinancial(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team's authorized finance or platform administrators may see bank accounts");
  const payout = await recordStore().get<{ ownerOrganizationId: string; account?: { savedAt: string } }>("payout", clean(payoutId, 40));
  if (!payout) throw new GovernanceError(404, "PAYOUT_NOT_FOUND", "That payout was not found");
  const owner = payout.data.ownerOrganizationId;
  const row = await find(owner);
  if (!row) throw new GovernanceError(404, "PAYOUT_ACCOUNT_MISSING", "This owner hasn't given a bank account yet. Ask them to add it under Bookings and earnings.");
  if (!secretBoxReady()) throw new GovernanceError(503, "PAYOUTS_NOT_READY", NOT_READY);
  await logAction(session, "payout-account.viewed", owner, { payoutId: payout.id, ending: row.data.tail.slice(-4) });
  const account = unseal(owner, row.data);
  return { ...account, updatedBy: row.data.updatedBy.name, updatedAt: row.data.updatedBy.at, changedSinceAsked: accountNeedsCheck({ savedAt: row.data.updatedBy.at, replacedAt: row.data.replacedAt }, payout.data.account) };
}
