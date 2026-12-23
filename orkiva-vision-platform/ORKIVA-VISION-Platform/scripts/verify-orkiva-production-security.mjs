import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const apiRoot = resolve(root, "artifacts", "api-server");
const entry = resolve(apiRoot, "dist", "index.mjs");
if (!existsSync(entry))
  throw new Error(
    "Build @workspace/api-server before running the production security verifier",
  );

const results = [];
const check = (name, condition, detail) => {
  results.push({ name, passed: Boolean(condition), detail });
  if (!condition) throw new Error(`${name}: ${detail}`);
};

function launch(overrides) {
  const child = spawn(process.execPath, ["--enable-source-maps", entry], {
    cwd: apiRoot,
    env: { ...process.env, NODE_ENV: "production", ...overrides },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output = `${output}${chunk}`.slice(-12_000);
  });
  child.stderr.on("data", (chunk) => {
    output = `${output}${chunk}`.slice(-12_000);
  });
  return { child, output: () => output };
}

function waitForExit(processHandle, timeoutMs = 5_000) {
  return new Promise((resolveExit, reject) => {
    const timeout = setTimeout(() => {
      processHandle.kill();
      reject(new Error("Process did not fail closed before timeout"));
    }, timeoutMs);
    processHandle.once("exit", (code) => {
      clearTimeout(timeout);
      resolveExit(code);
    });
  });
}

async function freePort() {
  return await new Promise((resolvePort, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string")
        return reject(new Error("Could not allocate a local port"));
      const port = address.port;
      server.close((error) => (error ? reject(error) : resolvePort(port)));
    });
  });
}

async function waitForReady(url, processHandle, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (processHandle.exitCode !== null)
      throw new Error(
        `Production API exited before readiness with code ${processHandle.exitCode}`,
      );
    try {
      const response = await fetch(url);
      if (response.ok) return response;
    } catch {}
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
  }
  throw new Error("Production API did not become ready");
}

