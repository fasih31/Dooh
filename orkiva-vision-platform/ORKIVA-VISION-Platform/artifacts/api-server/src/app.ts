import express, { type Express } from "express";
import { refuseDisabledReviewer } from "./marketplace/approval-authority";
import { refreshCountriesIfStale } from "./marketplace/country-settings";
import cors from "cors";
import pinoHttp from "pino-http";
import { randomUUID } from "node:crypto";
import router from "./routes";
import playerRouter from "./routes/player";
import partnerRouter from "./routes/partner";
import goRouter from "./routes/go";
import { logger } from "./lib/logger";
import {
  apiNoStore,
  apiRateLimit,
  idempotencyGuard,
  mutationOriginGuard,
} from "./security/middleware";
import { validateSecurityConfiguration } from "./security/config";
import { browserGuard, crawlerGuard } from "./security/bot-guard";
import { edgeGuard } from "./security/edge-guard";
import { getSessionClaims, requireSession, resolveRequestSession } from "./auth/session";
import { AD_FILE_TOO_BIG, setRegulatorCountryLookup } from "./governance/service";
import { regulatorCountries } from "./marketplace/regulators";

// A government office reviews permits only for its own countries.
setRegulatorCountryLookup(regulatorCountries);

const securityConfiguration = validateSecurityConfiguration();
const app: Express = express();

const configuredOrigins = securityConfiguration.allowedOrigins;
const localOrigin = /^http:\/\/(?:localhost|127(?:\.\d{1,3}){3})(?::\d+)?$/;

app.disable("x-powered-by");
// Behind Hostinger's (or any) reverse proxy every request arrives from the proxy's address, so the
// per-address rate limits and sign-in lockouts would lump all users together. ORKIVA_TRUST_PROXY
// says how many proxy hops to trust when reading the client's address. Off unless set.
const trustProxyHops = Number.parseInt(process.env.ORKIVA_TRUST_PROXY ?? "", 10);
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0 && trustProxyHops <= 5) {
  app.set("trust proxy", trustProxyHops);
}
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-site");
  res.setHeader("Origin-Agent-Cluster", "?1");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (process.env["NODE_ENV"] === "production")
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains",
    );
  next();
});

app.use(
  pinoHttp({
    logger,
    genReqId(req, res) {
      const supplied = req.headers["x-correlation-id"];
      const candidate =
        typeof supplied === "string" &&
        /^[A-Za-z0-9._:-]{8,128}$/.test(supplied)
          ? supplied
          : randomUUID();
      res.setHeader("X-Correlation-ID", candidate);
      return candidate;
    },
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
// Website-only access: with ORKIVA_EDGE_SECRET set, only requests forwarded by the website's nginx (which adds
// the X-Orkiva-Edge header) get through; direct calls to the API's own address are refused. Off when unset.
// See src/security/edge-guard.ts.
app.use(edgeGuard());
app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        configuredOrigins.includes(origin) ||
        (process.env["NODE_ENV"] !== "production" && localOrigin.test(origin))
      )
        return callback(null, true);
      return callback(
        new Error("Origin is not permitted by ORKIVA API policy"),
      );
    },
    allowedHeaders: [
      "authorization",
      "content-type",
      "idempotency-key",
      "x-correlation-id",
    ],
    exposedHeaders: ["x-correlation-id"],
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    maxAge: 600,
  }),
);
// Short links behind printed and on-screen QR codes. Open to anyone; only approved ads forward.
app.use("/go", goRouter);
app.use("/api", crawlerGuard);
// Screens sign in with their own device key and have their own limits, so the
// player API sits outside the session-based chain below.
app.use("/api/player", playerRouter);
// Programmatic partners sign in with their own key, the same way.
app.use("/api/partner", partnerRouter);
app.use("/api", apiNoStore, apiRateLimit, browserGuard, mutationOriginGuard);
// The session is read from the Authorization header before any body, so the large uploads below are
// only read for someone signed in: a stranger can't make the server take in megabytes for nothing.
app.use("/api", resolveRequestSession);
const signedInBeforeBody: express.RequestHandler = (req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" || getSessionClaims(req)) return next();
  requireSession(req, res);
};
const AI_UPLOADS = ["/api/ai/screen-passport", "/api/ai/content-check"];
const FILE_UPLOADS = ["/api/governance/creatives", "/api/market/submissions", "/api/market/ad-versions", "/api/governance/screens", "/api/governance/permit-read", "/api/market/installs", "/api/market/company-check", "/api/market/screens/bulk", "/api/market/listings"];
// Screen photos and ad images for the AI checks need a larger body; everything else stays at 1 MB.
app.use(AI_UPLOADS, signedInBeforeBody, express.json({ limit: "24mb", strict: true, type: "application/json" }));
// Ad files sent to the regulator for approval: up to 8 MB, which is about 11 MB as base64.
// Permit files (PDF or photo, up to 8 MB) come with a new screen or a permit update.
// Screen photos and the screen's video (up to 8 MB) are added to a listing.
app.use(FILE_UPLOADS, signedInBeforeBody, express.json({ limit: "12mb", strict: true, type: "application/json" }));
app.use(express.json({ limit: "1mb", strict: true, type: "application/json" }));
// Every server reads the country settings again when its copy is a few seconds old, so a change made on one reaches all.
app.use("/api", (_req, _res, next) => { void refreshCountriesIfStale().finally(() => next()); });
// While ORKIVA does the reviewing itself, government reviewer sign-ins can't use the API.
app.use("/api", (req, res, next) => (req.path.startsWith("/auth/") || req.path.startsWith("/public/") ? next() : refuseDisabledReviewer(req, res, next)));

