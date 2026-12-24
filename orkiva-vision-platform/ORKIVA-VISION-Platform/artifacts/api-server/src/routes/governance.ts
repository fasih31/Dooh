import { Router, type IRouter, type Request, type Response } from "express";
import { requireRoles, requireSession, type SessionClaims } from "../auth/session";
import { logger } from "../lib/logger";
import { governanceStore } from "../governance/store";
import { connectedScreens } from "../governance/events";
import { signingKey } from "../governance/keys";
import {
  GovernanceError,
  OBSERVER_ROLES,
  REGULATOR_ROLES,
  SCREEN_OWNER_ROLES,
  approvalView,
  canSeeAllScreens,
  issueDirectApproval,
  listScreensFor,
  pullApprovalAsReviewer,
  registerScreen,
  reviewScope,
  reviewPermit,
  updatePermit,
  uploadCreative,
  verifyWholeLedger,
} from "../governance/service";
import { permitFileFor, permitsToCheck, readPermitDetails } from "../governance/permits";
import { replacePlayerKey } from "../governance/player-key";
import { canReview, refuseDisabledReviewer } from "../marketplace/approval-authority";
import { recordStore } from "../marketplace/records";
import { countryOr } from "../marketplace/countries";
import { reviewerToday } from "../marketplace/reviewer-today";

/** Regulator console and screen-owner registration: /api/governance/... */
const router: IRouter = Router();

function fail(res: Response, error: unknown) {
  if (error instanceof GovernanceError) return res.status(error.status).json({ error: error.message, code: error.code });
  logger.error({ event: "governance.error", err: error, requestId: res.req?.id }, "Governance request failed");
  return res.status(500).json({ error: "The request could not be completed", code: "INTERNAL_ERROR" });
}

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {});
const isRegulator = (role: string) => role === "Regulator";

// While ORKIVA has switched government review off, a government reviewer is refused everywhere here.
router.use("/governance", refuseDisabledReviewer);

/** What a government reviewer may see: screens in its countries. ORKIVA staff see every screen; others their own. */
async function visibleScreenIds(session: SessionClaims): Promise<Set<string> | null> {
  if (canSeeAllScreens(session)) return null;
  return new Set((await listScreensFor(session, false)).map((s) => s.id));
}

router.get("/governance/overview", async (req, res) => {
  const session = requireRoles(req, res, [...OBSERVER_ROLES, ...SCREEN_OWNER_ROLES]);
  if (!session) return;
  try {
    const seeAll = canSeeAllScreens(session);
    const screens = await listScreensFor(session, seeAll);
    const ids = new Set(screens.map((s) => s.id));
    const approvals = (await governanceStore().listApprovals())
      .filter((a) => seeAll || a.claims.screens.some((id) => ids.has(id)))
      .map(approvalView);
    const files = new Map((await governanceStore().listPermitFiles()).map((f) => [f.screenId, f]));
    const live = connectedScreens();
    const key = signingKey();
    res.json({
      viewer: { role: session.role, organizationName: session.organizationName, canApprove: await canReview(session), seesAllScreens: seeAll },
      signingKey: { alg: "Ed25519", kid: key.kid, temporary: key.ephemeral },
      screens: screens.map((s) => {
        const file = files.get(s.id);
        return { ...s, liveConnection: live.has(s.id), permitFile: file ? { name: file.fileName, mime: file.mime, size: file.size, uploadedAt: file.uploadedAt } : null };
      }),
      approvals,
    });
  } catch (error) {
    fail(res, error);
  }
});

/** The reviewer's "Today": four counts for the top of Live view, for the reviewer's own countries. Read only. */
router.get("/governance/today", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try { res.json(await reviewerToday(session)); } catch (error) { fail(res, error); }
});

