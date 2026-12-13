import { createPrivateKey } from "node:crypto";
type SecurityEnvironment = NodeJS.ProcessEnv;

export type SecurityConfiguration = {
  production: boolean;
  allowedOrigins: string[];
};

const LOOPBACK_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;
const WEAK_SECRET =
  /(change[-_ ]?me|demo|example|password|placeholder|secret|test|development|super[-_ ]?secret)/i;

function parseOrigins(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function validateProductionOrigin(candidate: string): void {
  if (candidate.includes("*"))
    throw new Error(
      "ORKIVA_ALLOWED_ORIGINS cannot contain wildcards in production",
    );
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error(
      `ORKIVA_ALLOWED_ORIGINS contains an invalid URL: ${candidate}`,
    );
  }
  if (url.protocol !== "https:")
    throw new Error("ORKIVA_ALLOWED_ORIGINS must use HTTPS in production");
  if (url.username || url.password)
    throw new Error("ORKIVA_ALLOWED_ORIGINS cannot include credentials");
  if (LOOPBACK_HOST.test(url.hostname))
    throw new Error(
      "ORKIVA_ALLOWED_ORIGINS cannot use a loopback host in production",
    );
  if (candidate.replace(/\/$/, "") !== url.origin)
    throw new Error(
      "ORKIVA_ALLOWED_ORIGINS entries must be origins without paths, queries, or fragments",
    );
}

/** Every ad approval is signed with this key, so the live API must not start without a valid one. */
function validateApprovalSigningKey(value: string | undefined) {
  const configured = value?.trim();
  if (!configured)
    throw new Error("ORKIVA_APPROVAL_SIGNING_KEY is required in production. Create one with: openssl genpkey -algorithm ed25519 | base64 -w0");
  let key;
  try {
    key = createPrivateKey(configured.includes("BEGIN") ? configured : Buffer.from(configured, "base64").toString("utf8"));
  } catch {
    throw new Error("ORKIVA_APPROVAL_SIGNING_KEY could not be read. Create one with: openssl genpkey -algorithm ed25519 | base64 -w0");
  }
  if (key.asymmetricKeyType !== "ed25519") throw new Error("ORKIVA_APPROVAL_SIGNING_KEY must be an Ed25519 private key");
}

export function validateSecurityConfiguration(
  environment: SecurityEnvironment = process.env,
): SecurityConfiguration {
  const production = environment["NODE_ENV"] === "production";
  const allowedOrigins = parseOrigins(environment["ORKIVA_ALLOWED_ORIGINS"]);
  if (!production) return { production, allowedOrigins };

  const sessionSecret = environment["ORKIVA_SESSION_SECRET"] ?? "";
  if (Buffer.byteLength(sessionSecret, "utf8") < 32)
    throw new Error(
      "ORKIVA_SESSION_SECRET must contain at least 32 bytes in production",
    );
  if (WEAK_SECRET.test(sessionSecret) || new Set(sessionSecret).size < 12)
    throw new Error("ORKIVA_SESSION_SECRET appears weak or placeholder-like");
  if (!allowedOrigins.length)
    throw new Error(
      "ORKIVA_ALLOWED_ORIGINS must contain at least one trusted HTTPS origin in production",
    );
  allowedOrigins.forEach(validateProductionOrigin);
  if (environment["ORKIVA_REFERENCE_BUILD"] !== "true") validateApprovalSigningKey(environment["ORKIVA_APPROVAL_SIGNING_KEY"]);
  const paymentConfiguration = [
    environment["PAYMENT_PROVIDER_URL"],
    environment["PAYMENT_PROVIDER_API_KEY"],
    environment["PAYMENT_PROVIDER_WEBHOOK_SECRET"],
  ];
  if (paymentConfiguration.some(Boolean) && !paymentConfiguration.every(Boolean))
    throw new Error("Payment provider URL, API key, and webhook secret must be configured together");
  if (paymentConfiguration.every(Boolean)) {
    const paymentUrl = new URL(environment["PAYMENT_PROVIDER_URL"]!);
    if (paymentUrl.protocol !== "https:") throw new Error("PAYMENT_PROVIDER_URL must use HTTPS in production");
    for (const value of paymentConfiguration.slice(1)) {
      if (Buffer.byteLength(value!, "utf8") < 24 || WEAK_SECRET.test(value!))
        throw new Error("Payment provider secrets must be strong and non-placeholder values");
    }
  }
  return { production, allowedOrigins };
}

export function referenceAuthenticationEnabled(): boolean {
  return process.env["ORKIVA_REFERENCE_BUILD"] === "true";
}
