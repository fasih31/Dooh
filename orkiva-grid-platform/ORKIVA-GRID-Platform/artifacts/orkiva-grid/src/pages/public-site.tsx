import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  BarChart3,
  Bot,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronRight,
  CircleDollarSign,
  FileCheck2,
  Globe2,
  Layers3,
  LockKeyhole,
  MapPinned,
  Menu,
  MonitorSmartphone,
  Network,
  Radar,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  Workflow,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Link } from "wouter";
import publicSeoData from "@/lib/public-seo.json";

type PublicPage =
  | "home"
  | "product"
  | "advertisers"
  | "agencies"
  | "publishers"
  | "security"
  | "pricing"
  | "contact";
const publicSeo = publicSeoData as Record<
  PublicPage,
  { path: string; metaTitle: string; metaDescription: string; priority: string }
>;

const pageCopy: Record<
  PublicPage,
  {
    eyebrow: string;
    title: string;
    highlight: string;
    body: string;
    metaTitle: string;
    metaDescription: string;
  }
> = {
  home: {
    eyebrow: "THE OPERATING SYSTEM FOR REAL-WORLD ADVERTISING",
    title: "Discover, activate and prove",
    highlight: "physical media.",
    body: "ORKIVA GRID connects live inventory, governed AI, ScreenOS operations and evidence—without blending the people, data or authority behind each decision.",
    metaTitle: "ORKIVA GRID | AI-First Physical Advertising Platform",
    metaDescription:
      "Discover live out-of-home inventory, plan with governed AI, manage ScreenOS operations, and verify campaign evidence in one secure platform.",
  },
  product: {
    eyebrow: "ONE GOVERNED OPERATING SYSTEM",
    title: "From live availability to",
    highlight: "verified evidence.",
    body: "Marketplace, Planner, Exchange, ScreenOS, Edge, Measure and AI Control share one operational spine while every portal keeps its own permissions and workflow.",
    metaTitle: "ORKIVA GRID Product | Marketplace, ScreenOS and Governed AI",
    metaDescription:
      "Explore the ORKIVA GRID product: live inventory marketplace, governed AI planning, campaign operations, ScreenOS Edge, measurement and audit.",
  },
  advertisers: {
    eyebrow: "FOR ADVERTISERS",
    title: "Turn an outcome into",
    highlight: "a measurable campaign.",
    body: "Find relevant physical sites, understand price and proof quality, build an explainable plan, approve spend and see what actually ran.",
    metaTitle: "ORKIVA GRID for Advertisers | Plan and Measure DOOH",
    metaDescription:
      "Plan, buy and measure digital out-of-home campaigns with live inventory, transparent pricing, governed AI and verifiable evidence.",
  },
  agencies: {
    eyebrow: "FOR AGENCIES",
    title: "Operate every client with",
    highlight: "clean authority boundaries.",
    body: "Keep client data, approvals, budgets, reporting and billing separate while one agency team works through explicitly assigned perspectives.",
    metaTitle: "ORKIVA GRID for Agencies | Governed Multi-Client DOOH",
    metaDescription:
      "Manage DOOH plans, approvals, campaigns, reports and billing across clients with isolated data and role-based authority.",
  },
  publishers: {
    eyebrow: "FOR MEDIA OWNERS",
    title: "Make every site visible,",
    highlight: "bookable and provable.",
    body: "Publish Screen Passports, expose current openings, manage floors and bookings, monitor devices and reconcile evidence-backed revenue.",
    metaTitle: "ORKIVA GRID for Publishers | Inventory and ScreenOS",
    metaDescription:
      "Manage OOH inventory, pricing, bookings, ScreenOS Edge devices, proof-of-play and publisher settlements in one platform.",
  },
  security: {
    eyebrow: "TRUST BY ARCHITECTURE",
    title: "Control who can act,",
    highlight: "what AI may do, and why.",
    body: "Server-enforced authorization, scoped perspectives, independent abuse controls, replay-safe business actions, governed AI input and a structured audit trail are built into the reference platform.",
    metaTitle: "ORKIVA GRID Security | RBAC, AI Governance and Audit",
    metaDescription:
      "Review ORKIVA GRID security controls, including multi-role RBAC, session isolation, organization boundaries, AI governance and audit evidence.",
  },
  pricing: {
    eyebrow: "COMMERCIAL MODELS",
    title: "Start with your workflow,",
    highlight: "scale with your network.",
    body: "Choose a platform path for advertisers, agencies or publishers. Media, measurement and commissioned providers remain separately scoped and transparent.",
    metaTitle: "ORKIVA GRID Pricing | Advertiser, Agency and Publisher Plans",
    metaDescription:
      "Compare ORKIVA GRID commercial models for advertisers, agencies and media owners, with transparent provider and media boundaries.",
  },
  contact: {
    eyebrow: "DESIGN YOUR GRID",
    title: "Bring the market, inventory",
    highlight: "and operating model.",
    body: "Tell us which organizations, roles, integrations and controls you need. We will map a staged implementation without overstating uncommissioned infrastructure.",
    metaTitle: "Contact ORKIVA GRID | Plan Your Physical Media Platform",
    metaDescription:
      "Contact ORKIVA GRID to map your advertising workflows, user portals, inventory, integrations, security controls and rollout.",
  },
};

const paths = Object.fromEntries(
  Object.entries(publicSeo).map(([page, config]) => [page, config.path]),
) as Record<PublicPage, string>;

const pageFeatures: Record<
  Exclude<PublicPage, "home" | "pricing" | "contact">,
  Array<{ icon: LucideIcon; title: string; text: string; note: string }>
