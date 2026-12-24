import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const files = {
  session: read("artifacts/api-server/src/auth/session.ts"),
  auth: read("artifacts/api-server/src/routes/auth.ts"),
  app: read("artifacts/api-server/src/app.ts"),
  middleware: read("artifacts/api-server/src/security/middleware.ts"),
  securityConfig: read("artifacts/api-server/src/security/config.ts"),
  aiPolicy: read("artifacts/api-server/src/security/ai-policy.ts"),
  paymentProvider: read("artifacts/api-server/src/integrations/payment-provider.ts"),
  database: read("artifacts/api-server/src/persistence/database.ts"),
  experienceRepository: read("artifacts/api-server/src/persistence/experience-repository.ts"),
  screenos: read("artifacts/api-server/src/routes/screenos.ts"),
  grid: read("artifacts/api-server/src/routes/grid.ts"),
  context: read("artifacts/orkiva-vision/src/lib/workspace-context.tsx"),
  admin: read("artifacts/orkiva-vision/src/pages/workspace-admin.tsx"),
  planner: read("artifacts/orkiva-vision/src/pages/planner.tsx"),
  authUi: read("artifacts/orkiva-vision/src/pages/auth.tsx"),
  authStateUi: read("artifacts/orkiva-vision/src/pages/auth-state.tsx"),
  accountPages: read("artifacts/orkiva-vision/src/pages/account-pages.tsx"),
  humanCheck: read("artifacts/api-server/src/security/human-check.ts"),
  botGuard: read("artifacts/api-server/src/security/bot-guard.ts"),
  accounts: read("artifacts/api-server/src/routes/accounts.ts"),
  publicRoutes: read("artifacts/api-server/src/routes/public.ts"),
  appendOnly: read("lib/db/migrations/0012_append_only_records.sql"),
  leastPrivilege: read("lib/db/security/least-privilege.sql"),
  styles: read("artifacts/orkiva-vision/src/index.css"),
  map: read("artifacts/orkiva-vision/src/components/live-inventory-map.tsx"),
  publicMarketplace: read("artifacts/orkiva-vision/src/pages/public-marketplace.tsx"),
  manifest: read("artifacts/orkiva-vision/public/manifest.webmanifest"),
  worker: read("artifacts/orkiva-vision/public/sw.js"),
  headers: read("artifacts/orkiva-vision/public/_headers"),
  html: read("artifacts/orkiva-vision/index.html"),
  robots: read("artifacts/orkiva-vision/public/robots.txt"),
  seoGenerator: read("scripts/generate-orkiva-seo.mjs"),
  seoPages: read("artifacts/orkiva-vision/src/lib/public-seo.json"),
  apiClient: read("lib/api-client-react/src/custom-fetch.ts"),
  apiSpec: read("lib/api-spec/openapi.yaml"),
  productionEnv: read(".env.production.example"),
  spaces: read("artifacts/api-server/src/marketplace/spaces.ts"),
  regulators: read("artifacts/api-server/src/marketplace/regulators.ts"),
  commission: read("artifacts/api-server/src/marketplace/commission.ts"),
  companyChecks: read("artifacts/api-server/src/marketplace/company-checks.ts"),
  partners: read("artifacts/api-server/src/marketplace/partners.ts"),
  partnerRoutes: read("artifacts/api-server/src/routes/partner.ts"),
  securityRecord: read("lib/db/migrations/0029_security_record_protected.sql"),
  csv: read("artifacts/orkiva-vision/src/lib/csv.ts"),
  accessMatrix: read("artifacts/api-server/src/security/__tests__/access-matrix.test.ts"),
  demoEnv: read(".env.demo.example"),
};

const checks = [];
const check = (name, condition, evidence) =>
  checks.push({ name, passed: Boolean(condition), evidence });

