import { useQuery } from "@tanstack/react-query";
import {
  useGetGridOverview,
  type GridOverview,
} from "@workspace/api-client-react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  FileCheck2,
  Gauge,
  Monitor,
  Radar,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  TriangleAlert,
  Users,
  Zap,
} from "lucide-react";
import { Link } from "wouter";
import { t, tf } from "@/lib/site-lang";
import { AccessDenied } from "@/components/portal-shell";
import { AiLearned } from "@/components/ai-learned";
import { GuardrailsSection } from "@/components/guardrails-section";
import { getScreenOS, type ScreenOSState } from "@/lib/screenos-client";
import {
  useWorkspace,
  type PortalId,
  type SessionIdentity,
} from "@/lib/workspace-context";

type Tone = "live" | "warning" | "neutral";

type PortalMetric = {
  label: string;
  value: string;
  delta: string;
  icon: typeof Gauge;
  tone?: Exclude<Tone, "neutral">;
};

type PortalConfig = {
  eyebrow: string;
  title: string;
  description: string;
  action: string;
  actionHref: string;
  metrics: PortalMetric[];
  boardTitle: string;
  boardEyebrow: string;
  boardHref: string;
  columns: string[];
  rows: string[][];
  intelligence: Array<{ title: string; detail: string; impact: string }>;
  queueTitle: string;
  queue: Array<{ title: string; detail: string; status: string; tone: Tone }>;
};

type PortalCopy = Pick<
  PortalConfig,
  | "eyebrow"
  | "title"
  | "description"
  | "action"
  | "actionHref"
  | "boardTitle"
  | "boardEyebrow"
  | "boardHref"
  | "queueTitle"
>;

const portalCopy: Record<PortalId, PortalCopy> = {
  advertiser: {
    eyebrow: "ADVERTISER / COMMAND CENTER",
    title: "Your ads.",
    description:
      "Campaigns, approvals, investment and evidence are limited to your verified organization.",
    action: "Build campaign",
    actionHref: "/planner",
    boardEyebrow: "CAMPAIGN PORTFOLIO",
    boardTitle: "Live campaign pulse",
    boardHref: "/campaigns",
    queueTitle: "Organization activity",
  },
  agency: {
    eyebrow: "AGENCY / CLIENT PORTFOLIO",
    title: "Your clients' ads.",
    description:
      "Plans, approvals, delivery and commercial health stay inside assigned client relationships.",
    action: "Create client plan",
    actionHref: "/planner",
    boardEyebrow: "ASSIGNED CAMPAIGNS",
    boardTitle: "Client campaign health",
    boardHref: "/campaigns",
    queueTitle: "Cross-client work",
  },
  publisher: {
    eyebrow: "MY SCREENS / REVENUE",
    title: "Your screens and money.",
    description:
      "See what is available, approve suitable advertising, check screen health, and follow venue revenue.",
    action: "Add a screen",
    actionHref: "/listings",
    boardEyebrow: "NETWORK INVENTORY",
    boardTitle: "Asset yield and availability",
    boardHref: "/screenos/publisher",
    queueTitle: "Publisher actions",
  },
  creative: {
    eyebrow: "CREATIVE / PRODUCTION",
    title: "Your ad designs.",
    description:
      "Build, localize, pre-check and route creative without crossing approval authority.",
    action: "Open Creative Studio",
    actionHref: "/studio",
    boardEyebrow: "CREATIVE PIPELINE",
    boardTitle: "Production queue",
    boardHref: "/studio",
    queueTitle: "Approval handoffs",
  },
  approver: {
    eyebrow: "CLIENT APPROVAL / DECISIONS",
    title: "Things waiting for your OK.",
    description:
      "Budget, inventory, creative and activation include impact and evidence before you decide.",
    action: "Review next decision",
    actionHref: "/screenos/transactions",
    boardEyebrow: "APPROVAL QUEUE",
    boardTitle: "Decisions by urgency",
    boardHref: "/screenos/transactions",
    queueTitle: "Decision context",
  },
  finance: {
    eyebrow: "FINANCE / SETTLEMENT",
    title: "Money in and out.",
    description:
      "Reconcile media, fees, evidence and exceptions before funds move.",
    action: "Open finance",
    actionHref: "/finance",
    boardEyebrow: "SETTLEMENT LEDGER",
    boardTitle: "Scoped payables",
    boardHref: "/finance",
    queueTitle: "Finance controls",
  },
  operations: {
    eyebrow: "NOC / LIVE OPERATIONS",
    title: "Screens right now.",
    description:
      "Fleet, campaign, integration, queue and evidence health with safe operational actions.",
    action: "Open incident desk",
    actionHref: "/operations",
    boardEyebrow: "EDGE FLEET",
    boardTitle: "Live device health",
    boardHref: "/screenos/edge",
    queueTitle: "Operational watch",
  },
  compliance: {
    eyebrow: "COMPLIANCE / POLICY",
    title: "Reviews, riskiest first.",
    description:
      "Every decision keeps its reason and is recorded.",
    action: "Start reviewing",
    actionHref: "/screenos/transactions",
    boardEyebrow: "POLICY REVIEW",
    boardTitle: "Reviews",
    boardHref: "/screenos/transactions",
    queueTitle: "Recent decisions",
  },
  "ai-admin": {
    eyebrow: "AI CONTROL / AUTHORITY",
    title: "What the AI may do.",
    description:
      "See and set what the AI can suggest, and when a person must decide.",
    action: "See AI rules",
    actionHref: "/screenos/control",
    boardEyebrow: "AGENT AUTHORITY",
    boardTitle: "AI rules",
    boardHref: "/screenos/control",
    queueTitle: "Recent AI actions",
  },
  "workspace-admin": {
    eyebrow: "ORGANIZATION ADMIN / ACCESS",
    title: "People and access.",
    description:
      "Invite people and choose what each one can do.",
    action: "Manage people",
    actionHref: "/workspace",
    boardEyebrow: "MEMBERSHIP CONTROL",
    boardTitle: "People",
    boardHref: "/workspace",
    queueTitle: "Recent access changes",
  },
  admin: {
    eyebrow: "PLATFORM ADMIN / CONTROL",
    title: "Everything on the platform.",
    description:
      "Screens, bookings, money, AI and security in one place.",
    action: "Manage organizations",
    actionHref: "/workspace",
    boardEyebrow: "PLATFORM OPERATIONS",
    boardTitle: "Platform health",
    boardHref: "/screenos",
    queueTitle: "Recent changes",
  },
};

