import { Router, type IRouter, type Request, type Response } from "express";
import { requireRoles, requireSession } from "../auth/session";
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
  issueApproval,
  listScreensFor,
  pullApproval,
  registerScreen,
  reviewPermit,
  updatePermit,
  uploadCreative,
  verifyWholeLedger,
} from "../governance/service";
import { permitFileFor, permitsToCheck, readPermitDetails } from "../governance/permits";

/** Regulator console and screen-owner registration: /api/governance/... */
const router: IRouter = Router();

function fail(res: Response, error: unknown) {
  if (error instanceof GovernanceError) return res.status(error.status).json({ error: error.message, code: error.code });
  logger.error({ event: "governance.error", err: error, requestId: res.req?.id }, "Governance request failed");
  return res.status(500).json({ error: "The request could not be completed", code: "INTERNAL_ERROR" });
}

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {});
const isRegulator = (role: string) => role === "Regulator";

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
      viewer: { role: session.role, organizationName: session.organizationName, canApprove: isRegulator(session.role), seesAllScreens: seeAll },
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
  const session = requireRoles(req, res, [...REGULATOR_ROLES]);
  if (!session) return;
  try { res.json(await reviewPermit(session, String(req.params.id), body(req))); } catch (error) { fail(res, error); }
});

/** Reads a permit document the owner picked and suggests its number and expiry. Nothing is saved. */
router.post("/governance/permit-read", async (req, res) => {
  const session = requireRoles(req, res, [...REGULATOR_ROLES, ...SCREEN_OWNER_ROLES]);
  if (!session) return;
  try { res.json(await readPermitDetails(body(req).permitFile)); } catch (error) { fail(res, error); }
});

router.get("/governance/permits", async (req, res) => {
  const session = requireRoles(req, res, [...REGULATOR_ROLES]);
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
    // Regulators and ORKIVA staff see every creative; anyone else in an observer role sees only their own company's.
    const scope = canSeeAllScreens(session) ? undefined : session.organizationId;
    res.json({ creatives: await governanceStore().listCreatives(scope) });
  } catch (error) {
    fail(res, error);
  }
});

router.post("/governance/creatives", async (req, res) => {
  const session = requireRoles(req, res, [...REGULATOR_ROLES]);
  if (!session) return;
  try {
    res.status(201).json(await uploadCreative(session, body(req)));
  } catch (error) {
    fail(res, error);
  }
});

router.post("/governance/approvals", async (req, res) => {
  const session = requireRoles(req, res, [...REGULATOR_ROLES]);
  if (!session) return;
  try {
    res.status(201).json(approvalView(await issueApproval(session, body(req))));
  } catch (error) {
    fail(res, error);
  }
});

router.post("/governance/approvals/:tid/pull", async (req, res) => {
  const session = requireRoles(req, res, [...REGULATOR_ROLES]);
  if (!session) return;
  try {
    const result = await pullApproval(session, String(req.params["tid"] ?? ""), body(req)["reason"]);
    res.json({ approval: approvalView(result.approval), screensNotifiedNow: result.screensNotifiedNow });
  } catch (error) {
    fail(res, error);
  }
});

router.get("/governance/ledger", async (req, res) => {
  const session = requireRoles(req, res, [...OBSERVER_ROLES, ...SCREEN_OWNER_ROLES]);
  if (!session) return;
  try {
    const seeAll = canSeeAllScreens(session);
    const screenId = typeof req.query["screenId"] === "string" ? req.query["screenId"] : undefined;
    const ownIds = seeAll ? null : new Set((await listScreensFor(session, false)).map((s) => s.id));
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
  if (!canSeeAllScreens(session)) return res.status(403).json({ error: "Only the regulator and ORKIVA staff can see this", code: "ROLE_FORBIDDEN" });
  try {
    return res.json({ actions: await governanceStore().listActions(200) });
  } catch (error) {
    return fail(res, error);
  }
});

export default router;