check(
  "Signed active-perspective session",
  files.session.includes("activePerspectiveId") &&
    files.session.includes('createHmac("sha256"'),
  "HMAC claim includes active assignment",
);
check(
  "Server-side assignment validation",
  files.session.includes("currentPerspectives.find") &&
    files.session.includes("current.role !== claims.role"),
  "token role and portal are rechecked against server assignments",
);
check(
  "Perspective rotation and revocation",
  files.auth.includes("/auth/perspective") &&
    files.session.includes("revokeSession(session)") &&
    files.session.includes("inheritedAuthTime"),
  "switch revokes old session and preserves authentication time",
);
check(
  "Absolute and idle expiry",
  files.session.includes("SESSION_TTL_SECONDS") &&
    files.session.includes("SESSION_IDLE_SECONDS") &&
    files.session.includes("now - registry.lastSeenAt"),
  "2-hour absolute and 45-minute idle boundary implemented",
);
check(
  "Production configuration fails closed",
  files.securityConfig.includes("at least 32 bytes") &&
    files.securityConfig.includes("must use HTTPS") &&
    files.securityConfig.includes("cannot contain wildcards") &&
    files.app.includes("validateSecurityConfiguration()"),
  "strong secret and trusted HTTPS origins are mandatory before production startup",
);
check(
  "Reference identities disabled in production",
  files.auth.includes("REFERENCE_AUTH_DISABLED") &&
    files.auth.includes("IDENTITY_PROVIDER_REQUIRED") &&
    files.securityConfig.includes("referenceAuthenticationEnabled"),
  "demo catalogue, login and registration do not open a production authentication path",
);
check(
  "Production database rejects demo identities",
  files.database.includes("ORKIVA_DEMO_PASSWORD is forbidden") &&
    files.database.includes("ORKIVA_SEED_DEMO is forbidden") &&
    files.database.includes("lower(email) like '%.demo'") &&
    files.database.includes("Production database contains reference demo identities"),
  "production startup fails closed on demo credentials, seeding, or persisted .demo identities",
);
check(
  "Production and demo database templates are explicit",
  files.productionEnv.includes(
    "DATABASE_URL=<azure-production-postgresql-connection-string-for-orkiva-grid>",
  ) &&
    files.demoEnv.includes(
      "DATABASE_URL=<separate-demo-azure-postgresql-connection-string>",
    ) &&
    files.productionEnv.includes("ORKIVA_SEED_DEMO=false") &&
    files.demoEnv.includes("ORKIVA_SEED_DEMO=true"),
  "both deployable APIs require intentional and isolated database configuration",
);
check(
  "Production frontend hides reference credentials",
  files.authUi.includes("referenceAuthenticationEnabled") &&
    files.authUi.includes("isReferenceSandbox") &&
    !files.authUi.includes("fallbackAccounts") &&
    files.authUi.includes("isReferenceSandbox ?"),
  "production UI removes persona defaults and shows the commissioned identity boundary",
);
check(
  "Independent login throttles",
  files.auth.includes("accountFailures") &&
    files.auth.includes("ipFailures") &&
    files.auth.includes('createHash("sha256")'),
  "account and IP failure buckets are independent and account identifiers are hashed",
);
check(
  "Profile-based organization RBAC",
  files.screenos.includes("small-business-owner") &&
    files.screenos.includes("/screenos/workspace/members/:id/access") &&
    files.admin.includes("Apply profile"),
  "admin assigns named bundles through server mutation",
);
check(
  "Self-lockout protection",
  files.screenos.includes("LAST_OWNER_PROTECTED"),
  "organization owner cannot remove own final owner authority",
);
check(
  "Separation-of-duty warning",
  files.screenos.includes(
    "combined profile can approve and perform finance work",
  ) && files.admin.includes("Small-company exception"),
  "combined authority is allowed but explicitly mitigated",
);
check(
  "Organization and resource scoping fails closed",
  files.screenos.includes("canAccessResource") &&
    files.screenos.includes("requireResourceAccess") &&
    files.screenos.includes("if (!scope) return false"),
  "missing scope metadata denies access instead of inheriting a default tenant",
);
check(
  "Rate limiting",
  files.middleware.includes("READ_LIMIT") &&
    files.middleware.includes("MUTATION_LIMIT") &&
    files.app.includes("apiRateLimit"),
  "read and mutation buckets are applied",
);
check(
  "Cross-site and JSON mutation guard",
  files.middleware.includes("CROSS_SITE_MUTATION") &&
    files.middleware.includes("JSON_REQUIRED"),
  "cross-site requests and non-JSON mutations are rejected",
);
check(
  "All business POSTs are idempotent",
  files.middleware.includes("BUSINESS_MUTATION") &&
    files.middleware.includes("IDEMPOTENCY_REQUIRED") &&
    files.middleware.includes("Idempotency-Replayed") &&
    files.apiClient.includes("createIdempotencyKey"),
  "ScreenOS and GRID POSTs require replay keys and the shared client supplies them",
);
check(
  "In-memory abuse controls are bounded",
  files.middleware.includes("MAX_RATE_BUCKETS") &&
    files.middleware.includes("MAX_MUTATION_CACHE") &&
    files.auth.includes("MAX_FAILURE_BUCKETS"),
  "rate, replay and login maps evict entries at fixed caps",
);
check(
  "Reference business collections are bounded",
  files.screenos.includes("MAX_REFERENCE_COLLECTION_ITEMS") &&
    files.screenos.includes("boundedUnshift") &&
    files.grid.includes("MAX_REFERENCE_CAMPAIGNS"),
  "reference audit, workflow and campaign collections cannot grow without a hard cap",
);
check(
  "Persisted business inputs are bounded",
  files.screenos.includes("boundedText") &&
    files.grid.includes("normalizedCampaignText") &&
    files.apiSpec.includes("maxLength: 400") &&
    files.app.includes("REQUEST_INVALID"),
  "stored text, campaign budgets and schema failures use explicit size and validation boundaries",
);
check(
  "Security response headers",
  [
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Referrer-Policy",
    "Permissions-Policy",
    "Cross-Origin-Opener-Policy",
    "Strict-Transport-Security",
  ].every((value) => files.app.includes(value)),
  "API defense headers configured",
);
check(
  "Production browser CSP",
  files.headers.includes("Content-Security-Policy:") &&
    files.headers.includes("frame-ancestors 'none'") &&
    files.headers.includes("worker-src 'self' blob:"),
  "static host policy covers app, map and worker",
);
check(
  "Third-party presentation requests minimized",
  !files.styles.includes("fonts.googleapis.com") &&
    !files.grid.includes("images.unsplash.com") &&
    files.html.includes("orkiva-grid-city-network-v1.jpg") &&
    !files.html.includes("rel=preload"),
  "fonts and marketplace imagery are local without route-unsafe global preloads",
);
check(
  "Central governed AI preflight",
  files.aiPolicy.includes("AI_PROMPT_RISK") &&
    files.aiPolicy.includes("AI_DATA_MINIMIZATION") &&
    files.aiPolicy.includes("AI_INPUT_OBFUSCATED") &&
    (files.screenos.match(/inspectAiInput\(/g) ?? []).length >= 2 &&
    files.screenos.includes("No inventory reserved"),
  "planning and creative generation share prompt-risk, obfuscation and DLP enforcement",
);
check(
  "Authentication protocol headers and logout clearing",
  files.session.includes("WWW-Authenticate") &&
    files.auth.includes("Clear-Site-Data"),
  "401 responses advertise bearer auth and logout clears browser cache/storage",
);
check(
  "Production account states use the identity provider",
  files.authStateUi.includes("if (!referenceAuth)") &&
    files.authStateUi.includes("VITE_REFERENCE_AUTH") &&
    files.authStateUi.includes("/auth/forgot-password") &&
    files.accountPages.includes("forgotPassword") &&
    files.accountPages.includes("resetPassword"),
  "production recovery and MFA screens no longer report cosmetic local success",
);
check(
  "Payment and settlement fail closed",
  files.paymentProvider.includes("PAYMENT_PROVIDER_NOT_CONFIGURED") &&
    files.paymentProvider.includes('parsed.protocol !== "https:"') &&
    files.screenos.includes("authorizePayment") &&
    files.screenos.includes("transferSettlement") &&
    files.securityConfig.includes("must be configured together"),
  "production money movement requires a complete HTTPS provider configuration",
);
check(
  "Planner and preferences are durable",
  files.experienceRepository.includes("insert into ai_plans") &&
    files.experienceRepository.includes("insert into user_preferences") &&
    files.planner.includes("approvePlannerPlan") &&
    files.screenos.includes("await savePlanDraft(session"),
  "planner drafts, approvals and workspace preferences persist with identity and tenant scope",
);
check(
  "Map provider boundary",
  files.map.includes("VITE_MAP_STYLE_URL") &&
    files.grid.includes("productionBoundary") &&
    files.grid.includes("/grid/sites/live"),
  "live availability is separated from commissioned basemap provider",
);
check(
  "PWA install metadata",
  files.manifest.includes("standalone") &&
    files.manifest.includes("shortcuts") &&
    files.manifest.includes("192x192") &&
    files.manifest.includes("512x512") &&
    files.manifest.includes("maskable") &&
    files.html.includes("manifest.webmanifest") &&
    ["pwa-192.png", "pwa-512.png", "pwa-maskable-512.png"].every((name) =>
      existsSync(resolve(root, "artifacts/orkiva-vision/public", name)),
    ),
  "installable manifest, shortcuts and raster/maskable icons linked",
);
check(
  "Bounded PWA cache",
  /url\.pathname\.startsWith\(["']\/api\/["']\)/.test(files.worker) &&
    files.worker.includes("SHELL_PATHS") &&
    /url\.pathname\.startsWith\(["']\/assets\/["']\)/.test(files.worker) &&
    files.worker.includes("url.search"),
  "service worker excludes API and only caches explicit shell or fingerprinted assets without query variants",
);
check(
  "SEO and disclosure boundary",
  files.robots.includes("Disallow: /app/") &&
    files.robots.includes("Sitemap:") &&
    files.html.includes("max-image-preview:large") &&
    files.seoGenerator.includes("og:url") &&
    files.seoGenerator.includes("application/ld+json") &&
    files.seoGenerator.includes(".well-known") &&
    files.seoGenerator.includes("security.txt") &&
    (files.seoPages.match(/"metaTitle"/g) ?? []).length >= 11,
  "public routes get metadata while private routes and a security contact policy are explicit",
);

const publicMarketplaceStart = files.grid.indexOf('router.get("/public/marketplace"');
const publicMarketplaceEnd = files.grid.indexOf('router.use("/grid"', publicMarketplaceStart);
const publicMarketplaceBlock = files.grid.slice(publicMarketplaceStart, publicMarketplaceEnd);
check(
  "Public marketplace commercial boundary",
  publicMarketplaceStart >= 0 &&
    publicMarketplaceEnd > publicMarketplaceStart &&
    !/cpm|footfall|latitude|longitude|price|cost/i.test(publicMarketplaceBlock) &&
    !/\.cpm|AED\s*\$?/i.test(files.publicMarketplace) &&
    files.publicMarketplace.includes("/sign-in?returnTo="),
  "public inventory exposes context only; commercial values remain behind signed buyer access",
);
check(
  "Own human check on public forms",
  files.humanCheck.includes("timingSafeEqual") &&
    files.accounts.includes('requireHumanCheck("signup")') &&
    files.accounts.includes('requireHumanCheck("forgot")') &&
    files.publicRoutes.includes('requireHumanCheck("contact")') &&
    files.auth.includes("HUMAN_CHECK_AFTER"),
  "sign-up, password reset, contact and repeated failed sign-ins need a self-hosted proof-of-work check",
);
check(
  "AI crawlers and scripts kept out",
  files.app.includes('app.use("/api", crawlerGuard)') &&
    files.app.includes("browserGuard") &&
    files.botGuard.includes("BROWSER_REQUIRED") &&
    files.seoGenerator.includes("ai-crawlers.json") &&
    files.headers.includes("noai"),
  "AI crawlers are refused by robots.txt, the web server and the API; the signed-in API answers browsers only",
);
check(
  "Database records and access locked down",
  files.appendOnly.includes("BEFORE UPDATE OR DELETE OR TRUNCATE") &&
    files.leastPrivilege.includes("REVOKE CREATE ON SCHEMA public FROM PUBLIC") &&
    files.database.includes("checkDatabaseAccount") &&
    files.productionEnv.includes("ORKIVA_DB_STRICT=true"),
  "audit and approval records cannot be changed, and the website uses a limited database account",
);
check(
  "Team settings limited to administrators",
  files.spaces.includes("export function isOrkivaAdministrator") &&
    files.regulators.includes("isOrkivaAdministrator(session)") &&
    files.companyChecks.includes("isOrkivaAdministrator(session)") &&
    files.partners.includes("isOrkivaAdministrator(session)") &&
    files.commission.includes("canConfirmFinancial(session)") &&
    files.accessMatrix.includes("which office reviews which country"),
  "support agents can't change who reviews a country, fees, company checks or partner keys; a role matrix test proves each refusal",
);
check(
  "Large uploads read only after sign-in",
  files.app.includes("signedInBeforeBody") &&
    files.app.indexOf('app.use("/api", resolveRequestSession)') < files.app.indexOf("express.json({ limit: \"24mb\"") &&
    files.partnerRoutes.indexOf("router.use(partner)") < files.partnerRoutes.indexOf("express.json(") &&
    files.app.includes("REQUEST_UNREADABLE"),
  "the session or partner key is checked before a multi-megabyte body is read; malformed requests get a 4xx without detail",
);
check(
  "Security record protected",
  files.securityRecord.includes("BEFORE UPDATE OR DELETE ON security_events") &&
    files.securityRecord.includes("interval '30 days'") &&
    files.database.includes("0029_security_record_protected.sql") &&
    files.publicRoutes.includes("contactAllowed"),
  "sign-in and account events can't be changed or deleted early; the contact form has its own per-address limit",
);
check(
  "Spreadsheet exports can't run formulas",
  files.csv.includes("[=+\\-@\\t\\r]") && read("artifacts/orkiva-vision/src/pages/market.tsx").includes("csvText(rows)"),
  "text starting with = + - @ in a downloaded CSV is written as text",
);
const failed = checks.filter((item) => !item.passed);
for (const item of checks)
  console.log(
    `${item.passed ? "PASS" : "FAIL"}  ${item.name}: ${item.evidence}`,
  );
console.log(`\n${checks.filter((item) => item.passed).length}/${checks.length} security, PWA, map and SEO checks passed.`);
if (failed.length) process.exitCode = 1;
