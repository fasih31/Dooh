import { Router, type IRouter, type Request, type Response } from "express";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import {
  getSessionClaims,
  requireRoles,
  requireSession,
  type SessionClaims,
} from "../auth/session";
import { logger } from "../lib/logger";
import { databaseConfigured, getPool } from "@workspace/db";
import { inspectAiInput } from "../security/ai-policy";
import {
  approvePlan,
  getPreferences,
  listPlans,
  saveGeneratedPlan,
  savePlanDraft,
  savePreferences,
  type PlannerBrief,
  type WorkspacePreferences,
} from "../persistence/experience-repository";
import {
  authorizePayment,
  transferSettlement,
} from "../integrations/payment-provider";

const router: IRouter = Router();

function requireId(value: unknown): string {
  if (typeof value !== "string" || value.trim() === "")
    throw new TypeError("A valid resource id is required");
  return value;
}

const UNSAFE_TEXT_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

function boundedText(
  value: unknown,
  minimum: number,
  maximum: number,
): string | null {
  if (typeof value !== "string" || UNSAFE_TEXT_CONTROL.test(value)) return null;
  const normalized = value.normalize("NFKC").trim();
  return normalized.length >= minimum && normalized.length <= maximum
    ? normalized
    : null;
}

const ORGANIZATION_ID = "org-northstar";

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Plain names for the onboarding fields, for messages people read. */
const ONBOARDING_FIELD_NAMES: Record<string, string> = {
  companyName: "Company name",
  accountType: "Account type",
  market: "Market",
  industry: "Industry",
  currency: "Currency",
  timezone: "Time zone",
  language: "Language",
  aiAutonomy: "AI autonomy",
  approvalPolicy: "Approval policy",
};

/** What an approval decision was about, for the activity record. */
const APPROVAL_SUBJECTS: Record<string, string> = {
  Creative: "the creative",
  Campaign: "the campaign",
  Compliance: "the compliance check",
};

function authorize(
  req: Request,
  res: Response,
  allowedRoles: readonly string[],
): string | null {
  return requireRoles(req, res, allowedRoles)?.role ?? null;
}

function isInternalSession(session: SessionClaims): boolean {
  return session.organizationId === "org-orkiva";
}

function isOperationsSession(session: SessionClaims): boolean {
  return session.organizationId === "org-orkiva-ops";
}

const deals = [
  {
    id: "deal-venue-1201",
    name: "Assembly House direct venue campaign",
    type: "Direct guaranteed",
    advertiser: "Harbor Coffee",
    publisher: "Assembly House",
    amount: 18400,
    mediaCost: 16000,
    platformFee: 1920,
    dataFees: 480,
    status: "Pending publisher approval",
    inventory: 4,
    approvalRequired: true,
    evidenceScope: "Playback + screen health + venue confirmation",
  },
  {
    id: "deal-pg-1042",
    name: "Marina launch portfolio",
    type: "Programmatic guaranteed",
    advertiser: "Northstar Retail",
    publisher: "Marina Media Network",
    amount: 22600,
    mediaCost: 20000,
    platformFee: 2400,
    dataFees: 200,
    status: "Pending approval",
    inventory: 18,
    approvalRequired: true,
    evidenceScope: "Playback + screen health + QR",
  },
  {
    id: "deal-direct-982",
    name: "Business Bay commuter layer",
    type: "Direct guaranteed",
    advertiser: "Pulse Fitness",
    publisher: "TowerGrid UAE",
    amount: 12840,
    mediaCost: 11500,
    platformFee: 1150,
    dataFees: 190,
    status: "Reserved",
    inventory: 12,
    approvalRequired: false,
    evidenceScope: "Playback + opportunity to see",
  },
  {
    id: "deal-pmp-771",
    name: "Downtown premium PMP",
    type: "Private marketplace",
    advertiser: "Maison Azure",
    publisher: "Downtown Digital",
    amount: 41000,
    mediaCost: 36000,
    platformFee: 4320,
    dataFees: 680,
    status: "Active",
    inventory: 9,
    approvalRequired: false,
    evidenceScope: "Playback + attention study",
  },
];

const publisherAssets = [
  {
    id: "asset-assembly-lobby",
    name: "Assembly House main lobby",
    network: "Assembly House",
    occupancy: 72,
    revenue: 28600,
    status: "Live",
    passport: 96,
    availability: "9 days open",
    floor: 24,
  },
  {
    id: "asset-assembly-lift",
    name: "Assembly House lift lobby",
    network: "Assembly House",
    occupancy: 64,
    revenue: 21400,
    status: "Live",
    passport: 93,
    availability: "13 days open",
    floor: 20,
  },
  {
    id: "asset-assembly-cafe",
    name: "Assembly House cafe entrance",
    network: "Assembly House",
    occupancy: 48,
    revenue: 13200,
    status: "Available",
    passport: 88,
    availability: "21 days open",
    floor: 18,
  },
  {
    id: "asset-assembly-terrace",
    name: "Assembly House terrace screen",
    network: "Assembly House",
    occupancy: 36,
    revenue: 9400,
    status: "Available",
    passport: 84,
    availability: "26 days open",
    floor: 16,
  },
  {
    id: "asset-001",
    name: "Marina Promenade — North",
    network: "Marina Media Network",
    occupancy: 81,
    revenue: 84200,
    status: "Live",
    passport: 94,
    availability: "12 days open",
    floor: 27,
  },
  {
    id: "asset-002",
    name: "Business Bay Tower 04",
    network: "TowerGrid UAE",
    occupancy: 73,
    revenue: 61400,
    status: "Live",
    passport: 89,
    availability: "18 days open",
    floor: 21,
  },
  {
    id: "asset-003",
    name: "Downtown Arrival Loop",
    network: "Downtown Digital",
    occupancy: 92,
    revenue: 126800,
    status: "Live",
    passport: 91,
    availability: "4 days open",
    floor: 34,
  },
  {
    id: "asset-004",
    name: "JLT Fitness Cluster",
    network: "VenueMesh",
    occupancy: 58,
    revenue: 37800,
    status: "Available",
    passport: 86,
    availability: "25 days open",
    floor: 17,
  },
];

const edgeNodes = [
  {
    id: "edge-assembly-001",
    asset: "Assembly House main lobby",
    cms: "ORKIVA Edge",
    status: "Healthy",
    heartbeat: "14 sec ago",
    uptime: 99.7,
    cache: 94,
    firmware: "ScreenOS Edge 1.8.2",
    nextAction: "None",
  },
  {
    id: "edge-assembly-002",
    asset: "Assembly House lift lobby",
    cms: "ORKIVA Edge",
    status: "Attention",
    heartbeat: "2 min ago",
    uptime: 98.8,
    cache: 82,
    firmware: "ScreenOS Edge 1.8.2",
    nextAction: "Check network signal",
  },
  {
    id: "edge-dxb-001",
    asset: "Marina Promenade — North",
    cms: "Broadsign connector",
    status: "Healthy",
    heartbeat: "18 sec ago",
    uptime: 99.8,
    cache: 92,
    firmware: "ScreenOS Edge 1.8.2",
    nextAction: "None",
  },
  {
    id: "edge-dxb-014",
    asset: "Business Bay Tower 04",
    cms: "ORKIVA Edge",
    status: "Healthy",
    heartbeat: "11 sec ago",
    uptime: 99.2,
    cache: 87,
    firmware: "ScreenOS Edge 1.8.2",
    nextAction: "Firmware review",
  },
  {
    id: "edge-dxb-022",
    asset: "Downtown Arrival Loop",
    cms: "Scala connector",
    status: "Attention",
    heartbeat: "3 min ago",
    uptime: 98.9,
    cache: 71,
    firmware: "Connector 4.7",
    nextAction: "Diagnostics queued",
  },
  {
    id: "edge-dxb-031",
    asset: "JLT Fitness Cluster",
    cms: "ORKIVA Edge",
    status: "Offline safe",
    heartbeat: "12 min ago",
    uptime: 99.6,
    cache: 100,
    firmware: "ScreenOS Edge 1.8.1",
    nextAction: "Operating from cache",
  },
];

const evidence = [
  {
    level: 1,
    name: "Playback",
    value: "1,284 verified plays",
    provider: "ORKIVA Edge + CMS",
    freshness: "8 min",
    confidence: 99,
    status: "Verified",
    methodology: "Signed proof-of-play events",
  },
  {
    level: 2,
    name: "Screen health",
    value: "98.9% available",
    provider: "Edge telemetry",
    freshness: "18 sec",
    confidence: 98,
    status: "Verified",
    methodology: "Heartbeat and device diagnostics",
  },
  {
    level: 3,
    name: "Opportunity to see",
    value: "544.6K opportunities",
    provider: "Venue footfall panel",
    freshness: "1 day",
    confidence: 84,
    status: "Modeled",
    methodology: "Calibrated venue traffic × viewable play windows",
  },
  {
    level: 4,
    name: "Reach / frequency",
    value: "312K / 2.6×",
    provider: "ORKIVA Measure",
    freshness: "1 day",
    confidence: 78,
    status: "Modeled",
    methodology: "De-duplicated statistical estimate",
  },
  {
    level: 5,
    name: "Interaction",
    value: "2,184 QR sessions",
    provider: "ORKIVA Commerce",
    freshness: "4 min",
    confidence: 96,
    status: "Observed",
    methodology: "Signed redirect and landing events",
  },
  {
    level: 6,
    name: "Outcome",
    value: "418 attributed visits",
    provider: "Advertiser POS match",
    freshness: "2 days",
    confidence: 71,
    status: "Directional",
    methodology: "Aggregated campaign cohort comparison",
  },
];

const commerce = [
  {
    id: "journey-01",
    name: "Marina launch offer",
    entry: "Dynamic QR",
    interactions: 2184,
    landing: 1749,
    conversions: 418,
    revenue: 52250,
    status: "Live",
    privacy: "Anonymous session",
  },
  {
    id: "journey-02",
    name: "Pulse 7-day pass",
    entry: "NFC + QR",
    interactions: 982,
    landing: 806,
    conversions: 173,
    revenue: 12110,
    status: "Live",
    privacy: "Consent before CRM handoff",
  },
  {
    id: "journey-03",
    name: "Downtown product reveal",
    entry: "WebAR",
    interactions: 634,
    landing: 521,
    conversions: 0,
    revenue: 0,
    status: "Measuring",
    privacy: "No persistent identity",
  },
];

const creatives = [
  {
    id: "creative-venue-1201",
    campaign: "Assembly House direct venue campaign",
    name: "Harbor Coffee morning offer",
    locale: "English + Arabic",
    format: "Landscape / 10 sec",
    aiPrecheck: "Passed",
    aiScore: 94,
    advertiserApproval: "Approved",
    publisherApproval: "Pending",
    compliance: "Food offer disclaimer present",
    checksum: "sha256:52ad…c104",
  },
  {
    id: "creative-marina-01",
    campaign: "Dubai Marina evening intent",
    name: "Marina launch bilingual master",
    locale: "Arabic + English",
    format: "Landscape / 10 sec",
    aiPrecheck: "Passed",
    aiScore: 96,
    advertiserApproval: "Approved",
    publisherApproval: "Pending",
    compliance: "No blocking flags",
    checksum: "sha256:8f4d…19ac",
  },
  {
    id: "creative-pulse-02",
    campaign: "Pulse fitness membership",
    name: "Seven-day pass rotation",
    locale: "English",
    format: "Portrait / 8 sec",
    aiPrecheck: "Passed",
    aiScore: 91,
    advertiserApproval: "Approved",
    publisherApproval: "Approved",
    compliance: "Disclaimer verified",
    checksum: "sha256:31bb…82f0",
  },
];

const approvals = [
  {
    id: "approval-venue-1201",
    kind: "Creative",
    subjectId: "creative-venue-1201",
    subject: "Harbor Coffee morning offer",
    requiredRole: "Publisher Operations",
    assignee: "Assembly House venue owner",
    status: "Pending",
    due: "Today · 15:30 GST",
    reason: "Confirm content is suitable for the venue",
  },
  {
    id: "approval-campaign-1042",
    kind: "Campaign",
    subjectId: "deal-pg-1042",
    subject: "Marina launch portfolio",
    requiredRole: "Client Approver",
    assignee: "Amira Haddad",
    status: "Pending",
    due: "Today · 16:00 GST",
    reason: "Budget and inventory authorization",
  },
  {
    id: "approval-creative-1042",
    kind: "Creative",
    subjectId: "creative-marina-01",
    subject: "Marina launch bilingual master",
    requiredRole: "Publisher Operations",
    assignee: "Marina Media operations",
    status: "Pending",
    due: "Today · 18:00 GST",
    reason: "Venue and content acceptance",
  },
  {
    id: "approval-compliance-1042",
    kind: "Compliance",
    subjectId: "creative-marina-01",
    subject: "UAE content and permit pre-check",
    requiredRole: "ORKIVA Admin",
    assignee: "ORKIVA compliance",
    status: "Approved",
    due: "Completed",
    reason: "No restricted-category flags",
  },
];

