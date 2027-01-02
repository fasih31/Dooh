import { forecastFor } from "../marketplace/forecast";
import { Router, type IRouter, type Request, type Response } from "express";
import { requireSession, type SessionClaims } from "../auth/session";
import { runOnce } from "../marketplace/once";
import { guardContextOf, guardInput } from "../ai/guard";
import { logger } from "../lib/logger";
import { inspectAiInput } from "../security/ai-policy";
import { governanceStore } from "../governance/store";
import { GovernanceError } from "../governance/service";
import { spaceOf } from "../marketplace/spaces";
import { audiencePackages, bookingScreens } from "../marketplace/packages";
import { planCampaign } from "../marketplace/planner";
import { canCreatePartners, createPartner, listPartners, revokePartner } from "../marketplace/partners";
import { exposureCsv, exposureLog, listStudies, requestStudy, updateStudy } from "../marketplace/measurement";
import { bookableScreens, cancelSubmission, decideSubmission, listSubmissions, repeatAd, sendChanges, submitAd, uploadAdVersion, type SubmissionStatus } from "../marketplace/submissions";
import { endAlert, issueAlert, listAlertsFor } from "../marketplace/alerts";
import { approvalAuthorityFor, publicApprovalAuthority, refuseDisabledReviewer, setApprovalAuthority } from "../marketplace/approval-authority";
import { commissionFor, removeCommissionDeal, setCommission, setCommissionDeal } from "../marketplace/commission";
import { listRegulators, officeSeesCreative, setRegulatorCountries } from "../marketplace/regulators";
import { addArea, addCity, addCountry, countryAdmin, listCountriesAdmin, publicCountries, refreshCountriesIfStale, updateArea, updateCity, updateCountry } from "../marketplace/country-settings";
import { getSessionClaims } from "../auth/session";
import { advanceInstall, artworkFor, listInstalls, proofPhoto } from "../marketplace/installs";
import { linkResults, linkResultsCsv, qrFor } from "../marketplace/links";
import { pacingFor, pauseScreen, setAutoPause } from "../marketplace/pacing";
import { myRules, previewAdCheck, setMyRules } from "../marketplace/brand-safety";
import { approvalTimes } from "../marketplace/approval-times";
import { einvoiceQrSvg, einvoiceXml, sendEInvoice, verifyChain } from "../marketplace/einvoice";
import { issueCreditNote, listCreditNotes } from "../marketplace/credit-notes";
import { myTaxDetails, setMyTaxDetails } from "../marketplace/tax-details";
import { companyCheckFile, decideCompanyCheck, listCompanyChecks, myCompanyCheck, readCompanyDocument, sendCompanyCheck, setCheckSettings } from "../marketplace/company-checks";
import { availabilityFor, closeDays, freeDaysFor, freeScreensByDay, openDays, screenCalendar } from "../marketplace/availability";
import { myPayoutAccount, payoutAccountFor, setMyPayoutAccount } from "../marketplace/payout-account";
import { bulkScreens } from "../marketplace/bulk-screens";
import { settleInvoicePayment, settlePayout } from "../marketplace/payment-outcome";
import { decideRefund, listRefunds, refundEstimate, requestRefund } from "../marketplace/refunds";
import { refundCheck } from "../marketplace/refund-check";
import { swapsFor } from "../marketplace/swaps";
import { addScreenMedia, getScreenMedia, parseRange, publicMediaFile, removeScreenMedia } from "../marketplace/screen-media";
import { brandResults, governmentReport, hourlyPricing, screenHealth } from "../marketplace/insights";
import { askOrkiva, askSupport, helpFor, listTickets, openTicket, replyTicket } from "../marketplace/assistant";
import { contactRequestToTicket, getTicket, listContactRequests, supportAgents, updateContactRequest, updateTicket } from "../marketplace/support-desk";
import {
  adminOverview, bankDetailsFor, decidePayout, listBookings, listInvoices, listListings, marketMap, markInvoicePaid, ownerEarnings, payInvoice, paymentReady, quoteFor,
  requestPayout, setListing, setScreenNames,
} from "../marketplace/commerce";

/** The simple marketplace: one API for the four spaces, under /api/market/... */
const router: IRouter = Router();
// While ORKIVA has switched government review off, a government reviewer's requests are refused here too.
router.use("/market", refuseDisabledReviewer);

