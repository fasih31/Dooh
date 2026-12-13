import { emailsForOrganization, membersWithRole } from "../auth/accounts";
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

/** Only the office that checks the screen's country hears about it: a Saudi permit never reaches the UAE reviewer. */
export function notifyPermitWaiting(screen: ScreenRecord, hasFile = false) {
  return send(async () => {
    const { regulatorCountries } = await import("../marketplace/regulators");
    const to = new Set<string>();
    for (const member of await membersWithRole(["Regulator"]))
      if ((await regulatorCountries(member.organizationId)).includes(screen.country)) to.add(member.email);
    return [...to].map((email) => emails.permitWaiting(email, screen.name, screen.area, screen.ownerOrganizationName, screen.country, hasFile));
  });
}

export function notifyPermitDecision(screen: ScreenRecord) {
  return send(async () => (await emailsForOrganization(screen.ownerOrganizationId, ["publisher", "workspace-admin"]))
    .map((to) => emails.permitDecided(to, screen.name, screen.permitReview === "accepted", screen.permitReviewNote ?? "", screen.country)));
}