const bookings = [
  {
    id: "booking-venue-1201",
    orderId: "ord-venue-1201",
    dealId: "deal-venue-1201",
    publisher: "Assembly House",
    status: "Awaiting venue approval",
    slots: 4,
    creativeId: "creative-venue-1201",
    activation: "Blocked",
    evidence: "Playback + screen health + venue confirmation",
    start: "08 Sep 2026",
    end: "30 Sep 2026",
  },
  {
    id: "booking-1042",
    orderId: "ord-24018",
    dealId: "deal-pg-1042",
    publisher: "Marina Media Network",
    status: "Awaiting approval",
    slots: 18,
    creativeId: "creative-marina-01",
    activation: "Blocked",
    evidence: "Playback + screen health + QR",
    start: "02 Sep 2026",
    end: "23 Sep 2026",
  },
  {
    id: "booking-982",
    orderId: "ord-23992",
    dealId: "deal-direct-982",
    publisher: "TowerGrid UAE",
    status: "Confirmed",
    slots: 12,
    creativeId: "creative-pulse-02",
    activation: "Ready",
    evidence: "Playback + opportunity to see",
    start: "04 Sep 2026",
    end: "28 Sep 2026",
  },
];

const referenceSettlement1042 = {
  id: "settlement-1042",
  bookingId: "booking-1042",
  publisher: "Marina Media Network",
  gross: 20000,
  platformFee: 2400,
  measurementFee: 200,
  net: 17400,
  evidenceStatus: "Awaiting campaign evidence",
  status: "Reconciling",
  due: "10 Oct 2026",
};

const settlements = [
  {
    id: "settlement-venue-1138",
    bookingId: "booking-venue-1138",
    publisher: "Assembly House",
    gross: 12400,
    platformFee: 1488,
    measurementFee: 320,
    net: 10592,
    evidenceStatus: "Reconciled",
    status: "Ready",
    due: "09 Sep 2026",
  },
  referenceSettlement1042,
  {
    id: "settlement-982",
    bookingId: "booking-982",
    publisher: "TowerGrid UAE",
    gross: 11500,
    platformFee: 1150,
    measurementFee: 190,
    net: 10160,
    evidenceStatus: "Reconciled",
    status: "Ready",
    due: "05 Oct 2026",
  },
  {
    id: "settlement-771",
    bookingId: "booking-771",
    publisher: "Downtown Digital",
    gross: 36000,
    platformFee: 4320,
    measurementFee: 680,
    net: 31000,
    evidenceStatus: "Pending close",
    status: "On hold",
    due: "12 Oct 2026",
  },
];

const organization = {
  id: ORGANIZATION_ID,
  companyName: "Northstar Retail",
  accountType: "Brand",
  market: "United Arab Emirates",
  industry: "Retail / hospitality",
  currency: "AED",
  timezone: "Asia/Dubai",
  language: "English + Arabic",
  aiAutonomy: "Assisted",
  approvalPolicy: "Human approval before spend and activation",
  verificationStatus: "In review",
  onboardingStatus: "In progress",
  teamInvites: 3,
};

const trustRequests = [
  {
    id: "privacy-2401",
    type: "Access report",
    scope: "Campaign and evidence data",
    detail: "Workspace transparency export",
    requester: "Campaign Manager",
    status: "Open",
    createdAt: "2026-08-24T10:30:00.000Z",
    due: "Within 30 days",
    execution: "Reference workflow",
  },
];

const aiTermsAcceptance = {
  version: "AI Terms 1.0 / MUC 1.0",
  status: "Pending acceptance",
  acceptedAt: "",
  acceptedBy: "",
  execution: "Reference record",
};

const reportSchedules = [
  {
    id: "report-schedule-01",
    name: "Weekly evidence digest",
    reportType: "Campaign + proof-of-play",
    cadence: "Weekly / Monday 08:00 GST",
    recipients: "campaigns@northstar.example",
    status: "Active",
    nextRun: "31 Aug 2026",
    delivery: "Reference email",
  },
];

const teamMembers = [
  {
    id: "member-01",
    name: "Mara Sato",
    email: "mara@northstar.example",
    role: "Campaign Manager",
    roles: ["Campaign Manager"],
    profile: "Campaign specialist",
    organization: "Northstar Retail",
    status: "Active",
    lastActive: "8 min ago",
  },
  {
    id: "member-02",
    name: "Layla Noor",
    email: "layla@northstar.example",
    role: "Creative / Designer",
    roles: ["Creative / Designer"],
    profile: "Creative specialist",
    organization: "Northstar Studio",
    status: "Active",
    lastActive: "32 min ago",
  },
  {
    id: "member-03",
    name: "Amira Haddad",
    email: "amira@northstar.example",
    role: "Client Approver",
    roles: ["Client Approver"],
    profile: "Independent approver",
    organization: "Northstar Retail",
    status: "Active",
    lastActive: "1 hr ago",
  },
  {
    id: "member-04",
    name: "Omar Khalid",
    email: "omar@marinamedia.example",
    role: "Publisher Operations",
    roles: ["Publisher Operations"],
    profile: "Publisher operator",
    organization: "Marina Media Network",
    status: "Active",
    lastActive: "12 min ago",
  },
  {
    id: "member-05",
    name: "Sara Malik",
    email: "sara@marinamedia.example",
    role: "Publisher Finance",
    roles: ["Publisher Finance"],
    profile: "Finance specialist",
    organization: "Marina Media Network",
    status: "Invited",
    lastActive: "Invitation pending",
  },
  {
    id: "member-harbor-owner",
    name: "Rami Aziz",
    email: "smb@harborcoffee.demo",
    role: "Organization Owner",
    roles: [
      "Organization Owner",
      "Campaign Manager",
      "Creative / Designer",
      "Client Approver",
      "Publisher Finance",
    ],
    profile: "Small business owner",
    organization: "Harbor Coffee",
    status: "Active",
    lastActive: "Now",
  },
];

const accessProfiles = [
  {
    id: "small-business-owner",
    name: "Small business owner",
    description:
      "One trusted person can operate the advertiser, creative, approval, finance, and workspace-admin perspectives.",
    roles: [
      "Organization Owner",
      "Campaign Manager",
      "Creative / Designer",
      "Client Approver",
      "Publisher Finance",
    ],
    risk: "Combined authority",
    safeguards: [
      "Server-audited perspective switching",
      "Step-up authentication for release actions",
      "Monthly owner access review",
    ],
  },
  {
    id: "agency-administrator",
    name: "Agency administrator",
    description:
      "Manages clients, plans, approvals, reporting, and agency membership without platform authority.",
    roles: ["Agency Administrator", "Campaign Manager", "Client Approver"],
    risk: "Elevated",
    safeguards: [
      "Client relationship scope",
      "Spend approval thresholds",
      "Quarterly access review",
    ],
  },
  {
    id: "publisher-administrator",
    name: "Publisher administrator",
    description:
      "Manages inventory, operations, pricing, and publisher team membership; settlement release remains separately controlled.",
    roles: ["Publisher Administrator", "Publisher Operations"],
    risk: "Elevated",
    safeguards: [
      "Floor-price policy",
      "Device command audit",
      "Settlement separation",
    ],
  },
  {
    id: "campaign-specialist",
    name: "Campaign specialist",
    description:
      "Plans and manages campaigns but cannot approve spend, release settlements, or change access.",
    roles: ["Campaign Manager"],
    risk: "Standard",
    safeguards: ["Organization scope", "Human approval gates"],
  },
  {
    id: "creative-specialist",
    name: "Creative specialist",
    description:
      "Creates and reviews creative variants without spend or activation authority.",
    roles: ["Creative / Designer"],
    risk: "Standard",
    safeguards: ["Content pre-check", "Advertiser and publisher approvals"],
  },
  {
    id: "read-only-auditor",
    name: "Read-only auditor",
    description:
      "Can inspect evidence and audit reports without changing operational state.",
    roles: ["Compliance Reviewer"],
    risk: "Low",
    safeguards: ["No mutation authority", "Export audit"],
  },
] as const;

const supportTickets = [
  {
    id: "ticket-2041",
    category: "Measurement",
    subject: "Confirm opportunity-to-see methodology",
    detail: "Need provider methodology attached to the executive report.",
    requester: "Campaign Manager",
    priority: "Normal",
    status: "Open",
    createdAt: "2026-08-24T14:15:00.000Z",
    owner: "ORKIVA Support",
  },
  {
    id: "ticket-2038",
    category: "Edge / device",
    subject: "Downtown node heartbeat delay",
    detail: "Connector diagnostics queued after delayed heartbeat.",
    requester: "Operations / NOC",
    priority: "High",
    status: "Investigating",
    createdAt: "2026-08-24T09:30:00.000Z",
    owner: "NOC",
  },
];

const policies = [
  {
    id: "policy-spend",
    name: "Campaign spend authority",
    mode: "Assisted",
    limit: "AED 5,000 per action",
    approval: "Campaign manager",
    enabled: true,
    risk: "High",
    lastChange: "Amira Haddad · 2 days ago",
  },
  {
    id: "policy-budget",
    name: "Daily budget movement",
    mode: "Copilot",
    limit: "Maximum 15%",
    approval: "Above 10%",
    enabled: true,
    risk: "Medium",
    lastChange: "Policy service · 5 days ago",
  },
  {
    id: "policy-creative",
    name: "Creative publication",
    mode: "Review only",
    limit: "Approved variants only",
    approval: "Advertiser + publisher",
    enabled: true,
    risk: "High",
    lastChange: "Compliance admin · 1 week ago",
  },
  {
    id: "policy-pricing",
    name: "Publisher price recommendation",
    mode: "Advisory",
    limit: "Cannot cross publisher floor",
    approval: "Publisher revenue manager",
    enabled: true,
    risk: "Medium",
    lastChange: "Publisher admin · 1 week ago",
  },
  {
    id: "policy-training",
    name: "Customer data model training",
    mode: "Disabled",
    limit: "MUC-06",
    approval: "Organization owner",
    enabled: false,
    risk: "Critical",
    lastChange: "Default policy",
  },
];

const audit = [
  {
    id: "audit-01",
    time: "8 min ago",
    actor: "Inventory Agent",
    action: "Recommended 3-screen allocation",
    result: "Awaiting human approval",
    authority: "Recommend only",
    reversible: true,
  },
  {
    id: "audit-02",
    time: "32 min ago",
    actor: "Policy Service",
    action: "Denied unapproved budget increase",
    result: "Blocked",
    authority: "Deterministic gate",
    reversible: false,
  },
  {
    id: "audit-03",
    time: "1 hr ago",
    actor: "Compliance Agent",
    action: "Flagged Arabic disclaimer spacing",
    result: "Human review required",
    authority: "Review only",
    reversible: true,
  },
  {
    id: "audit-04",
    time: "3 hrs ago",
    actor: "Amira Haddad",
    action: "Approved Marina launch plan",
    result: "Approval recorded",
    authority: "Campaign manager",
    reversible: true,
  },
];

const orders = [
  {
    id: "ord-venue-1201",
    dealId: "deal-venue-1201",
    state: "Awaiting publisher approval",
    amount: 18400,
    currency: "AED",
    reservationExpires: "07 Sep · 15:30 GST",
    payment: "Authorized",
    activation: "Blocked by venue approval",
  },
  {
    id: "ord-24018",
    dealId: "deal-pg-1042",
    state: "Awaiting approval",
    amount: 22600,
    currency: "AED",
    reservationExpires: "26 Aug · 16:00 GST",
    payment: "Not authorized",
    activation: "Blocked by approval",
  },
  {
    id: "ord-23992",
    dealId: "deal-direct-982",
    state: "Reserved",
    amount: 12840,
    currency: "AED",
    reservationExpires: "28 Aug · 12:00 GST",
    payment: "Authorized",
    activation: "Creative approval pending",
  },
];

type ResourceScope = {
  organizationId?: string;
  advertiserOrganizationId?: string;
  publisherOrganizationId?: string;
  agencyOrganizationId?: string;
};

const organizations: Record<string, typeof organization> = {
  [ORGANIZATION_ID]: organization,
};

const aiTermsByOrganization: Record<string, typeof aiTermsAcceptance> = {
  [ORGANIZATION_ID]: aiTermsAcceptance,
};

