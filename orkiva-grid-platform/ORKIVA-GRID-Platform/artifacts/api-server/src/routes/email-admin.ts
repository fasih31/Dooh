import { Router, type IRouter, type Request, type Response } from "express";
import { requireSession, type SessionClaims } from "../auth/session";
import { emailHealth, isReservedTestAddress, sendTestEmail } from "../email/mailer";
import { emails } from "../email/templates";
import { logger } from "../lib/logger";
import { spaceOf } from "../marketplace/spaces";

/**
 * Email settings for the ORKIVA team: whether a mail server is set, what waits in the
 * outbox, and a test email that goes only to the signed-in person's own address.
 */
const router: IRouter = Router();

export const EMAIL_ADMIN_MESSAGES = {
  forbidden: "Only the ORKIVA team can see and test email.",
  tooMany: "Too many test emails. Try again in 10 minutes.",
  testAddress: "Your account uses a test address, so the email can't be delivered. Sign in with a real address to test.",
  sent: "Test email sent to your address. Check your inbox, and the spam folder too.",
  failed: "Something went wrong on our side. Try again in a minute.",
} as const;

/** The team space: ORKIVA's own staff, the same check the other team-only pages use. */
function teamSession(req: Request, res: Response): SessionClaims | null {
  const session = requireSession(req, res);
  if (!session) return null;
  if (spaceOf(session) !== "team") {
    res.status(403).json({ error: EMAIL_ADMIN_MESSAGES.forbidden, code: "ROLE_FORBIDDEN" });
    return null;
  }
  return session;
}

const TEST_LIMIT = 3;
const TEST_WINDOW_MS = 10 * 60_000;
const testSends = new Map<string, number[]>();

/** At most three test emails in ten minutes for each account. */
function overTestLimit(accountId: string): boolean {
  const now = Date.now();
  if (testSends.size > 5_000) for (const [key, times] of testSends) if (times.every((at) => now - at > TEST_WINDOW_MS)) testSends.delete(key);
  const recent = (testSends.get(accountId) ?? []).filter((at) => now - at < TEST_WINDOW_MS);
  if (recent.length >= TEST_LIMIT) { testSends.set(accountId, recent); return true; }
  recent.push(now);
  testSends.set(accountId, recent);
  return false;
}

export function resetEmailAdminForTests(): void {
  testSends.clear();
}

router.get("/admin/email", async (req, res) => {
  if (!teamSession(req, res)) return;
  try {
    return res.json(await emailHealth());
  } catch (error) {
    logger.error({ event: "email.health_failed", err: error }, "Email status could not be read");
    return res.status(500).json({ error: EMAIL_ADMIN_MESSAGES.failed, code: "INTERNAL" });
  }
});

// The address always comes from the session; any address in the body is ignored.
router.post("/admin/email/test", async (req, res) => {
  const session = teamSession(req, res);
  if (!session) return;
  const to = String(session.email ?? "").trim().toLowerCase();
  if (!to || isReservedTestAddress(to)) return res.status(422).json({ error: EMAIL_ADMIN_MESSAGES.testAddress, code: "TEST_ADDRESS" });
  if (overTestLimit(session.sub)) {
    res.setHeader("Retry-After", String(TEST_WINDOW_MS / 1000));
    return res.status(429).json({ error: EMAIL_ADMIN_MESSAGES.tooMany, code: "RATE_LIMITED" });
  }
  try {
    const result = await sendTestEmail(emails.emailTest(to, session.name));
    logger.info({ event: "email.test_requested", requestId: req.id, actorId: session.sub, ok: result.ok }, "Test email requested");
    return res.json(result.ok ? { ok: true, message: EMAIL_ADMIN_MESSAGES.sent } : result);
  } catch (error) {
    logger.error({ event: "email.test_error", err: error }, "Test email request failed");
    return res.status(500).json({ error: EMAIL_ADMIN_MESSAGES.failed, code: "INTERNAL" });
  }
});

export default router;
