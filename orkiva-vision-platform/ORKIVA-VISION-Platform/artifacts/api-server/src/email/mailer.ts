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

/**
 * Addresses that can never receive mail: the reserved example domains and test top-level
 * domains (RFC 2606 and 6761), plus .demo and .local. Demo and test accounts use them, and
 * mailing them would only bounce and hurt the sender's standing with the mail provider.
 */
const RESERVED_DOMAINS = ["example.com", "example.net", "example.org"];
const RESERVED_ENDINGS = ["example", "test", "invalid", "localhost", "demo", "local"];
export function isReservedTestAddress(to: string): boolean {
  const value = String(to ?? "").trim().toLowerCase();
  const at = value.lastIndexOf("@");
  if (at < 0) return false;
  const domain = value.slice(at + 1).replace(/\.+$/, "");
  if (!domain) return false;
  if (RESERVED_DOMAINS.some((reserved) => domain === reserved || domain.endsWith(`.${reserved}`))) return true;
  return RESERVED_ENDINGS.some((ending) => domain === ending || domain.endsWith(`.${ending}`));
}

/** The note kept on an email to a test address: it was never handed to the mail server. */
export const TEST_ADDRESS_NOTE = "Test address, not sent";
/** The note on an email whose code or link ran out before it could be sent. Its text is gone. */
export const EXPIRED_NOTE = "Not sent in time, so its text was removed";

export function smtpConfigured(): boolean {
  return Boolean(process.env["SMTP_HOST"]?.trim() && process.env["EMAIL_FROM"]?.trim());
}

/**
 * Whether an email queued now can reach anyone. Live without a mailbox it can't, so pages and answers
 * must not say "we emailed you". Away from production, emails are written to the log instead.
 */
export function emailCanSend(): boolean {
  return Boolean(overrideTransport) || smtpConfigured() || process.env["NODE_ENV"] !== "production";
}
/** Whether an email sent now can really go out (a test's own transport counts). */
export const emailReady = (): boolean => Boolean(overrideTransport) || smtpConfigured();

let warnedPort = "";
/** SMTP_PORT as a whole number from 1 to 65535; anything else falls back to 465 with a warning. */
export function smtpPort(): number {
  const raw = process.env["SMTP_PORT"]?.trim();
  if (!raw) return 465;
  const port = /^\d{1,5}$/.test(raw) ? Number(raw) : NaN;
  if (Number.isInteger(port) && port >= 1 && port <= 65535) return port;
  if (warnedPort !== raw) {
    warnedPort = raw;
    logger.warn({ event: "email.smtp_port_invalid" }, "SMTP_PORT is not a port number from 1 to 65535, so port 465 is used");
  }
  return 465;
}