const resourceScopes: Record<string, ResourceScope> = {
  "deal-venue-1201": {
    advertiserOrganizationId: "org-harbor-coffee",
    publisherOrganizationId: "org-assembly-house",
  },
  "ord-venue-1201": {
    advertiserOrganizationId: "org-harbor-coffee",
    publisherOrganizationId: "org-assembly-house",
  },
  "asset-assembly-lobby": { publisherOrganizationId: "org-assembly-house" },
  "asset-assembly-lift": { publisherOrganizationId: "org-assembly-house" },
  "asset-assembly-cafe": { publisherOrganizationId: "org-assembly-house" },
  "asset-assembly-terrace": { publisherOrganizationId: "org-assembly-house" },
  "edge-assembly-001": { publisherOrganizationId: "org-assembly-house" },
  "edge-assembly-002": { publisherOrganizationId: "org-assembly-house" },
  "creative-venue-1201": {
    advertiserOrganizationId: "org-harbor-coffee",
    publisherOrganizationId: "org-assembly-house",
  },
  "approval-venue-1201": {
    advertiserOrganizationId: "org-harbor-coffee",
    publisherOrganizationId: "org-assembly-house",
  },
  "booking-venue-1201": {
    advertiserOrganizationId: "org-harbor-coffee",
    publisherOrganizationId: "org-assembly-house",
  },
  "settlement-venue-1138": { publisherOrganizationId: "org-assembly-house" },
  "deal-pg-1042": {
    advertiserOrganizationId: "org-northstar",
    publisherOrganizationId: "org-marina",
    agencyOrganizationId: "org-atlas",
  },
  "deal-direct-982": {
    advertiserOrganizationId: "org-pulse",
    publisherOrganizationId: "org-towergrid",
  },
  "deal-pmp-771": {
    advertiserOrganizationId: "org-maison-azure",
    publisherOrganizationId: "org-downtown",
  },
  "ord-24018": {
    advertiserOrganizationId: "org-northstar",
    publisherOrganizationId: "org-marina",
    agencyOrganizationId: "org-atlas",
  },
  "ord-23992": {
    advertiserOrganizationId: "org-pulse",
    publisherOrganizationId: "org-towergrid",
  },
  "asset-001": { publisherOrganizationId: "org-marina" },
  "asset-002": { publisherOrganizationId: "org-towergrid" },
  "asset-003": { publisherOrganizationId: "org-downtown" },
  "asset-004": { publisherOrganizationId: "org-venuemesh" },
  "edge-dxb-001": { publisherOrganizationId: "org-marina" },
  "edge-dxb-014": { publisherOrganizationId: "org-towergrid" },
  "edge-dxb-022": { publisherOrganizationId: "org-downtown" },
  "edge-dxb-031": { publisherOrganizationId: "org-venuemesh" },
  "journey-01": {
    advertiserOrganizationId: "org-northstar",
    agencyOrganizationId: "org-atlas",
  },
  "journey-02": { advertiserOrganizationId: "org-pulse" },
  "journey-03": { advertiserOrganizationId: "org-maison-azure" },
  "creative-marina-01": {
    advertiserOrganizationId: "org-northstar",
    publisherOrganizationId: "org-marina",
    agencyOrganizationId: "org-atlas",
  },
  "creative-pulse-02": {
    advertiserOrganizationId: "org-pulse",
    publisherOrganizationId: "org-towergrid",
  },
  "approval-campaign-1042": {
    advertiserOrganizationId: "org-northstar",
    publisherOrganizationId: "org-marina",
    agencyOrganizationId: "org-atlas",
  },
  "approval-creative-1042": {
    advertiserOrganizationId: "org-northstar",
    publisherOrganizationId: "org-marina",
    agencyOrganizationId: "org-atlas",
  },
  "approval-compliance-1042": {
    advertiserOrganizationId: "org-northstar",
    publisherOrganizationId: "org-marina",
    agencyOrganizationId: "org-atlas",
  },
  "booking-1042": {
    advertiserOrganizationId: "org-northstar",
    publisherOrganizationId: "org-marina",
    agencyOrganizationId: "org-atlas",
  },
  "booking-982": {
    advertiserOrganizationId: "org-pulse",
    publisherOrganizationId: "org-towergrid",
  },
  "settlement-982": {
    advertiserOrganizationId: "org-pulse",
    publisherOrganizationId: "org-towergrid",
  },
  "settlement-771": {
    advertiserOrganizationId: "org-maison-azure",
    publisherOrganizationId: "org-downtown",
  },
  "settlement-1042": {
    advertiserOrganizationId: "org-northstar",
    publisherOrganizationId: "org-marina",
    agencyOrganizationId: "org-atlas",
  },
  "privacy-2401": { organizationId: "org-northstar" },
  "report-schedule-01": { organizationId: "org-northstar" },
  "member-01": { organizationId: "org-northstar" },
  "member-02": { organizationId: "org-northstar" },
  "member-03": { organizationId: "org-northstar" },
  "member-04": { organizationId: "org-marina" },
  "member-05": { organizationId: "org-marina" },
  "member-harbor-owner": { organizationId: "org-harbor-coffee" },
  "ticket-2041": { organizationId: "org-northstar" },
  "ticket-2038": { organizationId: "org-orkiva-ops" },
  "audit-01": { organizationId: "org-northstar" },
  "audit-02": { organizationId: "org-northstar" },
  "audit-03": { organizationId: "org-northstar" },
  "audit-04": { organizationId: "org-northstar" },
};

function canAccessScope(
  session: SessionClaims,
  scope: ResourceScope | undefined,
): boolean {
  if (isInternalSession(session)) return true;
  if (!scope) return false;
  if (
    session.portal === "agency" &&
    scope.agencyOrganizationId === session.organizationId
  )
    return true;
  return [
    scope.organizationId,
    scope.advertiserOrganizationId,
    scope.publisherOrganizationId,
  ].some((organizationId) => organizationId === session.organizationId);
}

function canAccessResource(
  session: SessionClaims,
  resourceId: string,
): boolean {
  if (
    isOperationsSession(session) &&
    ((session.role === "Support Agent" && resourceId.startsWith("ticket-")) ||
      resourceId.startsWith("asset-") ||
      resourceId.startsWith("edge-") ||
      resourceId.startsWith("booking-"))
  )
    return true;
  return canAccessScope(session, resourceScopes[resourceId]);
}

function requireResourceAccess(
  req: Request,
  res: Response,
  resourceId: string,
): SessionClaims | null {
  const session = getSessionClaims(req);
  if (!session) {
    res.setHeader("WWW-Authenticate", 'Bearer realm="ORKIVA VISION"');
    res.status(401).json({
      error: "A valid ORKIVA session is required",
      code: "AUTH_REQUIRED",
    });
    return null;
  }
  if (!canAccessResource(session, resourceId)) {
    res.status(404).json({ error: "Resource not found" });
    return null;
  }
  return session;
}

function defaultOrganization(session: SessionClaims): typeof organization {
  const accountType = session.role.includes("Individual / SMB")
    ? "SMB"
    : session.role.includes("Enterprise")
      ? "Enterprise"
      : session.portal === "publisher"
        ? "Publisher"
        : session.portal === "agency"
          ? "Agency"
          : session.portal === "admin"
            ? "Platform operator"
            : "Brand";
  return {
    id: session.organizationId,
    companyName: session.organizationName,
    accountType,
    market: "United Arab Emirates",
    industry:
      session.portal === "publisher"
        ? "Media / venue network"
        : session.portal === "agency"
          ? "Media agency"
          : "Advertising and commerce",
    currency: "AED",
    timezone: "Asia/Dubai",
    language: "English + Arabic",
    aiAutonomy: "Assisted",
    approvalPolicy: "Human approval before spend, publication, and activation",
    verificationStatus: isInternalSession(session)
      ? "Platform verified"
      : "Reference verified",
    onboardingStatus: "In progress",
    teamInvites: 0,
  };
}

function organizationFor(session: SessionClaims): typeof organization {
  return (
    organizations[session.organizationId] ??
    (organizations[session.organizationId] = defaultOrganization(session))
  );
}

function aiTermsFor(session: SessionClaims): typeof aiTermsAcceptance {
  return (
    aiTermsByOrganization[session.organizationId] ??
    (aiTermsByOrganization[session.organizationId] = {
      ...aiTermsAcceptance,
      status: "Pending acceptance",
      acceptedAt: "",
      acceptedBy: "",
    })
  );
}

const MAX_REFERENCE_COLLECTION_ITEMS = 2_000;

function boundedUnshift<T extends { id: string }>(collection: T[], item: T) {
  collection.unshift(item);
  if (collection.length <= MAX_REFERENCE_COLLECTION_ITEMS) return;
  for (const removed of collection.splice(MAX_REFERENCE_COLLECTION_ITEMS)) {
    delete resourceScopes[removed.id];
  }
}

function portalForRole(role: string) {
  if (role.includes("Agency")) return "agency";
  if (
    role.includes("Publisher Operations") ||
    role.includes("Publisher Administrator") ||
    role.includes("Media Owner") ||
    role.includes("Venue Owner")
  )
    return "publisher";
  if (role.includes("Finance")) return "finance";
  if (role.includes("Creative")) return "creative";
  if (role.includes("Approver")) return "approver";
  if (role.includes("Compliance")) return "compliance";
  if (role.includes("Operations") || role.includes("Support"))
    return "operations";
  if (role.includes("AI Administrator")) return "ai-admin";
  if (role === "Organization Owner") return "workspace-admin";
  if (role.includes("ORKIVA Admin") || role.includes("Super Admin"))
    return "admin";
  return "advertiser";
}

function appendAudit(req: Request, event: (typeof audit)[number]) {
  const session = getSessionClaims(req);
  if (session)
    resourceScopes[event.id] = { organizationId: session.organizationId };
  boundedUnshift(audit, event);
  logger.info(
    {
      event: "screenos.authority_event",
      requestId: req.id,
      actorId: session?.sub,
      organizationId: session?.organizationId,
      authority: event.authority,
      action: event.action,
      result: event.result,
      reversible: event.reversible,
    },
    "ScreenOS authority event recorded",
  );
}

type StoredScreenOSState = {
  deals: typeof deals;
  orders: typeof orders;
  edgeNodes: typeof edgeNodes;
  policies: typeof policies;
  audit: typeof audit;
  creatives: typeof creatives;
  approvals: typeof approvals;
  bookings: typeof bookings;
  settlements: typeof settlements;
  organization: typeof organization;
  publisherAssets: typeof publisherAssets;
  trustRequests: typeof trustRequests;
  aiTermsAcceptance: typeof aiTermsAcceptance;
  reportSchedules: typeof reportSchedules;
  teamMembers: typeof teamMembers;
  supportTickets: typeof supportTickets;
  evidence?: typeof evidence;
  commerce?: typeof commerce;
  organizations?: typeof organizations;
  aiTermsByOrganization?: typeof aiTermsByOrganization;
  resourceScopes?: typeof resourceScopes;
};

const statePath =
  process.env["SCREENOS_STATE_PATH"] ??
  resolve(process.cwd(), ".data", "screenos-state.json");

function replaceItems<T>(target: T[], source: T[]) {
  target.splice(0, target.length, ...source);
}

function applyStoredState(parsed: Partial<StoredScreenOSState>) {
  if (Array.isArray(parsed.deals)) replaceItems(deals, parsed.deals);
  if (Array.isArray(parsed.orders)) replaceItems(orders, parsed.orders);
  if (Array.isArray(parsed.edgeNodes))
    replaceItems(edgeNodes, parsed.edgeNodes);
  if (Array.isArray(parsed.policies)) replaceItems(policies, parsed.policies);
  if (Array.isArray(parsed.audit)) replaceItems(audit, parsed.audit);
  if (Array.isArray(parsed.creatives))
    replaceItems(creatives, parsed.creatives);
  if (Array.isArray(parsed.approvals))
    replaceItems(approvals, parsed.approvals);
  if (Array.isArray(parsed.bookings)) replaceItems(bookings, parsed.bookings);
  if (Array.isArray(parsed.settlements))
    replaceItems(settlements, parsed.settlements);
  if (parsed.organization && typeof parsed.organization === "object")
    Object.assign(organization, parsed.organization);
  if (Array.isArray(parsed.publisherAssets))
    replaceItems(publisherAssets, parsed.publisherAssets);
  if (Array.isArray(parsed.trustRequests))
    replaceItems(trustRequests, parsed.trustRequests);
  if (parsed.aiTermsAcceptance && typeof parsed.aiTermsAcceptance === "object")
    Object.assign(aiTermsAcceptance, parsed.aiTermsAcceptance);
  if (Array.isArray(parsed.reportSchedules))
    replaceItems(reportSchedules, parsed.reportSchedules);
  if (Array.isArray(parsed.teamMembers))
    replaceItems(teamMembers, parsed.teamMembers);
  if (Array.isArray(parsed.supportTickets))
    replaceItems(supportTickets, parsed.supportTickets);
  if (Array.isArray(parsed.evidence)) replaceItems(evidence, parsed.evidence);
  if (Array.isArray(parsed.commerce)) replaceItems(commerce, parsed.commerce);
  if (parsed.organizations && typeof parsed.organizations === "object")
    Object.assign(organizations, parsed.organizations);
  if (
    parsed.aiTermsByOrganization &&
    typeof parsed.aiTermsByOrganization === "object"
  )
    Object.assign(aiTermsByOrganization, parsed.aiTermsByOrganization);
  if (parsed.resourceScopes && typeof parsed.resourceScopes === "object")
    Object.assign(resourceScopes, parsed.resourceScopes);
}

