import { oidcConfigured } from "../auth/oidc";
import { uaePassConfigured } from "../auth/uaepass";
import { Router, type IRouter, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import {
  AccountError, CODE_EMAIL_OFF, finishPasswordLink, finishSignup, inviteMember, normalizeEmail,
  acceptCurrentTerms, exportAccountData, privacySettings, setMarketingEmails, requestAccountDeletion, changePassword, resendSignup, setSignInCode, startPasswordReset, startSignup,
  removeColleague, teamOf, setAccountSuspended, setSignInPolicy, signInPolicy, type CodeChallenge,
  listAccounts, startTotpSetup, confirmTotpSetup, disableTotp, renewRecoveryCodes,
} from "../auth/accounts";
import { isCompanyOwner, spaceOf } from "../marketplace/spaces";
import { effectiveRoleOf, isSampleIdentity, requireSession, revokeOtherSessionsFor } from "../auth/session";
import { listSecurityEvents } from "../security/events";
import { emailCanSend, smtpConfigured } from "../email/mailer";
import { logger } from "../lib/logger";
import { GovernanceError, logAction } from "../governance/service";
import { setOrganizationSuspended } from "../marketplace/company-suspension";
import { officeFor, readCountries, recordRegulator } from "../marketplace/regulators";
import { requireHumanCheck } from "../security/human-check";
import { approveDeletionRequest, ErasureError, listDeletionRequests } from "../privacy/erasure";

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
  if (error instanceof AccountError || error instanceof GovernanceError || error instanceof ErasureError) return res.status(error.status).json({ error: error.message, code: error.code });
  logger.error({ err: error, event: "auth.account.error", requestId: res.req?.id }, "Account request failed");
  return res.status(500).json({ error: "Something went wrong on our side. Try again in a minute.", code: "INTERNAL_ERROR" });
}

/** After a password link: a session, or the emailed code step first (staff, reviewers, or where codes are on). */
function sendIssued(res: Response, result: { token: string } | CodeChallenge) {
  if ("challenge" in result)
    return res.status(202).json({
      code: "CODE_REQUIRED", challenge: result.challenge, method: result.method,
      message: result.method === "app"
        ? "Your password is saved. Enter the code from your authenticator app to finish signing in."
        : emailCanSend()
          ? "Your password is saved. We emailed you a 6-digit code. Enter it to finish signing in."
          : `Your password is saved. ${CODE_EMAIL_OFF}`,
    });
  return res.json(result);
}

const isSuperAdmin = (session: { role: string }) => session.role === "Super Admin";

const signupEnabled = () => process.env["ORKIVA_SIGNUP_ENABLED"] !== "false";
const CHECK_INBOX = "Check your inbox. If the address can be used, we've sent an email with the next step.";
/** The same answer for every address, while email is off: nothing was sent, and it says so. */
const NO_EMAIL_YET = "Our emails aren't switched on yet, so no email was sent. Contact us and we'll help you.";
const nextStep = () => (emailCanSend() ? CHECK_INBOX : NO_EMAIL_YET);

router.get("/auth/options", (_req, res) => {
  res.json({
    signup: signupEnabled(),
    passwordSignIn: true,
    microsoft: oidcConfigured(),
    uaePass: uaePassConfigured(),
    email: { configured: smtpConfigured() },
  });
});

router.post("/auth/signup", requireHumanCheck("signup"), async (req, res) => {
  if (!signupEnabled()) return res.status(403).json({ error: "New sign-ups are closed for now. Contact ORKIVA to get an account.", code: "SIGNUP_CLOSED" });
  const email = normalizeEmail(req.body?.email);
  if (overLimit(`signup:ip:${ipOf(req)}`, 10, HOUR) || overLimit(`signup:email:${hashed(email)}`, 4, HOUR)) return limited(res, 60);
  try {
    await startSignup(req.body ?? {});
    return res.status(202).json({ ok: true, message: nextStep() });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/signup/resend", requireHumanCheck("resend"), async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (overLimit(`resend:ip:${ipOf(req)}`, 10, HOUR) || overLimit(`resend:email:${hashed(email)}`, 3, HOUR)) return limited(res, 60);
  try {
    await resendSignup(email);
    return res.status(202).json({ ok: true, message: nextStep() });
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
    // With email off the link could never arrive, so none is made and no address is kept.
    if (emailCanSend()) await startPasswordReset(email);
    return res.status(202).json({ ok: true, message: nextStep() });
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
    // Another reviewer for an office already here joins it, and the office keeps its countries.
    const regulator = req.body?.kind === "regulator";
    const office = regulator ? await officeFor(req.body?.organizationId, req.body?.organizationName) : null;
    const countries = regulator && !office ? readCountries(req.body?.countries) : null;
    const invited = await inviteMember(session, req.body ?? {}, office ?? undefined);
    if (countries) await recordRegulator(invited.organizationId, invited.organizationName, countries, session.name);
    await logAction(session, invited.link ? "invitation.link_made" : "invitation.sent", invited.organizationId, { kind: invited.kind });
    res.setHeader("Cache-Control", "no-store");
    return res.status(201).json({ email: invited.email, kind: invited.kind, emailSent: !invited.link, ...(invited.link ? { link: invited.link } : {}), ...(countries ? { countries } : {}) });
  } catch (error) { return fail(res, error); }
});

router.get("/auth/team", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try { return res.json({ members: await teamOf(session) }); } catch (error) { return fail(res, error); }
});

