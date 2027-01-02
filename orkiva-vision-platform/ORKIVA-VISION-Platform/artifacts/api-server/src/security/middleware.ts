import { createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

type RateBucket = { count: number; resetAt: number };
const rateBuckets = new Map<string, RateBucket>();
const WINDOW_MS = 15 * 60 * 1000;
const READ_LIMIT = 600;
const MUTATION_LIMIT = 180;
const MAX_RATE_BUCKETS = 5_000;
const MAX_MUTATION_CACHE = 2_000;

type CachedMutation = {
  requestHash: string;
  status: number;
  body: unknown;
  expiresAt: number;
};
const mutationCache = new Map<string, CachedMutation>();
const pendingMutations = new Map<string, { requestHash: string }>();
const MAX_PENDING_MUTATIONS = 500;
const BUSINESS_MUTATION = /^\/api\/(?:screenos|grid)(?:\/|$)/i;

function cleanup(now: number) {
  if (rateBuckets.size >= MAX_RATE_BUCKETS) {
    for (const [key, value] of rateBuckets)
      if (value.resetAt <= now) rateBuckets.delete(key);
    while (rateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldest = rateBuckets.keys().next().value as string | undefined;
      if (!oldest) break;
      rateBuckets.delete(oldest);
    }
  }
  if (mutationCache.size >= MAX_MUTATION_CACHE) {
    for (const [key, value] of mutationCache)
      if (value.expiresAt <= now) mutationCache.delete(key);
    while (mutationCache.size >= MAX_MUTATION_CACHE) {
      const oldest = mutationCache.keys().next().value as string | undefined;
      if (!oldest) break;
      mutationCache.delete(oldest);
    }
  }
}

export function apiRateLimit(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  cleanup(now);
  const mutation = !["GET", "HEAD", "OPTIONS"].includes(req.method);
  const key = `${req.ip ?? req.socket.remoteAddress ?? "unknown"}:${mutation ? "mutation" : "read"}`;
  const limit = mutation ? MUTATION_LIMIT : READ_LIMIT;
  const current = rateBuckets.get(key);
  const bucket =
    !current || current.resetAt <= now
      ? { count: 1, resetAt: now + WINDOW_MS }
      : { ...current, count: current.count + 1 };
  rateBuckets.set(key, bucket);
  res.setHeader("RateLimit-Limit", String(limit));
  res.setHeader(
    "RateLimit-Remaining",
    String(Math.max(0, limit - bucket.count)),
  );
  res.setHeader("RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));
  if (bucket.count > limit) {
    res.setHeader(
      "Retry-After",
      String(Math.ceil((bucket.resetAt - now) / 1000)),
    );
    return res
      .status(429)
      .json({ error: "Too many requests. Try again in a few minutes.", code: "RATE_LIMITED" });
  }
  return next();
}

export function mutationOriginGuard(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (req.header("sec-fetch-site") === "cross-site")
    return res.status(403).json({
      error: "Cross-site mutation blocked",
      code: "CROSS_SITE_MUTATION",
    });
  const pathname = req.originalUrl.split("?")[0] ?? req.path;
  if (pathname !== "/api/auth/logout" && !req.is("application/json"))
    return res.status(415).json({
      error: "State-changing requests require application/json",
      code: "JSON_REQUIRED",
    });
  return next();
}

export function idempotencyGuard(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const pathname = req.originalUrl.split("?")[0] ?? req.path;
  if (!BUSINESS_MUTATION.test(pathname) || req.method !== "POST") return next();
  const idempotencyKey = req.header("idempotency-key")?.trim() ?? "";
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey))
    return res.status(428).json({
      error: "A valid Idempotency-Key is required for this action",
      code: "IDEMPOTENCY_REQUIRED",
    });
  const authorizationScope = createHash("sha256")
    .update(req.header("authorization") ?? "anonymous")
    .digest("hex")
    .slice(0, 20);
  const cacheKey = `${authorizationScope}:${pathname}:${idempotencyKey}`;
  const requestHash = createHash("sha256")
    .update(JSON.stringify(req.body ?? null))
    .digest("hex");
  const cached = mutationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.requestHash !== requestHash)
      return res.status(409).json({
        error: "Idempotency key was already used with a different request",
        code: "IDEMPOTENCY_CONFLICT",
      });
    res.setHeader("Idempotency-Replayed", "true");
    return res.status(cached.status).json(cached.body);
  }
  const pendingHash = pendingMutations.get(cacheKey)?.requestHash;
  if (pendingHash !== undefined) return res.status(409).json({
    error: pendingHash === requestHash ? "This request is already being processed. Retry using the same key." : "Idempotency key was already used with a different request",
    code: pendingHash === requestHash ? "IDEMPOTENCY_IN_PROGRESS" : "IDEMPOTENCY_CONFLICT",
  });
  // Fail closed rather than evicting active operations. A close event alone does
  // not prove the handler stopped, so keep its reservation until it responds.
  if (pendingMutations.size >= MAX_PENDING_MUTATIONS) {
    res.setHeader("Retry-After", "5");
    return res.status(503).json({ error: "Too many operations in progress", code: "IDEMPOTENCY_BUSY" });
  }
  const reservation = { requestHash };
  pendingMutations.set(cacheKey, reservation);
  const releaseReservation = () => {
    if (pendingMutations.get(cacheKey) === reservation) pendingMutations.delete(cacheKey);
  };
  res.once("finish", releaseReservation);
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode < 500) {
      cleanup(Date.now());
      mutationCache.set(cacheKey, {
        requestHash,
        status: res.statusCode,
        body,
        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      });
    }
    releaseReservation();
    return originalJson(body);
  }) as typeof res.json;
  return next();
}

export function apiNoStore(_req: Request, res: Response, next: NextFunction) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  next();
}
