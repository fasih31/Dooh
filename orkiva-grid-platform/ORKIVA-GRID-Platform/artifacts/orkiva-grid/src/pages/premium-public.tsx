import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  Bot,
  Check,
  ChevronRight,
  CircleCheck,
  Download,
  FileCheck2,
  Layers3,
  LineChart,
  Map,
  Menu,
  Monitor,
  MonitorUp,
  Play,
  ScanLine,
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
import { canInstallPwa, installPwa, isStandalonePwa, subscribePwa } from "@/lib/pwa";
import { apiUrl } from "@/lib/api-url";
import "@/premium-public.css";

export type PublicPage =
  | "home"
  | "product"
  | "advertisers"
  | "agencies"
  | "publishers"
  | "security"
  | "trust"
  | "pricing"
  | "contact";

export type PublicExperiencePage = PublicPage | "marketplace" | "demo";

type SeoEntry = {
  path: string;
  metaTitle: string;
  metaDescription: string;
  priority: string;
};

const publicSeo = publicSeoData as Record<PublicExperiencePage, SeoEntry>;

const pageNavigation: Record<
  PublicExperiencePage,
  Array<{ label: string; href: string }>
> = {
  home: [
    { label: "How it works", href: "#how-it-works" },
    { label: "Who it's for", href: "#who-its-for" },
    { label: "Screens", href: "/marketplace" },
    { label: "Pricing", href: "/pricing" },
  ],
  product: [
    { label: "Overview", href: "#overview" },
    { label: "Operating loop", href: "#operating-loop" },
    { label: "Architecture", href: "#architecture" },
  ],
  advertisers: [
    { label: "Discover", href: "#discover" },
    { label: "Plan", href: "#plan" },
    { label: "Measure", href: "#measure" },
  ],
  agencies: [
    { label: "Portfolio", href: "#portfolio" },
    { label: "Approvals", href: "#approvals" },
    { label: "Reporting", href: "#reporting" },
  ],
  publishers: [
    { label: "Inventory", href: "#inventory" },
    { label: "ScreenOS", href: "#screenos" },
    { label: "Revenue", href: "#revenue" },
  ],
  security: [
    { label: "Architecture", href: "#architecture" },
    { label: "AI policy", href: "#ai-policy" },
    { label: "Disclosure", href: "/legal/security-disclosure" },
  ],
  trust: [
    { label: "Posture", href: "#posture" },
    { label: "Evidence", href: "#evidence" },
    { label: "Boundaries", href: "#boundaries" },
  ],
  pricing: [
    { label: "Plans", href: "#plans" },
    { label: "Media boundary", href: "#boundaries" },
    { label: "FAQ", href: "#faq" },
  ],
  contact: [
    { label: "Product", href: "/product" },
    { label: "Security", href: "/security" },
    { label: "Pricing", href: "/pricing" },
  ],
  marketplace: [
    { label: "Explore", href: "#inventory" },
    { label: "How it works", href: "#how-it-works" },
    { label: "Security", href: "/security" },
    { label: "Demo", href: "/demo" },
  ],
  demo: [
    { label: "Demo journey", href: "#demo-journey" },
    { label: "Perspectives", href: "#demo-perspectives" },
    { label: "Marketplace", href: "/marketplace" },
    { label: "Security", href: "/security" },
  ],
};

const heroImage: Partial<Record<PublicExperiencePage, string>> = {
  home: "/images/hfd-all-home-v1.jpg",
  advertisers: "/images/hfd-all-advertiser-v1.jpg",
  agencies: "/images/hfd-all-agency-v1.jpg",
  publishers: "/images/hfd-all-publisher-v1.jpg",
  contact: "/images/hfd-all-contact-v1.jpg",
};

function usePublicSeo(page: PublicExperiencePage) {
  useEffect(() => {
    const seo = publicSeo[page];
    document.title = seo.metaTitle;
    document.documentElement.lang = "en";
    document.documentElement.dir = "ltr";
    document.documentElement.classList.add("dark");

    const upsertMeta = (
      selector: string,
      attributes: Record<string, string>,
    ) => {
      let element = document.head.querySelector<HTMLMetaElement>(selector);
      if (!element) {
        element = document.createElement("meta");
        document.head.appendChild(element);
      }
      Object.entries(attributes).forEach(([key, value]) =>
        element?.setAttribute(key, value),
      );
    };

    const image = `${window.location.origin}${heroImage[page] ?? heroImage.home}`;
    upsertMeta('meta[name="description"]', {
      name: "description",
      content: seo.metaDescription,
    });
    upsertMeta('meta[name="robots"]', {
      name: "robots",
      content:
        "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
    });
    upsertMeta('meta[property="og:title"]', {
      property: "og:title",
      content: seo.metaTitle,
    });
    upsertMeta('meta[property="og:description"]', {
      property: "og:description",
      content: seo.metaDescription,
    });
    upsertMeta('meta[property="og:type"]', {
      property: "og:type",
      content: "website",
    });
    upsertMeta('meta[property="og:url"]', {
      property: "og:url",
      content: `${window.location.origin}${seo.path}`,
    });
    upsertMeta('meta[property="og:image"]', {
      property: "og:image",
      content: image,
    });
    upsertMeta('meta[name="twitter:card"]', {
      name: "twitter:card",
      content: "summary_large_image",
    });
    upsertMeta('meta[name="twitter:title"]', {
      name: "twitter:title",
      content: seo.metaTitle,
    });
    upsertMeta('meta[name="twitter:description"]', {
      name: "twitter:description",
      content: seo.metaDescription,
    });
    upsertMeta('meta[name="twitter:image"]', {
      name: "twitter:image",
      content: image,
    });

    let canonical = document.head.querySelector<HTMLLinkElement>(
      'link[rel="canonical"]',
    );
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = `${window.location.origin}${seo.path}`;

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
          logo: `${window.location.origin}/pwa-512.png`,
        },
        {
          "@type": "SoftwareApplication",
          name: "ORKIVA GRID",
          applicationCategory: "BusinessApplication",
          operatingSystem: "Web, PWA",
          url: `${window.location.origin}${seo.path}`,
          description: seo.metaDescription,
        },
      ],
    });
  }, [page]);
}

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`pg-brand ${dark ? "pg-brand-dark" : ""}`}>
      <span className="pg-mark" aria-hidden="true">
        <ScanLine size={16} />
      </span>
      <span>ORKIVA GRID</span>
    </span>
  );
}

