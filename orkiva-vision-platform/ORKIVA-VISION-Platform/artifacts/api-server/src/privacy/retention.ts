import { databaseConfigured, getPool } from "@workspace/db";
import { logger } from "../lib/logger";
import { recordStore } from "../marketplace/records";
import type { Ticket } from "../marketplace/assistant";

/**
 * How long messages from people without an account are kept. The Privacy Notice says 12 months for the
 * contact form, so this job deletes:
 *  - messages from the contact, demo and briefing form, 12 months after they were sent;
 *  - custom deal requests from the pricing page, 12 months after the last change;
 *  - support requests made from such a message, 12 months after the last change, once they are done.
 */
export const CONTACT_KEEP_MONTHS = 12;
const DONE = ["resolved", "closed"];

function cutoffFrom(now: number): string {
  const date = new Date(now);
  date.setUTCMonth(date.getUTCMonth() - CONTACT_KEEP_MONTHS);
  return date.toISOString();
}

export async function purgeOldContactMessages(now = Date.now()): Promise<{ messages: number; requests: number }> {
  const before = cutoffFrom(now);
  const messages = databaseConfigured()
    ? (await getPool().query("delete from contact_requests where created_at < $1::timestamptz", [before])).rowCount ?? 0
    : 0;
  let requests = 0;
  const store = recordStore();
  for (const row of await store.list<Ticket>("support", { statuses: DONE, limit: "all" })) {
    if (!row.data.guest || row.updatedAt >= before || !store.remove) continue;
    await store.remove("support", row.id);
    requests += 1;
  }
  for (const row of await store.list("deal_request", { limit: "all" })) {
    if (row.updatedAt >= before || !store.remove) continue;
    await store.remove("deal_request", row.id);
    requests += 1;
  }
  if (messages || requests) logger.info({ event: "privacy.contact.purged", messages, requests }, "Old contact messages removed");
  return { messages, requests };
}
