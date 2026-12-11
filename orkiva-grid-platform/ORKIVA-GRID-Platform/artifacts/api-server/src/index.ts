import app from "./app";
import { logger } from "./lib/logger";
import { closeDatabase } from "@workspace/db";
import { initializeDatabase } from "./persistence/database";
import { initializeScreenOSPersistence } from "./routes/screenos";
import { startEmailWorker } from "./email/mailer";
import { bootstrapAdministrator } from "./auth/accounts";

const rawPort = process.env["PORT"] ?? "5000";

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

await initializeDatabase();
await initializeScreenOSPersistence();
await bootstrapAdministrator().catch((error) => logger.error({ err: error, event: "auth.bootstrap.failed" }, "Could not invite the first administrator"));
startEmailWorker();

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

async function shutdown(signal: string) {
  logger.info({ signal }, "Graceful shutdown requested");
  server.close(async () => {
    await closeDatabase();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