function currentStoredState(): StoredScreenOSState {
  return {
    deals,
    orders,
    edgeNodes,
    policies,
    audit,
    creatives,
    approvals,
    bookings,
    settlements,
    organization,
    publisherAssets,
    trustRequests,
    aiTermsAcceptance,
    reportSchedules,
    teamMembers,
    supportTickets,
    evidence,
    commerce,
    organizations,
    aiTermsByOrganization,
    resourceScopes,
  };
}

const referenceFixtureCollections: Array<Array<{ id: string }>> = [
  deals,
  orders,
  edgeNodes,
  policies,
  audit,
  creatives,
  approvals,
  bookings,
  settlements,
  publisherAssets,
  trustRequests,
  reportSchedules,
  teamMembers,
  supportTickets,
  commerce,
];
const referenceFixtureIds = new Set(
  referenceFixtureCollections.flatMap((collection) =>
    collection.map((item) => item.id),
  ),
);
const referenceOrganizationIds = new Set(
  Object.values(resourceScopes)
    .flatMap((scope) => Object.values(scope))
    .filter(
      (value): value is string => Boolean(value) && value !== "org-orkiva",
    ),
);

function stripReferenceFixtures() {
  const scopedToReferenceOrganization = (id: string) => {
    const scope = resourceScopes[id];
    return Boolean(
      scope &&
      Object.values(scope).some((organizationId) =>
        referenceOrganizationIds.has(organizationId),
      ),
    );
  };
  const strip = <T extends { id: string }>(collection: T[]) => {
    const retained = collection.filter(
      (item) =>
        !referenceFixtureIds.has(item.id) &&
        !scopedToReferenceOrganization(item.id),
    );
    collection.splice(0, collection.length, ...retained);
  };
  for (const collection of referenceFixtureCollections) strip(collection);
  evidence.splice(0, evidence.length);
  teamMembers.splice(
    0,
    teamMembers.length,
    ...teamMembers.filter(
      (member) =>
        !referenceFixtureIds.has(member.id) &&
        !scopedToReferenceOrganization(member.id) &&
        !/\.(?:demo|example)$/i.test(member.email),
    ),
  );
  for (const organizationId of referenceOrganizationIds) {
    delete organizations[organizationId];
    delete aiTermsByOrganization[organizationId];
  }
  for (const [resourceId, scope] of Object.entries(resourceScopes)) {
    if (
      referenceFixtureIds.has(resourceId) ||
      Object.values(scope).some((organizationId) =>
        referenceOrganizationIds.has(organizationId),
      )
    )
      delete resourceScopes[resourceId];
  }
}

function loadStoredState() {
  if (!existsSync(statePath)) return;
  applyStoredState(
    JSON.parse(readFileSync(statePath, "utf8")) as Partial<StoredScreenOSState>,
  );
}

async function persistState() {
  const state = currentStoredState();
  if (databaseConfigured()) {
    const environment =
      process.env.ORKIVA_ENVIRONMENT === "demo" ? "demo" : "production";
    await getPool().query(
      `insert into tenant_state_snapshots(environment,namespace,organization_id,state,version,updated_at)
      values($1,'screenos','global',$2::jsonb,1,now()) on conflict(environment,namespace,organization_id)
      do update set state=excluded.state,version=tenant_state_snapshots.version+1,updated_at=now()`,
      [environment, JSON.stringify(state)],
    );
    return;
  }
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

export async function initializeScreenOSPersistence() {
  if (!databaseConfigured()) return;
  const environment =
    process.env.ORKIVA_ENVIRONMENT === "demo" ? "demo" : "production";
  const result = await getPool().query<{ state: Partial<StoredScreenOSState> }>(
    "select state from tenant_state_snapshots where environment=$1 and namespace='screenos' and organization_id='global'",
    [environment],
  );
  if (result.rows[0]?.state) applyStoredState(result.rows[0].state);
  if (environment === "production") {
    stripReferenceFixtures();
  }
  await persistState();
}

const referenceVenueFixtures = {
  deal: deals.find((item) => item.id === "deal-venue-1201")!,
  order: orders.find((item) => item.id === "ord-venue-1201")!,
  assets: publisherAssets.filter((item) =>
    item.id.startsWith("asset-assembly-"),
  ),
  edgeNodes: edgeNodes.filter((item) => item.id.startsWith("edge-assembly-")),
  creative: creatives.find((item) => item.id === "creative-venue-1201")!,
  approval: approvals.find((item) => item.id === "approval-venue-1201")!,
  booking: bookings.find((item) => item.id === "booking-venue-1201")!,
  settlement: settlements.find((item) => item.id === "settlement-venue-1138")!,
};

function ensureReferenceItem<T extends { id: string }>(
  collection: T[],
  item: T,
) {
  if (!collection.some((candidate) => candidate.id === item.id))
    collection.unshift(item);
}

const referenceBuild = process.env.ORKIVA_REFERENCE_BUILD === "true";
if (referenceBuild) {
  loadStoredState();
  ensureReferenceItem(deals, referenceVenueFixtures.deal);
  ensureReferenceItem(orders, referenceVenueFixtures.order);
  for (const asset of referenceVenueFixtures.assets)
    ensureReferenceItem(publisherAssets, asset);
  for (const node of referenceVenueFixtures.edgeNodes)
    ensureReferenceItem(edgeNodes, node);
  ensureReferenceItem(creatives, referenceVenueFixtures.creative);
  ensureReferenceItem(approvals, referenceVenueFixtures.approval);
  ensureReferenceItem(bookings, referenceVenueFixtures.booking);
  ensureReferenceItem(settlements, referenceVenueFixtures.settlement);
} else stripReferenceFixtures();
if (
  referenceBuild &&
  !settlements.some((item) => item.id === referenceSettlement1042.id)
)
  settlements.unshift(referenceSettlement1042);
for (const member of teamMembers) {
  member.roles =
    Array.isArray(member.roles) && member.roles.length
      ? member.roles
      : [member.role];
  member.profile = member.profile || "Custom profile";
}
if (
  referenceBuild &&
  !teamMembers.some((item) => item.id === "member-harbor-owner")
) {
  teamMembers.push({
    id: "member-harbor-owner",
    name: "Rami Aziz",
    email: "smb@harborcoffee.demo",
    role: "Organization Owner",
    roles: [
      "Organization Owner",
      "Campaign Manager",
      "Creative / Designer",
      "Client Approver",
      "Publisher Finance",
    ],
    profile: "Small business owner",
    organization: "Harbor Coffee",
    status: "Active",
    lastActive: "Now",
  });
  resourceScopes["member-harbor-owner"] = {
    organizationId: "org-harbor-coffee",
  };
}

type PublisherAssetRecord = (typeof publisherAssets)[number];

async function publisherInventoryFor(
  session: SessionClaims,
): Promise<PublisherAssetRecord[]> {
  if (!databaseConfigured()) return publisherAssets;
  if (
    !["publisher", "finance", "operations", "compliance", "admin"].includes(
      session.portal,
    )
  )
    return publisherAssets;

  const platformWide =
    isInternalSession(session) || isOperationsSession(session);
  const values = platformWide ? [] : [session.organizationId];
  const where = platformWide ? "" : "where s.publisher_organization_id = $1";
  const result = await getPool().query<{
    id: string;
    name: string;
    network: string;
    status: string;
    passport: number;
    availableSlots: number | null;
    floor: number;
    occupancy: number;
    revenue: number;
    publisherOrganizationId: string;
  }>(
    `select s.id,
      s.name,
      o.name as network,
      s.status,
      coalesce(s.score, 0)::int as passport,
      s.available_slots as "availableSlots",
      coalesce(s.cpm, 0)::float8 as floor,
      least(100, coalesce(sum(case when b.status in ('reserved','active') then ci.allocation_percent else 0 end), 0))::int as occupancy,
      coalesce(sum(case when b.status in ('reserved','active') then b.amount * ci.allocation_percent / 100 else 0 end), 0)::float8 as revenue,
      s.publisher_organization_id as "publisherOrganizationId"
     from inventory_sites s
     join organizations o on o.id = s.publisher_organization_id
     left join campaign_inventory ci on ci.site_id = s.id
     left join bookings b on b.campaign_id = ci.campaign_id and b.publisher_organization_id = s.publisher_organization_id
     ${where}
     group by s.id, o.name
     order by s.updated_at desc, s.name asc
     limit 1000`,
    values,
  );

  return result.rows.map((row) => {
    resourceScopes[row.id] = {
      publisherOrganizationId: row.publisherOrganizationId,
    };
    return {
      id: row.id,
      name: row.name,
      network: row.network,
      occupancy: row.occupancy,
      revenue: row.revenue,
      status: row.status
        .split("_")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" "),
      passport: row.passport,
      availability:
        row.availableSlots === null
          ? "Availability not published"
          : `${row.availableSlots} ${plural(row.availableSlots, "slot", "slots")} open`,
      floor: row.floor,
    };
  });
}

