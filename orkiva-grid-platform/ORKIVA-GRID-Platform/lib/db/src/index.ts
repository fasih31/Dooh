import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

const { Pool } = pg;
let sharedPool: pg.Pool | undefined;
let sharedDb: ReturnType<typeof drizzle<typeof schema>> | undefined;

export type DbClient = pg.PoolClient;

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
  });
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
