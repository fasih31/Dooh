import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { logger as defaultLogger } from "../lib/logger";

/**
 * Website-only access (the "edge secret").
 *
 * On Render the API has its own public address, but people should only reach it through the website,
 * whose nginx forwards /api and /go to it. With ORKIVA_EDGE_SECRET set, nginx adds the header
 * X-Orkiva-Edge with that value to every request it forwards (deploy/test-site/nginx.conf.template),
 * and the API refuses every request that doesn't carry it: 403 {"error":"Not available","code":"EDGE_REQUIRED"},
 * with no detail. Only the health checks stay open (GET or HEAD /api/healthz, which Render calls, and
 * /api/readyz), because the hosting company calls them directly.
 *
 * - Off when ORKIVA_EDGE_SECRET is absent or empty: nothing changes (on-premises installs, the sandbox demo,
 *   local work).
 * - A value shorter than 32 characters is ignored, the check stays off and an error is logged at start-up,
 *   so a mistyped or half-pasted value never locks everyone out of the site. Use a long random value.
 * - ORKIVA_EDGE_SECRET_PREVIOUS (optional) is accepted too, so the secret can be changed without a gap:
 *   1. on the API set ORKIVA_EDGE_SECRET_PREVIOUS to the old value and ORKIVA_EDGE_SECRET to the new one,
 *   2. once that is live, give every website the new value,
 *   3. once those are live, remove ORKIVA_EDGE_SECRET_PREVIOUS from the API.
 * - Switching on: give every website the value first (the API ignores the header while it is off), then the API.
 *   Switching off: remove it from the API first, then from the websites.
 *
 * The values are compared as SHA-256 digests with timingSafeEqual, so the comparison takes the same time
 * whatever was sent. Neither the setting nor the header is ever logged; the header is removed from the
 * request as soon as it has been checked, so nothing later can log or pass it on.
 */

export const EDGE_HEADER = "x-orkiva-edge";
export const EDGE_MIN_LENGTH = 32;
/** Exact paths the hosting company's health checks call. Nothing else is open. */
const HEALTH_PATHS = new Set(["/api/healthz", "/api/readyz"]);
const REFUSAL = { error: "Not available", code: "EDGE_REQUIRED" } as const;

type EdgeEnvironment = Record<string, string | undefined>;
type EdgeLogger = Pick<typeof defaultLogger, "info" | "warn" | "error">;

export type EdgeConfiguration = {
  /** True only when ORKIVA_EDGE_SECRET is set and long enough. */
  active: boolean;
  /** SHA-256 digests of the accepted values: the current one, then the previous one if set. */
  digests: Buffer[];
  /** What was wrong with the settings, by name only (never the values). */
  problems: Array<"too_short" | "previous_too_short" | "previous_without_current">;
};

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

export function readEdgeConfiguration(environment: EdgeEnvironment = process.env): EdgeConfiguration {
  const current = (environment["ORKIVA_EDGE_SECRET"] ?? "").trim();
  const previous = (environment["ORKIVA_EDGE_SECRET_PREVIOUS"] ?? "").trim();
  const problems: EdgeConfiguration["problems"] = [];
  if (!current) {
    if (previous) problems.push("previous_without_current");
    return { active: false, digests: [], problems };
  }
  if (current.length < EDGE_MIN_LENGTH) {
    problems.push("too_short");
    return { active: false, digests: [], problems };
  }
  const digests = [digest(current)];
  if (previous) {
    if (previous.length >= EDGE_MIN_LENGTH) digests.push(digest(previous));
    else problems.push("previous_too_short");
  }
  return { active: true, digests, problems };
}

/** True when the request may go on without the header: a health check, by its exact path. */
function healthCheck(method: string, path: string): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  return HEALTH_PATHS.has(path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path);
}

export function edgeGuard(configuration: EdgeConfiguration = readEdgeConfiguration(), log: EdgeLogger = defaultLogger): RequestHandler {
  if (configuration.problems.includes("too_short"))
    log.error(
      { event: "security.edge.ignored", reason: "too_short", minimumLength: EDGE_MIN_LENGTH },
      `ORKIVA_EDGE_SECRET is shorter than ${EDGE_MIN_LENGTH} characters, so it is ignored and the API still answers direct requests. Set a longer random value.`,
    );
  if (configuration.problems.includes("previous_too_short"))
    log.warn(
      { event: "security.edge.previous_ignored", reason: "too_short", minimumLength: EDGE_MIN_LENGTH },
      `ORKIVA_EDGE_SECRET_PREVIOUS is shorter than ${EDGE_MIN_LENGTH} characters, so only ORKIVA_EDGE_SECRET is accepted.`,
    );
  if (configuration.problems.includes("previous_without_current"))
    log.warn(
      { event: "security.edge.previous_ignored", reason: "no_current" },
      "ORKIVA_EDGE_SECRET_PREVIOUS is set without ORKIVA_EDGE_SECRET, so the website-only check is off.",
    );

  if (!configuration.active && Number.parseInt(process.env["ORKIVA_TRUST_PROXY"] ?? "", 10) > 1)
    log.warn({ event: "security.edge.off" }, "ORKIVA_EDGE_SECRET isn't set, so people can call the API directly and the limits per network address are weaker. Set it on the websites first, then here.");

  if (!configuration.active) {
    // Off: the header means nothing, but it is still dropped so it can't be logged or passed on.
    return (req, _res, next) => {
      delete req.headers[EDGE_HEADER];
      next();
    };
  }

  log.info(
    { event: "security.edge.on", acceptsPrevious: configuration.digests.length > 1 },
    "Website-only access is on: requests without the website's header are refused, except the health checks",
  );
  const accepted = configuration.digests;
  return (req, res, next) => {
    const supplied = req.headers[EDGE_HEADER];
    delete req.headers[EDGE_HEADER];
    if (healthCheck(req.method, req.path)) return next();
    const value = typeof supplied === "string" ? supplied : "";
    const given = digest(value);
    // Every accepted value is compared, so the time taken doesn't say which one (if any) matched.
    let match = false;
    for (const expected of accepted) match = timingSafeEqual(given, expected) || match;
    if (match && value.length > 0) return next();
    res.status(403).json(REFUSAL);
  };
}