function SiteHeader({
  page,
  light,
}: {
  page: PublicExperiencePage;
  light: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [installable, setInstallable] = useState(canInstallPwa());
  const [installed, setInstalled] = useState(isStandalonePwa());
  useEffect(() => setOpen(false), [page]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);
  useEffect(() => {
    const unsubscribe = subscribePwa(() => {
      setInstallable(canInstallPwa());
      setInstalled(isStandalonePwa());
    });
    return () => { unsubscribe(); };
  }, []);

  const requestInstall = async () => {
    const result = await installPwa();
    setInstallable(canInstallPwa());
    setInstalled(result === "accepted" || isStandalonePwa());
  };

  return (
    <header className={`pg-nav ${light ? "pg-nav-light" : ""}`}>
      <Link href="/" aria-label="ORKIVA GRID home">
        <Brand dark={light} />
      </Link>
      <nav className="pg-nav-links" aria-label="Primary navigation">
        <a href="/#how-it-works">How it works</a>
        <Link href="/solutions/advertisers">For brands</Link>
        <Link href="/solutions/publishers">For screen owners</Link>
        <Link href="/marketplace">Screens</Link>
        <Link href="/pricing">Pricing</Link>
      </nav>
      <div className="pg-nav-actions">
        <Link className="pg-nav-signin" href="/sign-in">
          Sign in
        </Link>
        <Link className="pg-button pg-nav-cta" href="/create-account">
          Get started <ArrowRight size={14} />
        </Link>
        <button
          className="pg-menu"
          type="button"
          aria-label={open ? "Close navigation" : "Open navigation"}
          aria-expanded={open}
          aria-controls="public-mobile-navigation"
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      {open && (
        <nav
          id="public-mobile-navigation"
          className="pg-mobile-nav"
          aria-label="Mobile navigation"
        >
          {[
            { label: "How it works", href: "/#how-it-works" },
            { label: "For brands", href: "/solutions/advertisers" },
            { label: "For screen owners", href: "/solutions/publishers" },
            { label: "Screens", href: "/marketplace" },
            { label: "Pricing", href: "/pricing" },
            { label: "Help", href: "/help" },
            { label: "Contact", href: "/contact" },
          ].map((item) => (
            <Link key={`mobile-${item.label}`} href={item.href}>
              <span>{item.label}</span>
              <ChevronRight size={16} />
            </Link>
          ))}
          <div className="pg-mobile-actions">
            <Link className="pg-button-ghost" href="/sign-in">
              Sign in
            </Link>
            <Link className="pg-button" href="/create-account">
              Get started
            </Link>
          </div>
          {!installed && (
            <button
              className="pg-mobile-install"
              type="button"
              onClick={() => void requestInstall()}
              disabled={!installable}
            >
              <Download size={15} />
              {installable ? "Install mobile app" : "Install from browser menu"}
            </button>
          )}
        </nav>
      )}
    </header>
  );
}

function PublicSubnav({ page, light }: { page: PublicExperiencePage; light: boolean }) {
  const items = pageNavigation[page];
  return <div className={`pg-subnav ${light ? "pg-subnav-light" : ""}`}><div className="pg-subnav-inner"><span className="pg-subnav-label">{page === "home" ? "Explore GRID" : page === "marketplace" ? "Inventory" : page === "demo" ? "Guided demo" : "In this section"}</span>{items.slice(0, 4).map(item => <Link key={`sub-${page}-${item.label}`} href={item.href}>{item.label}<ChevronRight size={12} /></Link>)}<Link className="pg-subnav-end" href="/contact">Talk to ORKIVA <ArrowRight size={12} /></Link></div></div>;
}

export function PublicSite({ page = "home" }: { page?: PublicPage }) {
  const light = page === "trust" || page === "contact";
  return (
    <PublicFrame page={page} light={light}>
      <PageHero page={page} />
      <PageBody page={page} />
      <FinalCta light={light} />
    </PublicFrame>
  );
}

export function PublicFrame({
  page,
  light = false,
  children,
}: {
  page: PublicExperiencePage;
  light?: boolean;
  children: ReactNode;
}) {
  usePublicSeo(page);
  return (
    <div className={`pg-site ${light ? "pg-site-light" : ""}`}>
      <a className="pg-skip" href="#main-content">
        Skip to main content
      </a>
      <SiteHeader page={page} light={light} />
      <main id="main-content">{children}</main>
      <SiteFooter light={light} />
    </div>
  );
}

function PageHero({ page }: { page: PublicPage }) {
  switch (page) {
    case "home":
      return <HomeHero />;
    case "product":
      return <ProductHero />;
    case "advertisers":
      return <AdvertiserHero />;
    case "agencies":
      return <AgencyHero />;
    case "publishers":
      return <PublisherHero />;
    case "security":
      return <SecurityHero />;
    case "trust":
      return <TrustHero />;
    case "pricing":
      return <PricingHero />;
    case "contact":
      return <ContactHero />;
  }
}

type PublicAvailability = {
  generatedAt?: string;
  status?: string;
  sites?: unknown[];
};

function usePublicAvailability() {
  const [availability, setAvailability] = useState<{
    count: number;
    state: "loading" | "available" | "commissioning" | "unavailable";
  }>({ count: 0, state: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetch(apiUrl("/api/public/marketplace"), {
      headers: { accept: "application/json" },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(`Marketplace returned ${response.status}`);
        return (await response.json()) as PublicAvailability;
      })
      .then((result) => {
        const count = Array.isArray(result.sites) ? result.sites.length : 0;
        setAvailability({
          count,
          state:
            result.status === "commissioning" || count === 0
              ? "commissioning"
              : "available",
        });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setAvailability({ count: 0, state: "unavailable" });
      });
    return () => controller.abort();
  }, []);

  return availability;
}

function HomeHero() {
  const availability = usePublicAvailability();
  const live = availability.state === "available" && availability.count > 0;
  return (
    <>
      <section className="pg-home-hero pg-home-hero-v2" aria-labelledby="home-heading">
        <div className="pg-hero-media">
          <img
            src={heroImage.home}
            alt="Digital advertising screens on buildings at night"
            fetchPriority="high"
          />
        </div>
        <div className="pg-home-shade" />
        <div className="pg-home-content">
          <div className="pg-hero-copy">
            <span className="pg-eyebrow pg-live">
              {live
                ? `${availability.count} ${availability.count === 1 ? "screen" : "screens"} open for booking`
                : "UAE and Saudi Arabia"}
            </span>
            <h1 id="home-heading" className="pg-display">
              Put your ad on <em>city screens.</em>
            </h1>
            <p className="pg-lead">
              Tell us who you want to reach and your budget. Our AI picks the
              right screens, the government approves your ad, you pay, and it
              plays.
            </p>
            <div className="pg-actions">
              <Link className="pg-button" href="/create-account" data-testid="home-start-advertising">
                Start advertising <ArrowRight size={15} />
              </Link>
              <Link className="pg-button-ghost" href="/create-account?as=publisher" data-testid="home-list-screens">
                <Monitor size={15} /> List your screens
              </Link>
            </div>
            <p className="pg-hero-note">Free to join. You pay only for ads that are approved.</p>
          </div>
          <aside className="pg-plan-card" aria-label="An example of what the AI planner gives you">
            <span className="pg-plan-label"><Sparkles size={13} /> Example</span>
            <p className="pg-plan-ask">"A new game for teens aged 12 to 17 in Riyadh. Budget SAR 50,000 for two weeks."</p>
            <ul>
              <li><span>Screens near schools and malls</span><b>6</b></li>
              <li><span>Hours</span><b>2 pm to 10 pm</b></li>
              <li><span>Expected views</span><b>210,000</b></li>
              <li><span>Total with VAT</span><b>SAR 48,300</b></li>
            </ul>
            <small>Each screen comes with a reason, like "on a school route".</small>
          </aside>
        </div>
      </section>
      <section className="pg-proof-bar" aria-label="Why it is safe to book">
        <Proof icon={ShieldCheck} title="Approved by the government" text="Every ad is checked before it plays" />
        <Proof icon={CircleCheck} title="Pay only when approved" text="Nothing to pay if it is refused" />
        <Proof icon={LineChart} title="See every play" text="Plays, hours and views per screen" />
      </section>
    </>
  );
}

function ProductHero() {
  const layers = [
    "Marketplace",
    "Planner",
    "Exchange",
    "ScreenOS",
    "Edge",
    "Measure",
    "AI Control",
  ];
  return (
    <section className="pg-product-hero" aria-labelledby="product-heading">
      <div className="pg-product-top">
        <div className="pg-hero-copy">
          <span className="pg-eyebrow pg-cyan">
            One governed operating system
          </span>
          <h1 id="product-heading" className="pg-display">
            The intelligence behind every screen.
          </h1>
          <p className="pg-lead">
            Seven operating layers. One accountable chain.
          </p>
          <div className="pg-actions">
            <a className="pg-button" href="#operating-loop">
              Explore the platform <ArrowRight size={15} />
            </a>
          </div>
        </div>
        <div className="pg-console" aria-label="Marketplace interface preview">
          <div className="pg-console-head">
            <span className="pg-live">Marketplace / Dubai</span>
            <span>Campaign manager</span>
          </div>
          <div className="pg-console-grid">
            <aside>
              <span className="is-current">
                <Map size={14} /> Marketplace
              </span>
              <span>
                <Sparkles size={14} /> Planner
              </span>
              <span>
                <Monitor size={14} /> ScreenOS
              </span>
              <span>
                <LineChart size={14} /> Evidence
              </span>
            </aside>
            <div className="pg-console-map">
              <span className="pg-map-route" />
              <span className="pg-map-node one">18</span>
              <span className="pg-map-node two">12</span>
              <span className="pg-map-node three">9</span>
            </div>
          </div>
        </div>
      </div>
      <div className="pg-os-loop" id="operating-loop">
        {layers.map((layer, index) => (
          <div key={layer}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{layer}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function AdvertiserHero() {
  const [objective, setObjective] = useState("Launch");
  return (
    <>
      <section
        className="pg-advertiser-hero"
        aria-labelledby="advertiser-heading"
      >
        <div className="pg-advertiser-copy">
          <span className="pg-eyebrow">For advertisers</span>
          <h1 id="advertiser-heading" className="pg-display">
            Make the city <em>remember you.</em>
          </h1>
          <p className="pg-lead">Brief the outcome. GRID finds the moments.</p>
          <div className="pg-actions">
            <Link className="pg-button-light" href="/marketplace">
              See what’s open <ArrowRight size={15} />
            </Link>
          </div>
        </div>
        <div className="pg-advertiser-image">
          <img
            src={heroImage.advertisers}
            alt="Young adults engaging with a vivid outdoor media moment"
          />
          <div className="pg-brief-builder">
            <div>
              <span>Campaign brief</span>
              <span className="pg-live">Marketplace inventory</span>
            </div>
            <div
              className="pg-objectives"
              role="group"
              aria-label="Campaign objective"
            >
              {["Launch", "Footfall", "Awareness"].map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={objective === item}
                  onClick={() => setObjective(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
      <section
        className="pg-advertiser-strip"
        aria-label="Campaign reference metrics"
      >
        <Metric value="Marketplace" label="Current inventory" />
        <Metric value="Districts" label="Filter by place" />
        <Metric value="Explainable" label="Plan rationale" />
        <Metric value="Human" label="Approval before spend" />
      </section>
    </>
  );
}

function AgencyHero() {
  const [client, setClient] = useState("Retail brand");
  return (
    <>
      <section className="pg-agency-hero" aria-labelledby="agency-heading">
        <div className="pg-hero-media">
          <img
            src={heroImage.agencies}
            alt="Agency team planning outdoor media across several client portfolios"
          />
        </div>
        <div className="pg-agency-shade" />
        <div className="pg-agency-layout">
          <div
            className="pg-client-rail"
            role="list"
            aria-label="Client portfolio"
          >
            {["Retail brand", "Hospitality", "Enterprise"].map((item) => (
              <button
                key={item}
                type="button"
                className={client === item ? "is-current" : ""}
                onClick={() => setClient(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="pg-agency-copy">
            <span className="pg-eyebrow pg-cyan">For agencies</span>
            <h1 id="agency-heading" className="pg-display">
              Run every client. <em>Blur none.</em>
            </h1>
            <p className="pg-lead">
              One operating system. Clean budgets, approvals and evidence for
              every account.
            </p>
            <div className="pg-actions">
              <a className="pg-button" href="#portfolio">
                Explore agency control <ArrowRight size={15} />
              </a>
            </div>
          </div>
        </div>
      </section>
      <PortfolioLanes />
    </>
  );
}

function PublisherHero() {
  return (
    <>
      <section
        className="pg-publisher-hero"
        aria-labelledby="publisher-heading"
      >
        <div className="pg-hero-media">
          <img
            src={heroImage.publishers}
            alt="Media operations crew maintaining a premium architectural digital screen"
          />
        </div>
        <div className="pg-publisher-shade" />
        <div className="pg-publisher-content">
          <div className="pg-hero-copy">
            <span className="pg-eyebrow pg-gold">For media owners</span>
            <h1 id="publisher-heading" className="pg-display">
              Every screen becomes a <em>trusted asset.</em>
            </h1>
            <p className="pg-lead">
              Publish availability. Operate the network. Reconcile
              evidence-backed revenue.
            </p>
            <div className="pg-actions">
              <Link className="pg-button" href="/create-account">
                Create a Screen Passport <ArrowRight size={15} />
              </Link>
            </div>
          </div>
          <aside className="pg-passport" aria-label="Screen Passport">
            <div className="pg-passport-head">
              <span>ILLUSTRATIVE SCREEN PASSPORT</span>
              <span className="pg-live">Online</span>
            </div>
            <div className="pg-passport-grid">
              <Metric value="Monitored" label="Screen health" />
              <Metric value="Published" label="Availability" />
              <Metric value="Protected" label="Publisher floor" />
              <Metric value="Required" label="Playback proof" />
            </div>
          </aside>
        </div>
      </section>
      <section className="pg-telemetry" aria-label="Publisher capabilities">
        <Metric value="Inventory" label="Current and bookable" />
        <Metric value="ScreenOS" label="Health and playback" />
        <Metric value="Revenue" label="Evidence-linked settlement" />
      </section>
    </>
  );
}

function SecurityHero() {
  return (
    <section className="pg-security-hero" aria-labelledby="security-heading">
      <div className="pg-security-grid">
        <div className="pg-hero-copy">
          <span className="pg-eyebrow pg-cyan">Trust by architecture</span>
          <h1 id="security-heading" className="pg-display">
            Trust is not a badge. <em>It is the runtime.</em>
          </h1>
          <p className="pg-lead">
            Identity, scope, action and evidence are enforced as one chain.
          </p>
          <div className="pg-actions">
            <a className="pg-button" href="#architecture">
              Review the architecture <ArrowRight size={15} />
            </a>
          </div>
        </div>
        <div
          className="pg-trust-orbit"
          aria-label="Security control architecture"
        >
          <span className="pg-orbit-ring one" />
          <span className="pg-orbit-ring two" />
          <span className="pg-orbit-ring three" />
          <span className="pg-orbit-core">
            <ShieldCheck size={34} />
          </span>
          <span className="pg-orbit-label a">Identity</span>
          <span className="pg-orbit-label b">Tenant scope</span>
          <span className="pg-orbit-label c">AI policy</span>
          <span className="pg-orbit-label d">Audit</span>
        </div>
      </div>
      <div className="pg-control-stack">
        {["Authenticate", "Authorize", "Constrain", "Evidence"].map(
          (item, index) => (
            <div key={item}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <strong>{item}</strong>
            </div>
          ),
        )}
      </div>
    </section>
  );
}

const trustRows = [
  ["Signed perspective sessions", "Enforced"],
  ["Tenant and resource scope", "Enforced"],
  ["Governed AI preflight", "Enforced"],
  ["Production IdP / MFA", "Commission"],
];

function TrustHero() {
  return (
    <section
      className="pg-trust-main"
      id="posture"
      aria-labelledby="trust-heading"
    >
      <div className="pg-trust-intro">
        <div className="pg-hero-copy">
          <span className="pg-eyebrow pg-green">Trust Center</span>
          <h1 id="trust-heading" className="pg-display">
            Evidence you can inspect.
          </h1>
          <p className="pg-lead">
            Reference controls, current boundaries and commissioning
            requirements—clearly separated.
          </p>
        </div>
        <div className="pg-posture-sheet">
          <div className="pg-posture-head">
            <span>
              <CircleCheck size={15} /> Reference platform online
            </span>
            <span>Updated today</span>
          </div>
          {trustRows.map(([label, status]) => (
            <div className="pg-posture-row" key={label}>
              <span>{label}</span>
              <strong
                className={status === "Commission" ? "is-commission" : ""}
              >
                {status}
              </strong>
            </div>
          ))}
        </div>
      </div>
      <DocumentShelf />
    </section>
  );
}

function PricingHero() {
  const [mode, setMode] = useState("Advertiser");
  return (
    <section
      className="pg-pricing-main"
      id="plans"
      aria-labelledby="pricing-heading"
    >
      <div className="pg-pricing-intro">
        <span className="pg-eyebrow pg-cyan">Commercial models</span>
        <h1 id="pricing-heading" className="pg-display">
          Pay for the operating model—not mystery.
        </h1>
        <p className="pg-lead">
          Platform, media and providers stay visibly separate.
        </p>
        <div
          className="pg-price-modes"
          role="group"
          aria-label="Choose pricing audience"
        >
          {["Advertiser", "Agency", "Publisher"].map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={mode === item}
              onClick={() => setMode(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <div className="pg-price-stage">
        <PricePanel
          label="START"
          name="Launch"
          value="1 market"
          text="For focused teams proving the first operating model."
          features={[
            "Live marketplace",
            "Governed planner",
            "Evidence workspace",
          ]}
        />
        <PricePanel
          label="SCALE"
          name="Network"
          value={mode}
          text="Multi-market control with custom profiles and integrations."
          features={[
            "Portfolio governance",
            "Advanced approvals",
            "Provider gateways",
          ]}
          featured
        />
        <article className="pg-price-panel pg-price-enterprise">
          <span>ENTERPRISE</span>
          <h2>Commissioned</h2>
          <strong className="pg-price-big">Custom</strong>
          <p>Identity, infrastructure, residency and assurance.</p>
          <Link className="pg-button" href="/contact">
            Scope it <ArrowRight size={14} />
          </Link>
        </article>
      </div>
    </section>
  );
}

function ContactHero() {
  const [path, setPath] = useState("Advertiser");
  const [market, setMarket] = useState("UAE");
  return (
    <section className="pg-contact-hero" aria-labelledby="contact-heading">
      <div className="pg-contact-copy">
        <span className="pg-eyebrow pg-green">Design your GRID</span>
        <h1 id="contact-heading" className="pg-display">
          Bring the market. <em>We’ll map the system.</em>
        </h1>
        <p className="pg-lead">A working session—not a generic sales call.</p>
      </div>
      <div className="pg-contact-image">
        <img
          src={heroImage.contact}
          alt="Small team mapping a physical advertising network in a design workshop"
        />
        <form
          className="pg-workshop-form"
          onSubmit={(event) => {
            event.preventDefault();
            document
              .getElementById("contact-form")
              ?.scrollIntoView({ behavior: "smooth" });
          }}
        >
          <strong>Plan a working session</strong>
          <div className="pg-form-grid">
            <label>
              <span>I represent</span>
              <select
                value={path}
                onChange={(event) => setPath(event.target.value)}
              >
                <option>Advertiser</option>
                <option>Agency</option>
                <option>Media owner</option>
              </select>
            </label>
            <label>
              <span>First market</span>
              <select
                value={market}
                onChange={(event) => setMarket(event.target.value)}
              >
                <option>UAE</option>
                <option>Saudi Arabia</option>
                <option>Other</option>
              </select>
            </label>
          </div>
          <button className="pg-button" type="submit">
            Continue to brief <ArrowRight size={14} />
          </button>
        </form>
      </div>
    </section>
  );
}

function PageBody({ page }: { page: PublicPage }) {
  switch (page) {
    case "home":
      return <HomeBody />;
    case "product":
      return <ProductBody />;
    case "advertisers":
      return <AdvertiserBody />;
    case "agencies":
      return <AgencyBody />;
    case "publishers":
      return <PublisherBody />;
    case "security":
      return <SecurityBody />;
    case "trust":
      return <TrustBody />;
    case "pricing":
      return <PricingBody />;
    case "contact":
      return <ContactBody />;
  }
}

function HomeBody() {
  return (
    <>
      <section className="pg-section" id="how-it-works">
        <SectionIntro
          eyebrow="HOW IT WORKS"
          title="Three steps, about two minutes."
          body="No agency, no phone calls, no paperwork. You see the price before you send anything."
        />
        <ol className="pg-steps">
          {[
            [Sparkles, "Say who you want to reach", "Describe your product, the age group, the city and your budget. The AI suggests screens near the places those people go."],
            [Map, "Pick screens and dates", "Change anything you like. You see every screen on a map with its size, street and price, and the total with VAT."],
            [ShieldCheck, "Approved, paid, playing", "ORKIVA checks your ad, then the government approves it. You pay the invoice and it starts on your date."],
          ].map(([Icon, title, text], index) => {
            const StepIcon = Icon as LucideIcon;
            return (
              <li key={title as string}>
                <span className="pg-step-number">{index + 1}</span>
                <StepIcon size={20} />
                <h3>{title as string}</h3>
                <p>{text as string}</p>
              </li>
            );
          })}
        </ol>
      </section>
      <section className="pg-section" id="who-its-for">
        <SectionIntro
          eyebrow="WHO IT IS FOR"
          title="Brands book screens. Owners earn from them."
          body="One marketplace with two sides, and the government in the loop for every ad."
        />
        <div className="pg-two">
          <div className="pg-two-card">
            <Target size={22} />
            <h3>For brands and agencies</h3>
            <ul>
              <li><Check size={14} /> AI picks screens for your audience and budget</li>
              <li><Check size={14} /> Book by area, hour and date, from one day</li>
              <li><Check size={14} /> Ads that react to weather, time or prayer times</li>
              <li><Check size={14} /> Reports on plays and views for every screen</li>
            </ul>
            <Link className="pg-button" href="/create-account">Start advertising <ArrowRight size={14} /></Link>
          </div>
          <div className="pg-two-card">
            <Monitor size={22} />
            <h3>For screen owners</h3>
            <ul>
              <li><Check size={14} /> List each screen with its permit, size and price</li>
              <li><Check size={14} /> Brands pay before their ad plays</li>
              <li><Check size={14} /> AI suggests prices by hour of the day</li>
              <li><Check size={14} /> See bookings, earnings and payouts in one place</li>
            </ul>
            <Link className="pg-button-ghost" href="/create-account?as=publisher">List your screens <ArrowRight size={14} /></Link>
          </div>
        </div>
      </section>
      <section className="pg-section pg-places" id="where-ads-play">
        <SectionIntro
          eyebrow="WHERE YOUR AD PLAYS"
          title="Real screens on real streets."
          body="Every screen is listed by its owner with a checked permit, its exact location, size and opening hours."
        />
        <div className="pg-places-grid">
          {[
            ["/images/orkiva-grid-city-network-v1.jpg", "City centre towers", "Large screens on main roads and towers", "pg-place-wide"],
            ["/images/hfd-all-advertiser-v1.jpg", "Malls and shopping streets", "Where families and teens spend time", ""],
            ["/images/hfd-all-publisher-v1.jpg", "Owned and run locally", "Owners keep control of every slot", ""],
          ].map(([src, title, text, cls]) => (
            <figure key={title} className={`pg-place ${cls}`}>
              <img src={src} alt="" decoding="async" />
              <figcaption><strong>{title}</strong><span>{text}</span></figcaption>
            </figure>
          ))}
        </div>
        <div className="pg-stats" aria-label="How booking works in numbers">
          <div><b>2 min</b><span>to plan and price a campaign</span></div>
          <div><b>1 day</b><span>shortest booking you can make</span></div>
          <div><b>0</b><span>to pay if your ad is refused</span></div>
          <div><b>2</b><span>countries, each with its own regulator</span></div>
        </div>
      </section>
      <section className="pg-section" id="questions">
        <div className="pg-qa-layout">
          <SectionIntro eyebrow="QUESTIONS" title="Good to know" body="Short answers to what people ask first. Anything else, we are happy to help." />
        <div className="pg-qa">
          {[
            ["When do I pay?", "After the government approves your ad you get an invoice. Pay it before the start date. The ad plays only once it is paid."],
            ["What if my ad is refused?", "You pay nothing. You see the reason and can send a new version."],
            ["Which countries?", "The UAE and Saudi Arabia today. Each country has its own currency, VAT and regulator, and we handle that for you."],
            ["What does it cost?", "Each screen has a daily price set by its owner. You see the full total, with the service fee and VAT, before you send."],
            ["How do screen owners get paid?", "Brands pay ORKIVA first. Owners are paid out for each booking, minus the ORKIVA commission."],
          ].map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
        </div>
      </section>
    </>
  );
}

function ProductBody() {
  return (
    <>
      <section className="pg-section pg-product-blueprint" id="overview">
        <SectionIntro
          eyebrow="THE OPERATING SPINE"
          title="One state model from brief to settlement."
          body="No handoff disappears into a spreadsheet. Each layer inherits organization scope, policy, evidence and audit context."
        />
        <div className="pg-blueprint-grid">
          <div className="pg-blueprint-rail">
            {["Demand", "Transaction", "Supply", "Evidence"].map(
              (item, index) => (
                <div key={item}>
                  <span>0{index + 1}</span>
                  <strong>{item}</strong>
                </div>
              ),
            )}
          </div>
          <div className="pg-blueprint-canvas">
            <div className="pg-blueprint-line" />
            {[
              "Brief",
              "Plan",
              "Deal",
              "Creative",
              "Playback",
              "Outcome",
              "Settlement",
            ].map((item, index) => (
              <span
                key={item}
                style={{
                  left: `${7 + index * 14.2}%`,
                  top: `${index % 2 ? 58 : 30}%`,
                }}
              >
                {item}
              </span>
            ))}
          </div>
        </div>
      </section>
      <section className="pg-section pg-architecture" id="architecture">
        <div className="pg-architecture-copy">
          <span className="pg-eyebrow pg-cyan">Accountable intelligence</span>
          <h2>Models reason. Policy authorizes. Services transact.</h2>
          <p>
            AI may analyze, draft and simulate. It cannot independently spend,
            approve creative, publish inventory, activate screens or release
            settlement.
          </p>
        </div>
        <div className="pg-architecture-stack">
          <div>
            <Sparkles size={18} />
            <strong>Reason</strong>
            <span>Context · confidence · alternatives</span>
          </div>
          <div>
            <ShieldCheck size={18} />
            <strong>Authorize</strong>
            <span>Role · scope · policy · approval</span>
          </div>
          <div>
            <Zap size={18} />
            <strong>Transact</strong>
            <span>Idempotency · evidence · audit</span>
          </div>
        </div>
      </section>
    </>
  );
}

function AdvertiserBody() {
  const steps = [
    [
      "01",
      "Discover by place",
      "Compare current openings, context, price and Screen Passport quality.",
    ],
    [
      "02",
      "Plan with reasons",
      "See why each site fits, what remains modeled and which option costs less.",
    ],
    [
      "03",
      "Approve with control",
      "Creative and budget move through named human gates before booking.",
    ],
    [
      "04",
      "Read honest evidence",
      "Observed playback stays separate from modeled reach and directional outcomes.",
    ],
  ];
  return (
    <>
      <section className="pg-section pg-advertiser-journey" id="discover">
        <SectionIntro
          eyebrow="FROM OUTCOME TO MOMENT"
          title="The plan remains understandable at every step."
          body="Start with the business objective, then reveal inventory, rationale, risk and proof progressively."
        />
        <div className="pg-journey-list">
          {steps.map(([number, title, text]) => (
            <article key={number}>
              <span>{number}</span>
              <h2>{title}</h2>
              <p>{text}</p>
              <ChevronRight size={18} />
            </article>
          ))}
        </div>
      </section>
      <section className="pg-section pg-outcome-board" id="measure">
        <div>
          <span className="pg-eyebrow">Reference campaign</span>
          <h2>Observed first. Modeled second.</h2>
          <p>
            The evidence ladder keeps proof-of-play, opportunity, interaction
            and attributed outcomes visibly distinct.
          </p>
        </div>
        <div className="pg-outcome-metrics">
          <Metric value="Observed" label="Playback evidence" />
          <Metric value="Modeled" label="Opportunity estimate" />
          <Metric value="Attributed" label="Outcome analysis" />
          <Metric value="High" label="Evidence confidence" />
        </div>
      </section>
    </>
  );
}

function AgencyBody() {
  return (
    <>
      <section className="pg-section pg-agency-portfolio" id="portfolio">
        <SectionIntro
          eyebrow="PORTFOLIO CONTROL"
          title="One team. Many clients. No invisible crossover."
          body="Every client relationship carries its own organization scope, budget, approvers, evidence and billing boundary."
        />
        <div
          className="pg-portfolio-table"
          role="table"
          aria-label="Client governance overview"
        >
          <div className="pg-table-head" role="row">
            <span>Client</span>
            <span>Stage</span>
            <span>Authority</span>
            <span>Evidence</span>
          </div>
          {[
            ["Retail brand", "Approved", "Planner + approver", "Observed"],
            ["Hospitality", "Creative", "Manager + designer", "Pending"],
            ["Enterprise", "Planning", "Agency manager", "Modeled"],
          ].map((row) => (
            <div role="row" key={row[0]}>
              {row.map((cell) => (
                <span role="cell" key={cell}>
                  {cell}
                </span>
              ))}
            </div>
          ))}
        </div>
      </section>
      <section className="pg-section pg-approval-theatre" id="approvals">
        <div className="pg-approval-copy">
          <span className="pg-eyebrow pg-cyan">Approval orchestration</span>
          <h2>A decision should arrive with context—not detective work.</h2>
          <p>
            Reviewers see the plan, creative, budget delta, publisher
            conditions, AI rationale and separation-of-duty warning in one
            decision surface.
          </p>
        </div>
        <div className="pg-approval-card">
          <span>CREATIVE / DUBAI LAUNCH</span>
          <strong>Ready for client decision</strong>
          <div>
            <Check size={14} /> Publisher policy passed
          </div>
          <div>
            <Check size={14} /> Budget within authority
          </div>
          <div>
            <ShieldCheck size={14} /> Self-approval prevented
          </div>
          <button type="button">Review decision</button>
        </div>
      </section>
    </>
  );
}

function PublisherBody() {
  return (
    <>
      <section className="pg-section pg-passport-story" id="inventory">
        <SectionIntro
          eyebrow="SCREEN PASSPORT"
          title="A living identity for every physical media asset."
          body="Ownership, technical capability, availability, restrictions, verification, health and evidence travel together."
        />
        <div className="pg-passport-detail">
          <div className="pg-passport-score">
            <span>VERIFICATION GATES</span>
            <strong>5</strong>
            <small>/ 5</small>
            <i />
          </div>
          <div className="pg-passport-facts">
            {[
              "Location verified",
              "Ownership confirmed",
              "CMS connected",
              "Playback evidence active",
              "Rate floor protected",
              "Availability published",
            ].map((item) => (
              <span key={item}>
                <CircleCheck size={14} /> {item}
              </span>
            ))}
          </div>
        </div>
      </section>
      <section className="pg-section pg-network-operations" id="screenos">
        <div>
          <span className="pg-eyebrow pg-gold">Network operations</span>
          <h2>See revenue and reliability as the same operating story.</h2>
          <p>
            Availability is trusted only when identity, device health, creative
            readiness and evidence capability agree.
          </p>
        </div>
        <div
          className="pg-telemetry-chart"
          aria-label="Reference screen telemetry"
        >
          <span style={{ height: "62%" }} />
          <span style={{ height: "78%" }} />
          <span style={{ height: "70%" }} />
          <span style={{ height: "88%" }} />
          <span style={{ height: "82%" }} />
          <span style={{ height: "94%" }} />
          <span style={{ height: "90%" }} />
        </div>
      </section>
    </>
  );
}

function SecurityBody() {
  const controls = [
    [
      ShieldCheck,
      "Session authority",
      "Signed organization and active perspective are verified together.",
    ],
    [
      Users,
      "Profile-based RBAC",
      "One person may hold several assigned perspectives; only one is active.",
    ],
    [
      Workflow,
      "Critical action gates",
      "Origin, role, scope, approval and idempotency are enforced server-side.",
    ],
    [
      Bot,
      "Governed AI",
      "Prompt risk, sensitive data and authority are checked before model work.",
    ],
  ] as Array<[LucideIcon, string, string]>;
  return (
    <>
      <section className="pg-section pg-security-controls" id="architecture">
        <SectionIntro
          eyebrow="DEFENSE IN THE WORKFLOW"
          title="Security controls follow the business action."
          body="Hidden buttons are never the boundary. The API revalidates identity, organization, authority and transaction state."
        />
        <div className="pg-security-grid-cards">
          {controls.map(([Icon, title, text]) => (
            <article key={title}>
              <Icon size={21} />
              <h2>{title}</h2>
              <p>{text}</p>
              <span>REFERENCE ENFORCEMENT</span>
            </article>
          ))}
        </div>
      </section>
      <section className="pg-section pg-ai-boundary" id="ai-policy">
        <div>
          <span className="pg-eyebrow pg-cyan">AI authority boundary</span>
          <h2>Recommendation is not permission.</h2>
          <p>
            Model output cannot become spend, publication, activation or
            settlement without deterministic policy and an authorized human
            decision.
          </p>
        </div>
        <div className="pg-boundary-code">
          <span>MODEL</span>
          <strong>reason()</strong>
          <i>↓</i>
          <span>POLICY</span>
          <strong>authorize()</strong>
          <i>↓</i>
          <span>SERVICE</span>
          <strong>transact()</strong>
        </div>
      </section>
      <section className="pg-production-boundary" id="boundaries">
        <ShieldCheck size={20} />
        <div>
          <strong>Reference controls are not production certification.</strong>
          <p>
            Commissioned IdP/MFA, hosted TLS and secrets, managed database and
            backups, WAF/DDoS, SIEM, SAST/DAST, privacy/legal approval and
            independent penetration testing remain production gates.
          </p>
        </div>
      </section>
    </>
  );
}

function TrustBody() {
  return (
    <>
      <section className="pg-section pg-evidence-ledger" id="evidence">
        <SectionIntro
          eyebrow="INSPECTABLE POSTURE"
          title="A trust claim should point to evidence and a boundary."
          body="The reference platform publishes what is enforced locally, what is simulated, and what a production operator must commission."
        />
        <div className="pg-ledger">
          {[
            "Identity and access",
            "Tenant isolation",
            "AI input controls",
            "Transaction replay safety",
            "PWA cache isolation",
            "Audit and reversibility",
          ].map((item, index) => (
            <div key={item}>
              <span>CTRL-{String(index + 1).padStart(3, "0")}</span>
              <strong>{item}</strong>
              <em>{index < 5 ? "Verified locally" : "Reference evidence"}</em>
            </div>
          ))}
        </div>
      </section>
      <section className="pg-section pg-trust-boundaries" id="boundaries">
        <div>
          <span className="pg-eyebrow pg-green">Clear language</span>
          <h2>Secure reference build ≠ production-secure deployment.</h2>
        </div>
        <div className="pg-boundary-columns">
          <article>
            <strong>Verified here</strong>
            <p>
              Signed sessions, server RBAC, origin controls, rate limits, AI
              preflight, no-store APIs and auditable local workflow state.
            </p>
          </article>
          <article>
            <strong>Commission in production</strong>
            <p>
              Enterprise identity, managed infrastructure, provider contracts,
              operational monitoring, formal assurance, legal approval and
              incident response.
            </p>
          </article>
        </div>
      </section>
    </>
  );
}

function PricingBody() {
  return (
    <>
      <section className="pg-section pg-cost-boundary" id="boundaries">
        <SectionIntro
          eyebrow="SCOPE BEFORE QUOTE"
          title="Commercial clarity begins by separating the layers."
          body="Media, providers and commissioned infrastructure do not disappear inside an unspecified platform fee."
        />
        <div className="pg-cost-stack">
          <div>
            <span>01</span>
            <strong>ORKIVA platform</strong>
            <p>Workspaces, workflows, governance and product support.</p>
          </div>
          <div>
            <span>02</span>
            <strong>Media and evidence</strong>
            <p>
              Inventory, measurement, data and transaction-specific services.
            </p>
          </div>
          <div>
            <span>03</span>
            <strong>Commissioned providers</strong>
            <p>Identity, maps, payments, CMS, cloud and managed security.</p>
          </div>
        </div>
      </section>
      <section className="pg-section pg-faq" id="faq">
        <SectionIntro
          eyebrow="COMMON QUESTIONS"
          title="No black-box commercial assumptions."
          body="A working session establishes the operating boundary before a proposal."
        />
        <details>
          <summary>Does a platform plan include media spend?</summary>
          <p>No. Media and platform scope remain separate and visible.</p>
        </details>
        <details>
          <summary>
            Can a small company give several roles to one owner?
          </summary>
          <p>
            Yes. An administrator assigns multiple profiles, while one signed
            perspective remains active at a time.
          </p>
        </details>
        <details>
          <summary>Are production integrations included automatically?</summary>
          <p>
            No. Identity, maps, payments, CMS, evidence and infrastructure
            providers are commissioned against the agreed market scope.
          </p>
        </details>
      </section>
    </>
  );
}

function ContactBody() {
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true); setError("");
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch(apiUrl("/api/public/contact"), { method: "POST", headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() }, body: JSON.stringify(Object.fromEntries(form.entries())) });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? "The request could not be submitted");
      setSent(true); event.currentTarget.reset();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "The request could not be submitted"); }
    finally { setPending(false); }
  };
  return (
    <section className="pg-section pg-contact-body" id="contact-form">
      <div className="pg-contact-brief">
        <span className="pg-eyebrow pg-green">WORKING SESSION INPUTS</span>
        <h2>Bring the real operating constraints.</h2>
        <p>
          We will map organizations, roles, approvals, inventory, CMS
          connections, evidence, finance and production security gates.
        </p>
        <div>
          {[
            "Primary business path and markets",
            "Organizations and user profiles",
            "Inventory and CMS landscape",
            "Identity, maps and evidence providers",
            "Security, privacy and residency",
          ].map((item) => (
            <span key={item}>
              <Check size={14} /> {item}
            </span>
          ))}
        </div>
      </div>
      <form className="pg-contact-form" onSubmit={submit}>
        <div className="pg-contact-form-grid">
          <Field label="Name">
            <input required name="name" placeholder="Your name" />
          </Field>
          <Field label="Work email">
            <input required name="email" type="email" placeholder="name@company.com" />
          </Field>
          <Field label="Organization">
            <input required name="organization" placeholder="Company or network" />
          </Field>
          <Field label="Primary path">
            <select name="role">
              <option>Advertiser</option>
              <option>Agency</option>
              <option>Publisher / media owner</option>
              <option>Platform / market operator</option>
            </select>
          </Field>
          <Field label="What must the platform operate?" wide>
            <textarea
              required
              name="message"
              placeholder="Markets, screens, roles, integrations, evidence and security requirements…"
            />
          </Field>
        </div>
        <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
        <input type="hidden" name="source" value="premium-public" />
        <button className="pg-button" type="submit" disabled={pending}>
          {pending ? "Submitting…" : "Prepare scope request"} <ArrowRight size={14} />
        </button>
        {sent && (
          <div className="pg-form-success" role="status">
            <CircleCheck size={16} /> Request securely received. Our team will use these details to prepare the working session.
          </div>
        )}
        {error && <div className="pg-form-success" role="alert">{error}</div>}
      </form>
    </section>
  );
}

function FinalCta({ light }: { light: boolean }) {
  return (
    <section className={`pg-final-wrap ${light ? "is-light" : ""}`}>
      <div className="pg-final-cta">
        <div>
          <span className="pg-eyebrow">READY WHEN YOU ARE</span>
          <h2>Your first booking takes about two minutes.</h2>
          <p>Create a free account, describe your audience and see the price. You pay only once your ad is approved.</p>
        </div>
        <div className="pg-final-actions">
          <Link className="pg-button-light" href="/create-account">
            Start advertising <ArrowRight size={14} />
          </Link>
          <Link className="pg-final-link" href="/contact">Talk to us</Link>
        </div>
      </div>
    </section>
  );
}

function SiteFooter({ light }: { light: boolean }) {
  const referenceSandbox = import.meta.env.VITE_REFERENCE_SANDBOX === "true";
  const groups = [
    [
      "Platform",
      [
        ["Product", "/product"],
        ["Marketplace", "/marketplace"],
        ["Interactive demo", "/demo"],
        ["Advertisers", "/solutions/advertisers"],
        ["Agencies", "/solutions/agencies"],
        ["Publishers", "/solutions/publishers"],
      ],
    ],
    [
      "Trust",
      [
        ["Security", "/security"],
        ["Trust Center", "/trust-center"],
        ["Pricing", "/pricing"],
      ],
    ],
    [
      "Access",
      [
        ["Sign in", "/sign-in"],
        ["Create account", "/create-account"],
        ["Contact", "/contact"],
      ],
    ],
  ] as Array<[string, string[][]]>;
  return (
    <footer className={`pg-footer ${light ? "is-light" : ""}`}>
      <div className="pg-footer-main">
        <div>
          <Brand dark={light} />
          <p>
            Book digital screens in the UAE and Saudi Arabia. Every ad is
            approved by the government before it plays.
          </p>
        </div>
        <div className="pg-footer-links">
          {groups.map(([title, links]) => (
            <div key={title}>
              <strong>{title}</strong>
              {links.map(([label, href]) => (
                <Link key={href} href={href}>
                  {label}
                </Link>
              ))}
            </div>
          ))}
          <div>
            <strong>Status</strong>
            <span className="pg-live">
              {referenceSandbox
                ? "Demo environment online"
                : "ORKIVA GRID online"}
            </span>
            <small>
              {referenceSandbox
                ? "Reference identities and sample data are isolated from production."
                : "Only screens with a checked permit can be booked."}
            </small>
          </div>
        </div>
      </div>
      <div className="pg-footer-base">
        <span>© 2026 ORKIVA GRID</span>
        <span>Dubai, United Arab Emirates</span>
      </div>
    </footer>
  );
}

function Proof({
  icon: Icon,
  title,
  text,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
}) {
  return (
    <div>
      <Icon size={20} />
      <span>
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
    </div>
  );
}

function Metric({ value, label }: { value: string; label: string }) {
  return (
    <div className="pg-metric">
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function PortfolioLanes() {
  return (
    <section
      className="pg-portfolio-lanes"
      aria-label="Client campaign portfolio"
    >
      {[
        ["Retail launch", "Approved", "78%"],
        ["Hospitality campaign", "Creative", "52%"],
        ["Enterprise awareness", "Planning", "34%"],
      ].map(([name, state, width]) => (
        <div key={name}>
          <span>
            <strong>{name}</strong>
            <small>{state}</small>
          </span>
          <i>
            <b style={{ width }} />
          </i>
        </div>
      ))}
    </section>
  );
}

function DocumentShelf() {
  return (
    <div className="pg-document-shelf">
      {[
        ["BOUNDARY", "Security implementation", "/security"],
        ["ARCHITECTURE", "Identity and RBAC", "/security#architecture"],
        ["POLICY", "AI governance", "/security#ai-policy"],
        ["DISCLOSURE", "Report a vulnerability", "/legal/security-disclosure"],
      ].map(([label, title, href]) => (
        <Link key={label} href={href}>
          <FileCheck2 size={19} />
          <span>{label}</span>
          <strong>{title}</strong>
          <ArrowRight size={15} />
        </Link>
      ))}
    </div>
  );
}

function PricePanel({
  label,
  name,
  value,
  text,
  features,
  featured = false,
}: {
  label: string;
  name: string;
  value: string;
  text: string;
  features: string[];
  featured?: boolean;
}) {
  return (
    <article className={`pg-price-panel ${featured ? "is-featured" : ""}`}>
      <span>{label}</span>
      <h2>{name}</h2>
      <strong className="pg-price-big">{value}</strong>
      <p>{text}</p>
      <div className="pg-price-checks">
        {features.map((feature) => (
          <div key={feature}>
            <Check size={13} /> {feature}
          </div>
        ))}
      </div>
    </article>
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
    <div className="pg-section-intro">
      <span className="pg-eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      {body && <p>{body}</p>}
    </div>
  );
}

function PersonaCard({
  icon: Icon,
  title,
  text,
  href,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  href: string;
}) {
  return (
    <Link className="pg-persona-card" href={href}>
      <span>
        <Icon size={23} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      <strong>
        Explore the workflow <ArrowRight size={14} />
      </strong>
    </Link>
  );
}

function Field({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <label className={wide ? "is-wide" : ""}>
      <span>{label}</span>
      {children}
    </label>
  );
}