> = {
  product: [
    {
      icon: MapPinned,
      title: "Live inventory marketplace",
      text: "Browse verified sites on a current availability map with price, context, quality and Screen Passport evidence.",
      note: "Availability is confirmed before checkout",
    },
    {
      icon: Sparkles,
      title: "Governed AI planner",
      text: "Translate an objective into a reviewable strategy with confidence, assumptions, alternatives and explicit policy checks.",
      note: "Recommend and draft—not autonomous spend",
    },
    {
      icon: MonitorSmartphone,
      title: "ScreenOS operations",
      text: "Coordinate assets, bookings, creatives, device health, proof-of-play, evidence and settlement from one spine.",
      note: "Provider adapters remain commissioned integrations",
    },
    {
      icon: ShieldCheck,
      title: "Trust and authority",
      text: "Keep organization scope, role gates, perspective switching, decisions and model authority visible and auditable.",
      note: "Local control evidence is not a pentest certification",
    },
  ],
  advertisers: [
    {
      icon: MapPinned,
      title: "Discover by place and intent",
      text: "Compare live openings, environment, daypart, audience context, price and evidence quality before planning.",
      note: "No hidden inventory assumptions",
    },
    {
      icon: Bot,
      title: "Build an explainable plan",
      text: "See why each site is recommended, what data was used, what remains modeled and which alternative costs less.",
      note: "Human approval remains mandatory",
    },
    {
      icon: Target,
      title: "Activate with control",
      text: "Move approved plan, creative and budget through explicit advertiser, publisher and operations gates.",
      note: "No AI-initiated checkout",
    },
    {
      icon: BarChart3,
      title: "Prove delivery and outcomes",
      text: "Separate observed playback and interaction from modeled opportunity, reach and directional outcomes.",
      note: "Methodology travels with the metric",
    },
  ],
  agencies: [
    {
      icon: BriefcaseBusiness,
      title: "Isolated client workspaces",
      text: "Keep each client’s inventory, plans, budgets, evidence and billing within its verified relationship scope.",
      note: "Server scope—not a UI filter",
    },
    {
      icon: Users,
      title: "Profile-based access",
      text: "Assign practical job profiles, allow several perspectives to one person, and activate only one signed perspective at a time.",
      note: "No client-side impersonation",
    },
    {
      icon: Workflow,
      title: "Approval orchestration",
      text: "Route spend, creative, publisher and compliance decisions to named authorities with a durable decision log.",
      note: "Self-approval risk remains visible",
    },
    {
      icon: FileCheck2,
      title: "Consistent reporting",
      text: "Schedule campaign, evidence, finance and executive outputs without mixing client scopes or methodologies.",
      note: "Delivery providers require commissioning",
    },
  ],
  publishers: [
    {
      icon: Layers3,
      title: "Screen Passports",
      text: "Standardize asset identity, venue, resolution, operating hours, restrictions, floor and evidence capabilities.",
      note: "Owner telemetry carries freshness",
    },
    {
      icon: CircleDollarSign,
      title: "Inventory and yield",
      text: "Expose bookable openings, protect declared floors and review pricing recommendations before release.",
      note: "Publisher keeps final pricing authority",
    },
    {
      icon: Radar,
      title: "Edge fleet health",
      text: "See heartbeat, uptime, cache, firmware and offline-safe state across native and connected CMS environments.",
      note: "Remote commands are role gated and audited",
    },
    {
      icon: FileCheck2,
      title: "Evidence-backed settlement",
      text: "Reconcile booked delivery, fees and net publisher value against the agreed evidence contract.",
      note: "Payment rails require licensed providers",
    },
  ],
  security: [
    {
      icon: LockKeyhole,
      title: "Identity and session security",
      text: "Signed bearer sessions rotate on perspective switch, validate assignments server-side, expire absolutely and idle out.",
      note: "Production MFA, SSO and SCIM require an IdP",
    },
    {
      icon: ShieldCheck,
      title: "Authorization in depth",
      text: "Role, portal, organization and resource-relationship checks protect reads and mutations; forbidden resources do not leak.",
      note: "Buttons are not the security boundary",
    },
    {
      icon: Network,
      title: "API and mutation defense",
      text: "Strict JSON, origin controls, CORS allowlists, independent login throttles, bounded rate limits, body limits and idempotency protect every business POST.",
      note: "WAF and DDoS controls remain infrastructure gates",
    },
    {
      icon: Bot,
      title: "AI policy boundary",
      text: "Planning and creative generation share Unicode normalization, prompt-risk and sensitive-data preflight before confidence, tool and human-approval policy is applied.",
      note: "Customer data is not training data by default",
    },
    {
      icon: LockKeyhole,
      title: "Fail-closed production startup",
      text: "Production refuses weak secrets, missing or unsafe origins, demo account discovery, reference login and local self-registration.",
      note: "Commissioned IdP and MFA are required",
    },
    {
      icon: Globe2,
      title: "Browser and supply-chain hygiene",
      text: "A restrictive CSP, local fonts and imagery, private-route noindex headers, an explicit PWA cache allowlist and patched dependency pins reduce avoidable exposure.",
      note: "Registry audit is a release gate, not a one-time claim",
    },
  ],
};

function usePublicSeo(page: PublicPage) {
  useEffect(() => {
    const copy = publicSeo[page];
    document.title = copy.metaTitle;
    document.documentElement.lang = "en";
    document.documentElement.dir = "ltr";
    document.documentElement.classList.add("dark");
    const setMeta = (selector: string, attrs: Record<string, string>) => {
      let element = document.head.querySelector<HTMLMetaElement>(selector);
      if (!element) {
        element = document.createElement("meta");
        document.head.appendChild(element);
      }
      Object.entries(attrs).forEach(([key, value]) =>
        element!.setAttribute(key, value),
      );
    };
    setMeta('meta[name="description"]', {
      name: "description",
      content: copy.metaDescription,
    });
    setMeta('meta[name="robots"]', {
      name: "robots",
      content:
        "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
    });
    setMeta('meta[property="og:title"]', {
      property: "og:title",
      content: copy.metaTitle,
    });
    setMeta('meta[property="og:description"]', {
      property: "og:description",
      content: copy.metaDescription,
    });
    setMeta('meta[property="og:type"]', {
      property: "og:type",
      content: "website",
    });
    setMeta('meta[property="og:url"]', {
      property: "og:url",
      content: `${window.location.origin}${paths[page]}`,
    });
    setMeta('meta[property="og:image"]', {
      property: "og:image",
      content: `${window.location.origin}/images/orkiva-grid-city-network-v1.jpg`,
    });
    setMeta('meta[property="og:image:alt"]', {
      property: "og:image:alt",
      content:
        "Connected digital out-of-home screens in a modern waterfront district",
    });
    setMeta('meta[name="twitter:card"]', {
      name: "twitter:card",
      content: "summary_large_image",
    });
    setMeta('meta[name="twitter:title"]', {
      name: "twitter:title",
      content: copy.metaTitle,
    });
    setMeta('meta[name="twitter:description"]', {
      name: "twitter:description",
      content: copy.metaDescription,
    });
    setMeta('meta[name="twitter:image"]', {
      name: "twitter:image",
      content: `${window.location.origin}/images/orkiva-grid-city-network-v1.jpg`,
    });
    let canonical = document.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = `${window.location.origin}${paths[page]}`;
    let schema = document.getElementById(
      "orkiva-public-schema",
    ) as HTMLScriptElement | null;
    if (!schema) {
      schema = document.createElement("script");
      schema.id = "orkiva-public-schema";
      schema.type = "application/ld+json";
      document.head.appendChild(schema);
    }
    schema.text = JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Organization",
          "@id": `${window.location.origin}/#organization`,
          name: "ORKIVA GRID",
          url: window.location.origin,
          logo: `${window.location.origin}/pwa-icon.svg`,
        },
        {
          "@type": "WebSite",
          "@id": `${window.location.origin}/#website`,
          name: "ORKIVA GRID",
          url: window.location.origin,
          publisher: { "@id": `${window.location.origin}/#organization` },
        },
        {
          "@type": "SoftwareApplication",
          name: "ORKIVA GRID",
          applicationCategory: "BusinessApplication",
          operatingSystem: "Web, PWA",
          description: copy.metaDescription,
          offers: {
            "@type": "Offer",
            price: "0",
            priceCurrency: "USD",
            description:
              "Reference demo access; commercial pricing requires scope confirmation",
          },
        },
      ],
    });
  }, [page]);
}

