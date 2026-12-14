import app from "./app";
import { logger } from "./lib/logger";
import { closeDatabase } from "@workspace/db";
import { initializeDatabase } from "./persistence/database";
import { initializeScreenOSPersistence } from "./routes/screenos";
import { startEmailWorker } from "./email/mailer";
import { bootstrapAdministrator } from "./auth/accounts";
import { purgeOldSecurityEvents, securityRecordDays } from "./security/events";
import { runPacingSweep } from "./marketplace/pacing";
import { runPermitReminders } from "./marketplace/permit-reminders";
import { runWorkflowSweep } from "./marketplace/workflows";

const rawPort = process.env["PORT"] ?? "5000";

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

await initializeDatabase();
await initializeScreenOSPersistence();
await bootstrapAdministrator().catch((error) => logger.error({ err: error, event: "auth.bootstrap.failed" }, "Could not invite the first administrator"));
startEmailWorker();

// The security record is kept for a set time (one year unless ORKIVA_SECURITY_LOG_DAYS says otherwise), then removed.
const purgeSecurityRecord = () => purgeOldSecurityEvents()
  .then((removed) => { if (removed) logger.info({ event: "security.record.purged", count: removed, days: securityRecordDays() }, "Old security events removed"); })
  .catch((error) => logger.error({ err: error, event: "security.record.purge_failed" }, "Old security events could not be removed"));
void purgeSecurityRecord();
setInterval(() => void purgeSecurityRecord(), 24 * 3_600_000).unref();

// Budget pacing: every 6 hours, pause weak screens on ads whose brand turned automatic pausing on.
const pace = () => runPacingSweep()
  .then((paused) => { if (paused.length) logger.info({ event: "pacing.sweep", paused: paused.length }, "Weak screens paused"); })
  .catch((error) => logger.error({ err: error, event: "pacing.sweep_failed" }, "Pacing sweep failed"));
setInterval(() => void pace(), 6 * 3_600_000).unref();

// Permit reminders: owners hear 30 and 7 days before a screen's permit ends, and once after.
const remind = () => runPermitReminders()
  .catch((error) => logger.error({ err: error, event: "permit.reminders_failed" }, "Permit reminders failed"));
void remind();
setInterval(() => void remind(), 6 * 3_600_000).unref();

// Workflows: every hour, sign-offs that ran out are ended (the held screens are released and the sender told),
// and alerts for bookings about to end or plays falling behind go out.
const sweepWorkflows = () => runWorkflowSweep()
  .then((done) => { if (done.expired || done.ending || done.behind) logger.info({ event: "workflows.sweep", ...done }, "Workflow sweep done"); })
  .catch((error) => logger.error({ err: error, event: "workflows.sweep_failed" }, "Workflow sweep failed"));
void sweepWorkflows();
setInterval(() => void sweepWorkflows(), 3_600_000).unref();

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
