import { oidcConfigured } from "../auth/oidc";
import { uaePassConfigured } from "../auth/uaepass";
import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import {
  AccountError, finishPasswordLink, finishSignup, inviteMember, normalizeEmail,
  acceptCurrentTerms, exportAccountData, privacySettings, setMarketingEmails, requestAccountDeletion, resendSignup, setSignInCode, startPasswordReset, startSignup,
  teamOf, setAccountSuspended, setSignInPolicy, signInPolicy, type CodeChallenge,
} from "../auth/accounts";
import { spaceOf } from "../marketplace/spaces";
import { effectiveRoleOf, requireSession, revokeOtherSessionsFor } from "../auth/session";
import { listSecurityEvents } from "../security/events";
import { emailHealth } from "../email/mailer";
import { logger } from "../lib/logger";
import { GovernanceError } from "../governance/service";
import { readCountries, recordRegulator } from "../marketplace/regulators";
import { requireHumanCheck } from "../security/human-check";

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
  const when = minutes === 60 ? "in an hour" : `in ${minutes} minutes`;
  res.status(429).json({ error: `Too many tries. Try again ${when}.`, code: "RATE_LIMITED" });
}

function fail(res: Response, error: unknown) {
  if (error instanceof AccountError || error instanceof GovernanceError) return res.status(error.status).json({ error: error.message, code: error.code });
  logger.error({ err: error, event: "auth.account.error", requestId: res.req?.id }, "Account request failed");
  return res.status(500).json({ error: "Something went wrong on our side. Try again in a minute.", code: "INTERNAL_ERROR" });
}

/** After a password link: a session, or the emailed code step first (staff, reviewers, or where codes are on). */
function sendIssued(res: Response, result: { token: string } | CodeChallenge) {
  if ("challenge" in result)
    return res.status(202).json({ code: "CODE_REQUIRED", challenge: result.challenge, message: "Your password is saved. We emailed you a 6-digit code. Enter it to finish signing in." });
  return res.json(result);
}

const isSuperAdmin = (session: { role: string }) => session.role === "Super Admin";

const signupEnabled = () => process.env["ORKIVA_SIGNUP_ENABLED"] !== "false";
const CHECK_INBOX = "Check your inbox. If the address can be used, we've sent an email with the next step.";

router.get("/auth/options", async (_req, res) => {
  const email = await emailHealth();
  res.json({
    signup: signupEnabled(),
    passwordSignIn: true,
    microsoft: oidcConfigured(),
    uaePass: uaePassConfigured(),
    email: { configured: email.configured },
  });
});

