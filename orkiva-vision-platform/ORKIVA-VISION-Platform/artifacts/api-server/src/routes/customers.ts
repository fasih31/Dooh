import { Router, type IRouter, type Request, type Response } from "express";
import { requireSession } from "../auth/session";
import { logger } from "../lib/logger";
import { GovernanceError } from "../governance/service";
import { addCustomerNote, crmDashboard, customerProfile, customersCsv, listCustomers, updateCustomer } from "../crm/customers";

/**
 * Customer management (CRM), under /api/crm/...
 *
 * One set of addresses for both lists: the ORKIVA team gets every onboarded
 * organization, a screen owner gets the brands that booked its screens. The
 * list is picked on the server from the signed-in person's own session (see
 * crm/customers.ts), never from anything in the request, so a company can
 * only ever reach its own customers.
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
  logger.error({ event: "crm.error", err: error, requestId: res.req?.id }, "Customer management request failed");
  return res.status(500).json({ error: "The request could not be completed", code: "INTERNAL_ERROR" });
}
const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {});
const query = (req: Request): Record<string, unknown> => (req.query && typeof req.query === "object" ? (req.query as Record<string, unknown>) : {});

/** Signed in, and not over the limit: reads 120 a minute, changes 30 a minute, per person. */
function handle(kind: "read" | "write", run: (req: Request, res: Response, session: NonNullable<ReturnType<typeof requireSession>>) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    if (overLimit(`crm:${kind}:${session.sub}`, kind === "read" ? 120 : 30, MINUTE)) {
      res.setHeader("Retry-After", "60");
      res.status(429).json({ error: "Too many tries. Try again in a minute.", code: "RATE_LIMITED" });
      return;
    }
    try {
      const result = await run(req, res, session);
      if (!res.headersSent) res.status(status).json(result);
    } catch (error) {
      fail(res, error);
    }
  };
}

router.get("/crm/dashboard", handle("read", async (_req, _res, session) => crmDashboard(session)));
router.get("/crm/customers", handle("read", async (req, res, session) => {
  if (req.query.format !== "csv") return listCustomers(session, query(req));
  const csv = await customersCsv(session, query(req));
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="customers-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
  return undefined;
}));
router.get("/crm/customers/:id", handle("read", async (req, _res, session) => customerProfile(session, String(req.params.id))));
router.put("/crm/customers/:id", handle("write", async (req, _res, session) => updateCustomer(session, String(req.params.id), body(req))));
router.post("/crm/customers/:id/notes", handle("write", async (req, _res, session) => addCustomerNote(session, String(req.params.id), body(req)), 201));

export default router;
