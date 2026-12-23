import { runReadLoadSample } from "./verify-orkiva-read-load.mjs";
const baseUrl = (process.env.ORKIVA_DEMO_API_URL ?? "http://127.0.0.1:5001").replace(/\/$/, "");
const password = process.env.ORKIVA_DEMO_PASSWORD;
const requireDatabase = process.env.ORKIVA_REQUIRE_DATABASE !== "false";

if (!password) {
  console.error("Set ORKIVA_DEMO_PASSWORD before running the demo runtime verifier.");
  process.exit(1);
}

const checks = [];
const check = (name, condition, evidence) =>
  checks.push({ name, passed: Boolean(condition), evidence });

async function json(response) {
  return response.json().catch(() => ({}));
}

async function request(path, token, options = {}) {
  return fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.method && options.method !== "GET"
        ? { "idempotency-key": `runtime-${crypto.randomUUID()}` }
        : {}),
      ...options.headers,
    },
  });
}

const health = await request("/api/healthz");
check("Demo API health", health.status === 200, `HTTP ${health.status}`);

const readiness = await request("/api/readyz");
const readinessBody = await json(readiness);
check(
  requireDatabase ? "Demo database readiness" : "Local reference-store readiness",
  readiness.status === 200 &&
    (!requireDatabase || readinessBody.checks?.database === true),
  `HTTP ${readiness.status}; database required=${requireDatabase}; database ready=${readinessBody.checks?.database ?? false}`,
);

const catalogueResponse = await request("/api/auth/demo-accounts");
const catalogue = await json(catalogueResponse);
const accounts = Array.isArray(catalogue.accounts) ? catalogue.accounts : [];
const expectedEmails = [
  "advertiser@northstar.demo",
  "smb@harborcoffee.demo",
  "brand@northstar.demo",
  "enterprise@meridian.demo",
  "agency-user@atlas.demo",
  "agency@atlas.demo",
  "agency-admin@atlas.demo",
  "owner@marinamedia.demo",
  "publisher@marinamedia.demo",
  "publisher-admin@marinamedia.demo",
  "venue@assemblyhouse.demo",
  "creative@northstar.demo",
  "approver@northstar.demo",
  "billing@northstar.demo",
  "finance@marinamedia.demo",
  "reviewer@northstar.demo",
  "noc@orkiva.demo",
  "support@orkiva.demo",
  "internal-admin@orkiva.demo",
  "finance-admin@orkiva.demo",
  "compliance@orkiva.demo",
  "ai-admin@orkiva.demo",
  "admin@orkiva.demo",
  "regulator@authority.demo",
  "super-admin@orkiva.demo"
];
const actualEmails = accounts.map((account) => account.email);
check(
  "Reference persona catalogue",
  catalogueResponse.status === 200 && actualEmails.length === expectedEmails.length && new Set(actualEmails).size === expectedEmails.length && expectedEmails.every((email) => actualEmails.includes(email)),
  `${actualEmails.length}/${expectedEmails.length} distinct expected personas returned`,
);

const sessions = new Map();
for (const account of accounts) {
  const loginResponse = await request("/api/auth/login", undefined, {
    method: "POST",
    body: JSON.stringify({ email: account.email, password }),
  });
  const login = await json(loginResponse);
  const token = typeof login.token === "string" ? login.token : "";
  check(
    `${account.role} signs in`,
    loginResponse.status === 200 && Boolean(token),
    `HTTP ${loginResponse.status}`,
  );
  if (!token) continue;
  sessions.set(account.email, token);

  const sessionResponse = await request("/api/auth/session", token);
  const sessionResult = await json(sessionResponse);
  const session = sessionResult.session ?? sessionResult;
  check(
    `${account.role} session is role-scoped`,
    sessionResponse.status === 200 &&
      session.role === account.role &&
      session.portal === account.portal &&
      session.organizationId === account.organizationId,
    `HTTP ${sessionResponse.status}; portal=${session.portal ?? "missing"}`,
  );

  const screenosResponse = await request("/api/screenos", token);
  check(
    `${account.role} loads its workspace state`,
    screenosResponse.status === 200,
    `HTTP ${screenosResponse.status}`,
  );

  if (["advertiser", "agency", "admin"].includes(account.portal)) {
    const overviewResponse = await request("/api/grid/overview", token);
    const overview = await json(overviewResponse);
    check(
      `${account.role} loads its campaign overview`,
      overviewResponse.status === 200 && Array.isArray(overview.campaigns),
      `HTTP ${overviewResponse.status}; campaigns=${overview.campaigns?.length ?? 0}`,
    );
  }
}

