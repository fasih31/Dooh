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
  "0012_append_only_records.sql",
  "0013_printed_boards_and_links.sql",
  "0014_credit_notes.sql",
  "0015_renewals_and_company_checks.sql",
  "0016_screen_blocks_and_refunds.sql",
  "0017_screen_media.sql",
  "0018_arabic_place_names.sql",
  "0019_workflows.sql",
  "0021_customer_management.sql",
  "0022_ai_guardrails.sql",
  "0023_custom_deal_requests.sql",
  "0024_support_desk.sql",
  "0025_authenticator_app.sql",
  "0026_idempotent_money_actions.sql",
  "0027_data_erasure.sql",
  "0028_country_onboarding.sql",
  "0029_security_record_protected.sql",
  "0030_faster_reads.sql",
] as const;

/** First line of a migration whose statements must each run on their own, like CREATE INDEX CONCURRENTLY. It ends by recording itself. */
const NO_TRANSACTION = "-- orkiva:no-transaction";

/** The statements of such a migration, or null for an ordinary one, which runs whole. */
export function separateStatements(migration: string): string[] | null {
  return migration.startsWith(NO_TRANSACTION) ? migration.split(/^-- next$/mu) : null;
}

/**
 * The API should reach the database with an account that can only read and
 * write rows (see lib/db/security/least-privilege.sql), over an encrypted
 * connection. On the live site a too-powerful account or an unencrypted remote
 * connection is logged as a security problem, and refused when
 * ORKIVA_DB_STRICT=true.
 */
async function checkDatabaseAccount(pool: ReturnType<typeof getPool>): Promise<void> {
  const problems: string[] = [];
  try {
    const role = await pool.query<{ rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolbypassrls: boolean; ssl: boolean | null; local: boolean }>(
      `select r.rolsuper, r.rolcreaterole, r.rolcreatedb, r.rolbypassrls,
              (select s.ssl from pg_stat_ssl s where s.pid = pg_backend_pid()) ssl,
              (inet_server_addr() is null or host(inet_server_addr()) in ('127.0.0.1','::1')) local
         from pg_roles r where r.rolname = current_user`,
    );
    const row = role.rows[0];
    if (row?.rolsuper) problems.push("the API signs in to the database as a superuser");
    if (row?.rolcreaterole || row?.rolcreatedb) problems.push("the API's database account can create roles or databases");
    if (row?.rolbypassrls) problems.push("the API's database account bypasses row security");
    if (row && !row.local && row.ssl === false) problems.push("the database connection is not encrypted");
  } catch {
    problems.push("the database account could not be checked");
  }
  if (!problems.length) return;
  logger.warn({ event: "database.account.too_powerful", problems }, "Database access is wider than ORKIVA needs");
  if (production && process.env.ORKIVA_DB_STRICT === "true")
    throw new Error(`Database access is wider than ORKIVA allows: ${problems.join("; ")}. See lib/db/security/least-privilege.sql`);
}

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
  await checkDatabaseAccount(pool);
  if (process.env.ORKIVA_AUTO_MIGRATE === "true") {
    const client = await pool.connect();
    try {
      // Migrations, and waiting for another server's migrations, may take longer than the normal query limit.
      await client.query("set statement_timeout = 0");
      // Asked for again and again rather than waited for: a server that waits inside the query would hold up an index
      // another server is building CONCURRENTLY, which waits for every open query to end.
      while (!(await client.query<{ mine: boolean }>("select pg_try_advisory_lock($1) mine", [731946102])).rows[0]?.mine)
        await new Promise((done) => setTimeout(done, 1_000));
      // Remembers which migrations ran, so each runs once. (Every migration is also safe to run again.)
      await client.query("create table if not exists orkiva_schema_migrations(version text primary key, applied_at timestamptz not null default now())");
      for (const filename of migrations) {
        const version = filename.replace(/\.sql$/u, "");
        const applied = await client.query(
          "select 1 from orkiva_schema_migrations where version = $1",
          [version],
        );
        if (applied.rowCount) continue;
        const migration = await readFile(resolve(apiSourceDir, filename), "utf8");
        const separate = separateStatements(migration);
        if (separate) {
          for (const statement of separate) await client.query(statement);
          continue;
        }
        await client.query("begin");
        try {
          await client.query(migration);
          await client.query("insert into orkiva_schema_migrations(version) values ($1) on conflict do nothing", [version]);
          await client.query("commit");
        } catch (error) {
          await client.query("rollback");
          throw error;
        }
      }
    } catch (error) {
      if ((error as { code?: string }).code === "42501") {
        throw new Error(
          "ORKIVA_AUTO_MIGRATE is on, but the database account is not allowed to change tables. " +
            "Run upgrades once with the database owner account, then start the website with ORKIVA_AUTO_MIGRATE=false.",
        );
      }
      throw error;
    } finally {
      await client.query("select pg_advisory_unlock($1)", [731946102]);
      await client.query("reset statement_timeout").catch(() => undefined);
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