router.post("/governance/screens", async (req, res) => {
  const session = requireRoles(req, res, [...REGULATOR_ROLES, ...SCREEN_OWNER_ROLES]);
  if (!session) return;
  try {
    res.status(201).json(await registerScreen(session, body(req), isRegulator(session.role)));
  } catch (error) {
    fail(res, error);
  }
});

router.post("/governance/screens/:id/permit", async (req, res) => {
  const session = requireRoles(req, res, [...REGULATOR_ROLES, ...SCREEN_OWNER_ROLES]);
  if (!session) return;
  try { res.json(await updatePermit(session, String(req.params.id), body(req))); } catch (error) { fail(res, error); }
});

router.post("/governance/screens/:id/permit-review", async (req, res) => {
  // The government reviewer, or ORKIVA Verification while it is switched on: reviewPermit checks.
  const session = requireSession(req, res);
  if (!session) return;
  try { res.json(await reviewPermit(session, String(req.params.id), body(req))); } catch (error) { fail(res, error); }
});

/**
 * A new player key for a screen whose key was lost. The old key stops working at once, the new one
 * is answered this once, and the password is asked again first. The owner's administrators or the
 * ORKIVA administrators only (replacePlayerKey checks); a few times an hour per screen.
 */
router.post("/governance/screens/:id/player-key", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  res.setHeader("Cache-Control", "no-store");
  try {
    res.json(await replacePlayerKey(session, String(req.params.id), body(req)));
  } catch (error) {
    if (error instanceof GovernanceError && error.status === 429) res.setHeader("Retry-After", error.message.includes("15 minutes") ? "900" : "3600");
    fail(res, error);
  }
});

/** Reads a permit document the owner picked and suggests its number and expiry. Nothing is saved. */
router.post("/governance/permit-read", async (req, res) => {
  const session = requireRoles(req, res, [...REGULATOR_ROLES, ...SCREEN_OWNER_ROLES]);
  if (!session) return;
  try { res.json(await readPermitDetails(body(req).permitFile)); } catch (error) { fail(res, error); }
});

router.get("/governance/permits", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try { res.json(await permitsToCheck(session)); } catch (error) { fail(res, error); }
});