function fail(res: Response, error: unknown) {
  // A change that needs confirming (switching a country off, changing its VAT) says what it reaches.
  if (error instanceof GovernanceError) return res.status(error.status).json({ ...error.details, error: error.message, code: error.code, ...("impact" in error ? { impact: (error as { impact: unknown }).impact } : {}) });
  logger.error({ event: "market.error", err: error, requestId: res.req?.id }, "Marketplace request failed");
  return res.status(500).json({ error: "The request could not be completed", code: "INTERNAL_ERROR" });
}
const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {});

/** A tighter limit for the public free-days count than the site-wide one: 40 a minute from one address. */
const PUBLIC_FREE_PER_MINUTE = 40;
const publicFreeHits = new Map<string, { count: number; resetAt: number }>();
function publicFreeLimit(req: Request, res: Response, next: () => void) {
  const now = Date.now();
  if (publicFreeHits.size > 5_000) for (const [key, value] of publicFreeHits) if (value.resetAt <= now) publicFreeHits.delete(key);
  const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const current = publicFreeHits.get(key);
  const bucket = !current || current.resetAt <= now ? { count: 1, resetAt: now + 60_000 } : { ...current, count: current.count + 1 };
  publicFreeHits.set(key, bucket);
  if (bucket.count > PUBLIC_FREE_PER_MINUTE) {
    res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
    return void res.status(429).json({ error: "Too many requests. Try again in a minute.", code: "RATE_LIMITED" });
  }
  next();
}

/** At most this many of one costly request a minute from one person. */
const personHits = new Map<string, { count: number; resetAt: number }>();
function perPerson(what: string, perMinute: number) {
  return (req: Request, res: Response, next: () => void) => {
    const now = Date.now();
    if (personHits.size > 5_000) for (const [key, value] of personHits) if (value.resetAt <= now) personHits.delete(key);
    const key = `${what}:${getSessionClaims(req)?.sub ?? req.ip ?? "unknown"}`;
    const current = personHits.get(key);
    const bucket = !current || current.resetAt <= now ? { count: 1, resetAt: now + 60_000 } : { ...current, count: current.count + 1 };
    personHits.set(key, bucket);
    if (bucket.count > perMinute) {
      res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
      return void res.status(429).json({ error: "Too many requests. Try again in a minute.", code: "RATE_LIMITED" });
    }
    next();
  };
}

function handle(run: (req: Request, res: Response, session: NonNullable<ReturnType<typeof requireSession>>) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    try {
      const result = await run(req, res, session);
      if (!res.headersSent) res.status(status).json(result);
    } catch (error) {
      fail(res, error);
    }
  };
}

/**
 * Like handle, for an action that moves money or books screens: it runs once for a
 * double press, a retry or a replay, and every copy gets the first answer (VIS-02).
 */
function handleOnce(run: (req: Request, res: Response, session: NonNullable<ReturnType<typeof requireSession>>) => Promise<unknown>, status = 200) {
  return async (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    try {
      const path = req.originalUrl.split("?")[0] ?? req.path;
      const result = await runOnce(session, { method: req.method, path, body: req.body ?? null, idempotencyKey: req.header("idempotency-key") }, status, () => run(req, res, session));
      if (res.headersSent) return;
      if (result.replayed) res.setHeader("Idempotency-Replayed", "true");
      res.status(result.status).json(result.body);
    } catch (error) {
      fail(res, error);
    }
  };
}

/**
 * Questions go to a model, so they pass the same input checks as every other AI feature:
 * the ORKIVA guardrails first (the organisation's and the person's own settings included),
 * then the AI input policy.
 */
async function question(req: Request, res: Response, session: SessionClaims, feature: string): Promise<string | null> {
  const raw = typeof req.body?.question === "string" ? req.body.question.slice(0, 600).trim() : "";
  if (raw.length < 2) { res.status(422).json({ error: "Type a question", code: "QUESTION_REQUIRED" }); return null; }
  const guarded = await guardInput(guardContextOf(session), feature, { question: raw });
  if (!guarded.ok) { res.status(guarded.status).json({ error: guarded.message, code: guarded.code, reason: guarded.reason }); return null; }
  const checked = inspectAiInput({ question: raw });
  if (!checked.ok) { res.status(422).json({ error: checked.message, code: checked.code }); return null; }
  return checked.values.question;
}

