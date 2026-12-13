import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { databaseConfigured, getPool } from "@workspace/db";
import { logger } from "../lib/logger";

const production = process.env.NODE_ENV === "production";
const referenceBuild = process.env.ORKIVA_REFERENCE_BUILD === "true";
const environment = process.env.ORKIVA_ENVIRONMENT === "demo" ? "demo" : "production";
const apiSourceDir = dirname(fileURLToPath(import.meta.url));
const migrations = [
  "0001_production_foundation.sql",
  "0002_plans_and_preferences.sql",
  "0003_screen_governance.sql",
  "0004_marketplace_records.sql",
  "0005_marketplace_commerce.sql",
  "0006_password_accounts_and_email.sql",
  "0007_permit_review.sql",
  "0008_marketplace_settings_partners.sql",
  "0009_security_and_privacy.sql",
  "0010_consent.sql",
  "0011_permit_files.sql",
] as const;

export function persistenceMode(): "postgresql" | "reference-memory" {
  return databaseConfigured() ? "postgresql" : "reference-memory";
}

export function assertPersistenceConfiguration(): void {
  if (production && !referenceBuild && !databaseConfigured()) {
    throw new Error("DATABASE_URL is required for the production ORKIVA API");
  }
  if (production && !referenceBuild && process.env.ORKIVA_SEED_DEMO === "true") {
    throw new Error("ORKIVA_SEED_DEMO is forbidden in the production ORKIVA API");
  }
  if (production && !referenceBuild && process.env.ORKIVA_DEMO_PASSWORD?.trim()) {
    throw new Error("ORKIVA_DEMO_PASSWORD is forbidden in the production ORKIVA API");
  }
  if (production && !referenceBuild && environment !== "production") {
    throw new Error("Production API must set ORKIVA_ENVIRONMENT=production");
  }
  if (production && referenceBuild && environment !== "demo") {
    throw new Error("Reference builds must set ORKIVA_ENVIRONMENT=demo");
  }
}

export async function initializeDatabase(): Promise<void> {
  assertPersistenceConfiguration();
  if (!databaseConfigured()) return;
  const pool = getPool();
  await pool.query("select 1 as ok");
  if (process.env.ORKIVA_AUTO_MIGRATE === "true") {
    const client = await pool.connect();
    try {
      await client.query("select pg_advisory_lock($1)", [731946102]);
      for (const filename of migrations) {
        const version = filename.replace(/\.sql$/u, "");
        const applied = await client.query(
          "select 1 from orkiva_schema_migrations where version = $1",
          [version],
        ).catch(() => ({ rowCount: 0 }));
        if (applied.rowCount) continue;
        const migration = await readFile(resolve(apiSourceDir, filename), "utf8");
        await client.query("begin");
        try {
          await client.query(migration);
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      }
    } catch (error) {
      throw error;
    } finally {
      await client.query("select pg_advisory_unlock($1)", [731946102]);
      client.release();
    }
  }
  const required = await pool.query<{ organizations: string | null; plans: string | null; preferences: string | null; ledger: string | null; records: string | null }>(
    "select to_regclass('public.organizations')::text organizations, to_regclass('public.ai_plans')::text plans, to_regclass('public.user_preferences')::text preferences, to_regclass('public.governance_ledger')::text ledger, to_regclass('public.orkiva_records')::text records",
  );
  if (!required.rows[0]?.organizations || !required.rows[0]?.plans || !required.rows[0]?.preferences || !required.rows[0]?.ledger || !required.rows[0]?.records)
    throw new Error("ORKIVA database schema is incomplete; run every bundled migration before accepting traffic");
  await pool.query(
    `insert into orkiva_environment_registry(singleton, environment) values (true, $1)
     on conflict (singleton) do nothing`,
    [environment],
  );
  const claimed = await pool.query<{ environment: string }>("select environment from orkiva_environment_registry where singleton = true");
  if (claimed.rows[0]?.environment !== environment) {
    throw new Error(`Database is claimed by the ${claimed.rows[0]?.environment ?? "unknown"} environment and cannot serve ${environment}`);
  }
  if (environment === "production") {
    const demoIdentities = await pool.query<{ count: number }>(
      "select count(*)::int count from identities where lower(email) like '%.demo'",
    );
    if ((demoIdentities.rows[0]?.count ?? 0) > 0) {
      throw new Error("Production database contains reference demo identities and cannot accept traffic");
    }
  }
  if (process.env.ORKIVA_SEED_DEMO === "true" && process.env.ORKIVA_REFERENCE_BUILD !== "true") {
    throw new Error("ORKIVA_SEED_DEMO is permitted only for the isolated demo reference environment");
  }
  if (process.env.ORKIVA_REFERENCE_BUILD === "true" && process.env.ORKIVA_SEED_DEMO === "true") {
    if (environment !== "demo") throw new Error("ORKIVA_SEED_DEMO is permitted only for the isolated demo reference environment");
    const { seedDemoDatabase } = await import("./seed-demo");
    await seedDemoDatabase();
  }
  logger.info({ event: "database.ready", environment, mode: "postgresql" }, "PostgreSQL persistence is ready");
}

export async function databaseReadiness() {
  if (!databaseConfigured()) return { configured: false, reachable: false, migrated: false, environment };
  try {
    const result = await getPool().query<{ organizations: string | null; plans: string | null; preferences: string | null }>(
      "select to_regclass('public.organizations')::text organizations, to_regclass('public.ai_plans')::text plans, to_regclass('public.user_preferences')::text preferences",
    );
    const row = result.rows[0];
    return { configured: true, reachable: true, migrated: Boolean(row?.organizations && row?.plans && row?.preferences), environment };
  } catch {
    return { configured: true, reachable: false, migrated: false, environment };
  }
}