/** The company's owner removes a colleague who left: signed out at once, with no way back in. */
router.post("/auth/team/remove", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`team-remove:${session.sub}`, 30, HOUR)) return limited(res, 60);
  try {
    const removed = await removeColleague(session, req.body?.id);
    await logAction(session, "colleague.removed", removed.id, { name: removed.name });
    return res.json({ removed });
  } catch (error) { return fail(res, error); }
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

/**
 * Every account, for the Super Admin's people list (with search, a status filter and pages), so an
 * account can be found and suspended or reactivated. Like the suspend routes, it is for the ORKIVA
 * team's Super Admins only, who look after every country. No password, key or recovery code is sent.
 */
router.get("/admin/accounts", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (spaceOf(session) !== "team" || !isSuperAdmin(session))
    return res.status(403).json({ error: "Only an ORKIVA Super Admin can see every account.", code: "ROLE_FORBIDDEN" });
  if (overLimit(`accounts:${session.sub}`, 300, HOUR)) return limited(res, 60);
  try {
    res.setHeader("Cache-Control", "no-store");
    return res.json(await listAccounts(req.query as Record<string, unknown>));
  } catch (error) { return fail(res, error); }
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

/** Suspends a whole company, with a reason, or lifts it: { organizationId, suspended, reason }. Super Admin only. */
router.post("/admin/organizations/suspend", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (spaceOf(session) !== "team" || !isSuperAdmin(session))
    return res.status(403).json({ error: "Only an ORKIVA Super Admin can suspend a company or lift it.", code: "ROLE_FORBIDDEN" });
  if (overLimit(`suspend:${session.sub}`, 60, HOUR)) return limited(res, 60);
  try { return res.json({ organization: await setOrganizationSuspended(session, req.body ?? {}) }); } catch (error) { return fail(res, error); }
});

/**
 * Deletion requests, for an ORKIVA Super Admin: each request's dates and status (account numbers only).
 * A request runs by itself when it falls due; "run now" approves it and carries it out at once.
 */
router.get("/admin/deletion-requests", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (spaceOf(session) !== "team" || !isSuperAdmin(session))
    return res.status(403).json({ error: "Only an ORKIVA Super Admin can see deletion requests.", code: "ROLE_FORBIDDEN" });
  try {
    res.setHeader("Cache-Control", "no-store");
    return res.json({ requests: await listDeletionRequests() });
  } catch (error) { return fail(res, error); }
});

router.post("/admin/deletion-requests/run", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (spaceOf(session) !== "team" || !isSuperAdmin(session))
    return res.status(403).json({ error: "Only an ORKIVA Super Admin can run a deletion request.", code: "ROLE_FORBIDDEN" });
  if (overLimit(`erase:${session.sub}`, 60, HOUR)) return limited(res, 60);
  const accountId = typeof req.body?.accountId === "string" ? req.body.accountId.trim().slice(0, 120) : "";
  try {
    const outcome = await approveDeletionRequest(session, accountId);
    return res.json({ request: { accountId: outcome.accountId, status: "completed", completedAt: outcome.completedAt } });
  } catch (error) { return fail(res, error); }
});

// ------------------------------------------------------------------ privacy and security (UAE PDPL rights, account protection)

router.get("/auth/privacy", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    const settings = await privacySettings(session.sub);
    // sample: one of the self-serve demo's people, who has no password to ask for again.
    return res.json({ settings, ...(isSampleIdentity(session.sub) ? { sample: true } : {}), sessionMinutes: { idle: 45, longest: 120 } });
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

/**
 * Authenticator app: start (password again; answers the key and the otpauth:// address), confirm with a
 * current code (answers ten recovery codes, once), turn off (password and a code or recovery code), and
 * new recovery codes. Wrong codes here share the settings limit: 10 tries in 15 minutes.
 */
router.post("/auth/privacy/totp/setup", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  try {
    res.setHeader("Cache-Control", "no-store");
    return res.json(await startTotpSetup(session, req.body?.password));
  } catch (error) { return fail(res, error); }
});

router.post("/auth/privacy/totp/confirm", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  try {
    const { recoveryCodes } = await confirmTotpSetup(session, req.body?.code);
    res.setHeader("Cache-Control", "no-store");
    return res.json({ recoveryCodes, settings: await privacySettings(session.sub) });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/privacy/totp/disable", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  try {
    await disableTotp(session, req.body ?? {});
    return res.json({ settings: await privacySettings(session.sub) });
  } catch (error) { return fail(res, error); }
});

router.post("/auth/privacy/totp/recovery-codes", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  try {
    const { recoveryCodes } = await renewRecoveryCodes(session, req.body ?? {});
    res.setHeader("Cache-Control", "no-store");
    return res.json({ recoveryCodes, settings: await privacySettings(session.sub) });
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

router.post("/auth/privacy/password", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (overLimit(`privacy:${session.sub}`, 10, 15 * 60_000)) return limited(res, 15);
  try {
    await changePassword(session.sub, req.body ?? {});
    const signedOut = await revokeOtherSessionsFor(session.sub, session.sessionId);
    return res.json({ changed: true, signedOut });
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
  const owner = isCompanyOwner(session);
  if (!admin && !owner) return res.status(403).json({ error: "Only an administrator or the company owner can see the security record.", code: "ROLE_FORBIDDEN" });
  try {
    const limit = Number.parseInt(String(req.query["limit"] ?? "100"), 10);
    const events = await listSecurityEvents({ organizationId: admin ? null : session.organizationId, limit: Number.isFinite(limit) ? limit : 100 });
    return res.json({ events });
  } catch (error) { return fail(res, error); }
});

export default router;
