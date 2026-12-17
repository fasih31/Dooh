import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;
let sharedPool: pg.Pool | undefined;
let sharedDb: ReturnType<typeof drizzle<typeof schema>> | undefined;

export function databaseConfigured(): boolean { return Boolean(process.env.DATABASE_URL?.trim()); }

export function getPool(): pg.Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL must be set for durable ORKIVA storage");
  if (!sharedPool) sharedPool = new Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX ?? "10"),
    connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS ?? "10000"),
    idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT_MS ?? "30000"),
    ssl: process.env.DB_SSL === "false" ? false : { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false" },
    application_name: process.env.ORKIVA_ENVIRONMENT === "demo" ? "orkiva-grid-demo" : "orkiva-grid-production",
    // No single query, or wait for a lock, may hold a connection for ever.
    statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS ?? "30000"),
    idle_in_transaction_session_timeout: Number(process.env.DB_IDLE_IN_TRANSACTION_TIMEOUT_MS ?? "60000"),
  });
  // A dropped idle connection (a database restart or failover) is reported here.
  // Without a listener node-postgres would throw it and stop the whole server.
  sharedPool.on("error", (error) => { console.error(JSON.stringify({ level: 50, event: "db.pool.error", msg: error.message })); });
  return sharedPool;
}

export function getDb() {
  if (!sharedDb) sharedDb = drizzle(getPool(), { schema });
  return sharedDb;
}

export async function closeDatabase(): Promise<void> {
  if (!sharedPool) return;
  const pool = sharedPool;
  sharedPool = undefined;
  sharedDb = undefined;
  await pool.end();
}

export * from "./schema";