const statuses = (value: unknown) => (typeof value === "string" && value ? value.split(",").map((s) => s.trim()).filter(Boolean) : undefined);

router.get("/market/me", handle(async (_req, _res, session) => ({ space: spaceOf(session), name: session.name, organizationName: session.organizationName, role: session.role })));

// Send an ad, and the regulator's queue
router.get("/market/screens", handle(async (req) => bookingScreens(typeof req.query.q === "string" ? req.query.q : undefined)));
router.get("/market/partners", handle(async (_req, _res, session) => ({ partners: await listPartners(session), canCreate: canCreatePartners(session) })));
router.post("/market/partners", handle(async (req, _res, session) => createPartner(session, body(req)), 201));
router.post("/market/partners/:id/revoke", handle(async (req, _res, session) => ({ partner: await revokePartner(session, String(req.params.id)) })));
router.get("/market/submissions/:id/exposure", handle(async (req, res, session) => {
  const log = await exposureLog(session, String(req.params.id));
  if (req.query.format !== "csv") return log;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="exposure-${log.submissionId}.csv"`);
  res.send(exposureCsv(log));
  return undefined;
}));
router.get("/market/studies", handle(async (_req, _res, session) => ({ studies: await listStudies(session) })));
router.post("/market/studies", handle(async (req, _res, session) => ({ study: await requestStudy(session, body(req)) }), 201));
router.put("/market/studies/:id", handle(async (req, _res, session) => ({ study: await updateStudy(session, String(req.params.id), body(req)) })));
router.get("/market/packages", handle(async () => ({ packages: await audiencePackages() })));
router.post("/market/plan", handle(async (req, _res, session) => planCampaign(session, body(req))));
router.get("/market/submissions", handle(async (req, _res, session) => ({ submissions: await listSubmissions(session, statuses(req.query.status) as SubmissionStatus[] | undefined) })));
router.post("/market/submissions", handleOnce(async (req, _res, session) => submitAd(session, body(req)), 201));
router.post("/market/ad-versions", handle(async (req, _res, session) => uploadAdVersion(session, body(req)), 201));
router.get("/market/approval-times", handle(async (req, _res, session) => approvalTimes(session, req.query.country)));
router.post("/market/ad-check", handle(async (req, _res, session) => previewAdCheck(session, body(req))));
router.get("/market/brand-rules", handle(async (_req, _res, session) => myRules(session)));
router.put("/market/brand-rules", handle(async (req, _res, session) => setMyRules(session, body(req))));
router.post("/market/submissions/:id/repeat", handleOnce(async (req, _res, session) => repeatAd(session, String(req.params.id), body(req)), 201));
router.post("/market/submissions/:id/cancel", handle(async (req, _res, session) => cancelSubmission(session, String(req.params.id))));
router.post("/market/submissions/:id/decision", handle(async (req, _res, session) => decideSubmission(session, String(req.params.id), body(req))));
router.post("/market/submissions/:id/changes", handleOnce(async (req, _res, session) => sendChanges(session, String(req.params.id), body(req))));
// Budget pacing: how a running ad is doing per screen, pausing weak screens, and automatic pausing.
router.get("/market/submissions/:id/pacing", handle(async (req, _res, session) => pacingFor(session, String(req.params.id))));
router.put("/market/submissions/:id/pacing", handle(async (req, _res, session) => setAutoPause(session, String(req.params.id), body(req))));
router.post("/market/submissions/:id/screens/:screenId/pause", handle(async (req, _res, session) => pauseScreen(session, String(req.params.id), String(req.params.screenId), body(req))));

/** The file behind a submission, for the brand that sent it, the regulator and the ORKIVA team. */
router.get("/market/creatives/:id/file", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return undefined;
  try {
    const creative = await governanceStore().getCreative(String(req.params.id).slice(0, 60));
    const space = spaceOf(session);
    // The ORKIVA team sees every file; a government office only files for its own countries; anyone else their own.
    const allowed = creative && (space === "team" || creative.organizationId === session.organizationId
      || (space === "government" && (await officeSeesCreative(session, creative.id, creative.organizationId))));
    if (!creative || !allowed) {
      return res.status(404).json({ error: "File not found", code: "CREATIVE_NOT_FOUND" });
    }
    res.setHeader("Content-Type", creative.mime);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(creative.bytes);
  } catch (error) {
    return fail(res, error);
  }
});

// Printed billboards: print jobs, proof photos and the artwork to print
router.get("/market/installs", handle(async (req, _res, session) => ({ installs: await listInstalls(session, typeof req.query.submission === "string" ? req.query.submission.slice(0, 40) : undefined) })));
router.post("/market/installs/:id/step", handle(async (req, _res, session) => ({ install: await advanceInstall(session, String(req.params.id), body(req)) })));
router.get("/market/installs/:id/artwork", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return undefined;
  try {
    const creative = await artworkFor(session, String(req.params.id));
    res.setHeader("Content-Type", creative.mime);
    res.setHeader("Cache-Control", "private, max-age=300");
    res.setHeader("Content-Disposition", `attachment; filename="artwork-${creative.id}.${creative.mime.split("/")[1]}"`);
    return res.send(creative.bytes);
  } catch (error) {
    return fail(res, error);
  }
});
router.get("/market/proof-photos/:id", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return undefined;
  try {
    const photo = await proofPhoto(session, String(req.params.id));
    res.setHeader("Content-Type", photo.mime);
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(photo.bytes);
  } catch (error) {
    return fail(res, error);
  }
});

// Short links and QR codes
router.get("/market/submissions/:id/links", handle(async (req, res, session) => {
  const results = await linkResults(session, String(req.params.id));
  if (req.query.format !== "csv") return results;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="scans-${results.submissionId}.csv"`);
  res.send(linkResultsCsv(results));
  return undefined;
}));
router.get("/market/links/:code/qr.svg", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return undefined;
  try {
    const svg = await qrFor(session, String(req.params.code));
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Content-Disposition", `inline; filename="qr-${String(req.params.code).replace(/[^\w]/g, "")}.svg"`);
    return res.send(svg);
  } catch (error) {
    return fail(res, error);
  }
});

