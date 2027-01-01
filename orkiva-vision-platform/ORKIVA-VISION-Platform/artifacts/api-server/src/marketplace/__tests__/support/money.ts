import type { SessionClaims } from "../../../auth/session";
import type { Booking, Invoice } from "../../commerce";
import { setMyPayoutAccount } from "../../payout-account";
import { recordStore } from "../../records";

/** Made-up accounts with correct check digits. They belong to nobody. */
export const TEST_IBAN = "AE070331234567890123456";
export const TEST_IBAN_SA = "SA0380000000608010167519";

/** An owner gives a bank account, so it can ask for a payout. */
export const givePayoutAccount = (owner: SessionClaims, iban = TEST_IBAN) =>
  setMyPayoutAccount(owner, { accountName: "Synthetic Screens LLC", bankName: "Synthetic Bank", iban });

/** Moves every booking and bill back in time, as if that many days had passed. An owner's share is ready once its days have run. */
export async function daysPass(days: number) {
  const back = (iso: string) => new Date(Date.parse(iso) - days * 86_400_000).toISOString();
  const records = recordStore();
  for (const row of await records.list<Invoice>("invoice", { limit: "all" })) await records.put({ ...row, data: { ...row.data, from: back(row.data.from), to: back(row.data.to) } });
  for (const row of await records.list<Booking>("booking", { limit: "all" })) await records.put({ ...row, data: { ...row.data, from: back(row.data.from), to: back(row.data.to) } });
  for (const row of await records.list<{ validFrom: string; validTo: string }>("submission", { limit: "all" }))
    await records.put({ ...row, data: { ...row.data, validFrom: back(row.data.validFrom), validTo: back(row.data.validTo) } });
}