const screenosState = (
  session: SessionClaims,
  publisherInventory: PublisherAssetRecord[] = publisherAssets,
) => {
  const scopedDeals = deals.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedOrders = orders.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedPublisherAssets = publisherInventory.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedEdgeNodes = edgeNodes.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedCommerce = commerce.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedCreatives = creatives.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedApprovals = approvals.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedBookings = bookings.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedSettlements = settlements.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedTrustRequests = trustRequests.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedReportSchedules = reportSchedules.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedTeamMembers = teamMembers.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedSupportTickets = supportTickets.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedAudit = audit.filter((item) =>
    canAccessResource(session, item.id),
  );
  const scopedEvidence =
    isOperationsSession(session) ||
    (session.portal === "publisher" && scopedPublisherAssets.length > 0) ||
    canAccessScope(session, {
      advertiserOrganizationId: "org-northstar",
      publisherOrganizationId: "org-marina",
      agencyOrganizationId: "org-atlas",
    })
      ? evidence
      : [];
  const inventoryCount =
    session.portal === "publisher"
      ? scopedPublisherAssets.length
      : scopedDeals.reduce((sum, deal) => sum + deal.inventory, 0);
  const liveEdgeNodes = scopedEdgeNodes.filter(
    (node) => node.status === "Healthy",
  ).length;
  const averageOccupancy = scopedPublisherAssets.length
    ? Math.round(
        scopedPublisherAssets.reduce((sum, asset) => sum + asset.occupancy, 0) /
          scopedPublisherAssets.length,
      )
    : 0;
  const checkoutDeal = scopedDeals[0];
  const checkoutMediaCost = checkoutDeal?.mediaCost ?? 0;
  const checkoutPlatformFee = checkoutDeal?.platformFee ?? 0;
  const checkoutMeasurementFees = checkoutDeal?.dataFees ?? 0;
  const checkoutTax = Math.round(
    (checkoutMediaCost + checkoutPlatformFee + checkoutMeasurementFees) * 0.05,
  );
  const evidenceCoverage = scopedEvidence.length ? 98.4 : 0;
  const unresolvedEvidence = scopedEvidence.filter(
    (item) => !["Verified", "Observed"].includes(item.status),
  ).length;
  const publisherOpportunities = scopedPublisherAssets
    .slice(0, 2)
    .map((asset, index) => ({
      id: `opp-${asset.id}`,
      title:
        index === 0
          ? `Review yield for ${asset.name}`
          : `Sell open time on ${asset.name} as a package`,
      impact: `+AED ${Math.max(1000, Math.round(asset.revenue * 0.1)).toLocaleString("en-AE")}`,
      confidence: Math.min(95, asset.passport),
      boundary: `The price can't go below the AED ${asset.floor} minimum unless the publisher agrees.`,
    }));
  const canViewPolicyControl = ["ai-admin", "admin", "compliance"].includes(
    session.portal,
  );

  return {
    generatedAt: new Date().toISOString(),
    organization: organizationFor(session),
    platform: {
      region: "UAE",
      markets: ["Dubai Marina / JLT", "Business Bay", "Downtown"],
      connectedAssets:
        isInternalSession(session) || isOperationsSession(session)
          ? scopedPublisherAssets.length
          : inventoryCount,
      activeDeals: scopedDeals.length,
      liveEdgeNodes,
      evidenceCoverage,
    },
    deals: scopedDeals,
    orders: scopedOrders,
    publisher: {
      projectedRevenue: scopedPublisherAssets.reduce(
        (sum, asset) => sum + asset.revenue,
        0,
      ),
      occupancy: averageOccupancy,
      fillRate: averageOccupancy ? Math.min(100, averageOccupancy + 6) : 0,
      payoutDue: scopedSettlements.reduce(
        (sum, settlement) => sum + settlement.net,
        0,
      ),
      assets: scopedPublisherAssets,
      opportunities: publisherOpportunities,
    },
    edge: {
      healthy: liveEdgeNodes,
      attention: scopedEdgeNodes.filter((node) => node.status === "Attention")
        .length,
      offlineSafe: scopedEdgeNodes.filter(
        (node) => node.status === "Offline safe",
      ).length,
      commandsPending: scopedEdgeNodes.filter(
        (node) =>
          node.nextAction.toLowerCase().includes("queued") ||
          node.nextAction.toLowerCase().includes("requested"),
      ).length,
      nodes: scopedEdgeNodes,
    },
    measure: {
      evidenceCoverage,
      unresolved: unresolvedEvidence,
      ladder: scopedEvidence,
    },
    commerce: {
      interactions: scopedCommerce.reduce(
        (sum, journey) => sum + journey.interactions,
        0,
      ),
      conversions: scopedCommerce.reduce(
        (sum, journey) => sum + journey.conversions,
        0,
      ),
      attributedRevenue: scopedCommerce.reduce(
        (sum, journey) => sum + journey.revenue,
        0,
      ),
      journeys: scopedCommerce,
    },
    transactions: {
      creatives: scopedCreatives,
      approvals: scopedApprovals,
      bookings: scopedBookings,
      settlements: scopedSettlements,
      checkout: {
        mediaCost: checkoutMediaCost,
        platformFee: checkoutPlatformFee,
        measurementFees: checkoutMeasurementFees,
        paymentFees: 0,
        tax: checkoutTax,
        total:
          checkoutMediaCost +
          checkoutPlatformFee +
          checkoutMeasurementFees +
          checkoutTax,
        currency: "AED",
        paymentMode: "Reference authorization",
      },
    },
    trust: {
      minimalUse: [
        {
          id: "MUC-01",
          commitment: "Purpose limitation",
          state: "Enforced",
          detail:
            "Workspace data is used only for the requested ScreenOS workflow.",
        },
        {
          id: "MUC-02",
          commitment: "Data minimization",
          state: "Enforced",
          detail:
            "Commerce journeys default to anonymous sessions and aggregate evidence.",
        },
        {
          id: "MUC-03",
          commitment: "Minimal identity",
          state: "Enforced",
          detail:
            "Persistent person-level identity is not required for core media planning, delivery, or evidence.",
        },
        {
          id: "MUC-04",
          commitment: "Sensitive inference restrictions",
          state: "Disabled",
          detail:
            "Protected-class and sensitive-trait inference are outside the default ScreenOS purpose.",
        },
        {
          id: "MUC-05",
          commitment: "No unapproved biometric use",
          state: "Locked off",
          detail:
            "Facial recognition and biometric identification require separate legal, technical, and contractual review.",
        },
        {
          id: "MUC-06",
          commitment: "Minimal model-training use",
          state: "Locked off",
          detail:
            "Customer content and operational data are not used for model training without explicit governed authority.",
        },
        {
          id: "MUC-07",
          commitment: "Minimal agent authority",
          state: "Enforced",
          detail:
            "Agents receive only the tools, scope, spend, geography, inventory, and action authority required for the task.",
        },
        {
          id: "MUC-08",
          commitment: "Minimal retention",
          state: "Configured",
          detail:
            "Operational records declare purpose, owner, retention period, expiry, and deletion workflow.",
        },
        {
          id: "MUC-09",
          commitment: "Minimal partner sharing",
          state: "Enforced",
          detail:
            "Only purpose-required fields and aggregate outputs are shared with authorized partners.",
        },
        {
          id: "MUC-10",
          commitment: "Reversibility and kill switches",
          state: "Enforced",
          detail:
            "Autonomous and operational actions declare reversibility; high-risk automation remains stoppable.",
        },
        {
          id: "MUC-11",
          commitment: "Confidence thresholds",
          state: "Enforced",
          detail:
            "Modeled recommendations expose confidence and fall back to review below the policy threshold.",
        },
        {
          id: "MUC-12",
          commitment: "Human escalation",
          state: "Enforced",
          detail:
            "Spend, publication, activation, compliance uncertainty, and critical policy changes escalate to authorized people.",
        },
        {
          id: "MUC-13",
          commitment: "Publisher telemetry boundaries",
          state: "Configured",
          detail:
            "Device and venue telemetry is limited to health, playback, maintenance, evidence, and agreed revenue operations.",
        },
        {
          id: "MUC-14",
          commitment: "Advertiser-data boundaries",
          state: "Configured",
          detail:
            "Advertiser CRM, commerce, and outcome data remains scoped to the authorized campaign and measurement purpose.",
        },
        {
          id: "MUC-15",
          commitment: "Partner onward-use restrictions",
          state: "Configured",
          detail:
            "Recipients may not reuse ScreenOS data, identity, evidence, or model outputs outside the agreed purpose.",
        },
      ],
      security: [
        {
          id: "SEC-01",
          control: "Organization boundary",
          state: "Enforced locally",
          detail:
            "Reads and mutations are scoped from the verified session organization and resource relationship.",
        },
        {
          id: "SEC-02",
          control: "Role authorization",
          state: "Enforced locally",
          detail:
            "High-risk actions use server-side role gates, not hidden buttons alone.",
        },
        {
          id: "SEC-03",
          control: "Durable authority audit",
          state: "Enforced locally",
          detail: "Decisions and actors persist in the ScreenOS state store.",
        },
        {
          id: "SEC-04",
          control: "Session lifecycle",
          state: "Enforced locally",
          detail:
            "Signed sessions use server-side assignment validation, rotation, revocation, absolute expiry, and idle timeout.",
        },
        {
          id: "SEC-05",
          control: "Mutation protection",
          state: "Enforced locally",
          detail:
            "Cross-site mutations are blocked, JSON is required, and high-risk actions require idempotency keys.",
        },
        {
          id: "SEC-06",
          control: "Abuse resistance",
          state: "Enforced locally",
          detail:
            "Login and API request rate limits reduce credential and application-layer abuse.",
        },
        {
          id: "SEC-07",
          control: "Browser and API headers",
          state: "Enforced locally",
          detail:
            "Frame, MIME, referrer, origin isolation, permissions, cache, and API CSP policies are emitted.",
        },
        {
          id: "SEC-08",
          control: "Supply-chain delay",
          state: "Enforced in workspace",
          detail:
            "New packages must meet the declared minimum release age before installation.",
        },
        {
          id: "SEC-09",
          control: "MFA, SSO, and SCIM",
          state: "Commissioning required",
          detail:
            "Requires a production identity provider, tenant policy, recovery controls, and lifecycle integration.",
        },
        {
          id: "SEC-10",
          control: "TLS, KMS, WAF, SIEM, backups",
          state: "Commissioning required",
          detail:
            "Requires hosted infrastructure, managed keys, edge protection, telemetry, restoration testing, and incident operations.",
        },
      ],
      dataInventory: [
        {
          source: "CMS and Edge telemetry",
          purpose: "Playback and health evidence",
          identity: "Device and asset IDs",
          retention: "365 days",
          sharing: "Authorized workspace and publisher",
        },
        {
          source: "Commerce interactions",
          purpose: "Journey and outcome measurement",
          identity: "Anonymous session by default",
          retention: "90 days",
          sharing: "Advertiser aggregate reports",
        },
        {
          source: "Campaign and transaction records",
          purpose: "Booking, activation, audit, settlement",
          identity: "Authorized user and organization",
          retention: "7 years reference policy",
          sharing: "Authorized buyer, publisher, finance",
        },
      ],
      requests: scopedTrustRequests,
      aiTerms: aiTermsFor(session),
    },
    reports: {
      templates: [
        {
          id: "report-campaign",
          name: "Campaign performance",
          scope:
            "Delivery, spend, pacing, assets, creative and recommendations",
          formats: ["PDF", "CSV"],
        },
        {
          id: "report-evidence",
          name: "Proof and evidence",
          scope:
            "Playback, health, opportunity, interaction and outcome methodology",
          formats: ["PDF", "CSV"],
        },
        {
          id: "report-publisher",
          name: "Publisher revenue",
          scope: "Occupancy, bookings, fees, reconciliation and settlements",
          formats: ["PDF", "CSV"],
        },
        {
          id: "report-executive",
          name: "Executive summary",
          scope: "Objective, investment, reach, evidence, outcome and risk",
          formats: ["PDF"],
        },
      ],
      schedules: scopedReportSchedules,
    },
    workspace: {
      members: scopedTeamMembers,
      accessProfiles,
      securitySummary: {
        session: "Rotating signed perspective",
        authorization: "Role + organization + resource relationship",
        mutation: "Origin + JSON + idempotency + rate limit",
        productionBoundary:
          "IdP, KMS, TLS, WAF, SIEM, backups, DAST and penetration test remain commissioning gates",
      },
      integrations: [
        {
          id: "integration-cms",
          name: "CMS connectors",
          category: "Activation",
          status: "Sandbox adapters",
          detail: "Broadsign, Scala, and ORKIVA Edge reference states",
          owner: "Operations / NOC",
          boundary: "Provider credentials and certification required",
        },
        {
          id: "integration-measure",
          name: "Measurement providers",
          category: "Evidence",
          status: "Methodology declared",
          detail: "Footfall, reach/frequency, and outcome evidence contracts",
          owner: "Campaign Manager",
          boundary: "Provider validation and data agreements required",
        },
        {
          id: "integration-commerce",
          name: "CRM / CDP / POS",
          category: "Commerce",
          status: "Reference handoff",
          detail: "Consent-gated conversion and aggregate outcome flow",
          owner: "Campaign Manager",
          boundary: "Customer systems and consent implementation required",
        },
        {
          id: "integration-programmatic",
          name: "OpenRTB / OpenDirect",
          category: "Exchange",
          status: "Roadmap",
          detail:
            "PMP, programmatic guaranteed, and automated direct workflows",
          owner: "ORKIVA Admin",
          boundary: "SSP, DSP, contracts, and conformance required",
        },
        {
          id: "integration-identity",
          name: "Identity provider",
          category: "Security",
          status: "Not commissioned",
          detail: "SSO, MFA, SCIM, sessions, and reauthentication",
          owner: "ORKIVA Admin",
          boundary: "Production IdP tenant required",
        },
        {
          id: "integration-payments",
          name: "Payment and payout",
          category: "Finance",
          status: "Not commissioned",
          detail: "Cards, bank transfer, invoice, tax, refund, and settlement",
          owner: "Publisher Finance",
          boundary: "Licensed providers and finance controls required",
        },
      ],
    },
    support: {
      tickets: scopedSupportTickets,
      queue: {
        approvals: scopedApprovals.filter((item) => item.status === "Pending")
          .length,
        edgeIncidents: scopedEdgeNodes.filter(
          (item) => item.status !== "Healthy",
        ).length,
        privacyRequests: scopedTrustRequests.filter(
          (item) => item.status === "Open",
        ).length,
        financeHolds: scopedSettlements.filter(
          (item) => item.status === "On hold",
        ).length,
      },
    },
    control: {
      autonomy: canViewPolicyControl ? "Assisted" : "Role restricted",
      killSwitch: canViewPolicyControl ? "Armed" : "Not disclosed",
      policies: canViewPolicyControl ? policies : [],
      audit: scopedAudit,
    },
  };
};

/**
 * The older workspace kept its own deals, checkout, bookings, payouts and screen
 * list. On the live site the marketplace does all of that, so these old actions
 * only run in the reference build. Reading, AI plans, ad drafts, preferences,
 * onboarding and support still work.
 */
const RETIRED_OUTSIDE_REFERENCE = [
  /^\/screenos\/deals\//, /^\/screenos\/orders\//, /^\/screenos\/bookings\//, /^\/screenos\/settlements\//,
  /^\/screenos\/publisher\/assets/, /^\/screenos\/approvals\//, /^\/screenos\/edge\//, /^\/screenos\/policies\//,
  /^\/screenos\/workspace\//,
];
router.use((req, res, next) => {
  if (process.env.ORKIVA_REFERENCE_BUILD === "true" || req.method === "GET") return next();
  if (!RETIRED_OUTSIDE_REFERENCE.some((pattern) => pattern.test(req.path))) return next();
  return res.status(410).json({
    error: "This moved. Book screens from the screen map, pay from Pay and invoices, list screens from My screens, and invite colleagues from Team.",
    code: "MOVED_TO_MARKETPLACE",
  });
});

router.get("/screenos", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  const publisherInventory = await publisherInventoryFor(session);
  return res.json({
    ...screenosState(session, publisherInventory),
    access: {
      organizationId: session.organizationId,
      organizationName: session.organizationName,
      role: session.role,
      portal: session.portal,
    },
  });
});

const defaultPreferences = (
  organizationName: string,
): WorkspacePreferences => ({
  workspaceName: organizationName,
  primaryMarket: "United Arab Emirates",
  requireVerifiedEvidence: true,
  confidence: "balanced",
  notifications: {
    campaignHealth: true,
    evidenceBundles: true,
    weeklyDigest: false,
  },
});

router.get("/screenos/preferences", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (!databaseConfigured())
    return res.json({
      preferences: defaultPreferences(session.organizationName),
      persistence: "reference-memory",
    });
  const preferences = await getPreferences(session);
  return res.json({
    preferences: preferences ?? defaultPreferences(session.organizationName),
    persistence: "postgresql",
  });
});

