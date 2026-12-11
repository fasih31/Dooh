import { randomUUID } from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { databaseConfigured, getPool } from "@workspace/db";
import { logger } from "../lib/logger";

/**
 * Every email goes through an outbox first. With a database the outbox is a
 * table, so an email survives a restart and is retried; without one (tests and
 * local runs) it's a list in memory. A background worker sends what's queued
 * through SMTP.
 */
export type OutgoingEmail = { to: string; subject: string; text: string; html: string };
type QueuedEmail = OutgoingEmail & { id: string; status: "queued" | "sent" | "failed"; attempts: number; lastError?: string; nextAttemptAt: number; createdAt: string; sentAt?: string };

const MAX_ATTEMPTS = 5;
const memoryOutbox: QueuedEmail[] = [];
let transporter: Transporter | null | undefined;
let overrideTransport: ((email: OutgoingEmail) => Promise<void>) | null = null;
let worker: NodeJS.Timeout | null = null;
let draining: Promise<void> | null = null;

const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]{1,64}@[^\s@<>()[\]\\,;:"]{1,190}\.[a-z]{2,24}$/i;
export function isEmailAddress(value: string): boolean {
  return EMAIL_PATTERN.test(value) && value.length <= 254;
}

export function smtpConfigured(): boolean {
  return Boolean(process.env["SMTP_HOST"]?.trim() && process.env["EMAIL_FROM"]?.trim());
}

function smtpTransport(): Transporter | null {
  if (transporter !== undefined) return transporter;
  if (!smtpConfigured()) return (transporter = null);
  const port = Number(process.env["SMTP_PORT"] ?? 465);
  const user = process.env["SMTP_USER"]?.trim();
  transporter = nodemailer.createTransport({
    host: process.env["SMTP_HOST"]!.trim(),
    port,
    secure: process.env["SMTP_SECURE"] ? process.env["SMTP_SECURE"] === "true" : port === 465,
    requireTLS: port !== 465,
    auth: user ? { user, pass: process.env["SMTP_PASS"] ?? "" } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return transporter;
}

async function deliver(email: OutgoingEmail): Promise<void> {
  if (overrideTransport) return overrideTransport(email);
  const transport = smtpTransport();
  if (!transport) {
    if (process.env["NODE_ENV"] !== "production") {
      logger.info({ event: "email.preview", to: email.to, subject: email.subject }, `Email not sent (no SMTP configured):\n${email.text}`);
      return;
    }
    throw new Error("SMTP is not configured");
  }
  await transport.sendMail({
    from: process.env["EMAIL_FROM"]!.trim(),
    replyTo: process.env["EMAIL_REPLY_TO"]?.trim() || undefined,
    to: email.to,
    subject: email.subject,
    text: email.text,
    html: email.html,
  });
}

/** Put an email in the outbox. Never throws for a bad address: it logs and skips. */
export async function queueEmail(email: OutgoingEmail): Promise<void> {
  const to = email.to.trim();
  // Reference personas use the reserved .demo domain; never try to mail them.
  if (!isEmailAddress(to) || /\.demo$/i.test(to)) {
    logger.warn({ event: "email.skipped" }, "Email skipped: the recipient address is not valid");
    return;
  }
  const id = randomUUID();
  if (databaseConfigured()) {
    await getPool().query("insert into email_outbox(id,to_email,subject,body_text,body_html) values($1::uuid,$2,$3,$4,$5)", [id, to, email.subject, email.text, email.html]);
  } else {
    memoryOutbox.push({ ...email, to, id, status: "queued", attempts: 0, nextAttemptAt: Date.now(), createdAt: new Date().toISOString() });
    if (memoryOutbox.length > 2_000) memoryOutbox.splice(0, memoryOutbox.length - 2_000);
  }
  sendSoon();
}

/** Queue several emails, logging rather than failing the caller's work if one can't be queued. */
export async function queueEmails(emails: OutgoingEmail[]): Promise<void> {
  for (const email of emails) {
    try { await queueEmail(email); } catch (error) { logger.error({ event: "email.queue_failed", err: error }, "Could not queue an email"); }
  }
}

function backoffMs(attempts: number) {
  return Math.min(60, attempts * attempts) * 60_000;
}

async function drainMemory(): Promise<void> {
  const now = Date.now();
  for (const email of memoryOutbox) {
    if (email.status !== "queued" || email.nextAttemptAt > now) continue;
    email.attempts += 1;
    try {
      await deliver(email);
      email.status = "sent";
      email.sentAt = new Date().toISOString();
    } catch (error) {
      email.lastError = error instanceof Error ? error.message.slice(0, 300) : "Unknown error";
      email.nextAttemptAt = Date.now() + backoffMs(email.attempts);
      if (email.attempts >= MAX_ATTEMPTS) email.status = "failed";
    }
  }
}

async function drainDatabase(): Promise<void> {
  const claimed = await getPool().query<{ id: string; to_email: string; subject: string; body_text: string; body_html: string; attempts: number }>(
    `update email_outbox set attempts=attempts+1, next_attempt_at=now()+interval '10 minutes'
     where id in (select id from email_outbox where status='queued' and next_attempt_at<=now() order by created_at limit 20 for update skip locked)
     returning id::text, to_email, subject, body_text, body_html, attempts`,
  );
  for (const row of claimed.rows) {
    try {
      await deliver({ to: row.to_email, subject: row.subject, text: row.body_text, html: row.body_html });
      await getPool().query("update email_outbox set status='sent', sent_at=now(), last_error=null where id=$1::uuid", [row.id]);
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : "Unknown error";
      await getPool().query(
        `update email_outbox set last_error=$2, status=case when attempts>=$3 then 'failed' else 'queued' end,
         next_attempt_at=now()+($4::int * interval '1 millisecond') where id=$1::uuid`,
        [row.id, message, MAX_ATTEMPTS, backoffMs(row.attempts)],
      );
      logger.warn({ event: "email.send_failed", attempts: row.attempts, error: message }, "An email could not be sent and will be retried");
    }
  }
}

/** Send whatever is due now. Safe to call often: only one drain runs at a time. */
export function drainOutbox(): Promise<void> {
  // Live, with no mailbox set up yet: leave emails queued (no failed tries) so they go out once SMTP is added.
  if (!overrideTransport && !smtpConfigured() && process.env["NODE_ENV"] === "production") return Promise.resolve();
  draining ??= (databaseConfigured() ? drainDatabase() : drainMemory())
    .catch((error) => logger.error({ event: "email.drain_failed", err: error }, "The email outbox could not be processed"))
    .finally(() => { draining = null; });
  return draining;
}

function sendSoon() {
  setTimeout(() => void drainOutbox(), 0).unref?.();
}

export function startEmailWorker(intervalMs = 15_000): void {
  if (worker) return;
  if (!smtpConfigured()) {
    const live = process.env["NODE_ENV"] === "production";
    logger[live ? "warn" : "info"]({ event: "email.smtp_missing" }, live
      ? "SMTP_HOST and EMAIL_FROM are not set: sign-up, password reset and notification emails stay queued until they are"
      : "No SMTP configured: emails are written to the log instead of being sent");
  }
  worker = setInterval(() => void drainOutbox(), intervalMs);
  worker.unref();
}

export async function emailHealth() {
  let queued = 0;
  let failed = 0;
  if (databaseConfigured()) {
    const result = await getPool().query<{ queued: number; failed: number }>(
      "select count(*) filter (where status='queued')::int queued, count(*) filter (where status='failed')::int failed from email_outbox",
    ).catch(() => null);
    queued = result?.rows[0]?.queued ?? 0;
    failed = result?.rows[0]?.failed ?? 0;
  } else {
    queued = memoryOutbox.filter((e) => e.status === "queued").length;
    failed = memoryOutbox.filter((e) => e.status === "failed").length;
  }
  return { configured: smtpConfigured(), queued, failed };
}

// ------------------------------------------------------------------ tests

export function useTestTransport(send: ((email: OutgoingEmail) => Promise<void>) | null): void {
  overrideTransport = send;
}

export function memoryOutboxForTests(): readonly QueuedEmail[] {
  return memoryOutbox;
}

export function clearMemoryOutboxForTests(): void {
  memoryOutbox.length = 0;
}