function Mark() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative flex h-8 w-8 items-center justify-center rounded-[10px] bg-[#7457ff] text-white shadow-[0_0_28px_rgba(116,87,255,.4)]">
        <span className="absolute h-4 w-4 rounded-full border border-current" />
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      </span>
      <span className="text-[15px] font-extrabold tracking-[-.055em] text-white">
        ORKIVA <span className="text-[#8f7aff]">GRID</span>
      </span>
    </span>
  );
}

export function PublicSite({ page = "home" }: { page?: PublicPage }) {
  const [open, setOpen] = useState(false);
  const [contactSent, setContactSent] = useState(false);
  const copy = pageCopy[page];
  usePublicSeo(page);
  const sendContact = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setContactSent(true);
  };

  return (
    <div className="min-h-screen overflow-hidden bg-[#070812] text-white selection:bg-[#7457ff]/40">
      <a
        href="#main-content"
        className="fixed left-4 top-3 z-[70] -translate-y-20 rounded-lg bg-white px-4 py-2 text-sm font-bold text-[#070812] shadow-xl transition-transform focus:translate-y-0"
      >
        Skip to main content
      </a>
      <header className="fixed inset-x-0 top-0 z-50 border-b border-white/[.08] bg-[#070812]/82 backdrop-blur-xl">
        <div className="mx-auto flex h-[72px] max-w-[1480px] items-center justify-between px-5 lg:px-8">
          <Link href="/" aria-label="ORKIVA GRID home">
            <Mark />
          </Link>
          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-7 lg:flex"
          >
            <Link href="/product" className="public-nav">
              Product
            </Link>
            <Link href="/solutions/advertisers" className="public-nav">
              Advertisers
            </Link>
            <Link href="/solutions/agencies" className="public-nav">
              Agencies
            </Link>
            <Link href="/solutions/publishers" className="public-nav">
              Publishers
            </Link>
            <Link href="/security" className="public-nav">
              Security
            </Link>
            <Link href="/pricing" className="public-nav">
              Pricing
            </Link>
          </nav>
          <div className="hidden items-center gap-3 lg:flex">
            <Link
              href="/sign-in"
              className="rounded-lg px-4 py-2.5 text-[11px] font-bold text-white/65 hover:text-white"
            >
              Sign in
            </Link>
            <Link
              href="/contact"
              className="inline-flex items-center gap-2 rounded-lg bg-[#7457ff] px-4 py-2.5 text-[11px] font-extrabold shadow-[0_10px_35px_rgba(116,87,255,.3)]"
            >
              Book a working session <ArrowRight size={14} />
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="rounded-lg border border-white/10 p-2 lg:hidden"
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            aria-controls="mobile-navigation"
          >
            {open ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
        {open && (
          <nav
            id="mobile-navigation"
            aria-label="Mobile navigation"
            className="border-t border-white/[.08] bg-[#090b15] px-5 py-5 lg:hidden"
          >
            <div className="grid gap-1">
              {[
                ["Product", "/product"],
                ["Advertisers", "/solutions/advertisers"],
                ["Agencies", "/solutions/agencies"],
                ["Publishers", "/solutions/publishers"],
                ["Security", "/security"],
                ["Pricing", "/pricing"],
              ].map(([label, href]) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  className="rounded-lg px-3 py-3 text-[12px] font-bold text-white/65 hover:bg-white/[.04] hover:text-white"
                >
                  {label}
                </Link>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Link
                href="/sign-in"
                className="rounded-lg border border-white/10 px-3 py-3 text-center text-[11px] font-bold"
              >
                Sign in
              </Link>
              <Link
                href="/contact"
                className="rounded-lg bg-[#7457ff] px-3 py-3 text-center text-[11px] font-bold"
              >
                Talk to ORKIVA
              </Link>
            </div>
          </nav>
        )}
      </header>

      <main id="main-content">
        <section className="relative min-h-[790px] pt-[72px]">
          <img
            src="/images/orkiva-grid-city-network-v1.jpg"
            alt="Connected digital out-of-home screens along a modern waterfront district at night"
            className="absolute inset-0 h-full w-full object-cover object-[62%_center]"
            fetchPriority="high"
          />
          <div className="absolute inset-0 bg-[linear-gradient(90deg,#070812_0%,rgba(7,8,18,.94)_35%,rgba(7,8,18,.46)_72%,rgba(7,8,18,.18)_100%)]" />
          <div className="absolute inset-0 bg-[linear-gradient(0deg,#070812_0%,transparent_28%,rgba(7,8,18,.2)_100%)]" />
          <div className="relative mx-auto flex min-h-[718px] max-w-[1480px] items-center px-5 py-20 lg:px-8">
            <div className="max-w-[780px]">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#2dd4bf]/20 bg-[#2dd4bf]/[.07] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[.13em] text-[#2dd4bf]">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                {copy.eyebrow}
              </div>
              <h1 className="mt-7 text-[clamp(48px,7.5vw,104px)] font-extrabold leading-[.88] tracking-[-.075em]">
                {copy.title}
                <br />
                <span className="bg-gradient-to-r from-[#a996ff] to-[#2dd4bf] bg-clip-text text-transparent">
                  {copy.highlight}
                </span>
              </h1>
              <p className="mt-7 max-w-[650px] text-[clamp(14px,1.5vw,18px)] leading-8 text-white/58">
                {copy.body}
              </p>
              <div className="mt-9 flex flex-col gap-3 sm:flex-row">
                <Link
                  href={page === "publishers" ? "/contact" : "/sign-in"}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#7457ff] px-5 py-3.5 text-[12px] font-extrabold shadow-[0_14px_40px_rgba(116,87,255,.32)]"
                >
                  {page === "home"
                    ? "Explore the reference grid"
                    : page === "publishers"
                      ? "Map your inventory"
                      : "Open the platform"}{" "}
                  <ArrowRight size={15} />
                </Link>
                <Link
                  href={page === "security" ? "/trust-center" : "/product"}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[.04] px-5 py-3.5 text-[12px] font-extrabold backdrop-blur"
                >
                  {page === "security"
                    ? "Review trust center"
                    : "See how it works"}{" "}
                  <ChevronRight size={14} />
                </Link>
              </div>
              <div className="mt-9 flex flex-wrap gap-x-6 gap-y-3 font-mono text-[10px] uppercase tracking-[.1em] text-white/62">
                {[
                  "Live availability",
                  "Distinct role portals",
                  "Human approval",
                  "Evidence lineage",
                ].map((item) => (
                  <span key={item} className="flex items-center gap-2">
                    <Check size={11} className="text-[#2dd4bf]" />
                    {item}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

        {page === "home" && <HomeSections />}
        {!["home", "pricing", "contact"].includes(page) && (
          <FeaturePage
            page={page as Exclude<PublicPage, "home" | "pricing" | "contact">}
          />
        )}
        {page === "pricing" && <Pricing />}
        {page === "contact" && (
          <Contact sent={contactSent} onSubmit={sendContact} />
        )}

        <section className="border-t border-white/[.08] px-5 py-24 lg:px-8">
          <div className="mx-auto max-w-[1180px] overflow-hidden rounded-[28px] border border-[#7457ff]/25 bg-[radial-gradient(circle_at_80%_20%,rgba(45,212,191,.15),transparent_34%),linear-gradient(135deg,rgba(116,87,255,.16),rgba(255,255,255,.02))] p-7 md:p-12">
            <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[.14em] text-[#2dd4bf]">
                  BUILD THE RIGHT OPERATING MODEL
                </div>
                <h2 className="mt-4 max-w-3xl text-[clamp(32px,5vw,64px)] font-extrabold leading-[.95] tracking-[-.065em]">
                  Start with one governed market. Scale when the evidence is
                  ready.
                </h2>
                <p className="mt-5 max-w-2xl text-sm leading-7 text-white/66">
                  Map your users, authority, inventory, providers and evidence
                  contract before commissioning production infrastructure.
                </p>
              </div>
              <Link
                href="/contact"
                className="inline-flex h-fit items-center justify-center gap-2 rounded-xl bg-white px-5 py-3.5 text-[11px] font-extrabold text-[#0b0d18]"
              >
                Plan a working session <ArrowRight size={14} />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[.08] px-5 py-12 lg:px-8">
        <div className="mx-auto grid max-w-[1480px] gap-10 md:grid-cols-[1.2fr_2fr]">
          <div>
            <Mark />
            <p className="mt-4 max-w-sm text-xs leading-6 text-white/62">
              AI-first infrastructure for discovering, operating and proving
              physical advertising—designed around explicit authority and honest
              evidence.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
            <FooterGroup
              title="Platform"
              links={[
                ["Product", "/product"],
                ["Advertisers", "/solutions/advertisers"],
                ["Agencies", "/solutions/agencies"],
                ["Publishers", "/solutions/publishers"],
              ]}
            />
            <FooterGroup
              title="Trust"
              links={[
                ["Security", "/security"],
                ["Trust center", "/trust-center"],
                ["Pricing", "/pricing"],
              ]}
            />
            <FooterGroup
              title="Access"
              links={[
                ["Sign in", "/sign-in"],
                ["Create account", "/create-account"],
                ["Contact", "/contact"],
              ]}
            />
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[.11em] text-white/48">
                Status
              </div>
              <div className="mt-4 flex items-center gap-2 text-xs text-[#2dd4bf]">
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                Reference platform online
              </div>
              <div className="mt-3 text-[10px] leading-5 text-white/52">
                Production providers and infrastructure require commissioning.
              </div>
            </div>
          </div>
        </div>
        <div className="mx-auto mt-10 flex max-w-[1480px] flex-col gap-2 border-t border-white/[.06] pt-6 font-mono text-[10px] uppercase tracking-[.09em] text-white/45 sm:flex-row sm:justify-between">
          <span>© 2026 ORKIVA GRID</span>
          <span>Physical advertising internet · governed by design</span>
        </div>
      </footer>
    </div>
  );
}

function ProductProof() {
  const rail = [
    [MapPinned, "Marketplace", true],
    [Sparkles, "AI planner", false],
    [MonitorSmartphone, "ScreenOS", false],
    [BarChart3, "Evidence", false],
  ] as const;
  return (
    <section className="border-y border-white/[.08] bg-[#090b15] px-5 py-20 lg:px-8">
      <div className="mx-auto max-w-[1260px]">
        <div className="grid gap-8 lg:grid-cols-[.78fr_1.22fr] lg:items-end">
          <SectionIntro
            eyebrow="PRODUCT PROOF / MARKETPLACE COMMAND VIEW"
            title="See the operating system before you enter it."
            body="A single workspace connects current inventory, governed recommendations, approval state and evidence readiness while keeping each user inside an assigned perspective."
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["63", "current openings"],
              ["4", "verified sites"],
              ["98.4%", "evidence coverage"],
              ["0", "AI spend actions"],
            ].map(([value, label]) => (
              <div
                key={label}
                className="rounded-xl border border-white/[.08] bg-white/[.025] px-4 py-3"
              >
                <div className="font-mono text-lg text-white">{value}</div>
                <div className="mt-1 text-[10px] font-semibold uppercase tracking-[.08em] text-white/48">
                  {label}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 overflow-hidden rounded-[28px] border border-white/[.11] bg-[#080a13] shadow-[0_36px_100px_rgba(0,0,0,.42)]">
          <div className="flex items-center justify-between border-b border-white/[.08] px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2.5">
              <span className="h-2.5 w-2.5 rounded-full bg-[#2dd4bf] shadow-[0_0_18px_rgba(45,212,191,.6)]" />
              <span className="text-sm font-extrabold">
                Advertiser workspace
              </span>
              <span className="hidden rounded-md border border-white/[.08] px-2 py-1 font-mono text-[9px] uppercase text-white/45 sm:inline">
                Northstar Retail
              </span>
            </div>
            <span className="rounded-lg bg-[#7457ff]/15 px-2.5 py-1.5 font-mono text-[9px] uppercase text-[#b6aaff]">
              Campaign manager
            </span>
          </div>
          <div className="grid lg:grid-cols-[190px_1fr]">
            <aside
              className="hidden border-r border-white/[.08] p-4 lg:block"
              aria-label="Product preview navigation"
            >
              <div className="mb-4 px-3 font-mono text-[9px] uppercase tracking-[.14em] text-white/32">
                Operating modules
              </div>
              <div className="space-y-1.5">
                {rail.map(([Icon, label, active]) => (
                  <div
                    key={label}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-xs font-bold ${active ? "bg-[#7457ff]/16 text-white" : "text-white/46"}`}
                  >
                    <Icon
                      size={15}
                      className={active ? "text-[#9f8dff]" : "text-white/28"}
                    />
                    {label}
                  </div>
                ))}
              </div>
              <div className="mt-8 rounded-xl border border-[#2dd4bf]/15 bg-[#2dd4bf]/[.06] p-3">
                <div className="flex items-center gap-2 text-[10px] font-bold text-[#8be9dc]">
                  <ShieldCheck size={13} /> Scope enforced
                </div>
                <p className="mt-2 text-[10px] leading-4 text-white/46">
                  One signed perspective is active.
                </p>
              </div>
            </aside>
            <div className="p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[.14em] text-[#2dd4bf]">
                    Marketplace / Dubai
                  </div>
                  <h3 className="mt-2 text-2xl font-extrabold tracking-[-.04em]">
                    Live opportunities
                  </h3>
                </div>
                <div className="flex gap-2 text-[10px] font-bold text-white/54">
                  <span className="rounded-lg border border-white/[.09] px-3 py-2">
                    Updated 38 sec ago
                  </span>
                  <span className="rounded-lg bg-[#7457ff] px-3 py-2 text-white">
                    Build plan
                  </span>
                </div>
              </div>

              <div className="mt-5 grid gap-4 xl:grid-cols-[1.35fr_.65fr]">
                <div className="relative min-h-[320px] overflow-hidden rounded-2xl border border-white/[.08] bg-[#0c1019]">
                  <div className="absolute inset-0 opacity-30 [background-image:linear-gradient(rgba(255,255,255,.1)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.1)_1px,transparent_1px)] [background-size:32px_32px]" />
                  <svg
                    viewBox="0 0 660 330"
                    className="absolute inset-0 h-full w-full"
                    aria-hidden="true"
                  >
                    <path
                      d="M-20 270 C120 190 170 275 290 165 S480 220 680 70"
                      fill="none"
                      stroke="#7457ff"
                      strokeWidth="5"
                      opacity=".5"
                    />
                    <path
                      d="M15 75 C165 125 205 70 340 132 S510 70 670 198"
                      fill="none"
                      stroke="#2dd4bf"
                      strokeWidth="2"
                      opacity=".25"
                    />
                  </svg>
                  {[
                    [18, 60, "18"],
                    [45, 42, "12"],
                    [72, 24, "9"],
                  ].map(([left, top, count]) => (
                    <span
                      key={count}
                      className="absolute flex h-10 w-10 items-center justify-center rounded-full border-4 border-[#0c1019] bg-[#2dd4bf] font-mono text-[10px] font-bold text-[#070812] shadow-[0_0_0_5px_rgba(45,212,191,.12)]"
                      style={{ left: `${left}%`, top: `${top}%` }}
                    >
                      {count}
                    </span>
                  ))}
                  <div className="absolute bottom-3 left-3 right-3 grid gap-2 sm:grid-cols-2">
                    {[
                      ["Marina Promenade", "18 openings · AED 1,150"],
                      ["Business Bay 04", "12 openings · AED 860"],
                    ].map(([name, detail]) => (
                      <div
                        key={name}
                        className="rounded-xl border border-white/[.09] bg-[#090b15]/95 p-3 backdrop-blur"
                      >
                        <div className="text-xs font-extrabold">{name}</div>
                        <div className="mt-1 text-[10px] text-white/52">
                          {detail}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="grid gap-3">
                  <div className="rounded-2xl border border-[#7457ff]/20 bg-[#7457ff]/[.08] p-4">
                    <div className="flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#7457ff]/25 text-[#b2a6ff]">
                        <Bot size={17} />
                      </span>
                      <span className="font-mono text-[10px] text-[#2dd4bf]">
                        86% confidence
                      </span>
                    </div>
                    <div className="mt-4 text-sm font-extrabold">
                      Evening destination mix
                    </div>
                    <p className="mt-2 text-xs leading-5 text-white/58">
                      Three verified sites balance destination coverage,
                      frequency and proof quality.
                    </p>
                    <div className="mt-4 border-t border-white/[.08] pt-3 text-[10px] font-bold text-[#b8adff]">
                      Recommendation only · approval required
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/[.08] bg-white/[.025] p-4">
                    <div className="font-mono text-[9px] uppercase tracking-[.12em] text-white/38">
                      Next gate
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-xs font-bold">
                      <FileCheck2 size={14} className="text-[#2dd4bf]" />{" "}
                      Campaign approval
                    </div>
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[.06]">
                      <div className="h-full w-2/3 bg-gradient-to-r from-[#7457ff] to-[#2dd4bf]" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-3 lg:grid-cols-2">
          <div className="rounded-2xl border border-[#2dd4bf]/18 bg-[#2dd4bf]/[.055] p-5">
            <div className="flex items-center gap-2 text-sm font-extrabold text-[#8be9dc]">
              <ShieldCheck size={17} /> Enforced in the reference platform
            </div>
            <p className="mt-2 text-xs leading-5 text-white/60">
              Tenant scope, signed perspectives, independent login throttles,
              replay protection, AI prompt/DLP policy and bounded offline
              caching.
            </p>
          </div>
          <div className="rounded-2xl border border-amber-400/18 bg-amber-400/[.055] p-5">
            <div className="flex items-center gap-2 text-sm font-extrabold text-amber-100">
              <LockKeyhole size={17} /> Required before production approval
            </div>
            <p className="mt-2 text-xs leading-5 text-white/60">
              Commissioned IdP/MFA, managed secrets and data stores, WAF/DDoS,
              SIEM, backup restoration, privacy review and independent
              penetration testing.
            </p>
          </div>
        </div>
        <Link
          href="/security"
          className="mt-5 inline-flex items-center gap-2 text-xs font-extrabold text-[#a99cff]"
        >
          Review the security boundary <ArrowRight size={14} />
        </Link>
      </div>
    </section>
  );
}

function HomeSections() {
  return (
    <>
      <section className="border-y border-white/[.08] bg-white/[.018]">
        <div className="mx-auto grid max-w-[1480px] grid-cols-2 px-5 lg:grid-cols-4 lg:px-8">
          {[
            ["11", "distinct portals"],
            ["1", "active signed perspective"],
            ["60 sec", "availability refresh"],
            ["0", "autonomous spend actions"],
          ].map(([value, label], index) => (
            <div
              key={label}
              className={`py-8 lg:py-10 ${index > 0 ? "border-l border-white/[.08] pl-5 lg:pl-8" : ""}`}
            >
              <div className="font-mono text-[24px] tracking-[-.05em]">
                {value}
              </div>
              <div className="mt-1 text-[10px] font-semibold uppercase tracking-[.1em] text-white/52">
                {label}
              </div>
            </div>
          ))}
        </div>
      </section>
      <ProductProof />
      <section className="px-5 py-24 lg:px-8">
        <div className="mx-auto max-w-[1260px]">
          <SectionIntro
            eyebrow="ONE NETWORK / THREE BUSINESS PATHS"
            title="Useful to every side. Blended with none."
            body="Advertisers, agencies and media owners share the transaction and evidence spine, but each enters through a purpose-built portal and verified relationship scope."
          />
          <div className="mt-12 grid gap-4 lg:grid-cols-3">
            <Persona
              icon={Target}
              number="01"
              title="Advertisers"
              text="Find live sites, plan against an objective, approve spend and connect delivery to evidence."
              href="/solutions/advertisers"
            />
            <Persona
              icon={BriefcaseBusiness}
              number="02"
              title="Agencies"
              text="Operate isolated client portfolios, approval routes, campaigns, reports and billing."
              href="/solutions/agencies"
            />
            <Persona
              icon={Building2}
              number="03"
              title="Media owners"
              text="Publish inventory, protect floors, run ScreenOS, verify playback and reconcile revenue."
              href="/solutions/publishers"
            />
          </div>
        </div>
      </section>
      <section className="border-y border-white/[.08] bg-[#090b15] px-5 py-24 lg:px-8">
        <div className="mx-auto max-w-[1260px]">
          <SectionIntro
            eyebrow="THE OPERATING LOOP"
            title="From place to proof, one governed chain."
            body="Every stage exposes its inputs, responsible authority, current state and downstream evidence."
          />
          <div className="mt-12 grid gap-3 md:grid-cols-5">
            {[
              [MapPinned, "Discover", "Live openings and Screen Passports"],
              [Sparkles, "Plan", "Explainable recommendation"],
              [FileCheck2, "Approve", "Named human authority"],
              [Zap, "Activate", "Booking and ScreenOS"],
              [BarChart3, "Prove", "Observed and modeled evidence"],
            ].map(([Icon, title, text], index) => {
              const StepIcon = Icon as LucideIcon;
              return (
                <div
                  key={String(title)}
                  className="relative rounded-2xl border border-white/[.08] bg-white/[.025] p-5"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#7457ff]/15 text-[#8f7aff]">
                      <StepIcon size={18} />
                    </span>
                    <span className="font-mono text-[10px] text-white/38">
                      0{index + 1}
                    </span>
                  </div>
                  <h3 className="mt-7 text-[14px] font-extrabold">
                    {String(title)}
                  </h3>
                  <p className="mt-2 text-xs leading-5 text-white/60">
                    {String(text)}
                  </p>
                  {index < 4 && (
                    <ChevronRight
                      size={14}
                      className="absolute -right-2 top-1/2 hidden text-[#2dd4bf] md:block"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>
      <section className="px-5 py-24 lg:px-8">
        <div className="mx-auto grid max-w-[1260px] gap-12 lg:grid-cols-[.8fr_1.2fr] lg:items-center">
          <div>
            <div className="font-mono text-[9px] uppercase tracking-[.18em] text-[#2dd4bf]">
              LIVE INVENTORY / MAP-FIRST DISCOVERY
            </div>
            <h2 className="mt-4 text-[clamp(34px,5vw,64px)] font-extrabold leading-[.95] tracking-[-.06em]">
              See where media is open before the plan begins.
            </h2>
            <p className="mt-5 text-sm leading-7 text-white/65">
              The marketplace combines current openings, screen quality, price,
              venue context and evidence capability. A provider-backed map is
              configurable; the reference build uses MapLibre without inventing
              an uncommissioned Google integration.
            </p>
            <Link
              href="/sign-in"
              className="mt-7 inline-flex items-center gap-2 text-[11px] font-extrabold text-[#8f7aff]"
            >
              Open live inventory <ArrowRight size={14} />
            </Link>
          </div>
          <div className="relative min-h-[430px] overflow-hidden rounded-[26px] border border-white/[.09] bg-[#0a0d16]">
            <div className="absolute inset-0 opacity-35 [background-image:linear-gradient(rgba(255,255,255,.1)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.1)_1px,transparent_1px)] [background-size:34px_34px]" />
            <svg
              viewBox="0 0 650 430"
              className="absolute inset-0 h-full w-full"
            >
              <path
                d="M30 315 C120 240 180 310 250 212 S410 250 472 130 S565 145 635 82"
                fill="none"
                stroke="#7457ff"
                strokeWidth="4"
                opacity=".55"
              />
              <path
                d="M80 80 C185 120 180 190 300 172 S470 88 600 210"
                fill="none"
                stroke="#2dd4bf"
                strokeWidth="2"
                opacity=".22"
              />
            </svg>
            {[
              [20, 64, "18"],
              [39, 46, "12"],
              [67, 30, "9"],
              [76, 66, "24"],
            ].map(([x, y, count], index) => (
              <div
                key={index}
                className="absolute flex h-11 w-11 items-center justify-center rounded-full border-4 border-[#0a0d16] bg-[#2dd4bf] font-mono text-[9px] font-bold text-[#070812] shadow-[0_0_0_5px_rgba(45,212,191,.12),0_15px_35px_rgba(0,0,0,.5)]"
                style={{ left: `${x}%`, top: `${y}%` }}
              >
                {count}
              </div>
            ))}
            <div className="absolute bottom-5 left-5 right-5 rounded-xl border border-white/[.09] bg-[#0b0d18]/92 p-4 backdrop-blur">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-mono text-[9px] uppercase tracking-[.12em] text-[#2dd4bf]">
                    DUBAI AVAILABILITY INDEX
                  </div>
                  <div className="mt-1 text-[12px] font-extrabold">
                    4 verified sites · 63 current openings
                  </div>
                </div>
                <Radar size={18} className="text-[#8f7aff]" />
              </div>
            </div>
          </div>
        </div>
      </section>
      <section className="border-y border-white/[.08] bg-[#090b15] px-5 py-24 lg:px-8">
        <div className="mx-auto grid max-w-[1260px] gap-10 lg:grid-cols-2">
          <div className="rounded-[26px] border border-[#7457ff]/20 bg-[radial-gradient(circle_at_25%_10%,rgba(116,87,255,.18),transparent_38%),rgba(255,255,255,.02)] p-7 md:p-9">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#7457ff]/20 text-[#a996ff]">
              <Bot size={22} />
            </div>
            <h2 className="mt-8 text-[34px] font-extrabold leading-[.98] tracking-[-.055em]">
              AI that can explain its work—and its limits.
            </h2>
            <p className="mt-5 text-sm leading-7 text-white/64">
              The planner records objective, policy checks, data considered,
              confidence, assumptions, risk and a lower-cost alternative. It
              cannot reserve media, approve spend or activate a campaign.
            </p>
            <div className="mt-7 grid gap-2">
              {[
                "Prompt-risk and sensitive-data preflight",
                "Evidence sources and freshness",
                "Confidence floor and fallback",
                "Human approval before material action",
              ].map((item) => (
                <div
                  key={item}
                  className="flex items-center gap-2 rounded-lg border border-white/[.07] bg-white/[.02] p-3 text-xs text-white/68"
                >
                  <Check size={12} className="text-[#2dd4bf]" />
                  {item}
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-[26px] border border-[#2dd4bf]/20 bg-[radial-gradient(circle_at_80%_10%,rgba(45,212,191,.14),transparent_38%),rgba(255,255,255,.02)] p-7 md:p-9">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2dd4bf]/15 text-[#2dd4bf]">
              <Users size={22} />
            </div>
            <h2 className="mt-8 text-[34px] font-extrabold leading-[.98] tracking-[-.055em]">
              Several jobs for one person. Still several portals.
            </h2>
            <p className="mt-5 text-sm leading-7 text-white/64">
              A small-company owner can be assigned advertiser, creative,
              approval, finance and workspace-admin perspectives. Only one is
              active, signed and navigable at a time; switching rotates the
              session and writes an audit event.
            </p>
            <div className="mt-7 flex flex-wrap gap-2">
              {[
                "Advertiser",
                "Creative",
                "Approvals",
                "Finance",
                "Workspace admin",
              ].map((item, index) => (
                <span
                  key={item}
                  className={`rounded-full border px-3 py-2 text-[10px] font-bold ${index === 0 ? "border-[#2dd4bf]/25 bg-[#2dd4bf]/10 text-[#2dd4bf]" : "border-white/[.08] text-white/58"}`}
                >
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>
      <section className="px-5 py-24 lg:px-8">
        <div className="mx-auto max-w-[1260px]">
          <SectionIntro
            eyebrow="PROOF BEFORE PROMISES"
            title="A reference scenario, clearly labeled."
            body="Harbor Coffee shows how a small team can operate across several job perspectives without turning those roles into one uncontrolled dashboard."
          />
          <div className="mt-12 grid gap-5 lg:grid-cols-[1.2fr_.8fr]">
            <div className="rounded-[24px] border border-white/[.09] bg-white/[.025] p-7">
              <div className="font-mono text-[10px] uppercase tracking-[.11em] text-[#a99cff]">
                REFERENCE SCENARIO / NOT A CUSTOMER CLAIM
              </div>
              <h3 className="mt-4 text-[28px] font-extrabold tracking-[-.045em]">
                Neighborhood launch, five perspectives, one accountable owner.
              </h3>
              <p className="mt-4 text-sm leading-7 text-white/64">
                Rami signs in once, plans from the advertiser portal, switches
                to creative to prepare a variant, enters the approval portal to
                record the decision, and reviews finance separately. Each switch
                is authorized and logged.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                ["5", "assigned perspectives"],
                ["1", "active at a time"],
                ["2 h", "absolute session"],
                ["45 m", "idle timeout"],
              ].map(([value, label]) => (
                <div
                  key={label}
                  className="rounded-2xl border border-white/[.08] bg-white/[.02] p-5"
                >
                  <div className="font-mono text-[22px] text-[#2dd4bf]">
                    {value}
                  </div>
                  <div className="mt-2 text-[10px] font-semibold uppercase tracking-[.09em] text-white/52">
                    {label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function FeaturePage({
  page,
}: {
  page: Exclude<PublicPage, "home" | "pricing" | "contact">;
}) {
  return (
    <section className="px-5 py-24 lg:px-8">
      <div className="mx-auto max-w-[1260px]">
        <SectionIntro
          eyebrow={`${page.toUpperCase()} / CAPABILITY MAP`}
          title="Concrete workflows, visible boundaries."
          body="The platform distinguishes implemented reference controls from provider and infrastructure work that still requires commissioning."
        />
        <div className="mt-12 grid gap-4 md:grid-cols-2">
          {pageFeatures[page].map((feature) => (
            <article
              key={feature.title}
              className="rounded-[22px] border border-white/[.09] bg-white/[.025] p-6 md:p-7"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#7457ff]/15 text-[#8f7aff]">
                <feature.icon size={20} />
              </span>
              <h2 className="mt-7 text-[22px] font-extrabold tracking-[-.04em]">
                {feature.title}
              </h2>
              <p className="mt-3 text-sm leading-6 text-white/64">
                {feature.text}
              </p>
              <div className="mt-5 flex items-center gap-2 border-t border-white/[.07] pt-4 font-mono text-[10px] uppercase tracking-[.09em] text-[#2dd4bf]">
                <ShieldCheck size={11} />
                {feature.note}
              </div>
            </article>
          ))}
        </div>
        {page === "security" && (
          <div className="mt-6 rounded-2xl border border-amber-500/20 bg-amber-500/[.07] p-5 text-sm leading-6 text-amber-100/80">
            <b className="text-amber-100">
              Production acceptance remains separate:
            </b>{" "}
            commissioned IdP/MFA, managed TLS and secrets, WAF/DDoS, database
            encryption and backup restoration, centralized SIEM, SAST/DAST,
            dependency operations, privacy/legal review and an independent
            penetration test are required before calling a deployment
            production-secure.
          </div>
        )}
      </div>
    </section>
  );
}

function Pricing() {
  const plans = [
    {
      name: "Advertiser workspace",
      for: "Individual teams and brands",
      items: [
        "Live marketplace and Screen Passports",
        "Governed AI planning",
        "Campaign, creative and evidence workflows",
        "Profile-based team access",
      ],
    },
    {
      name: "Agency portfolio",
      for: "Multi-client operating teams",
      items: [
        "Isolated client relationships",
        "Plan and approval orchestration",
        "Cross-client reporting controls",
        "Agency administration profiles",
      ],
    },
    {
      name: "Publisher ScreenOS",
      for: "Media owners and venue networks",
      items: [
        "Inventory, floors and availability",
        "Booking and creative operations",
        "Edge fleet and proof-of-play",
        "Revenue and settlement evidence",
      ],
    },
  ];
  return (
    <section className="px-5 py-24 lg:px-8">
      <div className="mx-auto max-w-[1260px]">
        <SectionIntro
          eyebrow="SCOPE BEFORE QUOTE"
          title="Commercial clarity starts with the operating boundary."
          body="Reference access demonstrates workflows. A production quote depends on organizations, seats, inventory, markets, evidence providers, transaction volume, integrations, support and infrastructure."
        />
        <div className="mt-12 grid gap-4 lg:grid-cols-3">
          {plans.map((plan) => (
            <article
              key={plan.name}
              className="rounded-[24px] border border-white/[.09] bg-white/[.025] p-7"
            >
              <div className="font-mono text-[10px] uppercase tracking-[.11em] text-[#2dd4bf]">
                {plan.for}
              </div>
              <h2 className="mt-4 text-[24px] font-extrabold tracking-[-.045em]">
                {plan.name}
              </h2>
              <div className="mt-7 space-y-3">
                {plan.items.map((item) => (
                  <div
                    key={item}
                    className="flex gap-2 text-xs leading-5 text-white/65"
                  >
                    <Check
                      size={12}
                      className="mt-0.5 shrink-0 text-[#8f7aff]"
                    />
                    {item}
                  </div>
                ))}
              </div>
              <Link
                href="/contact"
                className="mt-8 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[.04] px-4 py-3 text-xs font-extrabold"
              >
                Define scope <ArrowRight size={13} />
              </Link>
            </article>
          ))}
        </div>
        <div className="mt-5 rounded-2xl border border-[#7457ff]/20 bg-[#7457ff]/[.07] p-5 text-xs leading-6 text-white/64">
          Media spend, measurement/data fees, payment fees, tax, map/tile
          providers, identity providers, messaging/email, CMS certification,
          cloud infrastructure and managed security services are not hidden
          inside an unspecified platform price.
        </div>
      </div>
    </section>
  );
}

function Contact({
  sent,
  onSubmit,
}: {
  sent: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <section className="px-5 py-24 lg:px-8">
      <div className="mx-auto grid max-w-[1180px] gap-10 lg:grid-cols-[.85fr_1.15fr]">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[.18em] text-[#2dd4bf]">
            WORKING SESSION INPUTS
          </div>
          <h2 className="mt-4 text-[42px] font-extrabold leading-[.96] tracking-[-.06em]">
            Bring the real operating constraints.
          </h2>
          <p className="mt-5 text-sm leading-7 text-white/64">
            We will map organizations, job profiles, approval separation,
            inventory types, ScreenOS/CMS connections, evidence sources, map
            coverage, finance boundaries and production security gates.
          </p>
          <div className="mt-8 space-y-3">
            {[
              "Primary business path and markets",
              "Number of organizations and users",
              "Inventory and CMS landscape",
              "Identity, maps, finance and evidence providers",
              "Security, privacy and residency requirements",
            ].map((item) => (
              <div
                key={item}
                className="flex items-center gap-3 rounded-xl border border-white/[.08] bg-white/[.02] p-4 text-xs text-white/68"
              >
                <Check size={13} className="text-[#2dd4bf]" />
                {item}
              </div>
            ))}
          </div>
        </div>
        <form
          onSubmit={onSubmit}
          className="rounded-[26px] border border-white/[.09] bg-white/[.025] p-6 md:p-8"
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <ContactField label="Name">
              <input required className="auth-field" placeholder="Your name" />
            </ContactField>
            <ContactField label="Work email">
              <input
                required
                type="email"
                className="auth-field"
                placeholder="name@company.com"
              />
            </ContactField>
            <ContactField label="Organization">
              <input
                required
                className="auth-field"
                placeholder="Company or network"
              />
            </ContactField>
            <ContactField label="Primary path">
              <select className="auth-field">
                <option>Advertiser</option>
                <option>Agency</option>
                <option>Publisher / media owner</option>
                <option>Platform / market operator</option>
              </select>
            </ContactField>
            <div className="sm:col-span-2">
              <ContactField label="What must the platform operate?">
                <textarea
                  required
                  className="auth-field min-h-32 resize-y"
                  placeholder="Markets, screens, roles, integrations, evidence and security requirements…"
                />
              </ContactField>
            </div>
          </div>
          <button className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#7457ff] px-5 py-3.5 text-xs font-extrabold">
            Prepare scope request <ArrowRight size={14} />
          </button>
          {sent && (
            <div className="mt-4 rounded-xl border border-[#2dd4bf]/20 bg-[#2dd4bf]/[.08] p-4 text-xs leading-5 text-[#8be9dc]">
              Your request is captured in this reference interface. Production
              CRM/email delivery is intentionally not claimed until a provider
              is commissioned.
            </div>
          )}
        </form>
      </div>
    </section>
  );
}

function SectionIntro({
  eyebrow,
  title,
  body,
}: {
  eyebrow: string;
  title: string;
  body: string;
}) {
  return (
    <div className="max-w-3xl">
      <div className="font-mono text-[10px] uppercase tracking-[.14em] text-[#a99cff]">
        {eyebrow}
      </div>
      <h2 className="mt-4 text-[clamp(34px,5vw,68px)] font-extrabold leading-[.95] tracking-[-.065em]">
        {title}
      </h2>
      <p className="mt-5 max-w-2xl text-[15px] leading-7 text-white/64">
        {body}
      </p>
    </div>
  );
}
function Persona({
  icon: Icon,
  number,
  title,
  text,
  href,
}: {
  icon: LucideIcon;
  number: string;
  title: string;
  text: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="group rounded-[22px] border border-white/[.09] bg-white/[.025] p-6 transition hover:-translate-y-1 hover:border-[#7457ff]/35"
    >
      <div className="flex items-center justify-between">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#7457ff]/15 text-[#8f7aff]">
          <Icon size={20} />
        </span>
        <span className="font-mono text-[10px] text-white/38">{number}</span>
      </div>
      <h3 className="mt-9 text-[24px] font-extrabold tracking-[-.04em]">
        {title}
      </h3>
      <p className="mt-3 min-h-16 text-sm leading-6 text-white/64">{text}</p>
      <span className="mt-5 inline-flex items-center gap-2 text-xs font-extrabold text-[#2dd4bf]">
        Explore workflow{" "}
        <ArrowRight
          size={12}
          className="transition-transform group-hover:translate-x-1"
        />
      </span>
    </Link>
  );
}
function ContactField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="auth-label">{label}</span>
      {children}
    </label>
  );
}
function FooterGroup({ title, links }: { title: string; links: string[][] }) {
  return (
    <div>
      <div className="font-mono text-[10px] uppercase tracking-[.11em] text-white/48">
        {title}
      </div>
      <div className="mt-4 space-y-3">
        {links.map(([label, href]) => (
          <Link
            key={href}
            href={href}
            className="block text-xs font-bold text-white/60 hover:text-white"
          >
            {label}
          </Link>
        ))}
      </div>
    </div>
  );
}