const roleCopy: Record<string, Partial<PortalCopy>> = {
  "Advertiser — Individual / SMB": {
    eyebrow: "SMB ADVERTISER / LOCAL GROWTH",
    title: "Your next ad.",
    description:
      "Start from a business goal, compare clear packages and keep every decision understandable.",
    action: "Plan a local campaign",
  },
  "Advertiser — Brand": {
    eyebrow: "BRAND / PORTFOLIO",
    title: "All your brands.",
    description:
      "Coordinate campaigns, variants, approvals and evidence across brand and market teams.",
    action: "Create brand campaign",
  },
  "Advertiser — Enterprise": {
    eyebrow: "ENTERPRISE / GLOBAL CONTROL",
    title: "Your countries.",
    description:
      "Global visibility respects market, currency, data, approval and AI authority boundaries.",
    action: "Open market planner",
  },
  "Agency User": {
    eyebrow: "AGENCY / ASSIGNED WORK",
    title: "Your clients' ads.",
    description:
      "Plans, campaigns and approvals follow the client relationships granted by agency policy.",
  },
  "Agency Administrator": {
    eyebrow: "AGENCY ADMIN / GOVERNANCE",
    title: "Your agency.",
    description:
      "Review assigned client work while team, billing and integration policy remain controlled.",
  },
  "Publisher / Media Owner": {
    eyebrow: "MEDIA OWNER / PORTFOLIO",
    title: "Your screens.",
  },
  "Publisher Administrator": {
    eyebrow: "PUBLISHER ADMIN / CONTROL",
    title: "Your network.",
  },
  "Venue Owner / Partner": {
    eyebrow: "BUILDING OWNER / DIRECT ADVERTISING",
    title: "Ads in your building.",
    description:
      "See every screen, approve content that suits your venue, manage open slots, and follow what you will be paid.",
    action: "See my screens",
    actionHref: "/screenos/publisher",
  },
  "Finance / Billing User": {
    eyebrow: "ADVERTISER FINANCE / BILLING",
    title: "Your bills.",
  },
  "ORKIVA Finance Admin": {
    eyebrow: "PLATFORM FINANCE / OPERATIONS",
    title: "Platform money.",
  },
  "Compliance Reviewer": {
    eyebrow: "COMPLIANCE REVIEWER / ASSIGNED QUEUE",
    title: "Your reviews.",
  },
  "Support Agent": {
    eyebrow: "SUPPORT / CUSTOMER OPERATIONS",
    title: "Customer questions.",
  },
  "Internal ORKIVA Admin": {
    eyebrow: "INTERNAL ADMIN / TENANT OPERATIONS",
    title: "Customer workspaces you look after.",
  },
  "Super Admin": {
    eyebrow: "ORKIVA OWNER / PLATFORM CONTROL",
    title: "Everything on the platform.",
    description:
      "Screens, bookings, money, AI and security in one place. Big changes ask you to confirm and are recorded.",
  },
};

const ownerControls = [
  {
    label: "Organizations & access",
    detail: "Tenants, members, profiles and role assignments",
    href: "/workspace",
    icon: Users,
    tone: "Identity",
  },
  {
    label: "Marketplace",
    detail: "Public inventory and governed buying journey",
    href: "/marketplace",
    icon: Gauge,
    tone: "Demand",
  },
  {
    label: "Campaigns",
    detail: "Cross-platform campaign lifecycle and approvals",
    href: "/campaigns",
    icon: Target,
    tone: "Demand",
  },
  {
    label: "Inventory & publishers",
    detail: "Assets, owners, availability and verification",
    href: "/screenos/publisher",
    icon: Monitor,
    tone: "Supply",
  },
  {
    label: "Exchange & pricing",
    detail: "Deals, floors, inventory rules and transactions",
    href: "/screenos/exchange",
    icon: TrendingUp,
    tone: "Commerce",
  },
  {
    label: "Creative Studio",
    detail: "Creative generation, pre-checks and approvals",
    href: "/studio",
    icon: Sparkles,
    tone: "Creative",
  },
  {
    label: "Finance & settlement",
    detail: "Fees, reconciliation, holds and releases",
    href: "/finance",
    icon: CircleDollarSign,
    tone: "Finance",
  },
  {
    label: "Operations & incidents",
    detail: "Fleet, integrations, incidents and continuity",
    href: "/operations",
    icon: Radar,
    tone: "Operations",
  },
  {
    label: "AI control",
    detail: "Models, autonomy, policies and kill switch",
    href: "/app/ai-control",
    icon: Sparkles,
    tone: "AI",
  },
  {
    label: "Compliance & policy",
    detail: "Review queues, exceptions and control posture",
    href: "/app/compliance",
    icon: ShieldCheck,
    tone: "Governance",
  },
  {
    label: "Security & trust",
    detail: "Identity, privacy, data and security controls",
    href: "/app/trust",
    icon: ShieldCheck,
    tone: "Security",
  },
  {
    label: "Audit trail",
    detail: "Signed actions, reasons and correlation records",
    href: "/activity",
    icon: Activity,
    tone: "Evidence",
  },
  {
    label: "Reports & evidence",
    detail: "Operational, commercial and proof exports",
    href: "/reports",
    icon: BarChart3,
    tone: "Evidence",
  },
] as const;

type QuickAction = {
  label: string;
  detail: string;
  href: string;
  icon: typeof Gauge;
};

