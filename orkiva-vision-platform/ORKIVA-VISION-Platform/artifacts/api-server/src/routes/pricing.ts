import { Router, type IRouter, type Request, type Response } from "express";
import { requireSession, type SessionClaims } from "../auth/session";
import { GovernanceError } from "../governance/service";
import { logger } from "../lib/logger";
import { requireHumanCheck } from "../security/human-check";
import { createDealRequest, listDealRequests, updateDealRequest } from "../marketplace/deal-requests";
import { pricingPageForTeam, publicPricing, savePricingPage } from "../marketplace/pricing-page";

/**
 * The public pricing page and the custom deal requests that come from it.
 *
 * - GET  /public/pricing             anyone: cards, questions, title, standard rates
 * - POST /public/deal-requests       anyone, with the contact form's human check
 * - GET/PUT /market/pricing-page     the ORKIVA team edits the page
 * - GET  /market/deal-requests       the ORKIVA team's list
 * - POST /market/deal-requests/:id   the ORKIVA team changes the status or note
 */
const router: IRouter = Router();

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {});

function fail(res: Response, error: unknown) {
  if (error instanceof GovernanceError) return res.status(error.status).json({ error: error.message, code: error.code });
  logger.error({ event: "pricing.error", err: error, requestId: res.req?.id }, "Pricing request failed");
  return res.status(500).json({ error: "The request could not be completed", code: "INTERNAL_ERROR" });
}

function handle(run: (req: Request, session: SessionClaims) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    try { res.json(await run(req, session)); } catch (error) { fail(res, error); }
  };
}

router.get("/public/pricing", async (_req, res) => {
  try {
    const answer = await publicPricing();
    // Short, so a change by the team shows within a minute.
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
    res.json(answer);
  } catch (error) { fail(res, error); }
});

// A few requests an hour from one address is plenty; the human check and the API-wide limit come first.
const DEAL_WINDOW_MS = 60 * 60_000;
const DEAL_LIMIT = 10;
const MAX_BUCKETS = 5_000;
const dealBuckets = new Map<string, { count: number; resetAt: number }>();
export function resetDealLimitForTests() { dealBuckets.clear(); }

function dealLimit(req: Request, res: Response): boolean {
  const now = Date.now();
  if (dealBuckets.size >= MAX_BUCKETS) for (const [key, value] of dealBuckets) if (value.resetAt <= now) dealBuckets.delete(key);
  if (dealBuckets.size >= MAX_BUCKETS) dealBuckets.clear();
  const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const current = dealBuckets.get(key);
  const bucket = !current || current.resetAt <= now ? { count: 1, resetAt: now + DEAL_WINDOW_MS } : { ...current, count: current.count + 1 };
  dealBuckets.set(key, bucket);
  if (bucket.count <= DEAL_LIMIT) return true;
  res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
  res.status(429).json({ error: "Too many requests. Try again later, or write to us from the contact page.", code: "RATE_LIMITED" });
  return false;
}

router.post("/public/deal-requests", requireHumanCheck("contact"), async (req, res) => {
  if (!dealLimit(req, res)) return;
  const input = body(req);
  // The hidden field only robots fill in: thank them and keep nothing.
  if (typeof input.website === "string" && input.website.trim()) return res.status(202).json({ accepted: true });
  try { return res.status(201).json(await createDealRequest(input, req.id ? String(req.id) : undefined)); } catch (error) { return fail(res, error); }
});

router.get("/market/pricing-page", handle(async (_req, session) => pricingPageForTeam(session)));
router.put("/market/pricing-page", handle(async (req, session) => savePricingPage(session, body(req))));

const statuses = (value: unknown) => (typeof value === "string" && value ? value.split(",").map((s) => s.trim()).filter(Boolean) : undefined);
router.get("/market/deal-requests", handle(async (req, session) => ({ requests: await listDealRequests(session, statuses(req.query.status)) })));
router.post("/market/deal-requests/:id", handle(async (req, session) => ({ request: await updateDealRequest(session, String(req.params.id), body(req)) })));

export default router;
