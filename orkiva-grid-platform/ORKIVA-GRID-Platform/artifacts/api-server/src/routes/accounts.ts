import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import {
  AccountError, finishPasswordLink, finishSignup, inviteMember, normalizeEmail,
  resendSignup, startPasswordReset, startSignup,
  teamOf,
} from "../auth/accounts";
import { effectiveRoleOf, requireSession } from "../auth/session";
import { emailHealth } from "../email/mailer";
import { logger } from "../lib/logger";
import { GovernanceError } from "../governance/service";
import { readCountries, recordRegulator } from "../marketplace/regulators";

/**
 * Sign-up, email confirmation, password reset and invitations. Answers that
 * start something by email (sign-up, resend, forgot password) always say the
 * same thing, so nobody can use them to find out who has an account.
 */
const router: IRouter = Router();

type Bucket = { count: number; startedAt: number };
const buckets = new Map<string, Bucket>();
function overLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (buckets.size > 20_000) for (const [k, v] of buckets) if (now - v.startedAt > windowMs) buckets.delete(k);
  const current = buckets.get(key);
  if (!current || now - current.startedAt > windowMs) { buckets.set(key, { count: 1, startedAt: now }); return false; }
  current.count += 1;
  return current.count > max;
}
const HOUR = 3_600_000;
const hashed = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);
const ipOf = (req: Request) => req.ip ?? req.socket.remoteAddress ?? "unknown";

function limited(res: Response, minutes: number) {
  res.setHeader("Retry-After", String(minutes * 60));
  res.status(429).json({ error: `Too many tries. Wait ${minutes} minutes and try again.`, code: "RATE_LIMITED" });
}

function fail(res: Response, error: unknown) {
  if (error instanceof AccountError || error instanceof GovernanceError) return res.status(error.status).json({ error: error.message, code: error.code });
  logger.error({ err: error, event: "auth.account.error" }, "Account request failed");
  return res.status(500).json({ error: "Something went wrong on our side. Try again in a minute.", code: "INTERNAL" });
}

const signupEnabled = () => process.env["ORKIVA_SIGNUP_ENABLED"] !== "false";
const CHECK_INBOX = "Check your inbox. If the address can be used, we've sent an email with the next step.";

router.get("/auth/options", async (_req, res) => {
  const email = await emailHealth();
  res.json({
    signup: signupEnabled(),
    passwordSignIn: true,
    microsoft: Boolean(process.env["ENTRA_TENANT_ID"] && process.env["ENTRA_CLIENT_ID"] && process.env["ENTRA_CLIENT_SECRET"]),
    email: { configured: email.configured },
  });
});

router.post("/auth/signup", async (req, res) => {
  if (!signupEnabled()) return res.status(403).json({ error: "New sign-ups are closed for now. Contact ORKIVA to get an account.", code: "SIGNUP_CLOSED" });
  const email = normalizeEmail(req.body?.email);
  if (overLimit(`signup:ip:${ipOf(req)}`, 10, HOUR) || overLimit(`signup:email:${hashed(email)}`, 4, HOUR)) return limited(res, 60);
  try {
    await startSignup(req.body ?? {});
    return res.status(202).json({ ok: true, message: CHECK_INBOX });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/signup/resend", async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (overLimit(`resend:ip:${ipOf(req)}`, 10, HOUR) || overLimit(`resend:email:${hashed(email)}`, 3, HOUR)) return limited(res, 60);
  try {
    await resendSignup(email);
    return res.status(202).json({ ok: true, message: CHECK_INBOX });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/signup/confirm", async (req, res) => {
  if (overLimit(`confirm:ip:${ipOf(req)}`, 30, 15 * 60_000)) return limited(res, 15);
  try {
    return res.status(201).json(await finishSignup(req.body ?? {}));
  } catch (error) { return fail(res, error); }
});

router.post("/auth/password/forgot", async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (overLimit(`forgot:ip:${ipOf(req)}`, 10, HOUR) || overLimit(`forgot:email:${hashed(email)}`, 3, HOUR)) return limited(res, 60);
  try {
    await startPasswordReset(email);
    return res.status(202).json({ ok: true, message: CHECK_INBOX });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/password/reset", async (req, res) => {
  if (overLimit(`reset:ip:${ipOf(req)}`, 30, 15 * 60_000)) return limited(res, 15);
  try {
    return res.json(await finishPasswordLink(req.body ?? {}, "reset"));
  } catch (error) { return fail(res, error); }
});

router.post("/auth/invitations/accept", async (req, res) => {
  if (overLimit(`accept:ip:${ipOf(req)}`, 30, 15 * 60_000)) return limited(res, 15);
  try {
    return res.json(await finishPasswordLink(req.body ?? {}, "invite"));
  } catch (error) { return fail(res, error); }
});

/**
 * The ORKIVA team invites government reviewers (who approve ads) and other team members.
 * A company owner invites colleagues into their own company (kind "colleague").
 */
router.post("/auth/invitations", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  const colleague = req.body?.kind === "colleague";
  if (!colleague && effectiveRoleOf(session.role) !== "Super Admin" && session.role !== "Super Admin")
    return res.status(403).json({ error: "Only an ORKIVA administrator can send invitations", code: "ROLE_FORBIDDEN" });
  if (overLimit(`invite:${session.sub}`, 30, HOUR)) return limited(res, 60);
  try {
    // A government reviewer reviews ads for the countries picked; the UAE when none is.
    const countries = req.body?.kind === "regulator" ? readCountries(req.body?.countries) : null;
    const invited = await inviteMember(session, req.body ?? {});
    if (countries && invited.organizationId) await recordRegulator(invited.organizationId, invited.organizationName ?? "", countries, session.name);
    return res.status(201).json({ email: invited.email, kind: invited.kind, ...(countries ? { countries } : {}) });
  } catch (error) { return fail(res, error); }
});

router.get("/auth/team", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try { return res.json({ members: await teamOf(session) }); } catch (error) { return fail(res, error); }
});

export default router;
