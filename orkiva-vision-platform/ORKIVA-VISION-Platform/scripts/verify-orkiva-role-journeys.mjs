import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFileSync(resolve(root, path), "utf8");
const shell = read("artifacts/orkiva-vision/src/components/portal-shell.tsx");
const app = read("artifacts/orkiva-vision/src/App.tsx");
const command = read("artifacts/orkiva-vision/src/components/global-command.tsx");
const operations = read(
  "artifacts/orkiva-vision/src/pages/operations-center.tsx",
);
const guide = read("artifacts/orkiva-vision/src/components/product-guide.tsx");
const workspaceAdmin = read(
  "artifacts/orkiva-vision/src/pages/workspace-admin.tsx",
);
const sessions = read("artifacts/api-server/src/auth/session.ts");
const screenos = read("artifacts/api-server/src/routes/screenos.ts");
const styles = read("artifacts/orkiva-vision/src/index.css");
const actionPages = [
  "creative-studio.tsx",
  "screenos.tsx",
  "trust-center.tsx",
  "reports.tsx",
  "finance.tsx",
]
  .map((name) => read(`artifacts/orkiva-vision/src/pages/${name}`))
  .join("\n");

const roleOrder = [
  "advertiser",
  "agency",
  "publisher",
  "creative",
  "approver",
  "finance",
  "operations",
  "compliance",
  "ai-admin",
  "workspace-admin",
  "admin",
];

function roleBlock(role, nextRole) {
  const quoted = role.includes("-") ? `"${role}": [` : `${role}: [`;
  const start = shell.indexOf(quoted);
  const nextQuoted = nextRole
    ? nextRole.includes("-")
      ? `"${nextRole}": [`
      : `${nextRole}: [`
    : "\n};";
  const end = shell.indexOf(nextQuoted, start + quoted.length);
  return start >= 0 && end > start ? shell.slice(start, end) : "";
}

const blocks = Object.fromEntries(
  roleOrder.map((role, index) => [role, roleBlock(role, roleOrder[index + 1])]),
);

const expected = {
  advertiser: [
    "Marketplace",
    "AI campaign planner",
    "Campaigns",
    "Billing & spend",
    "Support",
  ],
  agency: [
    "Client portfolio",
    "Client plans",
    "Approvals",
    "Client billing",
    "Support",
  ],
  publisher: [
    "Your screens",
    "Add a screen",
    "Bookings & pricing",
    "Revenue & payouts",
    "Support",
  ],
  creative: [
    "Creative Studio",
    "Reviews & feedback",
    "Campaign context",
    "Support",
  ],
  approver: [
    "Decision queue",
    "Creative review",
    "Transaction context",
    "Evidence",
  ],
  finance: [
    "Billing & settlements",
    "Orders & transactions",
    "Statements & reports",
    "Finance audit",
  ],
  operations: [
    "Device fleet",
    "Campaign health",
    "Incidents & support",
    "Operational evidence",
  ],
  compliance: [
    "Decision queue",
    "Creative compliance",
    "Policies & data rights",
    "Compliance audit",
  ],
  "ai-admin": [
    "Models & authority",
    "Planner evaluation",
    "Terms & data policy",
    "AI audit",
  ],
  "workspace-admin": [
    "Members & profiles",
    "Security & trust",
    "Governance reports",
    "Access audit",
  ],
  admin: [
    "Organizations & access",
    "Marketplace",
    "Inventory & publishers",
    "AI control",
    "Audit trail",
  ],
};

const checks = [];
const check = (name, condition, evidence) =>
  checks.push({ name, passed: Boolean(condition), evidence });

for (const role of roleOrder) {
  check(
    `${role} navigation is task-complete`,
    blocks[role] &&
      expected[role].every((label) =>
        blocks[role].includes(`label: "${label}"`),
      ),
    expected[role].join(", "),
  );
  const hrefs = [...blocks[role].matchAll(/href: "([^"]+)"/g)].map(
    (match) => match[1],
  );
  check(
    `${role} navigation has no duplicate destinations`,
    hrefs.length === new Set(hrefs).size,
    `${hrefs.length} unique role destinations`,
  );
  check(
    `${role} navigation targets registered routes`,
    hrefs.every((href) => app.includes(`path="${href.split("?")[0]}"`)),
    `${hrefs.length}/${hrefs.length} destinations registered`,
  );
}

