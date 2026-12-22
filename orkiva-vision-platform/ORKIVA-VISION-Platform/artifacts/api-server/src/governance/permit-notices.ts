import { emailsForOrganization } from "../auth/accounts";
import { queueEmails } from "../email/mailer";
import { emails } from "../email/templates";
import { logger } from "../lib/logger";
import type { ScreenRecord } from "./store";

/** Emails about permit checks. A failure is logged and never undoes the check itself. */
async function send(work: () => Promise<Parameters<typeof queueEmails>[0]>) {
  try {
    // Read who reviews first, so the email names the right reviewer.
    await (await import("../marketplace/approval-authority")).approvalMode();
    await queueEmails(await work());
  } catch (error) {
    logger.error({ err: error, event: "email.notify_failed" }, "A permit email could not be prepared");
  }
}

/**
 * Only the office that checks the screen's country hears about it: a Saudi permit never reaches the UAE reviewer.
 * While ORKIVA Verification reviews, the ORKIVA Super Admins hear instead.
 */
export function notifyPermitWaiting(screen: ScreenRecord, hasFile = false) {
  return send(async () => {
    const { reviewersFor } = await import("../marketplace/notify");
    return (await reviewersFor(screen.country)).map((email) => emails.permitWaiting(email, screen.name, screen.area, screen.ownerOrganizationName, screen.country, hasFile));
  });
}

export function notifyPermitDecision(screen: ScreenRecord) {
  return send(async () => (await emailsForOrganization(screen.ownerOrganizationId, ["publisher", "workspace-admin"]))
    .map((to) => emails.permitDecided(to, screen.name, screen.permitReview === "accepted", screen.permitReviewNote ?? "", screen.country)));
}

/** One email per reviewer for many screens added at once, in place of one email per screen. */
export function notifyPermitsWaiting(screens: ScreenRecord[]) {
  return send(async () => {
    const { reviewersFor } = await import("../marketplace/notify");
    const byCountry = new Map<ScreenRecord["country"], ScreenRecord[]>();
    for (const screen of screens) byCountry.set(screen.country, [...(byCountry.get(screen.country) ?? []), screen]);
    const out = [];
    for (const [country, list] of byCountry)
      for (const email of await reviewersFor(country)) out.push(list.length === 1
        ? emails.permitWaiting(email, list[0]!.name, list[0]!.area, list[0]!.ownerOrganizationName, country)
        : emails.permitsWaiting(email, list.length, list[0]!.ownerOrganizationName, country));
    return out;
  });
}
