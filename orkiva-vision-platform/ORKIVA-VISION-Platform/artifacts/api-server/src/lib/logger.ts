import pino from "pino";
import { isRecordedEvent, recordSecurityEvent } from "../security/events";

const isProduction = process.env.NODE_ENV === "production";

/** Fields whose values never reach the log (each is written as "[Redacted]"). */
export const LOG_REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  // The website's edge secret (src/security/edge-guard.ts), should request headers ever be logged.
  'req.headers["x-orkiva-edge"]',
  'headers["x-orkiva-edge"]',
  "ORKIVA_EDGE_SECRET",
  "ORKIVA_EDGE_SECRET_PREVIOUS",
  "res.headers['set-cookie']",
  "password",
  "*.password",
  "currentPassword",
  "newPassword",
  "token",
  "*.token",
  // The SMTP password, should a mail settings object ever be logged.
  "pass",
  "*.pass",
  "*.auth.pass",
  "SMTP_PASS",
  "*.SMTP_PASS",
];

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  redact: LOG_REDACT_PATHS,
  hooks: {
    // Sign-in, access and personal-data events also go to the durable security record
    // (src/security/events.ts), so they can be reviewed after the log stream has rotated.
    logMethod(args, method) {
      const first = args[0] as unknown;
      if (first && typeof first === "object" && isRecordedEvent((first as { event?: unknown }).event)) {
        recordSecurityEvent(first as Record<string, unknown>);
      }
      return method.apply(this, args as Parameters<typeof method>);
    },
  },
  ...(isProduction
    ? {}
    : {
        transport: {
          target: "pino-pretty",
          options: { colorize: true },
        },
      }),
});
