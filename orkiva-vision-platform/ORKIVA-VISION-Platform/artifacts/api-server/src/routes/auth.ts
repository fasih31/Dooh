import { organizationSuspended } from "../auth/organizations";
import { Router, type IRouter, type Response } from "express";
import { createHash } from "node:crypto";
import {
  authenticateDemoIdentity,
  createReferenceRegistration,
  createSession,
  demoPassword,
  publicDemoIdentities,
  requireSession,
  revokeSession,
  persistSession,
  persistSessionRevocation,
  switchDurableSessionPerspective,
  sessionSecurity,
  switchSessionPerspective,
} from "../auth/session";
import { logger } from "../lib/logger";
import { referenceAuthenticationEnabled } from "../security/config";
import { finishOidc, startOidc } from "../auth/oidc";
import { finishUaePass, startUaePass, uaePassConfigured, uaePassLogoutUrl } from "../auth/uaepass";
import { databaseConfigured } from "@workspace/db";
import { provisionReferenceIdentity } from "../persistence/auth-repository";
import { AccountError, CODE_EMAIL_OFF, finishCodeSignIn, resendSignInCode, signInWithPassword } from "../auth/accounts";
import { humanCheckProblem } from "../security/human-check";
import { emailCanSend } from "../email/mailer";

const router: IRouter = Router();
type LoginFailure = { count: number; windowStartedAt: number };
const accountFailures = new Map<string, LoginFailure>();
const ipFailures = new Map<string, LoginFailure>();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_ACCOUNT_FAILURES = 6;
const MAX_IP_FAILURES = 30;
const MAX_FAILURE_BUCKETS = 5_000;
/** After this many wrong passwords for one account or one address, sign-in also needs the human check. */
const HUMAN_CHECK_AFTER = 3;

router.get("/auth/uaepass/start", startUaePass);
router.get("/auth/uaepass/callback", (req, res, next) => {
  void finishUaePass(req, res).catch(next);
});
router.get("/auth/uaepass/logout", (_req, res) => (uaePassConfigured() ? res.redirect(302, uaePassLogoutUrl()) : res.status(404).end()));
router.get("/auth/oidc/start", startOidc);
router.get("/auth/oidc/callback", (req, res, next) => {
  void finishOidc(req, res).catch(next);
});