const quickActions: Record<PortalId, QuickAction[]> = {
  advertiser: [
    {
      label: "Find screens",
      detail: "Compare verified places and formats.",
      href: "/marketplace",
      icon: Monitor,
    },
    {
      label: "Plan a campaign",
      detail: "Turn a business goal into a media plan.",
      href: "/planner",
      icon: Sparkles,
    },
    {
      label: "Follow delivery",
      detail: "See campaign status, spend, and results.",
      href: "/campaigns",
      icon: Target,
    },
    {
      label: "Review proof",
      detail: "Open playback and outcome evidence.",
      href: "/activity",
      icon: ShieldCheck,
    },
  ],
  agency: [
    {
      label: "See client work",
      detail: "Open only the clients assigned to you.",
      href: "/app/agency",
      icon: Users,
    },
    {
      label: "Build a client plan",
      detail: "Prepare inventory, budget, and timing.",
      href: "/planner",
      icon: Sparkles,
    },
    {
      label: "Clear approvals",
      detail: "Move blocked client work forward.",
      href: "/app/approvals",
      icon: FileCheck2,
    },
    {
      label: "Share a report",
      detail: "Package performance and evidence.",
      href: "/reports",
      icon: BarChart3,
    },
  ],
  publisher: [
    {
      label: "See my screens",
      detail: "Check availability, pricing, and readiness.",
      href: "/screenos/publisher",
      icon: Monitor,
    },
    {
      label: "Add a screen",
      detail: "Add a screen, then set its price.",
      href: "/listings",
      icon: Gauge,
    },
    {
      label: "Review bookings",
      detail: "Accept demand and content for your venue.",
      href: "/screenos/exchange",
      icon: FileCheck2,
    },
    {
      label: "Follow payouts",
      detail: "See earnings, holds, and payment dates.",
      href: "/finance",
      icon: CircleDollarSign,
    },
  ],
  creative: [
    {
      label: "Create an advert",
      detail: "Build and localize a campaign asset.",
      href: "/studio",
      icon: Sparkles,
    },
    {
      label: "See feedback",
      detail: "Review requested changes and decisions.",
      href: "/app/approvals",
      icon: FileCheck2,
    },
    {
      label: "Check context",
      detail: "Confirm campaign, venue, and format.",
      href: "/campaigns",
      icon: Target,
    },
    {
      label: "Ask for help",
      detail: "Open a production support request.",
      href: "/operations",
      icon: Users,
    },
  ],
  approver: [
    {
      label: "Make a decision",
      detail: "Review the next item with its impact.",
      href: "/screenos/transactions",
      icon: FileCheck2,
    },
    {
      label: "Review creative",
      detail: "See the advert before approving it.",
      href: "/studio",
      icon: Sparkles,
    },
    {
      label: "Check evidence",
      detail: "Confirm the proof behind the request.",
      href: "/screenos/measure",
      icon: ShieldCheck,
    },
    {
      label: "See history",
      detail: "Review prior decisions and reasons.",
      href: "/activity",
      icon: Activity,
    },
  ],
  finance: [
    {
      label: "Review money due",
      detail: "See payable, receivable, and held items.",
      href: "/finance",
      icon: CircleDollarSign,
    },
    {
      label: "Check transactions",
      detail: "Trace an order from booking to payment.",
      href: "/screenos/transactions",
      icon: FileCheck2,
    },
    {
      label: "Prepare statements",
      detail: "Create finance and settlement reports.",
      href: "/reports",
      icon: BarChart3,
    },
    {
      label: "Review finance history",
      detail: "See who changed or released money.",
      href: "/activity",
      icon: Activity,
    },
  ],
  operations: [
    {
      label: "Triage incidents",
      detail: "Start with screens needing attention.",
      href: "/operations",
      icon: TriangleAlert,
    },
    {
      label: "Check screen health",
      detail: "See connectivity and last heartbeat.",
      href: "/screenos/edge",
      icon: Radar,
    },
    {
      label: "Check live campaigns",
      detail: "Find delivery at risk.",
      href: "/campaigns",
      icon: Target,
    },
    {
      label: "Review operational proof",
      detail: "Confirm playback and uptime evidence.",
      href: "/screenos/measure",
      icon: ShieldCheck,
    },
  ],
  compliance: [
    {
      label: "Review waiting items",
      detail: "The riskiest ones come first.",
      href: "/screenos/transactions",
      icon: FileCheck2,
    },
    {
      label: "Check ad designs",
      detail: "Against country and venue rules.",
      href: "/studio",
      icon: Sparkles,
    },
    {
      label: "Check screen listings",
      detail: "Before brands can book them.",
      href: "/screenos/publisher",
      icon: Monitor,
    },
    {
      label: "Privacy requests",
      detail: "Download and deletion requests.",
      href: "/app/trust",
      icon: ShieldCheck,
    },
  ],
  "ai-admin": [
    {
      label: "AI rules",
      detail: "What the AI may suggest.",
      href: "/screenos/control",
      icon: ShieldCheck,
    },
    {
      label: "Try the planner",
      detail: "See what it suggests.",
      href: "/planner",
      icon: Sparkles,
    },
    {
      label: "What the AI may read",
      detail: "And how long it's kept.",
      href: "/app/trust",
      icon: FileCheck2,
    },
    {
      label: "AI history",
      detail: "Every suggestion and who decided.",
      href: "/activity",
      icon: Activity,
    },
  ],
  "workspace-admin": [
    {
      label: "Manage people",
      detail: "Invite people and set their role.",
      href: "/workspace",
      icon: Users,
    },
    {
      label: "Sign-in safety",
      detail: "Sign-in codes and sessions.",
      href: "/app/trust",
      icon: ShieldCheck,
    },
    {
      label: "Access history",
      detail: "Who changed what, and when.",
      href: "/activity",
      icon: Activity,
    },
    {
      label: "Update preferences",
      detail: "Set workspace and notification defaults.",
      href: "/settings",
      icon: Gauge,
    },
  ],
  admin: [
    {
      label: "Manage organizations",
      detail: "Review customers, users, and access.",
      href: "/workspace",
      icon: Users,
    },
    {
      label: "Review platform risks",
      detail: "Open security, policy, and exceptions.",
      href: "/app/trust",
      icon: ShieldCheck,
    },
    {
      label: "Check live operations",
      detail: "See screens, incidents, and continuity.",
      href: "/operations",
      icon: Radar,
    },
    {
      label: "Review platform finance",
      detail: "Trace fees, holds, and settlements.",
      href: "/finance",
      icon: CircleDollarSign,
    },
  ],
};

const money = (value: number) => `AED ${value.toLocaleString("en-AE")}`;

function compact(value: number) {
  if (value >= 1_000_000)
    return `${(value / 1_000_000).toFixed(value >= 10_000_000 ? 0 : 1)}M`;
  if (value >= 1_000)
    return `${(value / 1_000).toFixed(value >= 100_000 ? 0 : 1)}K`;
  return value.toLocaleString("en-AE");
}

function compactMoney(value: number) {
  return `AED ${compact(value)}`;
}

function toneForStatus(value: string): Tone {
  const normalized = value.toLowerCase();
  if (
    [
      "healthy",
      "live",
      "verified",
      "ready",
      "approved",
      "active",
      "passed",
      "reconciled",
    ].some((status) => normalized.includes(status))
  )
    return "live";
  if (
    [
      "attention",
      "pending",
      "hold",
      "blocked",
      "offline",
      "rejected",
      "due",
    ].some((status) => normalized.includes(status))
  )
    return "warning";
  return "neutral";
}