// Emergency messages
router.get("/market/alerts", handle(async (_req, _res, session) => ({ alerts: await listAlertsFor(session, 100) })));
router.post("/market/alerts", handle(async (req, _res, session) => issueAlert(session, body(req)), 201));
router.post("/market/alerts/:id/end", handle(async (req, _res, session) => endAlert(session, String(req.params.id))));

// Numbers for each space
router.get("/market/reports", handle(async (req, _res, session) => governmentReport(session, req.query as Record<string, unknown>)));
router.get("/market/results", handle(async (req, _res, session) => brandResults(session, req.query as Record<string, unknown>)));
router.get("/market/health", handle(async (_req, _res, session) => screenHealth(session)));
router.post("/market/pricing", handle(async (req, _res, session) => hourlyPricing(session, body(req))));

// Ask ORKIVA and support
router.post("/market/ask", handle(async (req, res, session) => {
  const text = await question(req, res, session, "ask_orkiva");
  return text === null ? undefined : askOrkiva(session, text);
}));
router.get("/market/help", handle(async (_req, _res, session) => ({ articles: helpFor(spaceOf(session)).map(({ id, question: title, answer }) => ({ id, question: title, answer })) })));
router.post("/market/support/ask", handle(async (req, res, session) => {
  const text = await question(req, res, session, "ai_support");
  return text === null ? undefined : askSupport(session, text);
}));
const queryText = (value: unknown) => (typeof value === "string" ? value : undefined);
router.get("/market/tickets", handle(async (req, _res, session) => ({
  tickets: await listTickets(session, statuses(req.query.status), { q: queryText(req.query.q), priority: queryText(req.query.priority), assignee: queryText(req.query.assignee), category: queryText(req.query.category) }),
})));
router.post("/market/tickets", handle(async (req, _res, session) => openTicket(session, body(req)), 201));
router.get("/market/tickets/:id", handle(async (req, _res, session) => getTicket(session, String(req.params.id))));
router.patch("/market/tickets/:id", handle(async (req, _res, session) => updateTicket(session, String(req.params.id), body(req))));
router.post("/market/tickets/:id/reply", handle(async (req, _res, session) => replyTicket(session, String(req.params.id), body(req))));
// The support desk: the team's own people, and messages from the website's contact form.
router.get("/market/support/agents", handle(async (_req, _res, session) => ({ agents: await supportAgents(session) })));
router.get("/market/contact-requests", handle(async (req, _res, session) => listContactRequests(session, { status: req.query.status, q: req.query.q })));
router.patch("/market/contact-requests/:id", handle(async (req, _res, session) => updateContactRequest(session, String(req.params.id), body(req))));
router.post("/market/contact-requests/:id/ticket", handle(async (req, _res, session) => contactRequestToTicket(session, String(req.params.id)), 201));