router.put("/screenos/preferences", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (!databaseConfigured())
    return res.status(503).json({
      error: "Saving workspace preferences requires PostgreSQL",
      code: "DATABASE_REQUIRED",
    });
  const workspaceName = boundedText(req.body?.workspaceName, 2, 160);
  const primaryMarket = boundedText(req.body?.primaryMarket, 2, 120);
  const confidence = req.body?.confidence;
  const notifications = req.body?.notifications;
  if (
    !workspaceName ||
    !primaryMarket ||
    !["conservative", "balanced", "exploratory"].includes(confidence) ||
    typeof req.body?.requireVerifiedEvidence !== "boolean" ||
    !notifications ||
    typeof notifications.campaignHealth !== "boolean" ||
    typeof notifications.evidenceBundles !== "boolean" ||
    typeof notifications.weeklyDigest !== "boolean"
  )
    return res.status(400).json({
      error: "Fill in the workspace name, the main market and every preference.",
      code: "PREFERENCES_INVALID",
    });
  const preferences: WorkspacePreferences = {
    workspaceName,
    primaryMarket,
    requireVerifiedEvidence: req.body.requireVerifiedEvidence,
    confidence,
    notifications: {
      campaignHealth: notifications.campaignHealth,
      evidenceBundles: notifications.evidenceBundles,
      weeklyDigest: notifications.weeklyDigest,
    },
  };
  return res.json(await savePreferences(session, preferences));
});

router.get("/screenos/ai/plans", async (req, res) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "Client Approver",
    "AI Administrator",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  if (!databaseConfigured())
    return res.json({ plans: [], persistence: "reference-memory" });
  return res.json({
    plans: await listPlans(session),
    persistence: "postgresql",
  });
});

router.post("/screenos/ai/plans", async (req, res) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  if (!databaseConfigured())
    return res.status(503).json({
      error: "Saving planner drafts requires PostgreSQL",
      code: "DATABASE_REQUIRED",
    });
  const objective = boundedText(req.body?.objective, 2, 800);
  const market = boundedText(req.body?.market, 2, 120);
  const audience = boundedText(req.body?.audience, 2, 160);
  const flight = boundedText(req.body?.flight, 2, 120);
  const budget = Number(req.body?.budget);
  if (
    !objective ||
    !market ||
    !audience ||
    !flight ||
    !Number.isFinite(budget) ||
    budget < 500 ||
    budget > 10_000_000
  )
    return res.status(400).json({
      error: "Fill in the objective, market, audience, dates and budget.",
      code: "AI_BRIEF_INVALID",
    });
  return res.status(201).json(
    await savePlanDraft(session, {
      objective,
      market,
      audience,
      flight,
      budget,
    }),
  );
});

router.post("/screenos/ai/plans/:id/approve", async (req, res) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "Client Approver",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  if (!databaseConfigured())
    return res.status(503).json({
      error: "Approving planner output requires PostgreSQL",
      code: "DATABASE_REQUIRED",
    });
  const optionId =
    typeof req.body?.optionId === "string" && req.body.optionId.trim()
      ? req.body.optionId.trim().slice(0, 120)
      : undefined;
  const outcome = await approvePlan(session, requireId(req.params.id), optionId);
  if (!outcome.ok && outcome.reason === "not_found")
    return res.status(404).json({
      error: "That plan wasn't found in your organization.",
      code: "PLAN_NOT_FOUND",
    });
  if (!outcome.ok)
    return res.status(422).json({
      error:
        outcome.reason === "option_required"
          ? "Choose which plan option you are approving"
          : "That option is not part of this plan",
      code: outcome.reason === "option_required" ? "PLAN_OPTION_REQUIRED" : "PLAN_OPTION_NOT_FOUND",
    });
  return res.json(outcome.plan);
});

router.post("/screenos/ai/plan", async (req, res) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "AI Administrator",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  const inspected = inspectAiInput({
    objective:
      typeof req.body?.objective === "string" ? req.body.objective : "",
    market: typeof req.body?.market === "string" ? req.body.market : "",
    audience: typeof req.body?.audience === "string" ? req.body.audience : "",
    flight: typeof req.body?.flight === "string" ? req.body.flight : "",
  });
  if (!inspected.ok)
    return res
      .status(422)
      .json({ error: inspected.message, code: inspected.code });
  const { objective, market, audience, flight } = inspected.values;
  const budget = Number(req.body?.budget);
  if (
    objective.length < 12 ||
    objective.length > 800 ||
    market.length < 2 ||
    market.length > 120 ||
    audience.length > 160 ||
    flight.length > 120 ||
    !Number.isFinite(budget) ||
    budget < 500 ||
    budget > 10_000_000
  )
    return res.status(400).json({
      error:
        "Fill in the objective, market, audience, dates and budget.",
      code: "AI_BRIEF_INVALID",
    });
  const confidence = budget >= 20_000 ? 92 : 86;
  const projectedReach = Math.round(Math.min(1_250_000, budget * 18.15));
  const plan = {
    requestId: `ai-plan-${randomUUID()}`,
    generatedAt: new Date().toISOString(),
    policy: {
      version: "ORKIVA AI Policy 1.1 / MUC 1.0",
      mode: "Copilot",
      confidenceFloor: 75,
      dataUse:
        "Brief and indexed aggregate inventory only; prompt not retained",
      toolAuthority: [
        "read inventory index",
        "calculate allocation",
        "draft strategy",
      ],
    },
    strategy: {
      name: `${market} intent and evidence mix`,
      narrative: `Prioritize verified venue and destination inventory in ${market}, protect frequency, and reserve a measured test allocation for the strongest contextual window.`,
      confidence,
      projectedReach,
      frequency: budget >= 20_000 ? 2.6 : 2.2,
      inventory: [
        {
          id: "asset-001",
          name: "Marina Promenade — North",
          allocation: 40,
          daypart: "18:00–23:00",
          evidence: "Playback + screen health + QR",
        },
        {
          id: "asset-002",
          name: "Business Bay Tower 04",
          allocation: 32,
          daypart: "07:30–10:00",
          evidence: "Playback + opportunity to see",
        },
        {
          id: "asset-004",
          name: "JLT Fitness Cluster",
          allocation: 28,
          daypart: "16:00–21:00",
          evidence: "Playback + contextual footfall",
        },
      ],
    },
    dataSources: [
      {
        source: "ORKIVA availability index",
        freshness: "< 90 seconds",
        use: "Open slots and publisher floors",
      },
      {
        source: "Screen Passport telemetry",
        freshness: "8–18 minutes",
        use: "Uptime and evidence capability",
      },
      {
        source: "Aggregate venue footfall panel",
        freshness: "1 day",
        use: "Modeled opportunity weighting",
      },
    ],
    assumptions: [
      "Reach and frequency are modeled estimates, not observed delivery.",
      `The selected flight remains available when the human confirms booking.`,
      `Audience label '${audience || "broad contextual audience"}' is used for aggregate contextual fit only.`,
    ],
    risks: [
      "Premium inventory can change before checkout.",
      "Outcome attribution depends on a commissioned evidence provider and agreed methodology.",
    ],
    alternatives: [
      {
        name: "Efficiency-weighted JLT mix",
        impact: "Estimated 14% lower media cost",
        tradeoff:
          "Lower premium-destination coverage and slightly lower modeled reach",
      },
    ],
    controls: [
      "No inventory reserved",
      "No spend approved",
      "No personal data requested",
      "Publisher floors respected",
      "Named human approval required",
    ],
    execution:
      "Deterministic reference copilot; external model provider not commissioned",
  };
  if (databaseConfigured()) {
    const brief: PlannerBrief = { objective, market, audience, flight, budget };
    await saveGeneratedPlan(session, brief, plan);
  }
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor: session.role,
    action: `Generated governed strategy for ${market}`,
    result: `${confidence}% confidence · no material action`,
    authority: "Recommend and draft only",
    reversible: true,
  });
  await persistState();
  return res.json(plan);
});

router.post("/screenos/deals/:id/approve", async (req, res) => {
  const actor = authorize(req, res, [
    "Campaign Manager",
    "Client Approver",
    "ORKIVA Admin",
  ]);
  if (!actor) return;
  const id = requireId(req.params.id);
  if (!requireResourceAccess(req, res, id)) return;
  const deal = deals.find((item) => item.id === id);
  if (!deal) return res.status(404).json({ error: "Deal not found" });
  if (!deal.approvalRequired)
    return res.status(409).json({ error: "Deal does not require approval" });
  deal.status = "Approved";
  deal.approvalRequired = false;
  const order = orders.find((item) => item.dealId === id);
  if (order) {
    order.state = "Reserved";
    order.activation = "Creative approval pending";
  }
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Approved ${id}`,
    result: "Reservation authorized",
    authority: "Human approval",
    reversible: true,
  });
  await persistState();
  return res.json({ deal, order });
});

router.post("/screenos/edge/:id/diagnose", async (req, res) => {
  const actor = authorize(req, res, ["Operations / NOC", "ORKIVA Admin"]);
  if (!actor) return;
  const id = requireId(req.params.id);
  if (!requireResourceAccess(req, res, id)) return;
  const node = edgeNodes.find((item) => item.id === id);
  if (!node) return res.status(404).json({ error: "Edge node not found" });
  node.nextAction = "Diagnostics requested";
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Requested diagnostics for ${id}`,
    result: "Command queued",
    authority: "Edge operations",
    reversible: false,
  });
  await persistState();
  return res
    .status(202)
    .json({ commandId: `cmd-${Date.now()}`, node, state: "Queued" });
});

router.post("/screenos/policies/:id/toggle", async (req, res) => {
  const actor = authorize(req, res, ["AI Administrator", "ORKIVA Admin"]);
  if (!actor) return;
  const id = requireId(req.params.id);
  const policy = policies.find((item) => item.id === id);
  if (!policy) return res.status(404).json({ error: "Policy not found" });
  if (policy.risk === "Critical")
    return res.status(403).json({
      error:
        "Critical policy changes require owner reauthentication and cannot be changed from this surface",
    });
  policy.enabled = !policy.enabled;
  policy.lastChange = `${actor} · Just now`;
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `${policy.enabled ? "Enabled" : "Disabled"} ${policy.name}`,
    result: "Policy updated",
    authority: "Organization policy",
    reversible: true,
  });
  await persistState();
  return res.json(policy);
});

router.post("/screenos/creatives/:id/precheck", async (req, res) => {
  const actor = authorize(req, res, [
    "Campaign Manager",
    "Creative / Designer",
    "ORKIVA Admin",
  ]);
  if (!actor) return;
  const id = requireId(req.params.id);
  if (!requireResourceAccess(req, res, id)) return;
  const creative = creatives.find((item) => item.id === id);
  if (!creative) return res.status(404).json({ error: "Creative not found" });
  creative.aiPrecheck = "Passed";
  creative.aiScore = Math.max(creative.aiScore, 94);
  creative.compliance = "No blocking flags";
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Ran AI pre-check for ${creative.name}`,
    result: "Human and publisher approval still required",
    authority: "Analyze only",
    reversible: true,
  });
  await persistState();
  return res.json(creative);
});

router.post("/screenos/creatives", async (req, res) => {
  const actor = authorize(req, res, [
    "Campaign Manager",
    "Creative / Designer",
    "ORKIVA Admin",
  ]);
  if (!actor) return;
  const session = getSessionClaims(req)!;
  const inspected = inspectAiInput({
    campaign: typeof req.body?.campaign === "string" ? req.body.campaign : "",
    name: typeof req.body?.name === "string" ? req.body.name : "",
    prompt: typeof req.body?.prompt === "string" ? req.body.prompt : "",
    locale: typeof req.body?.locale === "string" ? req.body.locale : "English",
    format:
      typeof req.body?.format === "string"
        ? req.body.format
        : "Landscape / 10 sec",
  });
  if (!inspected.ok)
    return res
      .status(422)
      .json({ error: inspected.message, code: inspected.code });
  const { campaign, name, prompt, locale, format } = inspected.values;
  if (
    campaign.length < 2 ||
    campaign.length > 160 ||
    name.length < 2 ||
    name.length > 160 ||
    prompt.length < 10 ||
    prompt.length > 800 ||
    locale.length > 80 ||
    format.length > 120
  )
    return res.status(400).json({
      error: "Give the campaign, the ad's name and a prompt of 10 to 800 characters.",
      code: "AI_CREATIVE_INPUT_INVALID",
    });
  const creative = {
    id: `creative-${Date.now()}`,
    campaign,
    name,
    locale,
    format,
    aiPrecheck: "Not run",
    aiScore: 0,
    advertiserApproval: "Pending",
    publisherApproval: "Pending",
    compliance: "Pre-check required",
    checksum: `draft:${Date.now().toString(16)}`,
  };
  const approval = {
    id: `approval-creative-${Date.now()}`,
    kind: "Creative",
    subjectId: creative.id,
    subject: creative.name,
    requiredRole: "Publisher Operations",
    assignee: "Publisher operations queue",
    status: "Pending",
    due: "Before activation",
    reason: "Venue and content acceptance",
  };
  boundedUnshift(creatives, creative);
  boundedUnshift(approvals, approval);
  resourceScopes[creative.id] = {
    advertiserOrganizationId: session.organizationId,
    ...(session.portal === "agency"
      ? { agencyOrganizationId: session.organizationId }
      : {}),
  };
  resourceScopes[approval.id] = resourceScopes[creative.id]!;
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Created governed creative variant ${creative.name}`,
    result: "AI pre-check and approvals required",
    authority: "Creative authoring",
    reversible: true,
  });
  await persistState();
  return res.status(201).json({
    ...creative,
    generation: "Reference variant",
    promptStored: false,
  });
});