function gridConfig(
  base: PortalCopy,
  overview: GridOverview | undefined,
  portal: "advertiser" | "agency",
  session: SessionIdentity,
): PortalConfig {
  const campaigns = overview?.campaigns ?? [];
  const liveCampaigns = campaigns.filter((campaign) =>
    ["live", "scheduled"].includes(campaign.status.toLowerCase()),
  ).length;
  const totalBudget = campaigns.reduce(
    (sum, campaign) => sum + campaign.budget,
    0,
  );
  const metrics: PortalMetric[] =
    portal === "agency"
      ? [
          {
            label: t("Assigned campaigns"),
            value: String(campaigns.length),
            delta: tf("{n} active or scheduled", { n: liveCampaigns }),
            icon: Target,
            tone: liveCampaigns ? "live" : undefined,
          },
          {
            label: t("Managed investment"),
            value: compactMoney(totalBudget),
            delta: t("Verified relationship scope"),
            icon: CircleDollarSign,
          },
          {
            label: t("Recorded spend"),
            value: compactMoney(overview?.totalSpend ?? 0),
            delta: t("Across visible campaigns"),
            icon: BarChart3,
          },
          {
            label: t("Evidence rate"),
            value: `${(overview?.evidenceRate ?? 0).toFixed(1)}%`,
            delta: tf("{n} verified", { n: campaigns.filter((campaign) => campaign.evidence === "Verified").length }),
            icon: ShieldCheck,
            tone: overview?.evidenceRate ? "live" : undefined,
          },
        ]
      : [
          {
            label: t("Active campaigns"),
            value: String(overview?.activeCampaigns ?? 0),
            delta: tf("Campaigns in {organization}: {n}", { n: campaigns.length, organization: session.organizationName }),
            icon: Target,
            tone: overview?.activeCampaigns ? "live" : undefined,
          },
          {
            label: t("Spend this month"),
            value: compactMoney(overview?.totalSpend ?? 0),
            delta: t("Organization scoped"),
            icon: CircleDollarSign,
          },
          {
            label: t("Verified reach"),
            value: compact(overview?.totalReach ?? 0),
            delta: tf("Live screens: {n}", { n: overview?.liveScreens ?? 0 }),
            icon: Radar,
          },
          {
            label: t("Evidence rate"),
            value: `${(overview?.evidenceRate ?? 0).toFixed(1)}%`,
            delta: t("Declared methodology"),
            icon: ShieldCheck,
            tone: overview?.evidenceRate ? "live" : undefined,
          },
        ];

  return {
    ...base,
    title:
      session.role === "Campaign Manager" && overview?.greeting
        ? overview.greeting
        : base.title,
    metrics,
    columns: [t("Campaign"), t("Status"), t("Investment"), t("Evidence")],
    rows: campaigns
      .slice(0, 6)
      .map((campaign) => [
        campaign.name,
        campaign.status,
        `${compactMoney(campaign.spent)} / ${compactMoney(campaign.budget)}`,
        campaign.evidence,
      ]),
    intelligence: (overview?.recommendations ?? []).slice(0, 2).map((item) => ({
      title: item.title,
      detail: item.description,
      impact: item.impact,
    })),
    queue: (overview?.activity ?? []).slice(0, 3).map((item) => ({
      title: item.title,
      detail: item.detail,
      status: item.time,
      tone: toneForStatus(item.status),
    })),
  };
}