function accountKey(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

function trimFailures(buckets: Map<string, LoginFailure>, now: number): void {
  for (const [key, value] of buckets)
    if (now - value.windowStartedAt >= LOGIN_WINDOW_MS) buckets.delete(key);
  while (buckets.size >= MAX_FAILURE_BUCKETS) {
    const oldest = buckets.keys().next().value as string | undefined;
    if (!oldest) break;
    buckets.delete(oldest);
  }
}

function recordFailure(
  buckets: Map<string, LoginFailure>,
  key: string,
  now: number,
): LoginFailure {
  const existing = buckets.get(key);
  const next =
    !existing || now - existing.windowStartedAt >= LOGIN_WINDOW_MS
      ? { count: 1, windowStartedAt: now }
      : {
          count: existing.count + 1,
          windowStartedAt: existing.windowStartedAt,
        };
  buckets.delete(key);
  buckets.set(key, next);
  return next;
}

/** Takes one counted try back: it was counted before the check, and the password turned out to be right. */
function forgive(buckets: Map<string, LoginFailure>, key: string) {
  const found = buckets.get(key);
  if (!found) return;
  if (found.count <= 1) buckets.delete(key);
  else buckets.set(key, { ...found, count: found.count - 1 });
}

function blocked(
  record: LoginFailure | undefined,
  limit: number,
  now: number,
): boolean {
  return Boolean(
    record &&
    now - record.windowStartedAt < LOGIN_WINDOW_MS &&
    record.count >= limit,
  );
}

function requireReferenceAuthentication(res: Response): boolean {
  if (referenceAuthenticationEnabled()) return true;
  res.status(503).json({
    error: "A commissioned identity provider is required",
    code: "IDENTITY_PROVIDER_REQUIRED",
  });
  return false;
}

router.get("/auth/demo-accounts", (_req, res) => {
  if (!referenceAuthenticationEnabled())
    return res.status(404).json({
      error: "Reference identities are not available",
      code: "REFERENCE_AUTH_DISABLED",
    });
  return res.json({
    mode: "reference-demo",
    password: demoPassword,
    accounts: publicDemoIdentities(),
  });
});

router.post("/auth/login", async (req, res, next) => {
  const email = typeof req.body?.email === "string" ? req.body.email.slice(0, 320) : "";
  const password =
    typeof req.body?.password === "string" ? req.body.password.slice(0, 300) : "";
  const now = Date.now();
  trimFailures(accountFailures, now);
  trimFailures(ipFailures, now);
  const account = accountKey(email);
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const accountRecord = accountFailures.get(account);
  const ipRecord = ipFailures.get(ip);
  if (
    blocked(accountRecord, MAX_ACCOUNT_FAILURES, now) ||
    blocked(ipRecord, MAX_IP_FAILURES, now)
  ) {
    res.setHeader("Retry-After", "900");
    logger.warn(
      { event: "auth.login.rate_limited", requestId: req.id, sourceIp: req.ip },
      "Login rate limit enforced",
    );
    return res.status(429).json({
      error: "Too many unsuccessful attempts. Try again in 15 minutes, or reset your password.",
      code: "LOGIN_RATE_LIMITED",
    });
  }
  const doubtful =
    (accountRecord && now - accountRecord.windowStartedAt < LOGIN_WINDOW_MS && accountRecord.count >= HUMAN_CHECK_AFTER) ||
    (ipRecord && now - ipRecord.windowStartedAt < LOGIN_WINDOW_MS && ipRecord.count >= HUMAN_CHECK_AFTER);
  if (doubtful) {
    const problem = humanCheckProblem(req.body?.humanCheck, "login");
    if (problem) return res.status(problem.status).json({ error: problem.error, code: problem.code });
  }
  // Each try counts before the password is checked, which takes a moment: many sent at once can't all get in under the limit.
  const attempt = recordFailure(accountFailures, account, now);
  recordFailure(ipFailures, ip, now);
  const rightPassword = () => { forgive(accountFailures, account); forgive(ipFailures, ip); };
  try {
    // Reference builds keep their demo personas; everyone else signs in with
    // the password account they created and confirmed.
    const demo = referenceAuthenticationEnabled() ? authenticateDemoIdentity(email, password) : null;
    let issued: { token: string; session: import("../auth/session").SessionClaims } | null = null;
    if (demo && await organizationSuspended(demo.organizationId)) {
      rightPassword();
      return res.status(403).json({ error: "This account is suspended. Contact ORKIVA support.", code: "ACCOUNT_SUSPENDED" });
    }
    if (demo) {
      issued = createSession(demo);
      await persistSession(issued.session);
    } else {
      const result = await signInWithPassword(email, password);
      if (result.ok) issued = result.issued;
      else if (result.code === "CODE_REQUIRED") {
        // The password was right, but earlier wrong tries for this account still count until the
        // sign-in is finished with the code; resetting them here would let a guesser start over.
        rightPassword();
        return res.status(202).json({
          code: "CODE_REQUIRED", challenge: result.challenge, method: result.method,
          message: result.method === "app"
            ? "Enter the code from your authenticator app to finish signing in."
            : emailCanSend() ? "We emailed you a 6-digit code. Enter it to finish signing in." : CODE_EMAIL_OFF,
        });
      } else if (result.code !== "INVALID_CREDENTIALS") {
        const message = {
          EMAIL_NOT_VERIFIED: "Confirm your email first. Open the link we sent you, or ask for a new one.",
          ACCOUNT_SUSPENDED: "This account is suspended. Contact ORKIVA support.",
        }[result.code];
        rightPassword();
        return res.status(403).json({ error: message, code: result.code });
      }
    }
    if (!issued) {
      logger.warn(
        { event: "auth.login.failed", requestId: req.id, sourceIp: req.ip, attempt: attempt.count },
        "Login rejected",
      );
      return res.status(401).json({
        error: "Email or password is incorrect.",
        code: "INVALID_CREDENTIALS",
      });
    }
    forgive(ipFailures, ip);
    accountFailures.delete(account);
    logger.info(
      {
        event: "auth.login.succeeded",
        requestId: req.id,
        actorId: issued.session.sub,
        organizationId: issued.session.organizationId,
        role: issued.session.role,
        sessionId: issued.session.sessionId,
      },
      "Session issued",
    );
    return res.json(issued);
  } catch (error) {
    // Our own fault, or a full mailbox: not a wrong try.
    rightPassword();
    if (error instanceof AccountError) return res.status(error.status).json({ error: error.message, code: error.code });
    return next(error);
  }
});
/** Second step where codes apply: the 6-digit code from the sign-in email. */
router.post("/auth/login/code", async (req, res, next) => {
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const now = Date.now();
  trimFailures(ipFailures, now);
  if (blocked(ipFailures.get(ip), MAX_IP_FAILURES, now)) {
    res.setHeader("Retry-After", "900");
    return res.status(429).json({ error: "Too many unsuccessful attempts. Try again in 15 minutes.", code: "LOGIN_RATE_LIMITED" });
  }
  recordFailure(ipFailures, ip, now);
  try {
    const issued = await finishCodeSignIn(req.body ?? {});
    forgive(ipFailures, ip);
    accountFailures.delete(accountKey(issued.session.email));
    logger.info({ event: "auth.login.succeeded", requestId: req.id, actorId: issued.session.sub, role: issued.session.role, secondStep: "code" }, "Session issued");
    return res.json(issued);
  } catch (error) {
    if (error instanceof AccountError) {
      if (error.status !== 401) forgive(ipFailures, ip);
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    forgive(ipFailures, ip);
    return next(error);
  }
});
/** A new code for the same challenge: a few per challenge, and a few more per network address. */
const resends = new Map<string, LoginFailure>();
const RESEND_WINDOW_MS = 15 * 60 * 1000;
function resendAllowed(key: string, limit: number, now: number): boolean {
  for (const [k, v] of resends) if (now - v.windowStartedAt >= RESEND_WINDOW_MS) resends.delete(k);
  while (resends.size >= MAX_FAILURE_BUCKETS) resends.delete(resends.keys().next().value as string);
  const row = resends.get(key);
  if (!row || now - row.windowStartedAt >= RESEND_WINDOW_MS) { resends.set(key, { count: 1, windowStartedAt: now }); return true; }
  row.count += 1;
  return row.count <= limit;
}

router.post("/auth/login/code/resend", async (req, res, next) => {
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const challenge = typeof req.body?.challenge === "string" ? req.body.challenge.trim().slice(0, 200) : "";
  const now = Date.now();
  const challengeKey = `challenge:${createHash("sha256").update(challenge).digest("hex")}`;
  if (!resendAllowed(`ip:${ip}`, 10, now) || !resendAllowed(challengeKey, 3, now)) {
    res.setHeader("Retry-After", "900");
    logger.warn({ event: "auth.signin_code.resend_limited", requestId: req.id, sourceIp: req.ip }, "Sign-in code resend limit reached");
    return res.status(429).json({ error: "Too many new codes. Try again in 15 minutes.", code: "LOGIN_RATE_LIMITED" });
  }
  try {
    await resendSignInCode({ challenge });
    return res.status(202).json({ ok: true, message: emailCanSend() ? "We emailed you a new 6-digit code. The earlier code no longer works." : CODE_EMAIL_OFF });
  } catch (error) {
    if (error instanceof AccountError) return res.status(error.status).json({ error: error.message, code: error.code });
    return next(error);
  }
});

const registrations = new Map<string, LoginFailure>();
const MAX_REGISTRATIONS_PER_HOUR = 5;

/** A few new demo accounts an hour from one address is plenty; more is someone filling the database. */
function registrationAllowed(ip: string): boolean {
  const now = Date.now();
  const row = registrations.get(ip);
  if (!row || now - row.windowStartedAt > 60 * 60 * 1000) {
    if (registrations.size >= MAX_FAILURE_BUCKETS) registrations.delete(registrations.keys().next().value!);
    registrations.set(ip, { count: 1, windowStartedAt: now });
    return true;
  }
  row.count += 1;
  return row.count <= MAX_REGISTRATIONS_PER_HOUR;
}

router.post("/auth/register", async (req, res, next) => {
  if (!requireReferenceAuthentication(res)) return;
  if (!registrationAllowed(req.ip ?? "unknown")) {
    return res.status(429).json({ error: "Too many new accounts from here. Try again in an hour.", code: "REGISTRATION_RATE_LIMITED" });
  }
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  const email =
    typeof req.body?.email === "string" ? req.body.email.trim() : "";
  const company =
    typeof req.body?.company === "string" ? req.body.company.trim() : "";
  const accountType = req.body?.accountType;
  if (
    name.length < 2 ||
    !email.includes("@") ||
    company.length < 2 ||
    !["advertiser", "agency", "publisher"].includes(accountType)
  ) {
    return res.status(400).json({
      error: "Complete the required account and organization details",
      code: "REGISTRATION_INVALID",
    });
  }
  const issued = createReferenceRegistration({
    name,
    email,
    company,
    accountType,
  });
  try {
    if (databaseConfigured()) await provisionReferenceIdentity(issued.session);
    await persistSession(issued.session);
  } catch (error) {
    if ((error as { code?: string }).code === "23505") {
      return res.status(409).json({ error: "An account with this email already exists. Sign in instead.", code: "EMAIL_TAKEN" });
    }
    return next(error);
  }
  logger.info(
    {
      event: "auth.registration.created",
      requestId: req.id,
      actorId: issued.session.sub,
      organizationId: issued.session.organizationId,
      role: issued.session.role,
      sessionId: issued.session.sessionId,
    },
    "Reference organization session created",
  );
  return res.status(201).json(issued);
});

router.get("/auth/session", (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  return res.json({ session });
});

router.get("/auth/security", (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  return res.json({
    session: sessionSecurity(session),
    controls: [
      "server-validated assignments",
      "active-perspective isolation",
      "session rotation",
      "absolute expiry",
      "idle expiry",
      "revocation",
    ],
  });
});

router.post("/auth/perspective", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  const perspectiveId =
    typeof req.body?.perspectiveId === "string"
      ? req.body.perspectiveId.trim()
      : "";
  // Ids of saved accounts are "membership-" and the base64url of the membership, so they hold "_" and run past 80 characters.
  if (!/^[a-z0-9_-]{3,200}$/i.test(perspectiveId))
    return res.status(400).json({
      error: "A valid assigned perspective is required",
      code: "PERSPECTIVE_INVALID",
    });
  let issued;
  try { issued = databaseConfigured() ? await switchDurableSessionPerspective(session, perspectiveId) : switchSessionPerspective(session, perspectiveId); }
  catch (error) { return next(error); }
  if (!issued) {
    logger.warn(
      {
        event: "auth.perspective.denied",
        requestId: req.id,
        actorId: session.sub,
        organizationId: session.organizationId,
        requestedPerspectiveId: perspectiveId,
      },
      "Unassigned perspective switch denied",
    );
    return res.status(403).json({
      error: "This perspective is not assigned to your profile",
      code: "PERSPECTIVE_FORBIDDEN",
    });
  }
  logger.info(
    {
      event: "auth.perspective.switched",
      requestId: req.id,
      actorId: issued.session.sub,
      organizationId: issued.session.organizationId,
      role: issued.session.role,
      portal: issued.session.portal,
      previousSessionId: session.sessionId,
      sessionId: issued.session.sessionId,
    },
    "Active perspective switched and session rotated",
  );
  return res.json(issued);
});

router.post("/auth/logout", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  revokeSession(session);
  try { await persistSessionRevocation(session); } catch (error) { return next(error); }
  logger.info(
    {
      event: "auth.logout",
      requestId: req.id,
      actorId: session.sub,
      organizationId: session.organizationId,
      sessionId: session.sessionId,
    },
    "Reference session revoked",
  );
  res.setHeader("Clear-Site-Data", '"cache", "storage"');
  return res.status(204).send();
});

export default router;