router.post("/screenos/approvals/:id/decide", async (req, res) => {
  const id = requireId(req.params.id);
  const approval = approvals.find((item) => item.id === id);
  if (!approval)
    return res.status(404).json({ error: "Approval task not found" });
  const actor = authorize(req, res, [approval.requiredRole, "ORKIVA Admin"]);
  if (!actor) return;
  if (!requireResourceAccess(req, res, id)) return;
  const decision = req.body?.decision;
  if (decision !== "Approved" && decision !== "Rejected")
    return res
      .status(400)
      .json({ error: "Decision must be Approved or Rejected" });
  if (
    decision === "Rejected" &&
    (typeof req.body?.reason !== "string" || req.body.reason.trim() === "")
  )
    return res.status(400).json({ error: "A rejection reason is required" });
  approval.status = decision;
  approval.reason =
    decision === "Rejected" ? req.body.reason.trim() : approval.reason;
  if (approval.kind === "Creative") {
    const creative = creatives.find((item) => item.id === approval.subjectId);
    if (creative) creative.publisherApproval = decision;
  }
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `${decision} ${APPROVAL_SUBJECTS[approval.kind] ?? `the ${approval.kind.toLowerCase()}`}`,
    result: approval.subject,
    authority: approval.requiredRole,
    reversible: decision === "Approved",
  });
  await persistState();
  return res.json(approval);
});

router.post("/screenos/orders/:id/checkout", async (req, res) => {
  const actor = authorize(req, res, [
    "Campaign Manager",
    "Client Approver",
    "ORKIVA Admin",
  ]);
  if (!actor) return;
  const id = requireId(req.params.id);
  if (!requireResourceAccess(req, res, id)) return;
  const order = orders.find((item) => item.id === id);
  if (!order) return res.status(404).json({ error: "Order not found" });
  const deal = deals.find((item) => item.id === order.dealId);
  const booking = bookings.find((item) => item.orderId === id);
  const relevantApprovals = approvals.filter(
    (item) =>
      item.subjectId === order.dealId || item.subjectId === booking?.creativeId,
  );
  const blockers = [
    ...(deal?.approvalRequired ? ["Deal approval"] : []),
    ...relevantApprovals
      .filter((item) => item.status !== "Approved")
      .map((item) => `${item.kind} approval`),
  ];
  if (blockers.length)
    return res.status(409).json({ error: "Checkout is blocked", blockers });
  const session = getSessionClaims(req)!;
  let payment;
  try {
    payment = await authorizePayment({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      organizationId: session.organizationId,
    });
  } catch (error) {
    const code =
      error instanceof Error && "code" in error
        ? String(error.code)
        : "PAYMENT_PROVIDER_ERROR";
    return res
      .status(code === "PAYMENT_PROVIDER_NOT_CONFIGURED" ? 503 : 502)
      .json({
        error:
          error instanceof Error
            ? error.message
            : "Payment authorization failed",
        code,
      });
  }
  order.state = "Confirmed";
  order.payment = payment.live
    ? `Authorized / ${payment.reference}`
    : "Authorized (reference)";
  order.activation = "Ready for operations";
  if (booking) {
    booking.status = "Confirmed";
    booking.activation = "Ready";
  }
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Authorized checkout for ${id}`,
    result: "Booking confirmed",
    authority: payment.live
      ? `Live payment / ${payment.provider}`
      : "Reference transaction",
    reversible: true,
  });
  await persistState();
  return res.json({
    order,
    booking,
    paymentMode: payment.live ? payment.provider : "Reference authorization",
    providerReference: payment.reference,
    charged: payment.live,
  });
});

router.post("/screenos/bookings/:id/activate", async (req, res) => {
  const actor = authorize(req, res, ["Operations / NOC", "ORKIVA Admin"]);
  if (!actor) return;
  const id = requireId(req.params.id);
  if (!requireResourceAccess(req, res, id)) return;
  const booking = bookings.find((item) => item.id === id);
  if (!booking) return res.status(404).json({ error: "Booking not found" });
  const order = orders.find((item) => item.id === booking.orderId);
  if (
    booking.status !== "Confirmed" ||
    !order?.payment.startsWith("Authorized")
  )
    return res.status(409).json({
      error:
        "Activation requires a confirmed booking and authorized payment state",
    });
  booking.status = "Live";
  booking.activation = "Active";
  order.state = "Active";
  order.activation = "Live on verified inventory";
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Activated ${id}`,
    result: "Evidence collection started",
    authority: "Operations activation",
    reversible: true,
  });
  await persistState();
  return res.json({ booking, order });
});

router.post("/screenos/settlements/:id/release", async (req, res) => {
  const actor = authorize(req, res, ["Publisher Finance", "ORKIVA Admin"]);
  if (!actor) return;
  const id = requireId(req.params.id);
  if (!requireResourceAccess(req, res, id)) return;
  const settlement = settlements.find((item) => item.id === id);
  if (!settlement)
    return res.status(404).json({ error: "Settlement not found" });
  if (
    settlement.status !== "Ready" ||
    settlement.evidenceStatus !== "Reconciled"
  )
    return res.status(409).json({
      error: "Settlement requires reconciled evidence and Ready status",
    });
  const session = getSessionClaims(req)!;
  let transfer;
  try {
    transfer = await transferSettlement({
      settlementId: settlement.id,
      amount: settlement.net,
      currency: "AED",
      organizationId: session.organizationId,
    });
  } catch (error) {
    const code =
      error instanceof Error && "code" in error
        ? String(error.code)
        : "PAYMENT_PROVIDER_ERROR";
    return res
      .status(code === "PAYMENT_PROVIDER_NOT_CONFIGURED" ? 503 : 502)
      .json({
        error:
          error instanceof Error ? error.message : "Settlement transfer failed",
        code,
      });
  }
  settlement.status = "Released";
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Released ${id}`,
    result: `Net ${settlement.net} AED`,
    authority: transfer.live
      ? `Publisher finance / ${transfer.provider}`
      : "Publisher finance / reference",
    reversible: false,
  });
  await persistState();
  return res.json({
    settlement,
    paymentMode: transfer.live ? transfer.provider : "Reference settlement",
    providerReference: transfer.reference,
    transferred: transfer.live,
  });
});

router.post("/screenos/onboarding", async (req, res) => {
  const session = requireSession(req, res);
  if (!session) return;
  const allowedRoles = [
    "Campaign Manager",
    "Advertiser — Individual / SMB",
    "Advertiser — Brand",
    "Advertiser — Enterprise",
    "Agency Administrator",
    "Publisher / Media Owner",
    "Publisher Administrator",
    "Venue Owner / Partner",
    "Internal ORKIVA Admin",
    "ORKIVA Platform Administrator",
    "Super Admin",
  ];
  if (!allowedRoles.includes(session.role))
    return res.status(403).json({
      error: "Organization owner or administrator authority is required",
      code: "ROLE_FORBIDDEN",
    });
  const actor = session.role;
  const profile = organizationFor(session);
  const allowed = [
    "companyName",
    "accountType",
    "market",
    "industry",
    "currency",
    "timezone",
    "language",
    "aiAutonomy",
    "approvalPolicy",
  ] as const;
  for (const field of allowed) {
    const value = req.body?.[field];
    if (value === undefined) continue;
    const normalized = boundedText(value, 1, 240);
    if (!normalized)
      return res.status(400).json({
        error: `${ONBOARDING_FIELD_NAMES[field] ?? field} must be plain text of 1 to 240 characters.`,
        code: "ONBOARDING_FIELD_INVALID",
      });
    profile[field] = normalized;
  }
  if (req.body?.teamInvites !== undefined) {
    if (
      !Number.isInteger(req.body.teamInvites) ||
      req.body.teamInvites < 0 ||
      req.body.teamInvites > 10_000
    )
      return res.status(400).json({
        error: "The number of colleagues to invite must be a whole number from 0 to 10,000.",
        code: "ONBOARDING_FIELD_INVALID",
      });
    profile.teamInvites = req.body.teamInvites;
  }
  if (req.body?.complete === true) {
    profile.onboardingStatus = "Completed";
    profile.verificationStatus = "Pending KYB approval";
  }
  if (databaseConfigured()) {
    await getPool().query(
      `insert into organizations(id,name,slug,kind,status) values($1,$2,$3,$4,$5::organization_status)
      on conflict(id) do update set name=excluded.name,kind=excluded.kind,status=excluded.status,updated_at=now()`,
      [
        session.organizationId,
        profile.companyName,
        session.organizationId.replace(/^org-/, ""),
        profile.accountType.toLowerCase().replace(/[^a-z]+/g, "_") ||
          "customer",
        req.body?.complete === true ? "pending" : "active",
      ],
    );
  }
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action:
      req.body?.complete === true
        ? "Completed organization onboarding"
        : "Saved organization onboarding",
    result: profile.onboardingStatus,
    authority: "Organization setup",
    reversible: true,
  });
  await persistState();
  return res.json(profile);
});

router.post("/screenos/publisher/assets", async (req, res) => {
  const actor = authorize(req, res, ["Publisher Operations", "ORKIVA Admin"]);
  if (!actor) return;
  const session = getSessionClaims(req)!;
  const name = boundedText(req.body?.name, 2, 160);
  const location = boundedText(req.body?.location, 2, 240);
  const venue = boundedText(req.body?.venue ?? "", 0, 160);
  const category = boundedText(req.body?.category ?? "", 0, 80);
  const orientation = boundedText(req.body?.orientation ?? "", 0, 80);
  const resolution = boundedText(req.body?.resolution ?? "", 0, 80);
  const operatingHours = boundedText(req.body?.operatingHours ?? "", 0, 160);
  const restrictions = boundedText(req.body?.restrictions ?? "", 0, 1_000);
  if (
    !name ||
    !location ||
    [
      venue,
      category,
      orientation,
      resolution,
      operatingHours,
      restrictions,
    ].some((value) => value === null)
  )
    return res.status(400).json({
      error: "Asset fields exceed their permitted text boundaries",
      code: "ASSET_INPUT_INVALID",
    });
  const floor = Number(req.body?.floor);
  if (!Number.isFinite(floor) || floor <= 0 || floor > 100_000_000)
    return res
      .status(400)
      .json({ error: "A positive publisher floor is required" });
  const asset = {
    id: `asset-${Date.now()}`,
    name,
    network: organizationFor(session).companyName || session.organizationName,
    occupancy: 0,
    revenue: 0,
    status: "Verification pending",
    passport: 42,
    availability: "Not published",
    floor,
  };
  boundedUnshift(publisherAssets, asset);
  resourceScopes[asset.id] = {
    publisherOrganizationId: session.organizationId,
  };
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Created Screen Passport draft for ${asset.name}`,
    result: "Verification pending",
    authority: "Publisher inventory",
    reversible: true,
  });
  if (databaseConfigured()) {
    await getPool().query(
      `insert into inventory_sites(id,publisher_organization_id,name,venue,location,category,status,cpm,orientation,resolution,verified,capabilities)
      values($1,$2,$3,$4,$5,$6,'verification_pending',$7,$8,$9,false,$10::jsonb)`,
      [
        asset.id,
        session.organizationId,
        name,
        venue || organizationFor(session).companyName,
        location,
        category || "Uncategorized",
        floor,
        orientation || null,
        resolution || null,
        JSON.stringify(["Proof-of-play pending", "Screen Passport draft"]),
      ],
    );
  }
  await persistState();
  return res.status(201).json({
    ...asset,
    location,
    venue,
    category,
    orientation,
    resolution,
    operatingHours,
    restrictions,
  });
});

