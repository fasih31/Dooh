import { oidcConfigured } from "../auth/oidc";
import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { databaseReadiness } from "../persistence/database";
import { logger } from "../lib/logger";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

// Readiness is stricter than liveness: a production process is not ready until the
// session secret and the database are in place. Single sign-on counts only where the
// install says it must be used (ORKIVA_REQUIRE_SSO=true); email and password sign-in
// works without it, for example on an on-premises install that has no sign-in server yet.
// The live answer says only ready or not (and the release, when set): which settings are on
// stays in the server's own log, so nobody outside learns how the install is set up.
router.get("/readyz", async (_req, res) => {
  const production = process.env["NODE_ENV"] === "production";
  const referenceBuild = process.env["ORKIVA_REFERENCE_BUILD"] === "true";
  const database = await databaseReadiness();
  const checks = {
    sessionSecret: Boolean(process.env["ORKIVA_SESSION_SECRET"]),
    oidc: oidcConfigured(),
    database: database.configured && database.reachable && database.migrated,
    environment: database.environment === (referenceBuild ? "demo" : "production"),
  };
  const ssoRequired = process.env["ORKIVA_REQUIRE_SSO"] === "true";
  const needed = Object.entries(checks).filter(([name]) => name !== "oidc" || ssoRequired).map(([, ok]) => ok);
  const ready = referenceBuild || (!production ? checks.sessionSecret : needed.every(Boolean));
  if (!ready) {
    const failing = Object.entries(checks).filter(([name, ok]) => !ok && (name !== "oidc" || ssoRequired)).map(([name]) => name);
    logger.warn({ event: "health.not_ready", failing }, "The API is not ready");
  }
  const version = process.env["RENDER_GIT_COMMIT"]?.trim().slice(0, 12) || process.env["ORKIVA_RELEASE"]?.trim().slice(0, 40) || undefined;
  // The reference (demo) build keeps the list, which its own runtime check reads; the live site never shows it.
  res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not_ready", ...(version ? { version } : {}), ...(referenceBuild ? { checks } : {}) });
});

export default router;