const complianceToken = sessions.get("compliance@orkiva.demo");
if (complianceToken) {
  const supportResponse = await request("/api/screenos/support/tickets", complianceToken, {
    method: "POST",
    body: JSON.stringify({
      category: "Compliance",
      subject: "Role journey verification",
      detail: "Confirms that a compliance administrator can open a governed support request.",
      priority: "Normal",
    }),
  });
  check(
    "Compliance administrator can open support",
    supportResponse.status === 201,
    `HTTP ${supportResponse.status}`,
  );
  const forbiddenAdminResponse = await request(
    "/api/screenos/workspace/invites",
    complianceToken,
    { method: "POST", body: "{}" },
  );
  check(
    "Compliance administrator cannot mutate platform access",
    forbiddenAdminResponse.status === 403,
    `HTTP ${forbiddenAdminResponse.status}`,
  );
}

for (const email of ["agency-user@atlas.demo", "agency-admin@atlas.demo", "super-admin@orkiva.demo"]) {
  const token = sessions.get(email);
  if (!token) continue;
  const response = await request("/api/screenos/workspace/invites", token, {
    method: "POST",
    body: "{}",
  });
  const shouldManage = email !== "agency-user@atlas.demo";
  check(
    `${email} workspace authority`,
    shouldManage ? response.status === 400 : response.status === 403,
    `HTTP ${response.status}; expected ${shouldManage ? "input validation after authorization" : "role denial"}`,
  );
}

const publicMarketplaceResponse = await request("/api/public/marketplace");
const publicMarketplace = await json(publicMarketplaceResponse);
const serializedMarketplace = JSON.stringify(publicMarketplace).toLowerCase();
check(
  "Public marketplace hides commercial data",
  publicMarketplaceResponse.status === 200 &&
    Array.isArray(publicMarketplace.sites) &&
    publicMarketplace.sites.length === 30 &&
    !["cpm", "footfall", "latitude", "longitude", "price", "cost"].some((key) =>
      serializedMarketplace.includes(`\"${key}\"`),
    ),
  `HTTP ${publicMarketplaceResponse.status}; sites=${Array.isArray(publicMarketplace.sites) ? publicMarketplace.sites.length : 0}`,
);

// No real ledger write: a nonexistent synthetic invoice must be rejected before issuance.
for (const [email, expectedStatus, expectedCode] of [
  ["support@orkiva.demo", 403, "ROLE_FORBIDDEN"],
  ["finance-admin@orkiva.demo", 404, "INVOICE_NOT_FOUND"],
]) {
  const token = sessions.get(email);
  if (!token) {
    check(email + " credit note authorization", false, "No synthetic session");
    continue;
  }
  const response = await request("/api/market/invoices/synthetic-credit-note-probe/credit-notes", token, {
    method: "POST", body: JSON.stringify({ totalAed: 1, reason: "Synthetic absent invoice, no financial write" }),
  });
  const result = await json(response);
  check(email + " credit note authorization", response.status === expectedStatus && result.code === expectedCode, `HTTP ${response.status}; code=${result.code ?? "missing"}`);
}

// An explicitly opted-in CI-only read sample; no extra sessions, no writes or external target.
if (process.env.ORKIVA_CI_READ_LOAD === "true") {
  const result = await runReadLoadSample({ baseUrl, requireDatabase, sessions, accounts, request });
  check("Bounded localhost read-load and tenancy sample", result.passed, result.summary);
}

const failed = checks.filter((item) => !item.passed);
for (const item of checks) {
  console.log(`${item.passed ? "PASS" : "FAIL"}  ${item.name}: ${item.evidence}`);
}
console.log(`\n${checks.length - failed.length}/${checks.length} demo runtime journey checks passed.`);
if (failed.length) process.exitCode = 1;