router.post("/screenos/publisher/assets/:id/publish", async (req, res) => {
  const actor = authorize(req, res, ["Compliance Reviewer", "ORKIVA Admin"]);
  if (!actor) return;
  const id = requireId(req.params.id);
  let asset = publisherAssets.find((item) => item.id === id);
  if (!asset && databaseConfigured()) {
    const session = getSessionClaims(req)!;
    const databaseAssets = await publisherInventoryFor(session);
    asset = databaseAssets.find((item) => item.id === id);
  }
  if (!asset)
    return res.status(404).json({ error: "Publisher asset not found" });
  asset.status = "Verified";
  asset.passport = 100;
  asset.availability = "Published";
  if (databaseConfigured()) {
    const updated = await getPool().query(
      "update inventory_sites set verified=true,status='available',published_at=now(),updated_at=now() where id=$1 returning id",
      [id],
    );
    if (!updated.rowCount)
      return res.status(409).json({
        error: "The database inventory record is missing",
        code: "INVENTORY_RECORD_MISSING",
      });
  }
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Published verified Screen Passport ${id}`,
    result: "Marketplace available",
    authority: "Inventory compliance",
    reversible: true,
  });
  await persistState();
  return res.json(asset);
});

router.post("/screenos/trust/requests", async (req, res) => {
  const actor = authorize(req, res, [
    "Campaign Manager",
    "Creative / Designer",
    "Client Approver",
    "Publisher Operations",
    "Publisher Finance",
    "Operations / NOC",
    "Compliance Reviewer",
    "AI Administrator",
    "ORKIVA Admin",
  ]);
  if (!actor) return;
  const session = getSessionClaims(req)!;
  const allowedTypes = [
    "Access report",
    "Export",
    "Correction",
    "Deletion review",
  ];
  const type = req.body?.type;
  if (!allowedTypes.includes(type))
    return res
      .status(400)
      .json({ error: "Choose the kind of request: access report, export, correction or deletion review." });
  const scope = boundedText(req.body?.scope, 2, 240);
  const detail = boundedText(req.body?.detail ?? "", 0, 4_000);
  if (!scope || detail === null)
    return res.status(400).json({
      error: "Say what the request covers in 2 to 240 characters, and keep the details to 4,000 characters or fewer.",
      code: "PRIVACY_REQUEST_INVALID",
    });
  const item = {
    id: `privacy-${Date.now()}`,
    type,
    scope,
    detail,
    requester: actor,
    status: "Open",
    createdAt: new Date().toISOString(),
    due: "Within 30 days",
    execution: "Reference workflow",
  };
  boundedUnshift(trustRequests, item);
  resourceScopes[item.id] = { organizationId: session.organizationId };
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Submitted ${type.toLowerCase()}`,
    result: item.id,
    authority: "Data rights workflow",
    reversible: true,
  });
  await persistState();
  return res.status(201).json(item);
});

router.post("/screenos/trust/ai-terms/accept", async (req, res) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "AI Administrator",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  const actor = session.role;
  const terms = aiTermsFor(session);
  if (req.body?.accepted !== true || req.body?.version !== terms.version)
    return res.status(400).json({
      error:
        "Accept the current AI Terms and Minimal-Use Commitment to continue.",
    });
  terms.status = "Accepted in reference workspace";
  terms.acceptedAt = new Date().toISOString();
  terms.acceptedBy = actor;
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Accepted ${terms.version}`,
    result: "Reference acceptance recorded",
    authority: "Organization governance",
    reversible: false,
  });
  await persistState();
  return res.json(terms);
});

router.post("/screenos/reports/schedules", async (req, res) => {
  const actor = authorize(req, res, [
    "Campaign Manager",
    "Client Approver",
    "Publisher Finance",
    "ORKIVA Admin",
  ]);
  if (!actor) return;
  const session = getSessionClaims(req)!;
  const name = boundedText(req.body?.name, 2, 160);
  const recipientsInput = boundedText(req.body?.recipients, 3, 1_000);
  const recipientList = recipientsInput
    ? recipientsInput
        .split(/[;,]/)
        .map((value) => value.trim())
        .filter(Boolean)
    : [];
  if (
    !name ||
    recipientList.length < 1 ||
    recipientList.length > 20 ||
    recipientList.some(
      (email) =>
        email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email),
    )
  )
    return res.status(400).json({
      error: "Give the report a name and 1 to 20 valid email addresses to send it to.",
      code: "REPORT_SCHEDULE_INVALID",
    });
  const reportType = boundedText(
    req.body?.reportType ?? "Campaign performance",
    2,
    120,
  );
  const cadence = boundedText(
    req.body?.cadence ?? "Weekly / Monday 08:00 GST",
    2,
    120,
  );
  if (!reportType || !cadence)
    return res.status(400).json({
      error: "The report type and how often it's sent can each be up to 120 characters.",
      code: "REPORT_SCHEDULE_INVALID",
    });
  const schedule = {
    id: `report-schedule-${Date.now()}`,
    name,
    reportType,
    cadence,
    recipients: recipientList.join(", "),
    status: "Active",
    nextRun: "Next scheduled window",
    delivery: "Reference email",
  };
  boundedUnshift(reportSchedules, schedule);
  resourceScopes[schedule.id] = { organizationId: session.organizationId };
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Scheduled report ${schedule.name}`,
    result: schedule.cadence,
    authority: "Reporting",
    reversible: true,
  });
  await persistState();
  return res.status(201).json(schedule);
});

router.post("/screenos/workspace/invites", async (req, res) => {
  // Outside the reference build, people join through emailed invitations
  // (POST /auth/invitations), which only ever grant the inviter's own kind of access.
  if (!referenceBuild)
    return res.status(410).json({
      error: "Invite colleagues from the Team page. They get an email to set their password.",
      code: "INVITES_MOVED",
    });
  const session = requireRoles(req, res, [
    "Organization Owner",
    "Agency Administrator",
    "Publisher Administrator",
    "Advertiser — Enterprise",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  const actor = session.role;
  const profile = organizationFor(session);
  const emailInput = boundedText(req.body?.email, 3, 254);
  const email = emailInput?.toLowerCase() ?? "";
  const requestedProfile =
    typeof req.body?.profileId === "string"
      ? accessProfiles.find((item) => item.id === req.body.profileId)
      : undefined;
  const role =
    requestedProfile?.roles[0] ??
    (typeof req.body?.role === "string" ? req.body.role.trim() : "");
  const allowedRoles = [
    "Organization Owner",
    "Campaign Manager",
    "Agency Administrator",
    "Publisher Administrator",
    "Creative / Designer",
    "Client Approver",
    "Compliance Reviewer",
    "Publisher Operations",
    "Publisher Finance",
    "Operations / NOC",
    "AI Administrator",
    "ORKIVA Admin",
  ];
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/u.test(email) ||
    !allowedRoles.includes(role)
  )
    return res
      .status(400)
      .json({ error: "A valid email and supported role are required" });
  if (teamMembers.some((item) => item.email === email))
    return res
      .status(409)
      .json({ error: "This email is already a workspace member or invitee" });
  const member = {
    id: `member-${Date.now()}`,
    name: email.split("@")[0] ?? "Invitee",
    email,
    role,
    roles: requestedProfile ? [...requestedProfile.roles] : [role],
    profile: requestedProfile?.name ?? "Custom profile",
    organization: profile.companyName,
    status: "Invited",
    lastActive: "Invitation pending",
  };
  boundedUnshift(teamMembers, member);
  resourceScopes[member.id] = { organizationId: session.organizationId };
  profile.teamInvites += 1;
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Invited ${email}`,
    result: role,
    authority: "Workspace administration",
    reversible: true,
  });
  if (databaseConfigured()) {
    const identityId = `usr-invite-${randomUUID()}`;
    const db = getPool();
    await db.query(
      `insert into identities(id,email,display_name,status) values($1,$2,$3,'invited')`,
      [identityId, email, member.name],
    );
    for (const assignedRole of member.roles)
      await db.query(
        `insert into memberships(organization_id,identity_id,portal,role,profile,status) values($1,$2,$3,$4,$5,'invited')`,
        [
          session.organizationId,
          identityId,
          portalForRole(assignedRole),
          assignedRole,
          member.profile,
        ],
      );
  }
  await persistState();
  return res.status(201).json({
    ...member,
    delivery: referenceBuild
      ? "Reference invitation"
      : "Pending commissioned email delivery",
  });
});

router.post("/screenos/workspace/members/:id/access", async (req, res) => {
  // Outside the reference build, people join through emailed invitations
  // (POST /auth/invitations), which only ever grant the inviter's own kind of access.
  if (!referenceBuild)
    return res.status(410).json({
      error: "Invite colleagues from the Team page. They get an email to set their password.",
      code: "INVITES_MOVED",
    });
  const session = requireRoles(req, res, [
    "Organization Owner",
    "Agency Administrator",
    "Publisher Administrator",
    "Advertiser — Enterprise",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  const id = requireId(req.params.id);
  if (!requireResourceAccess(req, res, id)) return;
  const member = teamMembers.find((item) => item.id === id);
  if (!member)
    return res.status(404).json({ error: "Workspace member not found" });
  const profileId =
    typeof req.body?.profileId === "string" ? req.body.profileId.trim() : "";
  const profile = accessProfiles.find((item) => item.id === profileId);
  if (!profile)
    return res.status(400).json({
      error: "Select a supported access profile",
      code: "PROFILE_INVALID",
    });
  const profileRoles: readonly string[] = profile.roles;
  if (
    member.email === session.email &&
    !profileRoles.includes("Organization Owner") &&
    session.role === "Organization Owner"
  )
    return res.status(409).json({
      error: "An organization owner cannot remove their own owner authority",
      code: "LAST_OWNER_PROTECTED",
    });
  member.profile = profile.name;
  member.roles = [...profile.roles];
  member.role = profile.roles[0];
  const warnings =
    profileRoles.includes("Client Approver") &&
    profileRoles.includes("Publisher Finance")
      ? [
          "This combined profile can approve and perform finance work. Require step-up authentication and review its audit monthly.",
        ]
      : [];
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor: session.role,
    action: `Assigned ${profile.name} to ${member.email}`,
    result: `${profile.roles.length} role perspectives`,
    authority: "Workspace access administration",
    reversible: true,
  });
  if (databaseConfigured()) {
    const identity = await getPool().query<{ id: string }>(
      "select id from identities where email=$1",
      [member.email],
    );
    if (identity.rows[0]) {
      await getPool().query(
        "delete from memberships where organization_id=$1 and identity_id=$2",
        [session.organizationId, identity.rows[0].id],
      );
      for (const assignedRole of profile.roles)
        await getPool().query(
          `insert into memberships(organization_id,identity_id,portal,role,profile,status) values($1,$2,$3,$4,$5,'invited')`,
          [
            session.organizationId,
            identity.rows[0].id,
            portalForRole(assignedRole),
            assignedRole,
            profile.name,
          ],
        );
    }
  }
  await persistState();
  return res.json({
    ...member,
    warnings,
    enforcement: "Effective on the member's next signed session rotation",
  });
});

router.post("/screenos/support/tickets", async (req, res) => {
  const actor = authorize(req, res, [
    "Organization Owner",
    "Campaign Manager",
    "Creative / Designer",
    "Client Approver",
    "Publisher Operations",
    "Publisher Finance",
    "Operations / NOC",
    "Compliance Reviewer",
    "AI Administrator",
    "ORKIVA Admin",
  ]);
  if (!actor) return;
  const session = getSessionClaims(req)!;
  const subject = boundedText(req.body?.subject, 2, 200);
  const detail = boundedText(req.body?.detail, 2, 4_000);
  const category = boundedText(req.body?.category ?? "Platform", 2, 80);
  if (!subject || !detail || !category)
    return res.status(400).json({
      error:
        "Give the ticket a subject of up to 200 characters and details of up to 4,000 characters.",
      code: "SUPPORT_TICKET_INVALID",
    });
  const ticket = {
    id: `ticket-${Date.now()}`,
    category,
    subject,
    detail,
    requester: actor,
    priority: req.body?.priority === "High" ? "High" : "Normal",
    status: "Open",
    createdAt: new Date().toISOString(),
    owner: "ORKIVA Support",
  };
  boundedUnshift(supportTickets, ticket);
  resourceScopes[ticket.id] = { organizationId: session.organizationId };
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Opened support ticket ${ticket.id}`,
    result: ticket.category,
    authority: "Support workflow",
    reversible: true,
  });
  await persistState();
  return res.status(201).json(ticket);
});

router.post("/screenos/support/tickets/:id/resolve", async (req, res) => {
  const actor = authorize(req, res, ["Operations / NOC", "ORKIVA Admin"]);
  if (!actor) return;
  const id = requireId(req.params.id);
  if (!requireResourceAccess(req, res, id)) return;
  const ticket = supportTickets.find((item) => item.id === id);
  if (!ticket)
    return res.status(404).json({ error: "Support ticket not found" });
  const resolution = boundedText(req.body?.resolution ?? "Resolved", 1, 2_000);
  if (!resolution)
    return res.status(400).json({
      error: "Keep the resolution to 2,000 characters or fewer.",
      code: "SUPPORT_RESOLUTION_INVALID",
    });
  ticket.status = "Resolved";
  ticket.owner = actor;
  appendAudit(req, {
    id: `audit-${Date.now()}`,
    time: "Just now",
    actor,
    action: `Resolved ${id}`,
    result: resolution,
    authority: "Support operations",
    reversible: true,
  });
  await persistState();
  return res.json(ticket);
});

export default router;
