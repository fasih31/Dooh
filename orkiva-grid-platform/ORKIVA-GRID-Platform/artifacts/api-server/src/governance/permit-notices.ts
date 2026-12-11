import { emailsForOrganization, emailsForRole } from "../auth/accounts";
import { queueEmails } from "../email/mailer";
import { emails } from "../email/templates";
import { logger } from "../lib/logger";
import type { ScreenRecord } from "./store";

/** Emails about permit checks. A failure is logged and never undoes the check itself. */
async function send(work: () => Promise<Parameters<typeof queueEmails>[0]>) {
  try {
    await queueEmails(await work());
  } catch (error) {
    logger.error({ err: error, event: "email.notify_failed" }, "A permit email could not be prepared");
  }
}

export function notifyPermitWaiting(screen: ScreenRecord) {
  return send(async () => (await emailsForRole(["Regulator"]))
    .map((to) => emails.permitWaiting(to, screen.name, screen.area, screen.ownerOrganizationName)));
}

export function notifyPermitDecision(screen: ScreenRecord) {
  return send(async () => (await emailsForOrganization(screen.ownerOrganizationId, ["publisher", "workspace-admin"]))
    .map((to) => emails.permitDecided(to, screen.name, screen.permitReview === "accepted", screen.permitReviewNote ?? "")));
}
