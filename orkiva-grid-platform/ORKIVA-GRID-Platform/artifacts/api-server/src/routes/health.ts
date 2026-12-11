import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { databaseReadiness } from "../persistence/database";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

// Readiness is intentionally stricter than liveness: a production process is
// not ready to receive users until the session secret and commissioned IdP are
// present. This avoids reporting a healthy-looking service while SSO is still
// unavailable after a deploy.
router.get("/readyz", async (_req, res) => {
  const production = process.env["NODE_ENV"] === "production";
  const referenceBuild = process.env["ORKIVA_REFERENCE_BUILD"] === "true";
  const database = await databaseReadiness();
  const checks = {
    sessionSecret: Boolean(process.env["ORKIVA_SESSION_SECRET"]),
    oidc: Boolean(process.env["ENTRA_TENANT_ID"] && process.env["ENTRA_CLIENT_ID"] && process.env["ENTRA_CLIENT_SECRET"]),
    database: database.configured && database.reachable && database.migrated,
    environment: database.environment === (referenceBuild ? "demo" : "production"),
  };
  const ready = referenceBuild || (!production ? checks.sessionSecret : Object.values(checks).every(Boolean));
  res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not_ready", checks });
});

export default router;
