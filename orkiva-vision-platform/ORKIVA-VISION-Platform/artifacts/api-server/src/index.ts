import app from "./app";
import { logger } from "./lib/logger";
import { closeDatabase } from "@workspace/db";
import { initializeDatabase } from "./persistence/database";
import { initializeScreenOSPersistence } from "./routes/screenos";
import { startEmailWorker, stopEmailWorker } from "./email/mailer";
import { stopOcr } from "./ocr/document-text";
import { bootstrapAdministrator } from "./auth/accounts";
import { purgeOldSecurityEvents, securityRecordDays } from "./security/events";
import { runPacingSweep } from "./marketplace/pacing";
import { runAdEndSweep, runPermitEndSweep } from "./marketplace/ad-ends";
import { purgeOldOnce } from "./marketplace/once";
import { runPermitReminders } from "./marketplace/permit-reminders";
import { runWorkflowSweep } from "./marketplace/workflows";
import { runErasureSweep } from "./privacy/erasure";
import { missingLegalSettings } from "./privacy/legal-details";
import { purgeOldContactMessages } from "./privacy/retention";
import { loadCountries } from "./marketplace/country-settings";

const rawPort = process.env["PORT"] ?? "5000";

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

await initializeDatabase();
// Countries, cities and areas as the Super Admin set them (the built-in ones on a first start).
await loadCountries().catch((error) => logger.error({ err: error, event: "countries.load_failed" }, "Countries could not be read; the built-in ones are used"));
await initializeScreenOSPersistence();
await bootstrapAdministrator().catch((error) => logger.error({ err: error, event: "auth.bootstrap.failed" }, "Could not invite the first administrator"));
startEmailWorker();

// The website shows "Ask us for this detail", or leaves the line out, for each of these until it is set.
const legalUnset = missingLegalSettings();
if (legalUnset.length) logger.warn({ event: "legal.notice_incomplete", settings: legalUnset }, "Company details for the website are not set yet");

// The security record is kept for a set time (one year unless ORKIVA_SECURITY_LOG_DAYS says otherwise), then removed.
const purgeSecurityRecord = () => purgeOldSecurityEvents()
  .then((removed) => { if (removed) logger.info({ event: "security.record.purged", count: removed, days: securityRecordDays() }, "Old security events removed"); })
  .catch((error) => logger.error({ err: error, event: "security.record.purge_failed" }, "Old security events could not be removed"));
void purgeSecurityRecord();
const timers: NodeJS.Timeout[] = [];
timers.push(setInterval(() => void purgeSecurityRecord(), 24 * 3_600_000).unref());

// Messages from the contact form are kept for 12 months, as the Privacy Notice says.
const purgeContacts = () => purgeOldContactMessages()
  .catch((error) => logger.error({ err: error, event: "privacy.contact.purge_failed" }, "Old contact messages could not be removed"));
void purgeContacts();
timers.push(setInterval(() => void purgeContacts(), 24 * 3_600_000).unref());

// "This action already ran" records catch a double press or a retry. After a week they have nothing left to catch.
const purgeOnce = () => purgeOldOnce()
  .catch((error) => logger.error({ err: error, event: "once.purge_failed" }, "Old records of finished actions could not be removed"));
void purgeOnce();
timers.push(setInterval(() => void purgeOnce(), 24 * 3_600_000).unref());

// Budget pacing: every 6 hours, pause weak screens on ads whose brand turned automatic pausing on.
const pace = () => runPacingSweep()
  .then((paused) => { if (paused.length) logger.info({ event: "pacing.sweep", paused: paused.length }, "Weak screens paused"); })
  .catch((error) => logger.error({ err: error, event: "pacing.sweep_failed" }, "Pacing sweep failed"));
timers.push(setInterval(() => void pace(), 6 * 3_600_000).unref());

// Permit reminders: owners hear 30 and 7 days before a screen's permit ends, and once after.
const remind = () => runPermitReminders()
  .catch((error) => logger.error({ err: error, event: "permit.reminders_failed" }, "Permit reminders failed"));
void remind();
timers.push(setInterval(() => void remind(), 6 * 3_600_000).unref());

// Workflows: every hour, sign-offs that ran out are ended (the held screens are released and the sender told),
// and alerts for bookings about to end or plays falling behind go out.
const sweepWorkflows = () => runWorkflowSweep()
  .then((done) => { if (done.expired || done.ending || done.behind) logger.info({ event: "workflows.sweep", ...done }, "Workflow sweep done"); })
  .catch((error) => logger.error({ err: error, event: "workflows.sweep_failed" }, "Workflow sweep failed"));
void sweepWorkflows();
timers.push(setInterval(() => void sweepWorkflows(), 3_600_000).unref());

// Ads that ended: every hour, bills not paid in time are cancelled and their screens released.
const endAds = () => runAdEndSweep()
  .then((done) => { if (done.unpaid || done.pulled) logger.info({ event: "ads.end_sweep", ...done }, "Ended ads settled"); })
  .catch((error) => logger.error({ err: error, event: "ads.end_sweep_failed" }, "Ended ads could not be settled"));
void endAds();

// Permits that ended: every hour, paid ads stop on those screens and a refund request opens for the days left.
const endPermits = () => runPermitEndSweep()
  .then((done) => { if (done.stopped) logger.info({ event: "ads.permit_sweep", ...done }, "Ads stopped on screens whose permit ended"); })
  .catch((error) => logger.error({ err: error, event: "ads.permit_sweep_failed" }, "Ads on screens whose permit ended could not be settled"));
void endPermits();
timers.push(setInterval(() => void endPermits(), 3_600_000).unref());
timers.push(setInterval(() => void endAds(), 3_600_000).unref());

// Deletion requests: every hour, approved requests and requests that fell due are carried out.
const erase = () => runErasureSweep()
  .then((done) => { if (done.erased || done.failed) logger.info({ event: "privacy.deletion.sweep", ...done }, "Deletion requests carried out"); })
  .catch((error) => logger.error({ err: error, event: "privacy.deletion.sweep_failed" }, "Deletion request sweep failed"));
void erase();
timers.push(setInterval(() => void erase(), 3_600_000).unref());

const server = app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});

// A request may not hang a connection open for ever; behind Render's or nginx's proxy the keep-alive
// stays a little longer than theirs so they close first.
server.requestTimeout = Number(process.env["ORKIVA_REQUEST_TIMEOUT_MS"] ?? "120000");
server.headersTimeout = 66_000;
server.keepAliveTimeout = 65_000;

// A mistake no handler caught is written to the log with its stack, not lost.
process.on("unhandledRejection", (reason) => {
  logger.error({ event: "process.unhandled_rejection", err: reason }, "A promise failed and nothing handled it");
});
process.on("uncaughtException", (error) => {
  logger.fatal({ event: "process.uncaught_exception", err: error }, "Unexpected error; stopping so the server restarts cleanly");
  void shutdown("uncaughtException", 1);
});

let stopping = false;
async function shutdown(signal: string, code = 0) {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "Graceful shutdown requested");
  for (const timer of timers) clearInterval(timer);
  stopEmailWorker();
  void stopOcr();
  server.close(async () => {
    await closeDatabase().catch(() => undefined);
    process.exit(code);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.once("SIGINT", () => void shutdown("SIGINT"));