let running;
try {
  const weak = launch({
    ORKIVA_SESSION_SECRET: "super-secret",
    ORKIVA_ALLOWED_ORIGINS: "https://grid.example.com",
    PORT: "5096",
  });
  const weakExit = await waitForExit(weak.child);
  check(
    "Weak production secret is rejected at startup",
    weakExit !== 0 && /32 bytes|weak|placeholder/i.test(weak.output()),
    `exit=${weakExit}`,
  );

  const missingOrigins = launch({
    ORKIVA_SESSION_SECRET: randomBytes(48).toString("base64url"),
    ORKIVA_ALLOWED_ORIGINS: "",
    PORT: "5096",
  });
  const originExit = await waitForExit(missingOrigins.child);
  check(
    "Missing production origin allowlist is rejected at startup",
    originExit !== 0 &&
      /at least one trusted HTTPS origin/i.test(missingOrigins.output()),
    `exit=${originExit}`,
  );

  const port = await freePort();
  const missingSigningKey = launch({
    ORKIVA_SESSION_SECRET: randomBytes(48).toString("base64url"),
    ORKIVA_ALLOWED_ORIGINS: "https://grid.example.com",
    ORKIVA_APPROVAL_SIGNING_KEY: "",
    ORKIVA_ENVIRONMENT: "production",
    DATABASE_URL: "",
    PORT: String(port),
  });
  const keyExit = await waitForExit(missingSigningKey.child);
  check(
    "Missing production approval signing key is rejected before listening",
    keyExit !== 0 && /ORKIVA_APPROVAL_SIGNING_KEY is required/i.test(missingSigningKey.output()) && !/Server listening/i.test(missingSigningKey.output()),
    `exit=${keyExit}`,
  );
  running = launch({
    ORKIVA_SESSION_SECRET: randomBytes(48).toString("base64url"),
    ORKIVA_ALLOWED_ORIGINS: "https://grid.example.com",
    PORT: String(port),
    ORKIVA_ENVIRONMENT: "production",
    DATABASE_URL: "",
  });
  const databaseExit = await waitForExit(running.child);
  check(
    "Missing production database is rejected at startup",
    databaseExit !== 0 && /DATABASE_URL is required/i.test(running.output()) && !/Server listening/i.test(running.output()),
    `exit=${databaseExit}`,
  );

  const testDatabaseUrl = process.env.ORKIVA_TEST_DATABASE_URL;
  if (!testDatabaseUrl) {
    console.log("SKIP  HTTP production probes: set ORKIVA_TEST_DATABASE_URL to an isolated migrated test database");
    running = undefined;
    throw new Error("EXPECTED_DATABASE_PROBE_ONLY");
  }
  const forbiddenSeed = launch({
    ORKIVA_SESSION_SECRET: randomBytes(48).toString("base64url"),
    ORKIVA_ALLOWED_ORIGINS: "https://grid.example.com",
    ORKIVA_ENVIRONMENT: "production",
    DATABASE_URL: testDatabaseUrl,
    ORKIVA_SEED_DEMO: "true",
    PORT: String(port),
  });
  const forbiddenSeedExit = await waitForExit(forbiddenSeed.child);
  check(
    "Production demo seeding is rejected at startup",
    forbiddenSeedExit !== 0 && /ORKIVA_SEED_DEMO is forbidden/i.test(forbiddenSeed.output()),
    `exit=${forbiddenSeedExit}`,
  );

  const forbiddenPassword = launch({
    ORKIVA_SESSION_SECRET: randomBytes(48).toString("base64url"),
    ORKIVA_ALLOWED_ORIGINS: "https://grid.example.com",
    ORKIVA_ENVIRONMENT: "production",
    DATABASE_URL: testDatabaseUrl,
    ORKIVA_DEMO_PASSWORD: "must-never-be-used-in-production",
    PORT: String(port),
  });
  const forbiddenPasswordExit = await waitForExit(forbiddenPassword.child);
  check(
    "Production demo password is rejected at startup",
    forbiddenPasswordExit !== 0 && /ORKIVA_DEMO_PASSWORD is forbidden/i.test(forbiddenPassword.output()),
    `exit=${forbiddenPasswordExit}`,
  );

  running = launch({
    ORKIVA_SESSION_SECRET: randomBytes(48).toString("base64url"),
    ORKIVA_ALLOWED_ORIGINS: "https://grid.example.com",
    ORKIVA_ENVIRONMENT: "production",
    DATABASE_URL: testDatabaseUrl,
    PORT: String(port),
  });
  const base = `http://127.0.0.1:${port}/api`;
  const health = await waitForReady(`${base}/healthz`, running.child);
  check(
    "Production API emits HSTS",
    health.headers
      .get("strict-transport-security")
      ?.includes("includeSubDomains"),
    health.headers.get("strict-transport-security"),
  );

  const trustedOrigin = await fetch(`${base}/healthz`, {
    headers: { origin: "https://grid.example.com" },
  });
  check(
    "Production CORS reflects only the trusted origin",
    trustedOrigin.status === 200 &&
      trustedOrigin.headers.get("access-control-allow-origin") ===
        "https://grid.example.com",
    `HTTP ${trustedOrigin.status}`,
  );

  const untrustedOrigin = await fetch(`${base}/healthz`, {
    headers: { origin: "https://evil.example" },
  });
  const untrustedBody = await untrustedOrigin.json();
  check(
    "Production CORS rejects an untrusted origin",
    untrustedOrigin.status === 403 &&
      untrustedBody.code === "ORIGIN_FORBIDDEN" &&
      !untrustedOrigin.headers.get("access-control-allow-origin"),
    `HTTP ${untrustedOrigin.status}`,
  );

  const catalogue = await fetch(`${base}/auth/demo-accounts`);
  const catalogueBody = await catalogue.json();
  check(
    "Production demo catalogue is unavailable",
    catalogue.status === 404 &&
      catalogueBody.code === "REFERENCE_AUTH_DISABLED" &&
      !("password" in catalogueBody),
    `HTTP ${catalogue.status}`,
  );

  const login = await fetch(`${base}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "admin@orkiva.demo", password: "Demo@123" }),
  });
  const loginBody = await login.json();
  check(
    "Production reference login fails closed",
    login.status === 401 &&
      loginBody.code === "INVALID_CREDENTIALS" &&
      !loginBody.token,
    `HTTP ${login.status}`,
  );

  const register = await fetch(`${base}/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Reference User",
      email: "user@example.com",
      company: "Example",
      accountType: "advertiser",
    }),
  });
  const registerBody = await register.json();
  check(
    "Production self-registration fails closed",
    register.status === 503 &&
      registerBody.code === "IDENTITY_PROVIDER_REQUIRED" &&
      !registerBody.token,
    `HTTP ${register.status}`,
  );
} catch (error) {
  if (error instanceof Error && error.message === "EXPECTED_DATABASE_PROBE_ONLY") {
    // Fail-closed checks are complete; live HTTP checks require an isolated PostgreSQL test target.
  } else
  if (!results.some((item) => !item.passed))
    results.push({
      name: "Unexpected production security error",
      passed: false,
      detail: error instanceof Error ? error.message : String(error),
    });
} finally {
  if (running?.child.exitCode === null) running.child.kill();
}

const failed = results.filter((item) => !item.passed);
for (const result of results)
  console.log(
    `${result.passed ? "PASS" : "FAIL"}  ${result.name}: ${result.detail}`,
  );
console.log(
  `\n${results.length - failed.length}/${results.length} production fail-closed probes passed.`,
);
if (failed.length) process.exitCode = 1;