/** Takes the SMTP password and user name, and any email address, out of a message before it is stored, logged or shown. */
export function cleanEmailError(message: string, max = 300): string {
  let text = String(message ?? "");
  for (const secret of [process.env["SMTP_PASS"], process.env["SMTP_USER"]]) {
    const value = secret?.trim();
    if (value && value.length >= 3) text = text.split(value).join("[hidden]");
  }
  text = text.replace(/[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+/g, "[address]");
  return text.replace(/\s+/g, " ").trim().slice(0, max);
}

function smtpTransport(): Transporter | null {
  if (transporter !== undefined) return transporter;
  if (!smtpConfigured()) return (transporter = null);
  const port = smtpPort();
  const user = process.env["SMTP_USER"]?.trim();
  transporter = nodemailer.createTransport({
    host: process.env["SMTP_HOST"]!.trim(),
    port,
    // Port 465 speaks TLS from the start. Every other port (587, and 2525 that Render's free plan
    // leaves open) starts plain and must upgrade with STARTTLS before anything is sent.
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

/** Whether an email to this address went out in the last week (sent emails are listed that long) or is still waiting. */
export async function wasEmailedLately(to: string): Promise<boolean> {
  const address = to.trim().toLowerCase();
  if (databaseConfigured()) {
    const result = await getPool().query("select 1 from email_outbox where lower(to_email)=$1 and (status='sent' or (status='queued' and created_at > now() - interval '1 hour')) limit 1", [address]);
    return (result.rowCount ?? 0) > 0;
  }
  return memoryOutbox.some((email) => email.to.toLowerCase() === address && (email.status === "sent" || (email.status === "queued" && Date.now() - Date.parse(email.createdAt) < 60 * 60_000)));
}

/** Put an email in the outbox. Never throws for a bad address: it logs and skips. */
export async function queueEmail(email: OutgoingEmail): Promise<void> {
  const to = email.to.trim();
  if (!isEmailAddress(to)) {
    logger.warn({ event: "email.skipped" }, "Email skipped: the recipient address is not valid");
    return;
  }
  // Demo and test accounts use reserved addresses that can never receive mail. Their email is
  // kept in the outbox already marked as not sent (the test-site seed reads its links from
  // there), and is never handed to the mail server.
  const testAddress = isReservedTestAddress(to);
  if (testAddress) logger.info({ event: "email.skipped", reason: "test_address" }, "Email skipped: test address");
  const id = randomUUID();
  if (databaseConfigured()) {
    if (testAddress) {
      await getPool().query("insert into email_outbox(id,to_email,subject,body_text,body_html,status,last_error) values($1::uuid,$2,$3,$4,$5,'failed',$6)", [id, to, email.subject, email.text, email.html, TEST_ADDRESS_NOTE]);
    } else {
      await getPool().query("insert into email_outbox(id,to_email,subject,body_text,body_html) values($1::uuid,$2,$3,$4,$5)", [id, to, email.subject, email.text, email.html]);
    }
  } else {
    memoryOutbox.push({
      ...email, to, id, status: testAddress ? "failed" : "queued", attempts: 0, nextAttemptAt: Date.now(), createdAt: new Date().toISOString(),
      ...(testAddress ? { lastError: TEST_ADDRESS_NOTE } : {}),
    });
    if (memoryOutbox.length > 2_000) memoryOutbox.splice(0, memoryOutbox.length - 2_000);
  }
  if (!testAddress) sendSoon();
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
  expireMemory(now);
  for (const email of memoryOutbox) {
    if (email.status !== "queued") continue;
    // Queued before test addresses were held back: never send it, and leave its tries as they are.
    if (isReservedTestAddress(email.to)) {
      email.status = "failed";
      email.lastError = TEST_ADDRESS_NOTE;
      continue;
    }
    if (email.nextAttemptAt > now) continue;
    email.attempts += 1;
    try {
      await deliver(email);
      email.status = "sent";
      email.sentAt = new Date().toISOString();
    } catch (error) {
      email.lastError = error instanceof Error ? cleanEmailError(error.message) : "Unknown error";
      email.nextAttemptAt = Date.now() + backoffMs(email.attempts);
      if (email.attempts >= MAX_ATTEMPTS) Object.assign(email, { status: "failed", text: "", html: "" });
    }
  }
}

/** The same rule as isReservedTestAddress, for rows already in the outbox table. */
const RESERVED_SQL = String.raw`lower(rtrim(split_part(to_email,'@',2),'.')) ~ '(^|\.)(example\.(com|net|org)|example|test|invalid|localhost|demo|local)$'`;

async function drainDatabase(): Promise<void> {
  // A code or link that waited too long is never sent late.
  await expireDatabase();
  // Email queued for test addresses before they were held back is marked as not sent, untouched otherwise,
  // so a backlog on a test site doesn't go out as bounces once a mail server is added.
  await getPool().query(`update email_outbox set status='failed', last_error=$1 where status='queued' and ${RESERVED_SQL}`, [TEST_ADDRESS_NOTE]);
  const claimed = await getPool().query<{ id: string; to_email: string; subject: string; body_text: string; body_html: string; attempts: number }>(
    `update email_outbox set attempts=attempts+1, next_attempt_at=now()+interval '10 minutes'
     where id in (select id from email_outbox where status='queued' and next_attempt_at<=now() order by created_at limit 20 for update skip locked)
     returning id::text, to_email, subject, body_text, body_html, attempts`,
  );
  for (const row of claimed.rows) {
    if (isReservedTestAddress(row.to_email)) {
      // Claiming counted a try; put it back, since nothing was tried.
      await getPool().query("update email_outbox set status='failed', last_error=$2, attempts=greatest(attempts-1,0) where id=$1::uuid", [row.id, TEST_ADDRESS_NOTE]);
      continue;
    }
    try {
      await deliver({ to: row.to_email, subject: row.subject, text: row.body_text, html: row.body_html });
      // Once handed to the mail server the text is no longer needed here. Clearing it means sign-in
      // codes and one-time links never sit in the database after they were sent.
      await getPool().query("update email_outbox set status='sent', sent_at=now(), last_error=null, body_text='', body_html='' where id=$1::uuid", [row.id]);
    } catch (error) {
      const message = error instanceof Error ? cleanEmailError(error.message) : "Unknown error";
      await getPool().query(
        `update email_outbox set last_error=$2, status=case when attempts>=$3 then 'failed' else 'queued' end,
         body_text=case when attempts>=$3 then '' else body_text end, body_html=case when attempts>=$3 then '' else body_html end,
         next_attempt_at=now()+($4::int * interval '1 millisecond') where id=$1::uuid`,
        [row.id, message, MAX_ATTEMPTS, backoffMs(row.attempts)],
      );
      logger.warn({ event: "email.send_failed", attempts: row.attempts, error: message }, "An email could not be sent and will be retried");
    }
  }
}

/** How long an email's row (recipient, subject, time) is kept: a week after it was sent, or after it was queued when it never was. */
const KEEP_MS = 7 * 24 * 60 * 60_000;
/** How long an unsent sign-in code or one-time link is kept. */
const SECRET_KEEP_MS = 60 * 60_000;
const PURGE_EVERY_MS = 10 * 60_000;
let lastPurgeAt = 0;

/** Emails that carry a sign-in code or a one-time account link (email/templates.ts). */
const SECRET_LINK = "/auth/(verify-email|reset-password|accept-invite)#token=";
const SECRET_SUBJECT = "sign-in code: ";
const carriesSecret = (email: OutgoingEmail) => new RegExp(SECRET_LINK).test(email.text) || email.subject.includes(SECRET_SUBJECT);

/** Blanks unsent codes and links older than an hour, so they can't be read from the outbox or sent late. */
async function expireDatabase(): Promise<number> {
  const result = await getPool().query(
    `update email_outbox set status='failed', subject='Sign-in email', body_text='', body_html='', last_error=$1
     where status in ('queued','failed') and created_at < now() - ($2::int * interval '1 millisecond')
       and (body_text ~ $3 or strpos(subject, $4) > 0)`,
    [EXPIRED_NOTE, SECRET_KEEP_MS, SECRET_LINK, SECRET_SUBJECT],
  );
  return result.rowCount ?? 0;
}

function expireMemory(now: number): number {
  let expired = 0;
  for (const email of memoryOutbox) {
    if (email.status === "sent" || now - Date.parse(email.createdAt) <= SECRET_KEEP_MS || !carriesSecret(email)) continue;
    Object.assign(email, { status: "failed", subject: "Sign-in email", text: "", html: "", lastError: EXPIRED_NOTE });
    expired += 1;
  }
  return expired;
}

/**
 * Keeps personal data out of the outbox once it has no use: unsent codes and links are blanked after an
 * hour, sent emails are deleted a week after they went out, and emails that never went out (email is
 * off, or every try failed) a week after they were queued. Runs from the worker loop every ten minutes,
 * whether or not email is set up.
 */
export async function purgeOutbox(now = Date.now()): Promise<number> {
  lastPurgeAt = now;
  if (databaseConfigured()) {
    await expireDatabase();
    const result = await getPool().query(
      `delete from email_outbox where (status='sent' and sent_at < now() - ($1::int * interval '1 millisecond'))
         or (status<>'sent' and created_at < now() - ($1::int * interval '1 millisecond'))`, [KEEP_MS]);
    const removed = result.rowCount ?? 0;
    if (removed) logger.info({ event: "email.outbox_purged", count: removed }, "Old emails removed from the outbox");
    return removed;
  }
  expireMemory(now);
  const before = memoryOutbox.length;
  for (let i = memoryOutbox.length - 1; i >= 0; i -= 1) {
    const email = memoryOutbox[i]!;
    const since = email.status === "sent" && email.sentAt ? email.sentAt : email.createdAt;
    if (now - Date.parse(since) > KEEP_MS) memoryOutbox.splice(i, 1);
  }
  return before - memoryOutbox.length;
}

function purgeIfDue(): void {
  if (Date.now() - lastPurgeAt < PURGE_EVERY_MS) return;
  void purgeOutbox().catch((error) => logger.error({ event: "email.purge_failed", err: error }, "Old emails could not be removed"));
}

/** Send whatever is due now. Safe to call often: only one drain runs at a time. */
export function drainOutbox(): Promise<void> {
  // Live, with no mailbox set up yet: leave emails queued (no failed tries), so what is still useful goes
  // out once SMTP is added. purgeOutbox clears what waits too long.
  if (!emailCanSend()) return Promise.resolve();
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
      ? "SMTP_HOST and EMAIL_FROM are not set: no email is sent. Codes and links are dropped after an hour, other emails after a week"
      : "No SMTP configured: emails are written to the log instead of being sent");
  }
  worker = setInterval(() => { void drainOutbox(); purgeIfDue(); }, intervalMs);
  worker.unref();
}

/** Stops sending at shutdown, so a send in progress doesn't meet a closed database. */
export function stopEmailWorker(): void {
  if (worker) clearInterval(worker);
  worker = null;
}

export type EmailHealth = {
  configured: boolean;
  /** Waiting to be sent. */
  queued: number;
  sent: number;
  /** Given up on after every try. Email held back for test addresses is counted apart. */
  failed: number;
  /** Email for test addresses, kept in the outbox and never sent. */
  testAddresses: number;
  host: string | null;
  port: number;
  from: string | null;
  /** The newest problem on an email still waiting or given up on, with addresses taken out. */
  lastError: string | null;
  lastSentAt: string | null;
};

export async function emailHealth(): Promise<EmailHealth> {
  let queued = 0;
  let sent = 0;
  let failed = 0;
  let testAddresses = 0;
  let lastError: string | null = null;
  let lastSentAt: string | null = null;
  if (databaseConfigured()) {
    const result = await getPool().query<{ queued: number; sent: number; failed: number; test: number; last_sent: Date | string | null }>(
      `select count(*) filter (where status='queued')::int queued, count(*) filter (where status='sent')::int sent,
              count(*) filter (where status='failed' and last_error is distinct from $1)::int failed,
              count(*) filter (where status='failed' and last_error = $1)::int test, max(sent_at) last_sent from email_outbox`,
      [TEST_ADDRESS_NOTE],
    ).catch(() => null);
    const row = result?.rows[0];
    queued = row?.queued ?? 0;
    sent = row?.sent ?? 0;
    failed = row?.failed ?? 0;
    testAddresses = row?.test ?? 0;
    lastSentAt = row?.last_sent ? new Date(row.last_sent).toISOString() : null;
    const problem = await getPool().query<{ last_error: string }>(
      `select last_error from email_outbox where status in ('queued','failed') and last_error is not null and last_error not in ($1, $2)
       order by next_attempt_at desc limit 1`,
      [TEST_ADDRESS_NOTE, EXPIRED_NOTE],
    ).catch(() => null);
    lastError = problem?.rows[0]?.last_error ?? null;
  } else {
    queued = memoryOutbox.filter((e) => e.status === "queued").length;
    sent = memoryOutbox.filter((e) => e.status === "sent").length;
    failed = memoryOutbox.filter((e) => e.status === "failed" && e.lastError !== TEST_ADDRESS_NOTE).length;
    testAddresses = memoryOutbox.filter((e) => e.status === "failed" && e.lastError === TEST_ADDRESS_NOTE).length;
    lastSentAt = memoryOutbox.reduce<string | null>((latest, e) => (e.sentAt && (!latest || e.sentAt > latest) ? e.sentAt : latest), null);
    lastError = [...memoryOutbox].reverse().find((e) => (e.status === "queued" || e.status === "failed") && e.lastError && e.lastError !== TEST_ADDRESS_NOTE && e.lastError !== EXPIRED_NOTE)?.lastError ?? null;
  }
  return {
    configured: smtpConfigured(),
    queued, sent, failed, testAddresses,
    host: process.env["SMTP_HOST"]?.trim() || null,
    port: smtpPort(),
    from: process.env["EMAIL_FROM"]?.trim() || null,
    lastError: lastError ? cleanEmailError(lastError, 200) : null,
    lastSentAt,
  };
}

// ------------------------------------------------------------------ test email

export const EMAIL_HINTS = {
  notConfigured: "Add SMTP_HOST and EMAIL_FROM first.",
  blockedPort: "Render's free plan blocks ports 465 and 587. Use your provider's port 2525, or a paid Render plan.",
  unreachable: "The mail server could not be reached. Check SMTP_HOST and SMTP_PORT with your provider.",
  auth: "The mail provider refused the user name or password. Check SMTP_USER and SMTP_PASS.",
  sender: "The provider doesn't accept this sender. Verify the EMAIL_FROM address or domain with your provider.",
  other: "The mail provider did not take the email. Check the settings with your provider and try again.",
} as const;

type MailError = { code?: unknown; responseCode?: unknown; response?: unknown; command?: unknown; message?: unknown };
const NETWORK_CODES = new Set(["ETIMEDOUT", "ECONNREFUSED", "ESOCKET", "ECONNECTION", "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH", "EDNS", "ENOTFOUND", "EAI_AGAIN"]);

/** A plain-words next step for an error from the mail server. */
export function emailErrorHint(error: unknown, port = smtpPort()): string {
  const e = (error && typeof error === "object" ? error : { message: String(error) }) as MailError;
  const code = typeof e.code === "string" ? e.code.toUpperCase() : "";
  const status = Number(e.responseCode);
  const words = [e.message, e.response, e.command].filter((part) => typeof part === "string").join(" ");
  if (code === "EAUTH" || status === 535 || /\b535\b/.test(words)) return EMAIL_HINTS.auth;
  const senderWords = /\b(from|sender|domain)\b|mail from/i.test(words);
  if ((status === 550 || status === 553 || /\b55[03]\b/.test(words) || code === "EENVELOPE") && senderWords) return EMAIL_HINTS.sender;
  const network = NETWORK_CODES.has(code) || /time(d)?\s?out|ETIMEDOUT|ECONNREFUSED|ESOCKET|ECONNRESET/i.test(words);
  if (network) return port === 465 || port === 587 ? EMAIL_HINTS.blockedPort : EMAIL_HINTS.unreachable;
  return EMAIL_HINTS.other;
}

export type TestEmailResult = { ok: true } | { ok: false; error: string; hint: string };

/**
 * Sends one email straight away, not through the outbox, so the person on the admin page
 * sees at once whether the mail server takes it. The answer never holds the password.
 */
export async function sendTestEmail(email: OutgoingEmail): Promise<TestEmailResult> {
  if (!overrideTransport && !smtpConfigured()) return { ok: false, error: "Email is not set up.", hint: EMAIL_HINTS.notConfigured };
  if (isReservedTestAddress(email.to)) return { ok: false, error: "This is a test address, so the email can't be delivered.", hint: "Sign in with a real address to test." };
  try {
    if (overrideTransport) await overrideTransport(email);
    else {
      const transport = smtpTransport();
      if (!transport) return { ok: false, error: "Email is not set up.", hint: EMAIL_HINTS.notConfigured };
      await transport.sendMail({
        from: process.env["EMAIL_FROM"]!.trim(),
        replyTo: process.env["EMAIL_REPLY_TO"]?.trim() || undefined,
        to: email.to, subject: email.subject, text: email.text, html: email.html,
      });
    }
    logger.info({ event: "email.test_sent" }, "Test email sent");
    return { ok: true };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const response = error && typeof error === "object" && typeof (error as MailError).response === "string" ? ` ${(error as MailError).response as string}` : "";
    const message = cleanEmailError(`${raw}${response && !raw.includes(response.trim()) ? response : ""}`, 200) || "Unknown error";
    const hint = emailErrorHint(error);
    logger.warn({ event: "email.test_failed", error: message }, "Test email could not be sent");
    return { ok: false, error: message, hint };
  }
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

/** Puts an email in the memory outbox as it was before test addresses were held back, or as it was queued some time ago. */
export function pushQueuedForTests(email: OutgoingEmail, createdAt = new Date().toISOString()): void {
  memoryOutbox.push({ ...email, id: randomUUID(), status: "queued", attempts: 0, nextAttemptAt: Date.now(), createdAt });
}

/** Forget the cached mail transport, so a test can change the SMTP settings. */
export function resetTransportForTests(): void {
  transporter = undefined;
}