router.post("/auth/signup", requireHumanCheck("signup"), async (req, res) => {
  if (!signupEnabled()) return res.status(403).json({ error: "New sign-ups are closed for now. Contact ORKIVA to get an account.", code: "SIGNUP_CLOSED" });
  const email = normalizeEmail(req.body?.email);
  if (overLimit(`signup:ip:${ipOf(req)}`, 10, HOUR) || overLimit(`signup:email:${hashed(email)}`, 4, HOUR)) return limited(res, 60);
  try {
    await startSignup(req.body ?? {});
    return res.status(202).json({ ok: true, message: CHECK_INBOX });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/signup/resend", requireHumanCheck("resend"), async (req, res) => {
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

router.post("/auth/password/forgot", requireHumanCheck("forgot"), async (req, res) => {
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
    return sendIssued(res, await finishPasswordLink(req.body ?? {}, "reset"));
  } catch (error) { return fail(res, error); }
});

router.post("/auth/invitations/accept", async (req, res) => {
  if (overLimit(`accept:ip:${ipOf(req)}`, 30, 15 * 60_000)) return limited(res, 15);
  try {
    return sendIssued(res, await finishPasswordLink(req.body ?? {}, "invite"));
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

// ------------------------------------------------------------------ ORKIVA's sign-in rule and suspending accounts (team only)

/** Whether every account must confirm sign-ins with an emailed code. The ORKIVA team can read it; a Super Admin changes it. */
router.get("/auth/signin-policy", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (spaceOf(session) !== "team") return res.status(403).json({ error: "Only the ORKIVA team can see this setting.", code: "ROLE_FORBIDDEN" });
  try { return res.json({ policy: await signInPolicy() }); } catch (error) { return fail(res, error); }
});

router.put("/auth/signin-policy", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (spaceOf(session) !== "team" || !isSuperAdmin(session))
    return res.status(403).json({ error: "Only an ORKIVA Super Admin can change this setting.", code: "ROLE_FORBIDDEN" });
  if (typeof req.body?.everyone !== "boolean") return res.status(400).json({ error: "Say whether every account needs sign-in codes.", code: "INVALID_REQUEST" });
  if (overLimit(`policy:${session.sub}`, 20, HOUR)) return limited(res, 60);
  try { return res.json({ policy: await setSignInPolicy(session, req.body.everyone) }); } catch (error) { return fail(res, error); }
});

/** Suspends an account (by accountId or email) and signs it out everywhere, or lifts the suspension. Super Admin only. */
for (const [path, suspended] of [["/admin/accounts/suspend", true], ["/admin/accounts/reactivate", false]] as const) {
  router.post(path, async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return;
    if (spaceOf(session) !== "team" || !isSuperAdmin(session))
      return res.status(403).json({ error: "Only an ORKIVA Super Admin can suspend or reactivate accounts.", code: "ROLE_FORBIDDEN" });
    if (overLimit(`suspend:${session.sub}`, 60, HOUR)) return limited(res, 60);
    try { return res.json({ account: await setAccountSuspended(session, req.body ?? {}, suspended) }); } catch (error) { return fail(res, error); }
  });
}

// ------------------------------------------------------------------ privacy and security (UAE PDPL rights, account protection)

router.get("/auth/privacy", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    const settings = await privacySettings(session.sub);
    return res.json({ settings, sessionMinutes: { idle: 45, longest: 120 } });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/privacy/signin-code", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "Say whether sign-in codes should be on or off.", code: "INVALID_REQUEST" });
  try {
    await setSignInCode(session.sub, req.body.enabled, req.body?.password);
    return res.json({ settings: await privacySettings(session.sub) });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/privacy/accept-terms", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  try {
    await acceptCurrentTerms(session.sub);
    return res.json({ settings: await privacySettings(session.sub) });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/privacy/marketing", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  if (typeof req.body?.enabled !== "boolean") return res.status(400).json({ error: "Say whether you want news and offers by email.", code: "INVALID_REQUEST" });
  try {
    await setMarketingEmails(session.sub, req.body.enabled);
    return res.json({ settings: await privacySettings(session.sub) });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/sessions/sign-out-others", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`signout:${session.sub}`, 20, HOUR)) return limited(res, 60);
  try {
    const count = await revokeOtherSessionsFor(session.sub, session.sessionId);
    logger.info({ event: "security.sessions.revoked_others", requestId: req.id, actorId: session.sub, count }, "Other sessions signed out");
    return res.json({ signedOut: count });
  } catch (error) { return fail(res, error); }
});

router.get("/auth/my-data", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`export:${session.sub}`, 10, HOUR)) return limited(res, 60);
  try {
    const data = await exportAccountData(session.sub);
    logger.info({ event: "privacy.export.downloaded", requestId: req.id, actorId: session.sub }, "Account data downloaded");
    res.setHeader("Content-Disposition", 'attachment; filename="orkiva-my-data.json"');
    res.setHeader("Cache-Control", "no-store");
    return res.json(data);
  } catch (error) { return fail(res, error); }
});

router.post("/auth/privacy/delete", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  try {
    return res.status(202).json(await requestAccountDeletion(session.sub, req.body?.password));
  } catch (error) { return fail(res, error); }
});

/** The security record: ORKIVA administrators see everything, a company owner sees their own company. */
router.get("/security/events", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  const admin = effectiveRoleOf(session.role) === "Super Admin" || session.role === "Super Admin";
  const owner = session.role === "Organization Owner";
  if (!admin && !owner) return res.status(403).json({ error: "Only an administrator or the company owner can see the security record.", code: "ROLE_FORBIDDEN" });
  try {
    const limit = Number.parseInt(String(req.query["limit"] ?? "100"), 10);
    const events = await listSecurityEvents({ organizationId: admin ? null : session.organizationId, limit: Number.isFinite(limit) ? limit : 100 });
    return res.json({ events });
  } catch (error) { return fail(res, error); }
});

export default router;
