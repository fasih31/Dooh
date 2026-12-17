const baseUrl = (
  process.env.ORKIVA_DEMO_API_URL ?? "http://127.0.0.1:5001"
).replace(/\/$/, "");
const password = process.env.ORKIVA_DEMO_PASSWORD;

if (!password) {
  console.error(
    "Set ORKIVA_DEMO_PASSWORD before running the functional journey verifier.",
  );
  process.exit(1);
}

const checks = [];
const check = (name, condition, evidence) =>
  checks.push({ name, passed: Boolean(condition), evidence });

async function request(path, token, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.method && options.method !== "GET"
        ? { "idempotency-key": `acceptance-${crypto.randomUUID()}` }
        : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

async function login(email) {
  const result = await request("/api/auth/login", undefined, {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  check(
    `${email} signs in`,
    result.response.status === 200 && Boolean(result.body.token),
    `HTTP ${result.response.status}`,
  );
  return result.body.token;
}

const advertiser = await login("advertiser@northstar.demo");
const agencyUser = await login("agency-user@atlas.demo");
const agencyAdmin = await login("agency-admin@atlas.demo");
const venueOwner = await login("venue@assemblyhouse.demo");
const approver = await login("approver@northstar.demo");
const finance = await login("finance@marinamedia.demo");
const compliance = await login("compliance@orkiva.demo");
const operations = await login("noc@orkiva.demo");
const support = await login("support@orkiva.demo");
const aiAdmin = await login("ai-admin@orkiva.demo");
const superAdmin = await login("super-admin@orkiva.demo");

const aiPlan = await request("/api/screenos/ai/plan", advertiser, {
  method: "POST",
  body: JSON.stringify({
    objective: "Increase verified store visits",
    market: "Dubai Marina",
    budget: 18000,
    audience: "Nearby professionals",
    flight: "14 days",
  }),
});
check(
  "Advertiser can generate a bounded campaign plan",
  aiPlan.response.status === 200 && aiPlan.body.strategy?.inventory?.length > 0,
  `HTTP ${aiPlan.response.status}`,
);

const campaign = await request("/api/grid/campaigns", advertiser, {
  method: "POST",
    body: JSON.stringify({
      name: `Acceptance campaign ${Date.now()}`,
      objective: "Store visits",
    market: "Dubai Marina",
    budget: 18000,
  }),
});
check(
  "Advertiser can create a campaign",
  campaign.response.status === 201 && Boolean(campaign.body.id),
  `HTTP ${campaign.response.status}`,
);

const advertiserPolicy = await request(
  "/api/screenos/policies/policy-budget/toggle",
  advertiser,
  { method: "POST", body: "{}" },
);
check(
  "Advertiser cannot change platform AI policy",
  advertiserPolicy.response.status === 403,
  `HTTP ${advertiserPolicy.response.status}`,
);

const agencyOverview = await request("/api/grid/overview", agencyUser);
check(
  "Agency user sees assigned client work",
  agencyOverview.response.status === 200 &&
    agencyOverview.body.campaigns?.length > 0,
  `${agencyOverview.body.campaigns?.length ?? 0} campaigns`,
);
const agencyUserInvite = await request(
  "/api/screenos/workspace/invites",
  agencyUser,
  { method: "POST", body: "{}" },
);
check(
  "Agency user cannot administer membership",
  agencyUserInvite.response.status === 403,
  `HTTP ${agencyUserInvite.response.status}`,
);
const agencyAdminInvite = await request(
  "/api/screenos/workspace/invites",
  agencyAdmin,
  { method: "POST", body: "{}" },
);
check(
  "Agency administrator reaches membership validation",
  agencyAdminInvite.response.status === 400,
  `HTTP ${agencyAdminInvite.response.status}`,
);

const venueState = await request("/api/screenos", venueOwner);
const venue = venueState.body;
check(
  "Building owner has an actionable direct-advertising workspace",
  venueState.response.status === 200 &&
    venue.publisher?.assets?.length >= 4 &&
    venue.deals?.length >= 1 &&
    venue.transactions?.approvals?.length >= 1 &&
    venue.transactions?.bookings?.length >= 1 &&
    venue.transactions?.settlements?.length >= 1 &&
    venue.edge?.nodes?.length >= 1 &&
    venue.measure?.ladder?.length >= 1,
  `${venue.publisher?.assets?.length ?? 0} screens; ${venue.transactions?.bookings?.length ?? 0} bookings; ${venue.transactions?.settlements?.length ?? 0} payouts`,
);
check(
  "Building owner cannot see another publisher's screens",
  venue.publisher?.assets?.every((asset) => asset.network === "Assembly House"),
  (venue.publisher?.assets ?? []).map((asset) => asset.network).join(", "),
);

const venueDecision = await request(
  "/api/screenos/approvals/approval-venue-1201/decide",
  venueOwner,
  {
    method: "POST",
    body: JSON.stringify({ decision: "Approved" }),
  },
);
check(
  "Building owner can approve suitable venue content",
  venueDecision.response.status === 200 &&
    venueDecision.body.status === "Approved",
  `HTTP ${venueDecision.response.status}`,
);

const assetName = `Acceptance screen ${Date.now()}`;
const assetDraft = await request("/api/screenos/publisher/assets", venueOwner, {
  method: "POST",
  body: JSON.stringify({
    name: assetName,
    network: "Assembly House",
    location: "Dubai Design District",
    venue: "Assembly House",
    category: "Office / Indoor",
    orientation: "Landscape",
    resolution: "1920 × 1080",
    operatingHours: "08:00–22:00",
    restrictions: "No tobacco, gambling, or adult content",
    floor: 22,
  }),
});
check(
  "Building owner can submit a new screen for verification",
  assetDraft.response.status === 201 &&
    assetDraft.body.status === "Verification pending",
  `HTTP ${assetDraft.response.status}`,
);

const venuePublish = await request(
  `/api/screenos/publisher/assets/${assetDraft.body.id}/publish`,
  venueOwner,
  { method: "POST", body: "{}" },
);
check(
  "Building owner cannot self-verify a screen",
  venuePublish.response.status === 403,
  `HTTP ${venuePublish.response.status}`,
);
const compliancePublish = await request(
  `/api/screenos/publisher/assets/${assetDraft.body.id}/publish`,
  compliance,
  { method: "POST", body: "{}" },
);
check(
  "Compliance can verify and publish a submitted screen",
  compliancePublish.response.status === 200 &&
    compliancePublish.body.status === "Verified",
  `HTTP ${compliancePublish.response.status}`,
);

const approvalDecision = await request(
  "/api/screenos/approvals/approval-campaign-1042/decide",
  approver,
  {
    method: "POST",
    body: JSON.stringify({ decision: "Approved" }),
  },
);
check(
  "Client approver can record a campaign decision",
  approvalDecision.response.status === 200 &&
    approvalDecision.body.status === "Approved",
  `HTTP ${approvalDecision.response.status}`,
);

const financeState = await request("/api/screenos", finance);
check(
  "Publisher finance sees scoped settlement records",
  financeState.response.status === 200 &&
    financeState.body.transactions?.settlements?.length > 0,
  `${financeState.body.transactions?.settlements?.length ?? 0} settlements`,
);

const diagnose = await request(
  "/api/screenos/edge/edge-assembly-002/diagnose",
  operations,
  { method: "POST", body: "{}" },
);
check(
  "Network operations can request screen diagnostics",
  diagnose.response.status === 202 && diagnose.body.state === "Queued",
  `HTTP ${diagnose.response.status}`,
);

const supportTicket = await request(
  "/api/screenos/support/tickets",
  advertiser,
  {
    method: "POST",
    body: JSON.stringify({
      category: "Campaign delivery",
      subject: `Acceptance support ${Date.now()}`,
      detail: "Campaign evidence needs review.",
      priority: "Normal",
    }),
  },
);
const supportState = await request("/api/screenos", support);
check(
  "Support Agent sees customer support requests",
  supportState.response.status === 200 &&
    supportState.body.support?.tickets?.some(
      (item) => item.id === supportTicket.body.id,
    ),
  `${supportState.body.support?.tickets?.length ?? 0} visible tickets`,
);
const supportResolve = await request(
  `/api/screenos/support/tickets/${supportTicket.body.id}/resolve`,
  support,
  {
    method: "POST",
    body: JSON.stringify({
      resolution: "Evidence request assigned and customer notified.",
    }),
  },
);
check(
  "Support Agent can resolve an assigned customer request",
  supportResolve.response.status === 200 &&
    supportResolve.body.status === "Resolved",
  `HTTP ${supportResolve.response.status}`,
);

const policyOff = await request(
  "/api/screenos/policies/policy-budget/toggle",
  aiAdmin,
  { method: "POST", body: "{}" },
);
const policyRestore = await request(
  "/api/screenos/policies/policy-budget/toggle",
  aiAdmin,
  { method: "POST", body: "{}" },
);
check(
  "AI administrator can change and restore a non-critical policy",
  policyOff.response.status === 200 &&
    policyRestore.response.status === 200 &&
    policyOff.body.enabled !== policyRestore.body.enabled,
  `HTTP ${policyOff.response.status}/${policyRestore.response.status}`,
);

const ownerState = await request("/api/screenos", superAdmin);
check(
  "ORKIVA owner sees all operating domains",
  ownerState.response.status === 200 &&
    ownerState.body.publisher?.assets?.length > 0 &&
    ownerState.body.deals?.length > 0 &&
    ownerState.body.edge?.nodes?.length > 0 &&
    ownerState.body.control?.policies?.length > 0 &&
    ownerState.body.workspace?.members?.length > 0,
  "inventory, demand, operations, AI, and access returned",
);

const failed = checks.filter((item) => !item.passed);
for (const item of checks) {
  console.log(
    `${item.passed ? "PASS" : "FAIL"}  ${item.name}: ${item.evidence}`,
  );
}
console.log(
  `\n${checks.length - failed.length}/${checks.length} functional role journeys passed.`,
);
if (failed.length) process.exitCode = 1;
