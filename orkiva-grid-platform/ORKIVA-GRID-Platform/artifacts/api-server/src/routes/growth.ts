import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import {
  AddVenueScreenBody,
  CreateBuyQuoteBody,
  CreateVenueBody,
  DecideAiProposalBody,
  DecidePublicApprovalBody,
  ListLocalScreensQueryParams,
  ListTrustAuditQueryParams,
  RecommendAiPurchaseBody,
  RecordPlayBody,
  RequestOrderApprovalBody,
  ReviewVenueBody,
  SetScreenListingBody,
  UpdateScreenAvailabilityBody,
  VerifyReceiptBody,
} from "@workspace/api-zod";
import { requireSession, type SessionClaims } from "../auth/session";
import * as growth from "../growth/service";
import { GrowthError } from "../growth/service";

const router: IRouter = Router();

type Handler = (req: Request, res: Response) => Promise<unknown>;

/** Runs a handler and turns GrowthError refusals into JSON error responses. */
const handle = (status: number, handler: Handler) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = await handler(req, res);
    if (res.headersSent) return;
    return res.status(status).json(body);
  } catch (error) {
    if (error instanceof GrowthError) return res.status(error.status).json({ error: error.message, code: error.code, ...error.extra });
    return next(error);
  }
};

const withSession = (status: number, handler: (req: Request, session: SessionClaims) => Promise<unknown>) =>
  handle(status, async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return undefined;
    return handler(req, session);
  });

const param = (req: Request, name: string) => {
  const value = req.params[name];
  if (typeof value !== "string" || value.length < 3 || value.length > 120) throw new GrowthError(404, "NOT_FOUND", "Not found");
  return value;
};

const LOOPBACK_ORIGIN = /^http:\/\/(?:localhost|127(?:\.\d{1,3}){3})(?::\d+)?$/;

/**
 * The origin put in approval links. Only an origin the deployment trusts is used,
 * so a request cannot plant someone else's site in the message.
 */
function appOrigin(req: Request): string {
  const configured = process.env["ORKIVA_PUBLIC_APP_ORIGIN"]?.replace(/\/$/, "");
  const basePath = (process.env["ORKIVA_PUBLIC_APP_BASE_PATH"] ?? "").replace(/\/$/, "");
  if (configured) return `${configured}${basePath}`;
  const origin = req.header("origin") ?? "";
  const allowed = (process.env["ORKIVA_ALLOWED_ORIGINS"] ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  if (allowed.includes(origin) || (process.env["NODE_ENV"] !== "production" && LOOPBACK_ORIGIN.test(origin))) return `${origin}${basePath}`;
  return basePath;
}

// 1. Local venues
router.get("/venues", withSession(200, (_req, session) => growth.listVenues(session)));
router.post("/venues", withSession(201, (req, session) => growth.createVenue(session, CreateVenueBody.parse(req.body))));
router.post("/venues/:id/review", withSession(200, (req, session) => growth.reviewVenue(session, param(req, "id"), ReviewVenueBody.parse(req.body))));
router.post("/venues/:id/screens", withSession(201, (req, session) => growth.addScreen(session, param(req, "id"), AddVenueScreenBody.parse(req.body))));
router.post("/venue-screens/:id/player-token", withSession(200, (req, session) => growth.issuePlayerToken(session, param(req, "id"))));
router.post("/venue-screens/:id/listing", withSession(200, (req, session) => growth.setListing(session, param(req, "id"), SetScreenListingBody.parse(req.body).action)));
router.get("/venue-screens/:id/availability", withSession(200, (req, session) => growth.getAvailability(session, param(req, "id"))));
router.put("/venue-screens/:id/availability", withSession(200, (req, session) => growth.updateAvailability(session, param(req, "id"), UpdateScreenAvailabilityBody.parse(req.body).weeks)));
router.get("/public/local-screens", handle(200, async (req) => growth.listLocalScreens(ListLocalScreensQueryParams.parse(req.query))));

// 2. Easy AED buying
router.get("/buy/packages", handle(200, async () => growth.buyCatalog()));
router.post("/buy/quotes", withSession(201, (req, session) => growth.createQuote(session, CreateBuyQuoteBody.parse(req.body))));
router.get("/buy/orders", withSession(200, (_req, session) => growth.listOrders(session)));
router.get("/buy/orders/:id", withSession(200, (req, session) => growth.getOrderDetail(session, param(req, "id"))));
router.post("/buy/orders/:id/approval-request", withSession(201, (req, session) => growth.requestApproval(session, param(req, "id"), RequestOrderApprovalBody.parse(req.body), appOrigin(req))));
router.post("/buy/orders/:id/approve", withSession(200, (req, session) => growth.approveInApp(session, param(req, "id"))));
router.post("/buy/orders/:id/confirm", withSession(200, (req, session) => growth.confirmOrder(session, param(req, "id"))));
router.get("/public/approvals/:token", handle(200, async (req) => growth.getPublicApproval(param(req, "token"))));
router.post("/public/approvals/:token/decision", handle(200, async (req) => growth.decidePublicApproval(param(req, "token"), DecidePublicApprovalBody.parse(req.body))));

// 3. Proof and trust
router.post("/trust/plays", handle(201, async (req) => growth.recordPlay(req.header("x-player-token") ?? undefined, RecordPlayBody.parse(req.body))));
router.get("/trust/orders/:id/proof", withSession(200, (req, session) => growth.getOrderProof(session, param(req, "id"))));
router.get("/public/proof-of-play/receipts/:id", handle(200, async (req) => growth.getPublicReceipt(param(req, "id"))));
router.post("/public/proof-of-play/verify", handle(200, async (req) => growth.verifyReceipt(VerifyReceiptBody.parse(req.body))));
router.get("/trust/ai-proposals", withSession(200, (_req, session) => growth.listProposals(session)));
router.post("/trust/ai-proposals/recommend", withSession(201, (req, session) => growth.recommendPurchase(session, RecommendAiPurchaseBody.parse(req.body))));
router.post("/trust/ai-proposals/:id/decision", withSession(200, (req, session) => growth.decideProposal(session, param(req, "id"), DecideAiProposalBody.parse(req.body))));
router.post("/trust/ai-proposals/:id/execute", withSession(200, (req, session) => growth.executeProposal(session, param(req, "id"))));
router.get("/trust/audit", withSession(200, (req, session) => growth.listAudit(session, ListTrustAuditQueryParams.parse(req.query).resourceId)));
router.get("/trust/audit/verify", withSession(200, () => growth.verifyAudit()));

export default router;
