import { Router, type IRouter, type Request, type Response } from "express";
import { requireSession } from "../auth/session";
import { logger } from "../lib/logger";
import { GovernanceError } from "../governance/service";
import {
  createWorkflow, decideSignoff, deleteWorkflow, mySignoffs, setWorkflowEnabled, updateWorkflow, workflowRuns, workflowsView, workflowTemplates,
} from "../marketplace/workflows";

/**
 * Workflows: "when this happens, check this, then do this", for each
 * company's own people. Managers create and change them; anyone a step names
 * signs it off. Everything is scoped to the signed-in person's own company.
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
const MINUTE = 60_000;

function fail(res: Response, error: unknown) {
  if (error instanceof GovernanceError) return res.status(error.status).json({ error: error.message, code: error.code });
  logger.error({ event: "workflows.error", message: error instanceof Error ? error.message : String(error) }, "Workflow request failed");
  return res.status(500).json({ error: "The request could not be completed", code: "INTERNAL_ERROR" });
}
const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {});

/** Signed in, and not over the limit: reads 120 a minute, changes 30 a minute, per person. */
function handle(kind: "read" | "write", run: (req: Request, session: NonNullable<ReturnType<typeof requireSession>>) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    if (overLimit(`workflows:${kind}:${session.sub}`, kind === "read" ? 120 : 30, MINUTE)) {
      res.setHeader("Retry-After", "60");
      res.status(429).json({ error: "Too many tries. Try again in a minute.", code: "RATE_LIMITED" });
      return;
    }
    try {
      const result = await run(req, session);
      if (!res.headersSent) res.status(status).json(result);
    } catch (error) {
      fail(res, error);
    }
  };
}

router.get("/market/workflows", handle("read", async (_req, session) => workflowsView(session)));
router.get("/market/workflows/templates", handle("read", async (_req, session) => ({ templates: await workflowTemplates(session) })));
router.get("/market/workflows/runs", handle("read", async (_req, session) => workflowRuns(session)));
router.get("/market/workflows/sign-offs", handle("read", async (_req, session) => mySignoffs(session)));
router.post("/market/workflows/sign-offs/:id", handle("write", async (req, session) => decideSignoff(session, String(req.params.id), body(req))));
router.post("/market/workflows", handle("write", async (req, session) => ({ workflow: await createWorkflow(session, body(req)) }), 201));
router.put("/market/workflows/:id", handle("write", async (req, session) => ({ workflow: await updateWorkflow(session, String(req.params.id), body(req)) })));
router.delete("/market/workflows/:id", handle("write", async (req, session) => deleteWorkflow(session, String(req.params.id))));
router.post("/market/workflows/:id/enable", handle("write", async (req, session) => ({ workflow: await setWorkflowEnabled(session, String(req.params.id), true) })));
router.post("/market/workflows/:id/disable", handle("write", async (req, session) => ({ workflow: await setWorkflowEnabled(session, String(req.params.id), false) })));

export default router;
