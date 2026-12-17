import { lh, t, tf } from "@/lib/site-lang";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  FileText,
  Layers3,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
} from "lucide-react";
import { Link, useLocation } from "wouter";

type PublicSurface = {
  code: string;
  category: string;
  title: string;
  description: string;
  outcomes: string[];
};

const sharedProductOutcomes = [
  "Role-specific operating views",
  "AI suggests, a person decides",
  "Evidence-linked audit trail",
];
const sharedLegalOutcomes = [
  "Plain-language summary",
  "Version and effective date",
  "A copy you can download",
];

export const publicSurfaces: Record<string, PublicSurface> = {
  "/product/marketplace": {
    code: "W-003",
    category: "Product",
    title: "Marketplace Overview",
    description:
      "Discover verified physical advertising inventory by location, audience, context, format, availability and evidence quality.",
    outcomes: [
      "Map and list discovery",
      "Asset passports and packages",
      "Transparent pricing and availability",
    ],
  },
  "/solutions/smb": {
    code: "W-005",
    category: "Solution",
    title: "DOOH for growing businesses",
    description:
      "Launch accountable local campaigns without needing a specialist media operations team.",
    outcomes: [
      "Objective-led planning",
      "Pre-built market packages",
      "Clear budget and outcome reporting",
    ],
  },
  "/solutions/brands": {
    code: "W-006",
    category: "Solution",
    title: "Brand campaign operating system",
    description:
      "Coordinate media, creative, approvals, evidence and outcome measurement across markets and teams.",
    outcomes: sharedProductOutcomes,
  },
  "/solutions/enterprise": {
    code: "W-007",
    category: "Solution",
    title: "Enterprise physical media control",
    description:
      "Apply organization, market, data, security and approval policy across a global advertising portfolio.",
    outcomes: [
      "Tenant and market boundaries",
      "SSO, SCIM and custom roles",
      "Central audit and AI control",
    ],
  },
  "/solutions/venue-owners": {
    code: "W-010",
    category: "Solution",
    title: "Turn venue attention into steady income",
    description:
      "List venue media, control availability and content, monitor delivery and reconcile revenue.",
    outcomes: [
      "Guided asset onboarding",
      "Venue content policy",
      "Evidence-linked settlement",
    ],
  },
  "/solutions/government": {
    code: "W-011",
    category: "Solution",
    title: "Public communication infrastructure",
    description:
      "Plan and operate trusted public-information campaigns with accessibility, policy and evidence built in.",
    outcomes: [
      "Priority communication workflows",
      "Jurisdictional approvals",
      "Public evidence and audit",
    ],
  },
  "/product/ai": {
    code: "W-012",
    category: "ORKIVA Intelligence",
    title: "AI that stays inside authority",
    description:
      "Planning, optimization, creative and operational agents expose their evidence, confidence, tools and approval requirements.",
    outcomes: [
      "Explainable recommendations",
      "Confidence thresholds",
      "Human escalation and kill switches",
    ],
  },
  "/product/campaign-autopilot": {
    code: "W-013",
    category: "ORKIVA Intelligence",
    title: "Campaign Autopilot",
    description:
      "Continuously watch pacing, availability, evidence and outcomes, then recommend or execute within approved policy.",
    outcomes: [
      "Goal and budget guardrails",
      "Review-before-action modes",
      "Reversible optimization records",
    ],
  },
  "/product/publisher-autopilot": {
    code: "W-014",
    category: "ORKIVA Intelligence",
    title: "Publisher Revenue Autopilot",
    description:
      "Improve yield, packaging and fill while protecting floor prices, contracts and inventory commitments.",
    outcomes: [
      "Demand-aware floors",
      "Package generation",
      "Revenue impact explanations",
    ],
  },
  "/product/exchange": {
    code: "W-015",
    category: "Infrastructure",
    title: "ORKIVA Exchange",
    description:
      "One place to buy for direct, guaranteed, private-marketplace and programmatic physical media.",
    outcomes: [
      "Deal and order lifecycle",
      "Approval and reservation policy",
      "Transparent fees and settlement",
    ],
  },
  "/product/edge": {
    code: "W-016",
    category: "Infrastructure",
    title: "ORKIVA Edge",
    description:
      "Connect screens and CMS platforms for resilient playback, telemetry, remote operations and signed evidence.",
    outcomes: [
      "Offline-safe playback",
      "CMS connector health",
      "Remote commands with authority",
    ],
  },
  "/product/asset-passport": {
    code: "W-017",
    category: "Infrastructure",
    title: "Asset Passport",
    description:
      "A verified, portable record of every screen’s identity, location, format, capability, policy and evidence quality.",
    outcomes: [
      "Structured verification",
      "Change and ownership history",
      "Marketplace trust score",
    ],
  },
  "/product/measurement": {
    code: "W-018",
    category: "Measurement",
    title: "Measurement & Attribution",
    description:
      "Connect playback evidence to opportunity, reach, interaction and outcomes with confidence and methodology always visible.",
    outcomes: [
      "Evidence hierarchy",
      "Modeled versus observed labels",
      "Attribution confidence and disclaimers",
    ],
  },
  "/product/commerce": {
    code: "W-019",
    category: "Measurement",
    title: "Physical-to-Digital Commerce",
    description:
      "Create QR, NFC and WebAR journeys, then measure interaction and conversion without unnecessary identity.",
    outcomes: [
      "Dynamic entry points",
      "Consent-aware handoff",
      "Aggregate outcome reporting",
    ],
  },
  "/product/creative-intelligence": {
    code: "W-020",
    category: "Creative",
    title: "Creative Intelligence",
    description:
      "Generate, adapt, pre-check and improve physical-media creative while preserving brand, market and publisher rules.",
    outcomes: [
      "Format adaptation",
      "Compliance pre-check",
      "Localized variant workflows",
    ],
  },
  "/product/audience-intelligence": {
    code: "W-021",
    category: "Intelligence",
    title: "Audience Intelligence",
    description:
      "Use privacy-conscious signals to find locations, contexts and times that align with campaign objectives.",
    outcomes: [
      "Audience opportunity mapping",
      "Source and freshness labels",
      "Minimum aggregation rules",
    ],
  },
  "/product/dynamic-pricing": {
    code: "W-022",
    category: "Publisher OS",
    title: "Dynamic Pricing",
    description:
      "Recommend or apply floors based on demand, context and availability within publisher-controlled boundaries.",
    outcomes: [
      "Floor and ceiling policy",
      "Impact preview",
      "Rollback and audit",
    ],
  },
  "/product/context-engine": {
    code: "W-023",
    category: "Intelligence",
    title: "Context Engine",
    description:
      "Coordinate approved weather, mobility, venue and event signals to make campaigns more relevant.",
    outcomes: [
      "Source governance",
      "Trigger simulation",
      "Fallback creative rules",
    ],
  },
  "/integrations": {
    code: "W-024",
    category: "Platform",
    title: "Integrations",
    description:
      "Connect CMS, identity, CRM, commerce, data, payment and measurement providers with clear agreements.",
    outcomes: [
      "Provider health and scope",
      "Credential isolation",
      "Data lineage and replay",
    ],
  },
  "/developers": {
    code: "W-025",
    category: "Platform",
    title: "API & Developer Platform",
    description:
      "Build on ORKIVA VISION with scoped applications, webhooks, service accounts, usage controls and audit receipts.",
    outcomes: [
      "Versioned API contracts",
      "Least-privilege credentials",
      "Sandbox and event explorer",
    ],
  },
  "/book-demo": {
    code: "W-030",
    category: "Contact",
    title: "Book a product walkthrough",
    description:
      "Choose the advertiser, agency, publisher or platform workflow you want to explore with the ORKIVA team.",
    outcomes: [
      "Role-specific agenda",
      "Architecture and security track",
      "Implementation-readiness review",
    ],
  },
  "/partners": {
    code: "W-031",
    category: "Ecosystem",
    title: "Partner Program",
    description:
      "Connect technology, data, measurement, creative and market expertise to the physical advertising internet.",
    outcomes: [
      "Partner capability profile",
      "Controlled data and API scope",
      "Joint solution governance",
    ],
  },
  "/become-a-publisher": {
    code: "W-032",
    category: "Publisher",
    title: "Become a publisher",
    description:
      "Create a media-owner workspace, verify your organization and prepare inventory for brands to book.",
    outcomes: [
      "KYB and contract readiness",
      "Asset onboarding plan",
      "Revenue operations setup",
    ],
  },
  "/list-assets": {
    code: "W-033",
    category: "Publisher",
    title: "List advertising assets",
    description:
      "Start an Asset Passport for screens, networks, venue media and other addressable physical inventory.",
    outcomes: [
      "Bulk and guided onboarding",
      "Verification checklist",
      "Inventory and floor setup",
    ],
  },
  "/resources": {
    code: "W-034",
    category: "Resources",
    title: "Resources",
    description:
      "Product guides, market explainers, measurement methods and operating playbooks for intelligent physical advertising.",
    outcomes: [
      "Guides and templates",
      "Methodology library",
      "Release and platform notes",
    ],
  },
  "/blog": {
    code: "W-035",
    category: "Resources",
    title: "ORKIVA VISION Journal",
    description:
      "Perspectives on physical advertising infrastructure, careful AI, media operations and measurable outcomes.",
    outcomes: ["Product thinking", "Market analysis", "Engineering and trust"],
  },
  "/case-studies": {
    code: "W-036",
    category: "Resources",
    title: "Customer outcomes",
    description:
      "See how advertisers, agencies and publishers use ORKIVA VISION to operate accountable physical media.",
    outcomes: [
      "Business objective",
      "Operating design",
      "Verified outcome and method",
    ],
  },
  "/help": {
    code: "W-037",
    category: "Support",
    title: "Help Center",
    description:
      "Role-aware guidance for onboarding, campaigns, assets, integrations, billing, evidence and account security.",
    outcomes: [
      "Guided product help",
      "Known incidents and recovery",
      "Contact and escalation paths",
    ],
  },
  "/about": {
    code: "W-038",
    category: "Company",
    title: "About ORKIVA VISION",
    description:
      "We are building the operating system for intelligent physical advertising.",
    outcomes: [
      "Mission and principles",
      "Platform and market perspective",
      "Trust commitments",
    ],
  },
  "/careers": {
    code: "W-039",
    category: "Company",
    title: "Build the physical advertising internet",
    description:
      "Join a multidisciplinary team working across AI, media, infrastructure, product, design and trust.",
    outcomes: ["Open disciplines", "Working principles", "Candidate privacy"],
  },
  "/contact-us": {
    code: "W-040",
    category: "Company",
    title: "Contact ORKIVA VISION",
    description:
      "Reach product, sales, publisher partnerships, support, security or privacy through the correct channel.",
    outcomes: [
      "Purpose-based routing",
      "Response expectations",
      "No sensitive data in first contact",
    ],
  },
  "/status": {
    code: "W-041",
    category: "Operations",
    title: "System Status",
    description:
      "Current and historical availability across marketplace, campaign, edge, evidence, payment and notification services.",
    outcomes: [
      "Component status",
      "Incident timeline",
      "Subscription controls",
    ],
  },
  "/legal/terms": {
    code: "W-044",
    category: "Legal",
    title: "Terms of Service",
    description:
      "The primary terms governing access to and use of ORKIVA VISION.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/privacy": {
    code: "W-045",
    category: "Legal",
    title: "Privacy Policy",
    description:
      "How ORKIVA VISION handles personal data, operational data, rights requests and international processing.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/cookies": {
    code: "W-046",
    category: "Legal",
    title: "Cookie Policy",
    description:
      "The cookies and similar technologies used across public and authenticated ORKIVA surfaces.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/advertiser-terms": {
    code: "W-047",
    category: "Legal",
    title: "Advertiser Terms",
    description:
      "Campaign, content, payment, evidence and cancellation responsibilities for demand organizations.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/publisher-terms": {
    code: "W-048",
    category: "Legal",
    title: "Publisher Terms",
    description:
      "Inventory, content, delivery, evidence, revenue and settlement responsibilities for supply organizations.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/marketplace-terms": {
    code: "W-049",
    category: "Legal",
    title: "Marketplace Terms",
    description:
      "Rules governing discovery, reservation, booking, transaction and dispute handling.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/ai-usage": {
    code: "W-050",
    category: "Legal",
    title: "AI Usage Terms",
    description:
      "Human authority, model limitations, prohibited use, data boundaries and responsibility for AI-assisted work.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/acceptable-use": {
    code: "W-051",
    category: "Legal",
    title: "Acceptable Use Policy",
    description:
      "Prohibited content, abusive behavior, platform interference and enforcement actions.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/dpa": {
    code: "W-052",
    category: "Legal",
    title: "Data Processing Addendum",
    description:
      "Data protection roles, subprocessors, transfers, security and assistance obligations.",
    outcomes: sharedLegalOutcomes,
  },
  "/methodology/measurement": {
    code: "W-053",
    category: "Methodology",
    title: "Measurement Methodology",
    description:
      "Evidence sources, modeled outputs, confidence, deduplication and reporting rules.",
    outcomes: sharedLegalOutcomes,
  },
  "/methodology/proof-of-play": {
    code: "W-054",
    category: "Methodology",
    title: "Proof-of-Play Methodology",
    description:
      "How playback, device, CMS and reconciliation evidence becomes a verified delivery record.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/attribution-disclaimer": {
    code: "W-055",
    category: "Methodology",
    title: "Attribution Disclaimer",
    description:
      "How to interpret directional, modeled and observed campaign outcomes.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/content-policy": {
    code: "W-056",
    category: "Policy",
    title: "Advertising Content Policy",
    description:
      "Platform, market, venue and publisher requirements for advertising creative.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/refunds": {
    code: "W-057",
    category: "Legal",
    title: "Refund & Cancellation Policy",
    description:
      "Cancellation windows, non-cancellable inventory, credits, disputes and refund handling.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/payments": {
    code: "W-058",
    category: "Legal",
    title: "Payment & Settlement Terms",
    description:
      "Payment authorization, fees, tax, evidence holds, payout and reconciliation rules.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/api-terms": {
    code: "W-059",
    category: "Legal",
    title: "API Terms",
    description:
      "Credential, rate, data, security, compatibility and acceptable integration requirements.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/security-disclosure": {
    code: "W-060",
    category: "Security",
    title: "Security Disclosure Policy",
    description:
      "How researchers can report potential vulnerabilities safely and responsibly.",
    outcomes: [
      "Authorized testing scope",
      "Secure reporting channel",
      "Response and safe-harbor principles",
    ],
  },
};

function DetailLogo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#7457ff] text-white">
        <span className="absolute h-4 w-4 rounded-full border border-current" />
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      </span>
      <span className="text-[14px] font-extrabold tracking-[-.055em]">
        {t("ORKIVA")} <span className="text-[#9b8aff]">{t("VISION")}</span>
      </span>
    </span>
  );
}

export function PublicCatalogueRoute() {
  const [location] = useLocation();
  const path = location.split("?")[0].replace(/\/$/, "") || "/";
  const surface = publicSurfaces[path];
  if (!surface) return <PublicNotFound />;
  const isLegal = ["Legal", "Policy", "Methodology", "Security"].includes(
    surface.category,
  );
  const VisualIcon = isLegal
    ? FileText
    : surface.category === "Platform"
      ? TerminalSquare
      : surface.category === "Resources"
        ? BookOpen
        : Layers3;
  return (
    <CalmFrame>
      <article className="mx-auto max-w-[720px] px-5 py-16 sm:py-24">
        <p className="text-[13px] text-neutral-500">{t(surface.category)}</p>
        <h1 className="mt-2 text-[34px] font-semibold leading-tight tracking-[-.02em] text-neutral-900 sm:text-[42px]">
          {t(surface.title)}
        </h1>
        <p className="mt-4 text-[16px] leading-7 text-neutral-600">
          {t(surface.description)}
        </p>
        <ul className="mt-8 space-y-3">
          {surface.outcomes.map((outcome) => (
            <li
              key={outcome}
              className="flex items-start gap-3 text-[15px] text-neutral-800"
            >
              <CheckCircle2
                size={18}
                className="mt-0.5 shrink-0 text-neutral-400"
              />
              {t(outcome)}
            </li>
          ))}
        </ul>
        {isLegal && (
          <p className="mt-10 rounded-xl bg-neutral-50 p-4 text-[14px] leading-6 text-neutral-600">
            {t("This is a short summary. The full text is being finalised. If you have a question about it, write to us and we'll answer.")}
          </p>
        )}
        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href={lh(isLegal ? "/contact" : "/create-account")}
            className="inline-flex items-center gap-2 rounded-full bg-neutral-900 px-5 py-2.5 text-[14px] font-medium text-white"
          >
            {t(isLegal ? "Ask a question" : "Get started")}{t(" ")}
            <ArrowRight size={15} />
          </Link>
          <Link
            href={lh("/")}
            className="inline-flex items-center gap-2 rounded-full border border-neutral-200 px-5 py-2.5 text-[14px] font-medium text-neutral-700"
          >
            {t("Back to home")}
          </Link>
        </div>
      </article>
    </CalmFrame>
  );
}

function CalmFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-white text-neutral-900">
      <header className="border-b border-neutral-100">
        <div className="mx-auto flex h-16 max-w-[1100px] items-center justify-between px-5">
          <Link href={lh("/")} className="text-[15px] font-semibold tracking-[-.02em]">
            {t("ORKIVA VISION")}
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href={lh("/sign-in")}
              className="rounded-full px-3 py-2 text-[14px] text-neutral-600 hover:text-neutral-900"
            >
              {t("Sign in")}
            </Link>
            <Link
              href={lh("/create-account")}
              className="rounded-full bg-neutral-900 px-4 py-2 text-[14px] font-medium text-white"
            >
              {t("Get started")}
            </Link>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-neutral-100">
        <div className="mx-auto flex max-w-[1100px] flex-wrap gap-5 px-5 py-6 text-[13px] text-neutral-500">
          <Link href={lh("/legal/privacy")}>{t("Privacy")}</Link>
          <Link href={lh("/legal/terms")}>{t("Terms")}</Link>
          <Link href={lh("/legal/security-disclosure")}>{t("Report a problem")}</Link>
          <Link href={lh("/contact")}>{t("Contact")}</Link>
        </div>
      </footer>
    </div>
  );
}

function PublicNotFound() {
  return (
    <CalmFrame>
      <div className="mx-auto max-w-[560px] px-5 py-24 text-center sm:py-32">
        <p className="text-[13px] text-neutral-500">{t("Page not found")}</p>
        <h1 className="mt-2 text-[32px] font-semibold tracking-[-.02em] text-neutral-900">
          {t("We couldn't find that page.")}
        </h1>
        <p className="mt-3 text-[16px] leading-7 text-neutral-600">
          {t("The link may be old or mistyped.")}
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href={lh("/")}
            className="rounded-full bg-neutral-900 px-5 py-2.5 text-[14px] font-medium text-white"
          >
            {t("Go to home")}
          </Link>
          <Link
            href={lh("/sign-in")}
            className="rounded-full border border-neutral-200 px-5 py-2.5 text-[14px] font-medium text-neutral-700"
          >
            {t("Sign in")}
          </Link>
        </div>
      </div>
    </CalmFrame>
  );
}