function screenConfig(
  base: PortalCopy,
  portal: Exclude<PortalId, "advertiser" | "agency">,
  state: ScreenOSState | undefined,
): PortalConfig {
  const empty: Pick<
    PortalConfig,
    "metrics" | "columns" | "rows" | "intelligence" | "queue"
  > = {
    metrics: [],
    columns: [t("Item"), t("Scope"), t("Signal"), t("State")],
    rows: [],
    intelligence: [],
    queue: [],
  };
  if (!state) return { ...base, ...empty };

  if (portal === "publisher") {
    const assets = state.publisher.assets;
    return {
      ...base,
      title: assets.length
        ? tf("Your network is {n}% occupied.", { n: state.publisher.occupancy })
        : t("No inventory is assigned to this organization yet."),
      metrics: [
        {
          label: t("Projected revenue"),
          value: compactMoney(state.publisher.projectedRevenue),
          delta: t("Visible inventory only"),
          icon: TrendingUp,
          tone: state.publisher.projectedRevenue ? "live" : undefined,
        },
        {
          label: t("Occupancy"),
          value: `${state.publisher.occupancy}%`,
          delta: tf("{n}% modeled fill", { n: state.publisher.fillRate }),
          icon: Gauge,
        },
        {
          label: t("Network assets"),
          value: String(assets.length),
          delta: tf("Healthy edge nodes: {n}", { n: state.edge.healthy }),
          icon: Monitor,
          tone: state.edge.healthy ? "live" : undefined,
        },
        {
          label: t("Payout due"),
          value: compactMoney(state.publisher.payoutDue),
          delta: tf("Settlements: {n}", { n: state.transactions.settlements.length }),
          icon: CircleDollarSign,
        },
      ],
      columns: [t("Network asset"), t("Occupancy"), t("Revenue"), t("Status")],
      rows: assets
        .slice(0, 6)
        .map((asset) => [
          asset.name,
          `${asset.occupancy}%`,
          money(asset.revenue),
          asset.status,
        ]),
      intelligence: assets.length
        ? state.publisher.opportunities
            .slice(0, 2)
            .map((item) => ({
              title: item.title,
              detail: item.boundary,
              impact: item.impact,
            }))
        : [],
      queue: [
        ...state.transactions.approvals.map((item) => ({
          title: item.subject,
          detail: item.reason,
          status: item.status,
          tone: toneForStatus(item.status),
        })),
        ...state.edge.nodes
          .filter((item) => item.status !== "Healthy")
          .map((item) => ({
            title: item.asset,
            detail: item.nextAction,
            status: item.status,
            tone: toneForStatus(item.status),
          })),
      ].slice(0, 3),
    };
  }

  if (portal === "creative") {
    const creatives = state.transactions.creatives;
    const approvals = state.transactions.approvals;
    const passed = creatives.filter(
      (item) => item.aiPrecheck === "Passed",
    ).length;
    return {
      ...base,
      title: creatives.length
        ? tf("Creative assets in your production scope: {n}", { n: creatives.length })
        : t("No creative assets are assigned yet."),
      metrics: [
        {
          label: t("In production"),
          value: String(creatives.length),
          delta: t("Organization scoped"),
          icon: Sparkles,
        },
        {
          label: t("Pre-check passed"),
          value: String(passed),
          delta: tf("{n}% pass rate", { n: creatives.length ? Math.round((passed / creatives.length) * 100) : 0 }),
          icon: CheckCircle2,
          tone: passed ? "live" : undefined,
        },
        {
          label: t("Awaiting review"),
          value: String(
            approvals.filter((item) => item.status === "Pending").length,
          ),
          delta: t("Human authority required"),
          icon: Clock3,
          tone: approvals.some((item) => item.status === "Pending")
            ? "warning"
            : undefined,
        },
        {
          label: t("Approved variants"),
          value: String(
            creatives.filter(
              (item) =>
                item.publisherApproval === "Approved" &&
                item.advertiserApproval === "Approved",
            ).length,
          ),
          delta: t("Advertiser and publisher"),
          icon: ShieldCheck,
        },
      ],
      columns: [t("Creative"), t("Format"), t("AI pre-check"), t("Approval")],
      rows: creatives
        .slice(0, 6)
        .map((item) => [
          item.name,
          item.format,
          `${item.aiScore} / ${item.aiPrecheck}`,
          `${item.advertiserApproval} / ${item.publisherApproval}`,
        ]),
      intelligence: creatives
        .filter(
          (item) => item.aiScore < 95 || item.publisherApproval !== "Approved",
        )
        .slice(0, 2)
        .map((item) => ({
          title: tf("Review creative {name}", { name: item.name }),
          detail: item.compliance,
          impact: tf("{n}% pre-check", { n: item.aiScore }),
        })),
      queue: approvals
        .slice(0, 3)
        .map((item) => ({
          title: item.subject,
          detail: item.reason,
          status: item.status,
          tone: toneForStatus(item.status),
        })),
    };
  }

  if (portal === "approver") {
    const approvals = state.transactions.approvals;
    const pending = approvals.filter((item) => item.status === "Pending");
    const pendingDeals = state.deals.filter((item) => item.approvalRequired);
    return {
      ...base,
      title: pending.length
        ? tf("Decisions that need your authority: {n}", { n: pending.length })
        : t("No decisions currently require your authority."),
      metrics: [
        {
          label: t("Pending decisions"),
          value: String(pending.length),
          delta: t("Inside your authority"),
          icon: FileCheck2,
          tone: pending.length ? "warning" : undefined,
        },
        {
          label: t("Value awaiting"),
          value: compactMoney(
            pendingDeals.reduce((sum, item) => sum + item.amount, 0),
          ),
          delta: tf("Commercial approvals: {n}", { n: pendingDeals.length }),
          icon: CircleDollarSign,
        },
        {
          label: t("Approved records"),
          value: String(
            approvals.filter((item) => item.status === "Approved").length,
          ),
          delta: t("Audit retained"),
          icon: CheckCircle2,
          tone: "live",
        },
        {
          label: t("Policy exceptions"),
          value: String(
            approvals.filter((item) => item.status === "Rejected").length,
          ),
          delta: t("Explicit outcomes"),
          icon: TriangleAlert,
        },
      ],
      columns: [t("Decision"), t("Required authority"), t("Status"), t("Due")],
      rows: approvals
        .slice(0, 6)
        .map((item) => [
          item.subject,
          item.requiredRole,
          item.status,
          item.due,
        ]),
      intelligence: pendingDeals
        .slice(0, 2)
        .map((item) => ({
          title: item.name,
          detail: item.evidenceScope,
          impact: compactMoney(item.amount),
        })),
      queue: pending
        .slice(0, 3)
        .map((item) => ({
          title: item.subject,
          detail: item.reason,
          status: item.due,
          tone: "warning",
        })),
    };
  }

  if (portal === "finance") {
    const settlements = state.transactions.settlements;
    const ready = settlements.filter((item) => item.status === "Ready");
    const holds = settlements.filter((item) => item.status === "On hold");
    const fees = settlements.reduce(
      (sum, item) => sum + item.platformFee + item.measurementFee,
      0,
    );
    return {
      ...base,
      title: ready.length
        ? tf("{amount} is ready to release.", { amount: compactMoney(ready.reduce((sum, item) => sum + item.net, 0)) })
        : t("No settlement is ready to release."),
      metrics: [
        {
          label: t("Net payable"),
          value: compactMoney(ready.reduce((sum, item) => sum + item.net, 0)),
          delta: tf("Ready settlements: {n}", { n: ready.length }),
          icon: CircleDollarSign,
          tone: ready.length ? "live" : undefined,
        },
        {
          label: t("On hold"),
          value: compactMoney(holds.reduce((sum, item) => sum + item.net, 0)),
          delta: tf("Evidence holds: {n}", { n: holds.length }),
          icon: Clock3,
          tone: holds.length ? "warning" : undefined,
        },
        {
          label: t("Declared fees"),
          value: compactMoney(fees),
          delta: t("Platform and measurement"),
          icon: BarChart3,
        },
        {
          label: t("Reconciled"),
          value: String(
            settlements.filter((item) => item.evidenceStatus === "Reconciled")
              .length,
          ),
          delta: tf("Scoped records: {n}", { n: settlements.length }),
          icon: CheckCircle2,
          tone: settlements.some((item) => item.evidenceStatus === "Reconciled")
            ? "live"
            : undefined,
        },
      ],
      columns: [t("Settlement"), t("Gross"), t("Net"), t("Status")],
      rows: settlements
        .slice(0, 6)
        .map((item) => [
          item.id,
          money(item.gross),
          money(item.net),
          item.status,
        ]),
      intelligence: holds
        .slice(0, 2)
        .map((item) => ({
          title: tf("Resolve settlement {id}", { id: item.id }),
          detail: item.evidenceStatus,
          impact: tf("To release: {amount}", { amount: money(item.net) }),
        })),
      queue: settlements
        .slice(0, 3)
        .map((item) => ({
          title: item.publisher,
          detail: `${item.id} / ${item.evidenceStatus}`,
          status: item.status,
          tone: toneForStatus(item.status),
        })),
    };
  }

  if (portal === "operations") {
    const totalNodes = state.edge.nodes.length;
    const incidents = state.edge.attention + state.edge.offlineSafe;
    return {
      ...base,
      title: totalNodes
        ? tf("{healthy} of {total} scoped edge nodes are healthy.", { healthy: state.edge.healthy, total: totalNodes })
        : t("No edge nodes are assigned to this operations scope."),
      metrics: [
        {
          label: t("Fleet healthy"),
          value: `${totalNodes ? ((state.edge.healthy / totalNodes) * 100).toFixed(1) : "0.0"}%`,
          delta: tf("{healthy} / {total} nodes", { healthy: state.edge.healthy, total: totalNodes }),
          icon: Radar,
          tone: state.edge.healthy ? "live" : undefined,
        },
        {
          label: t("Open incidents"),
          value: String(incidents),
          delta: tf("Offline safe: {n}", { n: state.edge.offlineSafe }),
          icon: TriangleAlert,
          tone: incidents ? "warning" : undefined,
        },
        {
          label: t("Commands pending"),
          value: String(state.edge.commandsPending),
          delta: t("Audited remote actions"),
          icon: Zap,
        },
        {
          label: t("Evidence coverage"),
          value: `${state.measure.evidenceCoverage}%`,
          delta: tf("Unresolved levels: {n}", { n: state.measure.unresolved }),
          icon: ShieldCheck,
        },
      ],
      columns: [t("Node"), t("Heartbeat"), t("Uptime"), t("State")],
      rows: state.edge.nodes
        .slice(0, 6)
        .map((item) => [
          item.id,
          item.heartbeat,
          `${item.uptime}%`,
          item.status,
        ]),
      intelligence: state.edge.nodes
        .filter((item) => item.status !== "Healthy")
        .slice(0, 2)
        .map((item) => ({
          title: item.asset,
          detail: item.nextAction,
          impact: t(item.status),
        })),
      queue: state.support.tickets
        .slice(0, 3)
        .map((item) => ({
          title: item.subject,
          detail: item.owner,
          status: item.status,
          tone: toneForStatus(item.status),
        })),
    };
  }

  if (portal === "compliance") {
    const approvals = state.transactions.approvals;
    const pending = approvals.filter((item) => item.status === "Pending");
    return {
      ...base,
      title: pending.length
        ? tf("Reviews waiting: {n}", { n: pending.length })
        : t("Nothing to review right now."),
      metrics: [
        {
          label: t("Open reviews"),
          value: String(pending.length),
          delta: t("Waiting for you"),
          icon: FileCheck2,
          tone: pending.length ? "warning" : undefined,
        },
        {
          label: t("Refused"),
          value: String(
            approvals.filter((item) => item.status === "Rejected").length,
          ),
          delta: t("Turned down"),
          icon: ShieldCheck,
        },
        {
          label: t("Completed"),
          value: String(
            approvals.filter((item) => item.status === "Approved").length,
          ),
          delta: t("Recorded"),
          icon: CheckCircle2,
          tone: "live",
        },
        {
          label: t("Rules"),
          value: String(state.control.policies.length),
          delta: tf("Enabled: {n}", { n: state.control.policies.filter((item) => item.enabled).length }),
          icon: Gauge,
        },
      ],
      columns: [t("Item"), t("Who decides"), t("Status"), t("Due")],
      rows: approvals
        .slice(0, 6)
        .map((item) => [
          item.subject,
          item.requiredRole,
          item.status,
          item.due,
        ]),
      intelligence: state.control.policies
        .filter((item) => ["High", "Critical"].includes(item.risk))
        .slice(0, 2)
        .map((item) => ({
          title: item.name,
          detail: `${item.mode} / ${item.approval}`,
          impact: t(item.risk),
        })),
      queue: state.control.audit
        .slice(0, 3)
        .map((item) => ({
          title: item.action,
          detail: item.actor,
          status: item.result,
          tone: toneForStatus(item.result),
        })),
    };
  }

  if (portal === "ai-admin") {
    const policies = state.control.policies;
    const enabled = policies.filter((item) => item.enabled);
    const escalations = state.control.audit.filter(
      (item) =>
        item.result.toLowerCase().includes("human") ||
        item.result.toLowerCase().includes("blocked"),
    );
    return {
      ...base,
      metrics: [
        {
          label: t("Rules on"),
          value: String(enabled.length),
          delta: tf("Rules in all: {n}", { n: policies.length }),
          icon: Sparkles,
          tone: enabled.length ? "live" : undefined,
        },
        {
          label: t("Need a person"),
          value: String(
            policies.filter((item) => item.approval.toLowerCase() !== "none")
              .length,
          ),
          delta: t("A person must decide"),
          icon: Users,
        },
        {
          label: t("Sent to a person"),
          value: String(escalations.length),
          delta: t("Recently"),
          icon: TriangleAlert,
          tone: escalations.length ? "warning" : undefined,
        },
        {
          label: t("Emergency stop"),
          value: state.control.killSwitch === "Armed" ? t("Ready") : t(state.control.killSwitch),
          delta: tf("AI mode: {mode}", { mode: t(state.control.autonomy) }),
          icon: ShieldCheck,
          tone: "live",
        },
      ],
      columns: [t("Rule"), t("Mode"), t("Limit"), t("State")],
      rows: policies
        .slice(0, 6)
        .map((item) => [
          item.name,
          item.mode,
          item.limit,
          item.enabled ? "On" : "Off",
        ]),
      intelligence: policies
        .filter((item) => ["High", "Critical"].includes(item.risk))
        .slice(0, 2)
        .map((item) => ({
          title: item.name,
          detail: item.approval,
          impact: tf("Risk: {risk}", { risk: t(item.risk) }),
        })),
      queue: state.control.audit
        .slice(0, 3)
        .map((item) => ({
          title: item.action,
          detail: `${item.actor} / ${item.authority}`,
          status: item.result,
          tone: toneForStatus(item.result),
        })),
    };
  }

  const riskAlerts =
    state.edge.attention +
    state.edge.offlineSafe +
    state.support.queue.financeHolds +
    state.support.queue.privacyRequests;
  return {
    ...base,
    metrics: [
      {
        label: t("Connected assets"),
        value: String(state.platform.connectedAssets),
        delta: tf("Reference markets: {n}", { n: state.platform.markets.length }),
        icon: Monitor,
        tone: state.platform.connectedAssets ? "live" : undefined,
      },
      {
        label: t("Active deals"),
        value: String(state.platform.activeDeals),
        delta: tf("Scoped orders: {n}", { n: state.orders.length }),
        icon: TrendingUp,
      },
      {
        label: t("Live edge nodes"),
        value: String(state.platform.liveEdgeNodes),
        delta: tf("Visible nodes: {n}", { n: state.edge.nodes.length }),
        icon: Radar,
        tone: state.platform.liveEdgeNodes ? "live" : undefined,
      },
      {
        label: t("Risk alerts"),
        value: String(riskAlerts),
        delta: t("Evidence-linked queues"),
        icon: TriangleAlert,
        tone: riskAlerts ? "warning" : undefined,
      },
    ],
    columns: [t("Domain"), t("Volume"), t("Control"), t("State")],
    rows: [
      [
        t("Demand and exchange"),
        tf("Deals: {n}", { n: state.deals.length }),
        t("Role + organization"),
        state.deals.length ? "Operational" : "Ready",
      ],
      [
        t("Publisher inventory"),
        tf("Assets: {n}", { n: state.publisher.assets.length }),
        t("Publisher relationship"),
        state.publisher.assets.length ? "Operational" : "Ready",
      ],
      [
        t("Edge fleet"),
        tf("Nodes: {n}", { n: state.edge.nodes.length }),
        t("Audited commands"),
        state.edge.attention + state.edge.offlineSafe ? "Attention" : "Healthy",
      ],
      [
        t("Evidence pipeline"),
        tf("Levels: {n}", { n: state.measure.ladder.length }),
        t("Declared methodology"),
        tf("{n}% covered", { n: state.measure.evidenceCoverage }),
      ],
    ],
    intelligence: [
      ...state.publisher.opportunities.map((item) => ({
        title: item.title,
        detail: item.boundary,
        impact: item.impact,
      })),
      ...state.control.audit.map((item) => ({
        title: item.action,
        detail: item.actor,
        impact: item.result,
      })),
    ].slice(0, 2),
    queue: state.support.tickets
      .slice(0, 3)
      .map((item) => ({
        title: item.subject,
        detail: `${item.category} / ${item.owner}`,
        status: item.status,
        tone: toneForStatus(item.status),
      })),
  };
}

