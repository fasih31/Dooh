import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { databaseConfigured, getPool } from "@workspace/db";
import { issueChallenge, readPurpose, requireHumanCheck } from "../security/human-check";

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
    return res.status(201).json({ accepted: true, reference: request.id });
  } catch (error) { return next(error); }
});

export default router;
