import { Router, type IRouter } from "express";
import { logger } from "../lib/logger";
import { isAiCrawler } from "../security/bot-guard";
import { follow, validCode } from "../marketplace/links";

/**
 * Short links printed as QR codes on posters and drawn on screens: /go/<code>.
 * Anyone can open one, without signing in. It only forwards to the website the
 * regulator approved with the ad, and counts the scan without keeping the
 * visitor's address. It has its own small rate limit.
 */
const router: IRouter = Router();
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 60;
const hits = new Map<string, { count: number; resetAt: number }>();

function allowed(key: string): boolean {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    if (hits.size > 50_000) for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_PER_WINDOW;
}

const notLive = "This link isn't active. The ad it belongs to may have ended or not started yet.";

router.get("/:code", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("Referrer-Policy", "no-referrer");
  const code = String(req.params.code ?? "");
  if (!validCode(code)) return res.status(404).type("text/plain").send(notLive);
  if (!allowed(`ip:${req.ip}`)) return res.status(429).type("text/plain").send("Too many requests. Try again in a minute.");
  if (isAiCrawler(req.header("user-agent"))) return res.status(403).type("text/plain").send("Automated AI crawlers are not allowed");
  try {
    const to = await follow(code, {
      address: req.ip ?? "", userAgent: req.header("user-agent") ?? "", method: req.method,
      purpose: req.header("sec-purpose") ?? req.header("purpose") ?? req.header("x-purpose") ?? undefined,
    });
    if (!to) return res.status(404).type("text/plain").send(notLive);
    return res.redirect(302, to);
  } catch (error) {
    logger.error({ event: "link.follow_failed", message: error instanceof Error ? error.message : String(error) }, "A short link could not be followed");
    return res.status(503).type("text/plain").send("This link can't be opened right now. Try again shortly.");
  }
});

export default router;
