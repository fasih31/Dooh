import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { databaseConfigured, getPool } from "@workspace/db";
import { issueChallenge, readPurpose, requireHumanCheck } from "../security/human-check";
import { isEmailAddress, queueEmail } from "../email/mailer";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const clean = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFKC").trim().slice(0, max) : "";

/** A fresh human-check challenge for a form. The browser solves it before it sends the form. */
router.get("/public/human-check", (req, res) => {
  const purpose = readPurpose(req.query["purpose"]);
  if (!purpose) return res.status(400).json({ error: "Unknown form", code: "HUMAN_CHECK_PURPOSE" });
  return res.json(issueChallenge(purpose));
});

router.post("/public/contact", requireHumanCheck("contact"), async (req, res, next) => {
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

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

/**
 * Tells the ORKIVA team about a new contact or demo request, at ORKIVA_ADMIN_EMAIL. It goes through the
 * email outbox, so it is sent once SMTP is set up and survives a restart until then.
 */
async function alertTeam(request: { id: string; name: string; email: string; organization: string; role: string; message: string; source: string }) {
  const to = String(process.env["ORKIVA_ADMIN_EMAIL"] ?? "").trim().toLowerCase();
  if (!isEmailAddress(to)) return;
  const kind = request.source === "book-demo" ? "Demo request" : "Contact request";
  const lines = [`${kind} from the Orkiva Vision website`, "", `Name: ${request.name}`, `Email: ${request.email}`, `Company: ${request.organization}`, `Role: ${request.role || "Not given"}`, "", request.message, "", `Reference: ${request.id}`];
  await queueEmail({
    to,
    subject: `${kind}: ${request.organization}`.slice(0, 200),
    text: lines.join("\n"),
    html: lines.map((line) => line ? `<p>${escapeHtml(line)}</p>` : "").join(""),
  });
}

export default router;
