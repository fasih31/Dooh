import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { databaseConfigured, getPool } from "@workspace/db";
import { issueChallenge, readPurpose, requireHumanCheck } from "../security/human-check";
import { isEmailAddress, queueEmail } from "../email/mailer";
import { emails, type ContactAlertRequest } from "../email/templates";
import { logger } from "../lib/logger";
import { legalDetails, supportEmail } from "../privacy/legal-details";

const router: IRouter = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFKC").trim().slice(0, max) : "";

/** A fresh human-check challenge for a form. The browser solves it before it sends the form. */
router.get("/public/human-check", (req, res) => {
  const purpose = readPurpose(req.query["purpose"]);
  if (!purpose) return res.status(400).json({ error: "Unknown form", code: "HUMAN_CHECK_PURPOSE" });
  return res.json(issueChallenge(purpose));
});

/** Who runs the service and where its data is kept, for the footer, Terms, Contact and Privacy Notice. Empty settings come back as null. */
router.get("/public/legal-details", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.json(legalDetails());
});

/**
 * Each message also emails the ORKIVA team, so one address may send a few an hour, like the custom deal
 * form. The human check slows a script down; this stops it filling the team's inbox.
 */
const CONTACT_WINDOW_MS = 60 * 60_000;
const CONTACT_LIMIT = 10;
const contactBuckets = new Map<string, { count: number; resetAt: number }>();
export function resetContactLimitForTests() { contactBuckets.clear(); }
function contactAllowed(address: string): boolean {
  const now = Date.now();
  if (contactBuckets.size >= 5_000) for (const [key, value] of contactBuckets) if (value.resetAt <= now) contactBuckets.delete(key);
  if (contactBuckets.size >= 5_000) contactBuckets.clear();
  const current = contactBuckets.get(address);
  const bucket = !current || current.resetAt <= now ? { count: 1, resetAt: now + CONTACT_WINDOW_MS } : { ...current, count: current.count + 1 };
  contactBuckets.set(address, bucket);
  return bucket.count <= CONTACT_LIMIT;
}

router.post("/public/contact", requireHumanCheck("contact"), async (req, res, next) => {
  if (!contactAllowed(req.ip ?? req.socket.remoteAddress ?? "unknown")) {
    res.setHeader("Retry-After", "3600");
    // An address is only named when one is set.
    const email = supportEmail();
    return res.status(429).json({ error: email ? `Too many messages from here. Try again in an hour, or email us at ${email}.` : "Too many messages from here. Try again in an hour.", code: "RATE_LIMITED" });
  }
  if (!databaseConfigured()) return res.status(503).json({ error: "Contact intake is temporarily unavailable", code: "CONTACT_UNAVAILABLE" });
  if (clean(req.body?.website, 200)) return res.status(202).json({ accepted: true });
  const request = {
    id: randomUUID(), name: clean(req.body?.name, 120), email: clean(req.body?.email, 254).toLowerCase(), organization: clean(req.body?.organization, 180),
    role: clean(req.body?.role, 120), market: clean(req.body?.market, 120), message: clean(req.body?.message, 4000), source: clean(req.body?.source, 80) || "public-site",
  };
  if (request.name.length < 2 || !emailPattern.test(request.email) || request.organization.length < 2 || request.message.length < 10) return res.status(400).json({ error: "Complete the required contact details", code: "CONTACT_INVALID" });
  try {
    await getPool().query(`insert into contact_requests(id,name,email,organization,role,market,message,source,correlation_id) values($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9)`, [request.id, request.name, request.email, request.organization, request.role || null, request.market || null, request.message, request.source, req.id]);
    await alertTeam(request).catch((error) => logger.warn({ event: "contact.alert_failed", err: error }, "The contact request was saved, but the team alert could not be queued"));
    return res.status(201).json({ accepted: true, reference: request.id });
  } catch (error) { return next(error); }
});

/**
 * Tells the ORKIVA team about a new contact, demo or government briefing request, at ORKIVA_ADMIN_EMAIL.
 * The subject and heading name the topic. It goes through the email outbox, so it is sent once SMTP
 * is set up and survives a restart until then.
 */
async function alertTeam(request: ContactAlertRequest) {
  const to = String(process.env["ORKIVA_ADMIN_EMAIL"] ?? "").trim().toLowerCase();
  if (!isEmailAddress(to)) return;
  await queueEmail(emails.contactAlert(to, request));
}

export default router;
