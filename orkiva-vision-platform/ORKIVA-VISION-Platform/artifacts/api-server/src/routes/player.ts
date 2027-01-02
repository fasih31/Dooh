import express, { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { logger } from "../lib/logger";
import type { ScreenRecord } from "../governance/store";
import { subscribeScreen } from "../governance/events";
import { GovernanceError, authenticateDevice, heartbeat, manifestFor, mediaFor, recordPlays } from "../governance/service";
import { alertsForScreen } from "../marketplace/alerts";
import { recordAudienceCount } from "../marketplace/audience";

/**
 * The API screens talk to: /api/player/... It is signed in with the screen's
 * own device key, not a person's session, and has its own rate limit.
 */
const router: IRouter = Router();
const screenOf = Symbol("orkiva.player.screen");
type PlayerRequest = Request & { [screenOf]?: ScreenRecord };

const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 120;
const hits = new Map<string, { count: number; resetAt: number }>();

function limit(key: string): boolean {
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

router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!limit(`ip:${req.ip}`)) return res.status(429).json({ error: "Too many requests", code: "RATE_LIMITED" });
  return next();
});
router.use(express.json({ limit: "256kb", strict: true, type: "application/json" }));

async function device(req: Request, res: Response, next: NextFunction) {
  try {
    const screen = await authenticateDevice(req.header("authorization"));
    if (!screen) return res.status(401).json({ error: "A valid screen key is required", code: "DEVICE_AUTH_REQUIRED" });
    if (!limit(`screen:${screen.id}`)) return res.status(429).json({ error: "Too many requests", code: "RATE_LIMITED" });
    (req as PlayerRequest)[screenOf] = screen;
    return next();
  } catch (error) {
    return next(error);
  }
}

const screen = (req: Request) => (req as PlayerRequest)[screenOf]!;

function fail(res: Response, error: unknown) {
  if (error instanceof GovernanceError) return res.status(error.status).json({ error: error.message, code: error.code });
  logger.error({ event: "player.error", err: error, requestId: res.req?.id }, "Player request failed");
  return res.status(500).json({ error: "The request could not be completed", code: "INTERNAL_ERROR" });
}

router.get("/manifest", device, async (req, res) => {
  try {
    const current = screen(req);
    // Emergency messages show whatever the permit status, so they are added here.
    res.json({ ...(await manifestFor(current)), alerts: await alertsForScreen(current.id) });
  } catch (error) {
    fail(res, error);
  }
});

router.get("/media/:creativeId", device, async (req, res) => {
  try {
    const creative = await mediaFor(screen(req), String(req.params["creativeId"] ?? ""));
    res.setHeader("Content-Type", creative.mime);
    res.setHeader("X-Content-SHA256", creative.sha256);
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.send(creative.bytes);
  } catch (error) {
    fail(res, error);
  }
});

router.post("/heartbeat", device, async (req, res) => {
  try {
    await heartbeat(screen(req), (req.body ?? {}) as Record<string, unknown>);
    res.json({ ok: true, serverTime: new Date().toISOString() });
  } catch (error) {
    fail(res, error);
  }
});

router.post("/plays", device, async (req, res) => {
  try {
    const result = await recordPlays(screen(req), (req.body as { plays?: unknown } | undefined)?.plays);
    res.status(201).json({ recorded: result.recorded.length, violations: result.violations, skipped: result.skipped, lastSeq: result.recorded.at(-1)?.seq ?? null });
  } catch (error) {
    fail(res, error);
  }
});

/**
 * A people counter at the screen reports how many people passed in a day:
 * { date: "YYYY-MM-DD", views: 12345 }. Counts only; no images or personal data.
 */
router.post("/audience", device, async (req, res) => {
  try {
    const record = await recordAudienceCount(screen(req), (req.body ?? {}) as Record<string, unknown>);
    res.status(201).json({ date: record.data.date, views: record.data.views });
  } catch (error) {
    fail(res, error);
  }
});

/**
 * The most live channels one screen key keeps open. A screen needs one; the rest leave room for connections that
 * dropped without closing. A new one past this ends the oldest, so a screen that comes back is never locked out.
 */
const MAX_STREAMS = 4;
const streams = new Map<string, Response[]>();

/** Live channel: the regulator's Pull reaches connected screens at once. */
router.get("/events", device, (req, res) => {
  const current = screen(req);
  const open = streams.get(current.id) ?? [];
  while (open.length >= MAX_STREAMS) open.shift()!.end();
  streams.set(current.id, [...open, res]);
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  res.write(`event: hello\ndata: ${JSON.stringify({ screenId: current.id, at: new Date().toISOString() })}\n\n`);
  const unsubscribe = subscribeScreen(current.id, (event) => {
    res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    // A new player key was issued: this connection was opened with the old one, so it ends here.
    // The player's next request with the old key is refused.
    if (event.type === "key-replaced") res.end();
  });
  const ping = setInterval(() => res.write(`: ping\n\n`), 25_000);
  // The response closes when either side ends it.
  res.on("close", () => {
    clearInterval(ping);
    unsubscribe();
    const left = (streams.get(current.id) ?? []).filter((other) => other !== res);
    if (left.length) streams.set(current.id, left); else streams.delete(current.id);
  });
});

export default router;