// Listings, bookings and money
router.get("/market/map", handle(async (_req, _res, session) => marketMap(session)));
router.get("/market/listings", handle(async (_req, _res, session) => ({ screens: await listListings(session) })));
router.put("/market/listings/:screenId", handle(async (req, _res, session) => setListing(session, String(req.params.screenId), body(req))));
/** The owner's own Arabic for a screen's name, area and venue or address. */
router.put("/market/screens/:id/names", handle(async (req, _res, session) => setScreenNames(session, String(req.params.id), body(req))));
// Photos and a short video of the screen, added by its owner and shown on the marketplace.
router.get("/market/listings/:screenId/media", handle(async (req, _res, session) => getScreenMedia(session, String(req.params.screenId))));
router.post("/market/listings/:screenId/media", handle(async (req, _res, session) => addScreenMedia(session, String(req.params.screenId), body(req)), 201));
router.delete("/market/listings/:screenId/media/:mediaId", handle(async (req, _res, session) => removeScreenMedia(session, String(req.params.screenId), String(req.params.mediaId))));
// The files themselves, for anyone browsing the website. Videos are served in parts (Range), which phones need.
router.get("/public/screen-media/:mediaId", async (req, res) => {
  try {
    const file = await publicMediaFile(String(req.params.mediaId));
    const size = file.bytes.length;
    res.removeHeader("Pragma");
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "public, max-age=86400, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Accept-Ranges", "bytes");
    const range = parseRange(req.headers.range, size);
    if (range === "bad") {
      res.setHeader("Content-Range", `bytes */${size}`);
      return res.status(416).end();
    }
    if (range) {
      res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
      res.setHeader("Content-Length", String(range.end - range.start + 1));
      return res.status(206).end(file.bytes.subarray(range.start, range.end + 1));
    }
    res.setHeader("Content-Length", String(size));
    return res.status(200).end(file.bytes);
  } catch (error) {
    return fail(res, error);
  }
});
router.post("/market/quote", handle(async (req, _res, session) => quoteFor(session, body(req))));
router.post("/market/forecast", handle(async (req, _res, session) => forecastFor(session, body(req))));
router.get("/market/bookings", handle(async (_req, _res, session) => ({ bookings: await listBookings(session) })));
// paymentReady: false when no online payment provider is set up; the web then shows bank-transfer wording in place of Pay.
router.get("/market/invoices", handle(async (_req, _res, session) => {
  const invoices = await listInvoices(session);
  return { invoices, paymentReady: paymentReady(), bankDetails: bankDetailsFor(invoices) };
}));
router.post("/market/invoices/:id/pay", handleOnce(async (req, _res, session) => payInvoice(session, String(req.params.id))));
router.post("/market/invoices/:id/mark-paid", handleOnce(async (req, _res, session) => markInvoicePaid(session, String(req.params.id), body(req))));
// The provider never said whether the money moved: the finance team looks it up and records { moved, reason, reference }.
router.post("/market/invoices/:id/payment-outcome", handleOnce(async (req, _res, session) => settleInvoicePayment(session, String(req.params.id), body(req))));
router.post("/market/payouts/:id/payment-outcome", handleOnce(async (req, _res, session) => settlePayout(session, String(req.params.id), body(req))));
// E-invoices: the UBL XML file, the ZATCA QR, sending to the tax authority, and the chain check.
// Credit notes have the same three, from the same chain.
for (const [path, kind] of [["invoices", "invoice"], ["credit-notes", "credit_note"]] as const) {
  router.get(`/market/${path}/:id/einvoice.xml`, async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return undefined;
    try {
      const file = await einvoiceXml(session, String(req.params.id), kind);
      res.setHeader("Content-Type", "application/xml; charset=utf-8");
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Content-Disposition", `attachment; filename="${file.filename.replace(/[^\w.-]/g, "")}"`);
      return res.send(file.xml);
    } catch (error) {
      return fail(res, error);
    }
  });
  router.get(`/market/${path}/:id/einvoice-qr.svg`, async (req, res) => {
    const session = requireSession(req, res);
    if (!session) return undefined;
    try {
      const svg = await einvoiceQrSvg(session, String(req.params.id), kind);
      res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
      res.setHeader("Cache-Control", "private, max-age=3600");
      return res.send(svg);
    } catch (error) {
      return fail(res, error);
    }
  });
  router.post(`/market/${path}/:id/einvoice/send`, handle(async (req, _res, session) => sendEInvoice(session, String(req.params.id), kind)));
}
router.get("/market/credit-notes", handle(async (_req, _res, session) => ({ creditNotes: await listCreditNotes(session) })));
router.post("/market/invoices/:id/credit-notes", handleOnce(async (req, _res, session) => issueCreditNote(session, String(req.params.id), body(req)), 201));
router.get("/market/tax-details", handle(async (_req, _res, session) => myTaxDetails(session)));
router.put("/market/tax-details", handle(async (req, _res, session) => setMyTaxDetails(session, body(req))));
router.post("/market/screens/bulk", handle(async (req, _res, session) => bulkScreens(session, body(req))));
router.get("/market/screens/:id/calendar", handle(async (req, _res, session) => screenCalendar(session, String(req.params.id), req.query.month)));
router.post("/market/screens/:id/closed-days", handle(async (req, _res, session) => closeDays(session, String(req.params.id), body(req)), 201));
router.delete("/market/screens/:id/closed-days/:blockId", handle(async (req, _res, session) => openDays(session, String(req.params.id), String(req.params.blockId))));
router.post("/market/availability", handle(async (req, _res, session) => availabilityFor(session, body(req))));
// How many screens are free on each day of up to 62 days, and which are free on all of them, in one request.
router.post("/market/availability/days", handle(async (req, _res, session) => freeDaysFor(session, body(req))));
// The same for anyone on the website: listed screens only, screen ids and whole counts, nothing about bookings, owners or money.
router.get("/public/availability", publicFreeLimit, async (req, res) => {
  try {
    const query = req.query as Record<string, unknown>;
    const reply = await freeScreensByDay({ from: query.from, to: query.to, screens: query.screens, country: query.country, city: query.city });
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json(reply);
  } catch (error) {
    fail(res, error);
  }
});
router.post("/market/swaps", perPerson("swaps", 20), handle(async (req, _res, session) => swapsFor(session, body(req))));
router.get("/market/invoices/:id/refund-estimate", handle(async (req, _res, session) => refundEstimate(session, String(req.params.id))));
router.post("/market/invoices/:id/refund-request", handleOnce(async (req, _res, session) => requestRefund(session, String(req.params.id), body(req)), 201));
router.get("/market/refund-requests", handle(async (_req, _res, session) => ({ requests: await listRefunds(session) })));
router.get("/market/refund-requests/:id/check", handle(async (req, _res, session) => refundCheck(session, String(req.params.id))));
router.post("/market/refund-requests/:id/decision", handleOnce(async (req, _res, session) => decideRefund(session, String(req.params.id), body(req))));
router.get("/market/company-check", handle(async (_req, _res, session) => myCompanyCheck(session)));
router.put("/market/company-check", handle(async (req, _res, session) => sendCompanyCheck(session, body(req))));
// Suggests the number, expiry, name and issuer from the picked document; nothing is saved.
router.post("/market/company-check/read", handle(async (req, _res, session) => readCompanyDocument(session, body(req))));
router.get("/market/company-checks", handle(async (_req, _res, session) => listCompanyChecks(session)));
router.put("/market/company-checks/settings", handle(async (req, _res, session) => ({ settings: await setCheckSettings(session, body(req)) })));
router.post("/market/company-checks/:orgId/decision", handle(async (req, _res, session) => decideCompanyCheck(session, String(req.params.orgId), body(req))));
/** The licence or registration itself, for the company that sent it and the ORKIVA team. */
router.get("/market/company-checks/:orgId/file", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return undefined;
  try {
    const file = await companyCheckFile(session, String(req.params.orgId));
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `inline; filename="${file.name.replace(/[^\w.-]+/g, "_")}"`);
    return res.send(file.bytes);
  } catch (error) {
    return fail(res, error);
  }
});
router.get("/market/einvoice/chain/:country", handle(async (req, _res, session) => verifyChain(session, String(req.params.country))));
router.get("/market/earnings", handle(async (_req, _res, session) => ownerEarnings(session)));
// The owner's bank account for payouts: masked for the owner, in full only for finance, each look logged.
router.get("/market/payout-account", handle(async (_req, _res, session) => myPayoutAccount(session)));
router.put("/market/payout-account", handle(async (req, _res, session) => setMyPayoutAccount(session, body(req))));
router.get("/market/payouts/:id/account", handle(async (req, res, session) => {
  res.setHeader("Cache-Control", "no-store");
  return payoutAccountFor(session, String(req.params.id));
}));
router.post("/market/payouts", handleOnce(async (req, _res, session) => requestPayout(session, body(req)), 201));
router.post("/market/payouts/:id/decision", handleOnce(async (req, _res, session) => decidePayout(session, String(req.params.id), body(req))));
router.get("/market/admin", handle(async (_req, _res, session) => adminOverview(session)));
// Who reviews: the government or ORKIVA Verification. Anyone may read the mode; only a Super Admin changes it.
router.get("/public/approval-authority", async (_req, res) => {
  try {
    res.json(await publicApprovalAuthority());
  } catch (error) {
    fail(res, error);
  }
});
router.get("/market/approval-authority", handle(async (_req, _res, session) => approvalAuthorityFor(session)));
router.put("/market/approval-authority", handle(async (req, _res, session) => setApprovalAuthority(session, body(req))));
router.get("/market/regulators", handle(async (_req, _res, session) => listRegulators(session)));
router.put("/market/regulators/:organizationId", handle(async (req, _res, session) => setRegulatorCountries(session, String(req.params.organizationId), body(req))));
// Countries, cities and areas. Anyone may read the live ones (with their active cities and areas); the
// ORKIVA team also sees pilot countries. Only a Super Admin onboards and changes them.
router.get("/public/countries", async (req, res) => {
  try {
    await refreshCountriesIfStale();
    const session = getSessionClaims(req);
    const team = Boolean(session && session.organizationId.startsWith("org-orkiva") && session.role !== "Regulator");
    res.json({ countries: publicCountries(team) });
  } catch (error) {
    fail(res, error);
  }
});
router.get("/market/admin/countries", handle(async (_req, _res, session) => listCountriesAdmin(session)));
router.post("/market/admin/countries", handle(async (req, _res, session) => addCountry(session, body(req)), 201));
router.get("/market/admin/countries/:code", handle(async (req, _res, session) => countryAdmin(session, String(req.params.code))));
router.patch("/market/admin/countries/:code", handle(async (req, _res, session) => updateCountry(session, String(req.params.code), body(req))));
router.post("/market/admin/countries/:code/cities", handle(async (req, _res, session) => addCity(session, String(req.params.code), body(req)), 201));
router.patch("/market/admin/cities/:id", handle(async (req, _res, session) => updateCity(session, String(req.params.id), body(req))));
router.post("/market/admin/cities/:id/areas", handle(async (req, _res, session) => addArea(session, String(req.params.id), body(req)), 201));
router.patch("/market/admin/areas/:id", handle(async (req, _res, session) => updateArea(session, String(req.params.id), body(req))));
router.get("/market/commission", handle(async (_req, _res, session) => commissionFor(session)));
router.put("/market/commission", handle(async (req, _res, session) => setCommission(session, body(req))));
router.put("/market/commission/deals/:organizationId", handle(async (req, _res, session) => setCommissionDeal(session, String(req.params.organizationId), body(req))));
router.delete("/market/commission/deals/:kind/:organizationId", handle(async (req, _res, session) => removeCommissionDeal(session, String(req.params.organizationId), String(req.params.kind))));

export default router;