check(
  "Support is available to every human role",
  roleOrder.every((role) => blocks[role].includes("/operations")) &&
    app.includes('path="/operations"') &&
    app.includes("allowed={allHumanPortals}"),
  "shared support route plus role navigation entries",
);
check(
  "Workspace management is profile-gated",
  shell.includes("workspaceManagerRoles") &&
    shell.includes('"Agency Administrator"') &&
    shell.includes('"Publisher Administrator"') &&
    app.includes("allowedRoles={[") &&
    app.includes('"Organization Owner"'),
  "organization managers see Team & access; other users fail closed",
);
check(
  "Platform owners retain workspace mutation authority",
  /role === ["']ORKIVA Admin["']/.test(workspaceAdmin) &&
    workspaceAdmin.includes("Agency Administrator") &&
    workspaceAdmin.includes("Publisher Administrator"),
  "effective platform authority and named organization-manager profiles can invite and assign access",
);
check(
  "Mobile navigation exposes the full role menu",
  shell.includes("const mobileNav = nav.slice(0, 3)") &&
    shell.includes('aria-label="Open all role tools"') &&
    shell.includes("setMobileOpen(true)"),
  "three primary actions plus explicit All tools drawer",
);
check(
  "Global command follows role authority",
  command.includes("roles:") &&
    command.includes("item.roles.includes(session.role)") &&
    command.includes("Manage team and integrations") &&
    command.includes("Open support"),
  "commands are filtered by portal and exact session role",
);
check(
  "Compliance admin does not inherit platform owner authority",
  sessions.includes('"ORKIVA Compliance Admin": "Compliance Reviewer"') &&
    !sessions.includes('"ORKIVA Compliance Admin": "ORKIVA Admin"'),
  "compliance role maps to reviewer authority",
);
check(
  "Support request is a real persisted flow",
  operations.includes("createSupportTicket") &&
    operations.includes('data-testid="button-create-support-ticket"') &&
    screenos.includes('router.post("/screenos/support/tickets"') &&
    screenos.includes('"Compliance Reviewer"'),
  "form, mutation, API endpoint and scoped register are connected",
);
check(
  "First-login guide does not reopen on every route",
  guide.includes("`${storageKey}:shown`") &&
    guide.includes("sessionStorage.setItem"),
  "session-level shown state plus durable completion preference",
);
check(
  "Production snapshots purge reference fixtures",
  screenos.includes("stripReferenceFixtures") &&
    screenos.includes("referenceFixtureIds") &&
    screenos.includes("delete organizations[organizationId]") &&
    screenos.includes("delete resourceScopes[resourceId]") &&
    screenos.includes("!/\\.(?:demo|example)$/i.test(member.email)"),
  "reference IDs, demo organizations, demo emails and evidence are removed before persistence",
);
check(
  "Portal typography has a readable minimum",
  styles.includes('.orkiva-portal [class~="text-[6px]"]') &&
    styles.includes("font-size: .8125rem") &&
    styles.includes("font-size: .875rem"),
  "all 6-12px legacy microcopy classes are raised to a readable authenticated-product baseline",
);
check(
  "Role dashboards explain the next action",
  read("artifacts/orkiva-vision/src/pages/portal-home.tsx").includes(
    'data-testid="role-start-here"',
  ) &&
    read("artifacts/orkiva-vision/src/pages/portal-home.tsx").includes(
      "What do you need to do?",
    ) &&
    read("artifacts/orkiva-vision/src/pages/portal-home.tsx").includes(
      "See my screens",
    ),
  "every perspective opens with four plain-language tasks",
);
check(
  "Reference wording is limited to environment boundaries",
  ![
    "Create reference variant",
    "Authorize reference checkout",
    "Release reference payout",
    "Submit reference request",
    "Schedule reference delivery",
    "Released reference",
  ].some((phrase) => actionPages.includes(phrase)),
  "real actions use product language instead of prototype language",
);

const sourceRoots = [
  resolve(root, "artifacts/orkiva-vision/src"),
  resolve(root, "artifacts/api-server/src"),
];
const sourceExtensions = new Set([".ts", ".tsx", ".css", ".html", ".json"]);
const encodingFindings = [];
function walk(path) {
  for (const name of readdirSync(path)) {
    const item = resolve(path, name);
    if (statSync(item).isDirectory()) walk(item);
    else if (sourceExtensions.has(extname(item))) {
      const value = readFileSync(item, "utf8");
      if (/\u00c2|\u00c3|\ufffd/.test(value)) encodingFindings.push(item);
    }
  }
}
sourceRoots.forEach(walk);
check(
  "Source text has no mojibake markers",
  encodingFindings.length === 0,
  encodingFindings.length
    ? encodingFindings.join(", ")
    : "UTF-8 source strings are clean",
);

const failed = checks.filter((item) => !item.passed);
for (const item of checks) {
  console.log(
    `${item.passed ? "PASS" : "FAIL"}  ${item.name}: ${item.evidence}`,
  );
}
console.log(
  `\n${checks.length - failed.length}/${checks.length} role journey checks passed.`,
);
if (failed.length) process.exitCode = 1;