/** A cell or status as shown: each part of "A / B" in the reader's language; logic keeps the English. */
const shown = (value: string) => value.split(" / ").map((part) => t(part)).join(" / ");

function toneClass(tone?: Tone) {
  if (tone === "live") return "text-teal-700 dark:text-teal-300";
  if (tone === "warning") return "text-orange-700 dark:text-orange-300";
  return "text-primary";
}

export function PortalHome({
  expectedPortal,
  allowedPortals = [expectedPortal],
}: {
  expectedPortal: PortalId;
  allowedPortals?: PortalId[];
}) {
  const { portal, session } = useWorkspace();
  const usesGrid =
    expectedPortal === "advertiser" || expectedPortal === "agency";
  const overviewQuery = useGetGridOverview({
    query: {
      queryKey: ["portal-home-grid", session?.sessionId],
      enabled: Boolean(session) && usesGrid,
    },
  });
  const screenQuery = useQuery({
    queryKey: ["portal-home-screenos", session?.sessionId],
    queryFn: getScreenOS,
    enabled: Boolean(session) && !usesGrid,
    refetchInterval: 30_000,
  });

  if (!portal || !session || !allowedPortals.includes(portal))
    return <AccessDenied portal={expectedPortal} />;

  const copy = {
    ...portalCopy[expectedPortal],
    // A Super Admin opening a specialist area (AI, reviews, people) sees that area's words, not the platform-wide ones.
    ...(session.role === "Super Admin" && expectedPortal !== "admin" ? {} : roleCopy[session.role] ?? {}),
  };
  const config = usesGrid
    ? gridConfig(copy, overviewQuery.data, expectedPortal, session)
    : screenConfig(copy, expectedPortal, screenQuery.data);
  const isLoading = usesGrid ? overviewQuery.isLoading : screenQuery.isLoading;
  const isError = usesGrid ? overviewQuery.isError : screenQuery.isError;
  const retry = usesGrid
    ? () => overviewQuery.refetch()
    : () => screenQuery.refetch();

  return (
    <div className="mx-auto max-w-[1500px]" data-portal={expectedPortal}>
      <div className="mb-7 flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
        <div>
          <h1 className="mt-2 text-[clamp(26px,2.6vw,32px)] font-semibold tracking-[-.02em]">
            {t(config.title)}
          </h1>
          <p className="mt-2 max-w-3xl text-[14px] leading-6 text-muted-foreground">
            {t(config.description)}
          </p>
          <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] text-muted-foreground">
            <ShieldCheck size={11} className="text-emerald-600" />
            {session.organizationName} / {t(session.role)}
          </div>
        </div>
        <Link
          href={config.actionHref}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[12px] font-semibold text-primary-foreground shadow-[0_12px_28px_hsl(var(--primary)/.18)]"
        >
          {t(config.action)} <ArrowRight size={13} className="rtl:rotate-180" />
        </Link>
      </div>

      <section className="mb-5" data-testid="role-start-here">
        <div className="mb-3 flex items-end justify-between gap-4">
          <div>
            <h2 className="mt-1 text-lg font-semibold tracking-[-.035em]">
              {t("What do you need to do?")}
            </h2>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickActions[expectedPortal].map((item, index) => (
            <Link
              key={item.label}
              href={item.href}
              className="group flex items-start gap-3 rounded-xl border border-card-border bg-card p-4 transition hover:bg-muted/50"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground/70">
                <item.icon size={17} strokeWidth={1.6} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-[14px] font-semibold">
                    {t(item.label)}
                  </span>
                </span>
                <span className="mt-1.5 block text-[12px] leading-5 text-muted-foreground">
                  {t(item.detail)}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      {expectedPortal === "ai-admin" && (
        <div className="mb-5">
          <AiLearned testId="ai-control-learned" />
        </div>
      )}

      {expectedPortal === "ai-admin" && (
        <div className="mb-5">
          <GuardrailsSection testId="ai-control-guardrails" />
        </div>
      )}

      {expectedPortal === "admin" && (
        <section
          className="mb-5 overflow-hidden rounded-2xl border border-sidebar-border bg-sidebar text-sidebar-foreground shadow-sm"
          data-testid="owner-control-map"
        >
          <div className="flex flex-col gap-4 border-b border-sidebar-border px-5 py-5 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="mt-1 text-xl font-semibold tracking-[-.035em]">
                {t("Every platform domain, without hidden menus")}
              </h2>
              <p className="mt-2 max-w-3xl text-[12px] leading-5 text-sidebar-foreground/72">
                {t("Your Super Admin profile can enter every platform-level operating and governance module. Customer workspace impersonation remains separate and must be explicitly assigned.")}
              </p>
            </div>
            <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[13px] font-semibold text-emerald-600">
              <ShieldCheck size={14} />
              {t("Full platform authority")}
            </span>
          </div>
          <div className="grid gap-px bg-sidebar-border sm:grid-cols-2 xl:grid-cols-3">
            {ownerControls.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="group flex min-h-[118px] items-start gap-3 bg-sidebar p-4 transition hover:bg-sidebar-accent/65"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sidebar-primary/12 text-sidebar-primary transition group-hover:bg-sidebar-primary group-hover:text-foreground">
                  <item.icon size={17} strokeWidth={1.6} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-3">
                    <span className="text-[13px] font-semibold">
                      {t(item.label)}
                    </span>
                    <ChevronRight
                      size={14}
                      className="text-sidebar-foreground/55 transition group-hover:translate-x-0.5 group-hover:text-sidebar-primary rtl:rotate-180"
                    />
                  </span>
                  <span className="mt-1.5 block text-[13px] leading-4 text-sidebar-foreground/72">
                    {t(item.detail)}
                  </span>
                  <span className="mt-3 inline-flex rounded-md bg-sidebar-accent px-2 py-1 text-[12px] text-sidebar-primary">
                    {t(item.tone)}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {isError && (
        <div
          data-testid="status-portal-home-error"
          className="mb-4 flex flex-col gap-2 rounded-xl border border-orange-500/25 bg-orange-500/10 px-4 py-3 text-[12px] text-orange-800 dark:text-orange-200 sm:flex-row sm:items-center sm:justify-between"
        >
          <span>
            {t("Live organization data is unavailable. No cross-tenant fallback data is being shown.")}
          </span>
          <button onClick={retry} className="font-semibold underline">
            {t("Retry")}
          </button>
        </div>
      )}

      {isLoading ? (
        <div
          data-testid="status-portal-home-loading"
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        >
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="h-32 animate-pulse rounded-xl border border-card-border bg-card"
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {config.metrics.map((metric) => (
            <div
              key={metric.label}
              className="relative overflow-hidden rounded-xl border border-card-border bg-card p-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-muted-foreground">
                  {metric.label}
                </span>
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-lg bg-secondary ${toneClass(metric.tone)}`}
                >
                  <metric.icon size={14} />
                </span>
              </div>
              <div className="mt-5 text-[24px] tracking-[-.02em]">
                {metric.value}
              </div>
              <div className={`mt-1 text-[13px] ${toneClass(metric.tone)}`}>
                {metric.delta}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.35fr_.65fr]">
        <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
          <div className="flex items-end justify-between border-b border-border px-4 py-4">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-.02em]">
                {t(config.boardTitle)}
              </h2>
            </div>
            <Link
              href={config.boardHref}
              className="inline-flex min-h-[44px] items-center px-1 text-[14px] font-semibold text-primary sm:min-h-0 sm:text-[13px]"
            >
              {t("See all")} <ChevronRight size={12} className="inline rtl:rotate-180" />
            </Link>
          </div>
          <div className="hidden grid-cols-4 gap-3 border-b border-border bg-secondary/35 px-4 py-2.5 md:grid">
            {config.columns.map((column, index) => (
              <span
                key={`${index}-${column}`}
                className="text-[12px] text-muted-foreground"
              >
                {column}
              </span>
            ))}
          </div>
          <div>
            {config.rows.length ? (
              config.rows.map((row) => (
                <div
                  key={row.join("-")}
                  className="grid gap-2 border-b border-border/65 px-4 py-3 last:border-0 md:grid-cols-4 md:items-center"
                >
                  {row.map((cell, cellIndex) => (
                    <span
                      key={`${cell}-${cellIndex}`}
                      className={
                        cellIndex === 0
                          ? "text-[12px] font-semibold"
                          : `text-[11px] ${cellIndex === row.length - 1 && toneForStatus(cell) === "live" ? "text-[#2dd4bf]" : "text-muted-foreground"}`
                      }
                    >
                      {cellIndex > 0 && (
                        <span className="me-2 text-[12px] text-muted-foreground md:hidden">
                          {config.columns[cellIndex]} /
                        </span>
                      )}
                      {cellIndex === 0 ? cell : shown(cell)}
                    </span>
                  ))}
                </div>
              ))
            ) : (
              <div
                data-testid="empty-portal-board"
                className="px-6 py-14 text-center"
              >
                <ShieldCheck
                  size={22}
                  className="mx-auto text-muted-foreground"
                />
                <div className="mt-3 text-[13px] font-semibold">
                  {t("Nothing here yet")}
                </div>
                <p className="mt-1 text-[12px] text-muted-foreground">
                  {t("When there's something for you, it shows up here.")}
                </p>
                <Link
                  href={config.actionHref}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[12px] font-semibold text-primary-foreground"
                >
                  {t(config.action)} <ChevronRight size={13} className="rtl:rotate-180" />
                </Link>
              </div>
            )}
          </div>
        </section>

        <section className="relative overflow-hidden rounded-xl border border-sidebar-border bg-sidebar p-4 text-sidebar-foreground shadow-sm">
          <div className="relative flex items-center justify-between">
            <div>
              <h2 className="mt-1 text-[15px] font-semibold">
                {t("Suggested next steps")}
              </h2>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-sidebar-primary/20 bg-sidebar-primary/10 text-sidebar-primary">
              <Sparkles size={17} />
            </span>
          </div>
          <div className="relative mt-5 space-y-3">
            {config.intelligence.length ? (
              config.intelligence.map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl border border-sidebar-border bg-sidebar-accent/35 p-3"
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2dd4bf]" />
                    <div>
                      <div className="text-[12px] font-semibold leading-5">
                        {item.title}
                      </div>
                      <p className="mt-1 text-[13px] leading-4 text-sidebar-foreground/72">
                        {item.detail}
                      </p>
                      <div className="mt-2 inline-flex rounded-md bg-sidebar-primary/10 px-2 py-1 text-[12px] text-sidebar-primary">
                        {shown(item.impact)}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/35 p-4 text-[13px] leading-5 text-sidebar-foreground/72">
                {t("No suggestions right now.")}
              </div>
            )}
          </div>
          {config.intelligence.length > 0 && (
            <Link
              href={config.boardHref}
              className="relative mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-sidebar-primary px-3 py-2.5 text-[13px] font-medium text-sidebar-primary-foreground"
            >
              {t("Open")} <ChevronRight size={12} className="rtl:rotate-180" />
            </Link>
          )}
        </section>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[.72fr_1.28fr]">
        <section className="rounded-xl border border-card-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="mt-1 text-[14px] font-semibold">
                {t(config.queueTitle)}
              </h2>
            </div>
            <Activity size={16} className="text-muted-foreground" />
          </div>
          <div className="mt-4 space-y-2">
            {config.queue.length ? (
              config.queue.map((item) => (
                <div
                  key={`${item.title}-${item.status}`}
                  className="flex items-center gap-3 rounded-lg border border-border/70 p-3"
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${item.tone === "live"? "bg-[#2dd4bf]": item.tone === "warning"? "bg-orange-400": "bg-primary"}`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold">
                      {item.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-muted-foreground">
                      {item.detail}
                    </span>
                  </span>
                  <span className="text-[12px] text-muted-foreground">
                    {shown(item.status)}
                  </span>
                </div>
              ))
            ) : (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground">
                {t("No priority item is assigned.")}
              </div>
            )}
          </div>
        </section>

        <section className="grid min-h-[220px] overflow-hidden rounded-xl border border-card-border bg-card shadow-sm md:grid-cols-[1.2fr_.8fr]">
          <div className="p-4">
            <h2 className="mt-1 text-[14px] font-semibold">
              {t("Evidence and authority are connected")}
            </h2>
            <p className="mt-2 max-w-lg text-[13px] leading-5 text-muted-foreground">
              {t("Every recommendation, approval, state change and operational action retains its actor, organization, reason, policy context and correlation ID.")}
            </p>
            <div className="mt-5 grid grid-cols-3 gap-2">
              {[
                ["Human / AI", "Declared"],
                ["Organization", "Scoped"],
                ["Audit trail", "Recorded"],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-secondary/55 p-2.5">
                  <div className="text-[6px] text-muted-foreground">
                    {t(label)}
                  </div>
                  <div className="mt-2 text-[12px] font-semibold text-emerald-600">
                    {t(value)}
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="relative flex items-center justify-center overflow-hidden border-t border-border bg-sidebar p-5 text-sidebar-foreground md:border-s md:border-t-0">
            <div className="absolute inset-0 opacity-10 [background-image:linear-gradient(rgba(255,255,255,.15)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.15)_1px,transparent_1px)] [background-size:24px_24px]" />
            <div className="relative flex h-32 w-32 items-center justify-center rounded-full border border-sidebar-primary/20">
              <div className="absolute h-24 w-24 rounded-full border border-emerald-500/30" />
              <div className="absolute h-16 w-16 rounded-full border border-sidebar-primary/35" />
              <ShieldCheck size={25} className="text-sidebar-primary" />
              <span className="absolute -end-3 top-4 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[6px] text-emerald-800 dark:text-emerald-300">
                {t("POLICY OK")}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
