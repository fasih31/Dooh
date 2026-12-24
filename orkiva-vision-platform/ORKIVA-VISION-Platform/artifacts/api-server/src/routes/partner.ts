import express, { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { logger } from "../lib/logger";
import { GovernanceError } from "../governance/service";
import type { StoredRecord } from "../marketplace/records";
import { authenticatePartner, partnerInventory, partnerOrder, partnerOrderStatus, type Partner } from "../marketplace/partners";

/**
 * The API programmatic partners call: /api/partner/... Signed in with a
 * partner key ("Authorization: Partner opk_..."), not a person's session, and
 * rate limited per partner and per address.
 */
const router: IRouter = Router();
const partnerOf = Symbol("orkiva.partner");
type PartnerRequest = Request & { [partnerOf]?: StoredRecord<Partner> };

const WINDOW_MS = 60_000;
const hits = new Map<string, { count: number; resetAt: number }>();
function allowed(key: string, max: number): boolean {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    if (hits.size > 20_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    return true;
  }
  entry.count += 1;
  return entry.count <= max;
}

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!allowed(`ip:${req.ip}`, 120)) return res.status(429).json({ error: "Too many requests", code: "RATE_LIMITED" });
  return next();
});

async function partner(req: Request, res: Response, next: NextFunction) {
  const found = await authenticatePartner(req.get("authorization")).catch(() => null);
  if (!found) return res.status(401).json({ error: "A valid partner key is required", code: "PARTNER_AUTH" });
  if (!allowed(`partner:${found.id}`, 60)) return res.status(429).json({ error: "Too many requests", code: "RATE_LIMITED" });
  (req as PartnerRequest)[partnerOf] = found;
  return next();
}

function handle(run: (req: Request, found: StoredRecord<Partner>) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response) => {
    try {
      return res.status(status).json(await run(req, (req as PartnerRequest)[partnerOf]!));
    } catch (error) {
      if (error instanceof GovernanceError) return res.status(error.status).json({ error: error.message, code: error.code });
      logger.error({ event: "partner.error", message: error instanceof Error ? error.message : String(error) }, "Partner request failed");
      return res.status(500).json({ error: "The request could not be completed", code: "INTERNAL_ERROR" });
    }
  };
}

// The key is checked before the body is read: orders carry the ad file, up to 8 MB (about 11 MB as
// base64), and only a known partner may make the server read that much.
router.use(partner);
router.use(express.json({ limit: "12mb", strict: true, type: "application/json" }));
router.get("/inventory", handle(() => partnerInventory()));
router.post("/orders", handle((req, found) => partnerOrder(found, req.body && typeof req.body === "object" ? req.body : {}), 201));
router.get("/orders/:id", handle((req, found) => partnerOrderStatus(found, String(req.params.id))));

export default router;