/** The permit document itself, shown inside the portal. Sandboxed so a crafted file can't run anything. */
router.get("/governance/screens/:id/permit-file", async (req, res) => {
  const session = requireRoles(req, res, [...OBSERVER_ROLES, ...SCREEN_OWNER_ROLES]);
  if (!session) return;
  try {
    const file = await permitFileFor(session, String(req.params.id));
    res.setHeader("Content-Type", file.mime);
    res.setHeader("Content-Disposition", `inline; filename="${file.fileName.replace(/[^A-Za-z0-9._-]/g, "_")}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
    res.setHeader("Cache-Control", "private, no-store");
    res.end(file.bytes);
  } catch (error) {
    fail(res, error);
  }
});

router.get("/governance/creatives", async (req, res) => {
  const session = requireRoles(req, res, [...OBSERVER_ROLES]);
  if (!session) return;
  try {
    // ORKIVA staff see every creative. A government office sees its own files and those approved for
    // screens in its countries; anyone else in an observer role sees only their own company's.
    if (canSeeAllScreens(session)) return void res.json({ creatives: await governanceStore().listCreatives() });
    if (!isRegulator(session.role)) return void res.json({ creatives: await governanceStore().listCreatives(session.organizationId) });
    const ids = (await visibleScreenIds(session)) ?? new Set<string>();
    const approved = new Set<string>();
    for (const approval of await governanceStore().listApprovals())
      if (approval.claims.screens.some((id) => ids.has(id))) {
        approved.add(approval.claims.creativeId);
        for (const version of approval.claims.versions ?? []) approved.add(version.creativeId);
      }
    const creatives = (await governanceStore().listCreatives()).filter((c) => c.organizationId === session.organizationId || approved.has(c.id));
    res.json({ creatives });
  } catch (error) {
    fail(res, error);
  }
});

router.post("/governance/creatives", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    if (!(await canReview(session))) return void res.status(403).json({ error: "Only the reviewer uploads public notices here", code: "ROLE_FORBIDDEN" });
    res.status(201).json(await uploadCreative(session, body(req)));
  } catch (error) {
    fail(res, error);
  }
});

router.post("/governance/approvals", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    // Only the reviewer's own public notices, on screens in its countries. Booked ads are decided from the queue.
    res.status(201).json(approvalView(await issueDirectApproval(session, body(req))));
  } catch (error) {
    fail(res, error);
  }
});

router.post("/governance/approvals/:tid/pull", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    const result = await pullApprovalAsReviewer(session, String(req.params["tid"] ?? ""), body(req)["reason"]);
    res.json({ approval: approvalView(result.approval), screensNotifiedNow: result.screensNotifiedNow });
  } catch (error) {
    fail(res, error);
  }
});

router.get("/governance/ledger", async (req, res) => {
  const session = requireRoles(req, res, [...OBSERVER_ROLES, ...SCREEN_OWNER_ROLES]);
  if (!session) return;
  try {
    const screenId = typeof req.query["screenId"] === "string" ? req.query["screenId"] : undefined;
    // A government office reads the record of its own countries' screens only.
    const ownIds = await visibleScreenIds(session);
    if (screenId && ownIds && !ownIds.has(screenId)) return res.status(404).json({ error: "Screen not found", code: "SCREEN_NOT_FOUND" });
    const limit = Math.min(Math.max(Number(req.query["limit"]) || 100, 1), 500);
    let entries = await governanceStore().listLedger({ screenId, limit: ownIds && !screenId ? 2_000 : limit, order: "desc" });
    if (ownIds && !screenId) entries = entries.filter((e) => ownIds.has(e.screenId)).slice(0, limit);
    return res.json({ entries });
  } catch (error) {
    return fail(res, error);
  }
});

router.post("/governance/ledger/verify", async (req, res) => {
  // Checks the chain's hashes and returns only a yes or no with counts, never entries, so every observer may run it.
  const session = requireRoles(req, res, [...OBSERVER_ROLES]);
  if (!session) return;
  try {
    res.json(await verifyWholeLedger());
  } catch (error) {
    fail(res, error);
  }
});

router.get("/governance/actions", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  const regulator = isRegulator(session.role);
  if (!canSeeAllScreens(session) && !regulator) return res.status(403).json({ error: "Only the regulator and ORKIVA staff can see this", code: "ROLE_FORBIDDEN" });
  try {
    if (!regulator) return res.json({ actions: await governanceStore().listActions(200) });
    return res.json({ actions: await actionsForOffice(session) });
  } catch (error) {
    return fail(res, error);
  }
});

/**
 * The audit record a government office may read: actions on screens in its countries, on approvals
 * for those screens, on ads and emergency messages for its countries, and its own people's actions.
 */
async function actionsForOffice(session: SessionClaims) {
  const store = governanceStore();
  const scope = await reviewScope(session);
  const countries = scope === "all" ? null : new Set(scope);
  const screens = (await visibleScreenIds(session)) ?? new Set<string>();
  const subjects = new Set<string>(screens);
  for (const approval of await store.listApprovals())
    if (approval.claims.screens.some((id) => screens.has(id))) subjects.add(approval.tid);
  for (const row of await recordStore().list<{ country?: unknown }>("submission", { limit: "all" }))
    if (!countries || countries.has(countryOr(row.data.country))) subjects.add(row.id);
  for (const row of await recordStore().list<{ claims?: { screens?: string[] } }>("alert", { limit: 500 }))
    if ((row.data.claims?.screens ?? []).some((id) => screens.has(id))) subjects.add(row.id);
  const ownSuffix = `(${session.organizationName})`;
  return (await store.listActions(2_000))
    .filter((action) => subjects.has(action.subject) || action.actorName.endsWith(ownSuffix))
    .slice(0, 200);
}

export default router;
