import type { NextFunction, Request, Response } from "express";
import crawlers from "./ai-crawlers.json";

/**
 * Turns away AI crawlers everywhere, and, on the live site, anything that does
 * not look like a web browser. Screens (player) and partners (partner API) sign
 * in with their own keys and are not affected. A determined attacker can pretend
 * to be a browser, so this only removes the easy traffic; the sign-in, the human
 * check, the rate limits and the role checks still guard everything behind it.
 */
const AI_CRAWLER = new RegExp(crawlers.agents.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "i");
// Common scripting tools. Real browsers always send a Mozilla/5.0 user agent.
const SCRIPT_CLIENT = /^(?:curl|wget|python-requests|python-urllib|aiohttp|httpx|go-http-client|java\/|okhttp|libwww-perl|node-fetch|axios|undici|postmanruntime|insomnia|httpie|scrapy|php\/|ruby|powershell)/i;

export function isAiCrawler(userAgent: string | undefined): boolean {
  return Boolean(userAgent && AI_CRAWLER.test(userAgent));
}

/** On in production unless ORKIVA_BROWSER_ONLY=off. */
function browserOnly(): boolean {
  const setting = (process.env["ORKIVA_BROWSER_ONLY"] ?? "").trim().toLowerCase();
  if (setting === "off" || setting === "false") return false;
  if (setting === "on" || setting === "true") return true;
  return process.env["NODE_ENV"] === "production";
}

export function looksLikeBrowser(req: Request): boolean {
  const userAgent = req.header("user-agent") ?? "";
  if (!userAgent || SCRIPT_CLIENT.test(userAgent) || !/^Mozilla\/5\.0 /.test(userAgent)) return false;
  // Every current browser sends these with each request it makes.
  return Boolean(req.header("accept")) && Boolean(req.header("accept-language") || req.header("sec-fetch-mode"));
}

/** AI crawlers get nothing from the API, on any path. */
export function crawlerGuard(req: Request, res: Response, next: NextFunction) {
  if (isAiCrawler(req.header("user-agent"))) return res.status(403).json({ error: "Automated AI crawlers are not allowed", code: "CRAWLER_BLOCKED" });
  return next();
}

/**
 * Paths under /api that a payment company calls by itself, each written out whole. There are none yet: add one here
 * together with its route, which must check the sender's signature. A part of a path is never enough.
 */
const CALLBACK_PATHS: ReadonlySet<string> = new Set();

/** On the live site the signed-in API answers web browsers only. */
export function browserGuard(req: Request, res: Response, next: NextFunction) {
  // Health checks from the hosting company and payment-provider callbacks stay open.
  if (req.path === "/healthz" || req.path === "/readyz" || CALLBACK_PATHS.has(req.path)) return next();
  if (browserOnly() && !looksLikeBrowser(req)) return res.status(403).json({ error: "Open ORKIVA in a web browser", code: "BROWSER_REQUIRED" });
  return next();
}
