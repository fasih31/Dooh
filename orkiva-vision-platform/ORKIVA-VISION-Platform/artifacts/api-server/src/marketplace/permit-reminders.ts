import { emailsForOrganization } from "../auth/accounts";
import { queueEmails } from "../email/mailer";
import { emails } from "../email/templates";
import { uaeToday } from "../governance/service";
import { governanceStore, type ScreenRecord } from "../governance/store";
import { logger } from "../lib/logger";
import { recordStore } from "./records";
import type { Submission } from "./submissions";

/**
 * Reminders before a screen's permit runs out. Once a permit expires, the
 * screen can't be booked and ads on it can't be approved, so the owner hears
 * 30 days before, 7 days before, and once more after it has ended. Each reminder goes
 * once per permit: a renewed permit (a new expiry date) starts again.
 *
 * The sweep runs every few hours on the server. It sends nothing for a
 * permit that is missing, refused, or already handled.
 */

export const REMINDER_DAYS = [30, 7] as const;
const DAY_MS = 86_400_000;

export type PermitReminder = { screenId: string; screenName: string; expiresOn: string; daysLeft: number; stage: "30" | "7" | "expired"; adsAfter: number; sentTo: number };

/** Whole days from today (UAE date) to the expiry date. 0 means it ends today; below 0 it has ended. */
export function daysUntil(expiresOn: string, now = new Date()): number {
  return Math.round((Date.parse(`${expiresOn}T00:00:00Z`) - Date.parse(`${uaeToday(now)}T00:00:00Z`)) / DAY_MS);
}

/** Which reminder is due for this many days left, if any: the nearest one not yet passed. */
export function stageFor(daysLeft: number): PermitReminder["stage"] | null {
  if (daysLeft < 0) return "expired";
  if (daysLeft <= 7) return "7";
  if (daysLeft <= 30) return "30";
  return null;
}

const sentId = (screen: Pick<ScreenRecord, "id" | "permitExpiresOn">, stage: string) => `permit-reminder:${screen.id}:${screen.permitExpiresOn}:${stage}`;

/** Booked ads (waiting or approved) on this screen that run past the permit's last day. */
async function adsRunningPast(screenId: string, expiresOn: string): Promise<number> {
  const lastMoment = Date.parse(`${expiresOn}T20:00:00Z`); // midnight UAE time at the end of that day
  const rows = await recordStore().list<Submission>("submission", { statuses: ["waiting", "changes", "approved"], limit: "all" });
  return rows.filter((row) => row.data.screens.includes(screenId) && Date.parse(row.data.validTo) > lastMoment).length;
}

/** Sends every reminder that is due and not yet sent. Returns what it sent. */
export async function runPermitReminders(now = new Date()): Promise<PermitReminder[]> {
  const sent: PermitReminder[] = [];
  for (const screen of await governanceStore().listScreens()) {
    // A refused permit already told the owner what to fix. A missing one has nothing to remind about.
    if (!screen.permitExpiresOn || !screen.permitRef || screen.permitReview === "refused") continue;
    const daysLeft = daysUntil(screen.permitExpiresOn, now);
    const stage = stageFor(daysLeft);
    if (!stage) continue;
    // Long expired permits get no late reminder when the sweep first runs.
    if (stage === "expired" && daysLeft < -3) continue;
    const id = sentId(screen, stage);
    if (await recordStore().get("setting", id)) continue;
    // A later stage already sent (say the server was off at 30 days and the 7-day one went) means the earlier one is skipped.
    if (stage === "30" && await recordStore().get("setting", sentId(screen, "7"))) continue;
    const adsAfter = await adsRunningPast(screen.id, screen.permitExpiresOn);
    const to = await emailsForOrganization(screen.ownerOrganizationId, ["publisher", "workspace-admin"]);
    const at = now.toISOString();
    // Mark it first, so two servers running the sweep at once send it only once: the second finds it there and stops.
    const fresh = await recordStore().create({ kind: "setting", id, organizationId: screen.ownerOrganizationId, status: "sent", createdAt: at, updatedAt: at, data: { screenId: screen.id, expiresOn: screen.permitExpiresOn, stage, daysLeft, adsAfter, sentTo: to.length } });
    if (!fresh) continue;
    await queueEmails(to.map((email) => stage === "expired"
      ? emails.permitExpired(email, screen.name, screen.permitExpiresOn!, adsAfter, screen.country)
      : emails.permitExpiring(email, screen.name, screen.permitExpiresOn!, daysLeft, adsAfter, screen.country)));
    sent.push({ screenId: screen.id, screenName: screen.name, expiresOn: screen.permitExpiresOn, daysLeft, stage, adsAfter, sentTo: to.length });
  }
  if (sent.length) logger.info({ event: "permit.reminders", count: sent.length }, "Permit reminders sent");
  return sent;
}