// The older ScreenOS API belongs to the reference (demo) build. The live web app still reads a few of its
// routes (the dashboard state on the portal home pages and notifications, workspace preferences on
// Settings, and the creative studio's variants and pre-checks), so only those stay open; every other
// /api/screenos route answers 404 outside ORKIVA_REFERENCE_BUILD=true.
const screenosReference = process.env["ORKIVA_REFERENCE_BUILD"] === "true";
const SCREENOS_LIVE_ROUTES: ReadonlyArray<{ method: string; path: RegExp }> = [
  { method: "GET", path: /^\/?$/ },
  { method: "GET", path: /^\/preferences\/?$/ },
  { method: "PUT", path: /^\/preferences\/?$/ },
  { method: "POST", path: /^\/creatives\/?$/ },
  { method: "POST", path: /^\/creatives\/[^/]+\/precheck\/?$/ },
];
app.use("/api/screenos", (req, res, next) => {
  if (screenosReference) return next();
  const method = req.method === "HEAD" ? "GET" : req.method;
  if (method === "OPTIONS" || SCREENOS_LIVE_ROUTES.some((route) => route.method === method && route.path.test(req.path))) return next();
  return res.status(404).json({ error: "Not found", code: "NOT_FOUND" });
});

app.use("/api", idempotencyGuard, router);
// Any other /api address answers in JSON, like every API answer, not with the framework's HTML page.
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found", code: "NOT_FOUND" });
});

app.use(
  (
    error: unknown,
    req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    const message =
      error instanceof Error ? error.message : "Unknown API error";
    if (res.headersSent) {
      logger.error({ event: "api.request.failed", requestId: req.id, path: req.path, err: error }, "API request failed after the answer started");
      return;
    }
    const schemaValidation = Boolean(
      error &&
      typeof error === "object" &&
      "issues" in error &&
      Array.isArray((error as { issues?: unknown }).issues),
    );
    const bodyType =
      error && typeof error === "object" && "type" in error
        ? String((error as { type?: unknown }).type)
        : "";
    if (bodyType === "entity.too.large") {
      logger.warn({ event: "api.request.rejected", requestId: req.id, path: req.path, message }, "API request too large");
      // Ad uploads say what the limit is and how to get a video under it.
      const adUpload = /^\/api\/(market\/submissions|market\/ad-versions|governance\/creatives)(\/|$)/.test(req.originalUrl ?? "");
      res.status(413).json({ error: adUpload ? AD_FILE_TOO_BIG : "The upload is too large for this step. Use a smaller file.", code: "PAYLOAD_TOO_LARGE", requestId: req.id });
      return;
    }
    if (bodyType === "encoding.unsupported" || bodyType === "charset.unsupported") {
      res.status(415).json({ error: "The request encoding is not supported", code: "ENCODING_UNSUPPORTED" });
      return;
    }
    // Other mistakes in the request itself (an address that can't be decoded, a body that isn't valid
    // compressed data, a cut-off upload) are the client's: a 4xx without detail, not a server error.
    const clientStatus = error && typeof error === "object" ? Number((error as { status?: unknown; statusCode?: unknown }).status ?? (error as { statusCode?: unknown }).statusCode) : NaN;
    const readable = error instanceof Error && (error as { expose?: unknown }).expose === true;
    if (bodyType !== "entity.parse.failed" && Number.isInteger(clientStatus) && clientStatus >= 400 && clientStatus < 500 && (readable || error instanceof URIError || bodyType !== "")) {
      logger.warn({ event: "api.request.rejected", requestId: req.id, path: req.path, status: clientStatus, type: bodyType || error?.constructor?.name }, "API request rejected as unreadable");
      res.status(clientStatus === 413 ? 413 : 400).json({ error: "The request could not be read", code: "REQUEST_UNREADABLE", requestId: req.id });
      return;
    }
    const malformedJson =
      message.includes("JSON") || message.includes("Unexpected token");
    const forbiddenOrigin = message.includes("Origin is not permitted");
    const status =
      malformedJson || schemaValidation ? 400 : forbiddenOrigin ? 403 : 500;
    // A rejected request is a warning; anything else is our fault, so it is logged with its stack.
    if (status === 500) logger.error({ event: "api.request.failed", requestId: req.id, path: req.path, err: error }, "API request failed");
    else logger.warn({ event: "api.request.rejected", requestId: req.id, path: req.path, message }, "API request rejected by validation or security policy");
    res.status(status).json({
      requestId: req.id,
      error: malformedJson
        ? "Malformed JSON request"
        : schemaValidation
          ? "Request validation failed"
          : forbiddenOrigin
            ? "Request origin is not permitted"
            : "The request could not be completed",
      code: malformedJson
        ? "JSON_INVALID"
        : schemaValidation
          ? "REQUEST_INVALID"
          : forbiddenOrigin
            ? "ORIGIN_FORBIDDEN"
            : "INTERNAL_ERROR",
    });
  },
);

export default app;
