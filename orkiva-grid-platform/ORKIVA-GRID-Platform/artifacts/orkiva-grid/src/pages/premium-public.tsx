import { useEffect, useRef, useState, type ReactNode } from "react";
import { useScrollReveal } from "@/components/motion";
import {
  ArrowRight,
  ChevronRight,
  Download,
  Menu,
  Moon,
  ScanLine,
  Sun,
  X,
} from "lucide-react";
import { Link } from "wouter";
import publicSeoData from "@/lib/public-seo.json";
import { canInstallPwa, installPwa, isStandalonePwa, subscribePwa } from "@/lib/pwa";
import "@/premium-public.css";
import "@/site-pages.css";
import "@/site-dark.css";
import { useSiteTheme } from "@/lib/site-theme";
import { SiteClosing, SitePageContent } from "@/pages/site-pages";

export type PublicPage =
  | "home"
  | "product"
  | "advertisers"
  | "agencies"
  | "publishers"
  | "security"
  | "trust"
  | "pricing"
  | "contact"
  | "privacy"
  | "disclosure"
  | "terms"
  | "cookies"
  | "government-uae"
  | "government-saudi";

export type HelpPage =
  | "support"
  | "guides"
  | "guide-brands"
  | "guide-agencies"
  | "guide-screen-owners"
  | "guide-government"
  | "guide-orkiva-team";

export type PublicExperiencePage = PublicPage | HelpPage | "marketplace" | "demo";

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
  privacy: [
    { label: "Your rights", href: "#rights" },
    { label: "Security", href: "/security" },
    { label: "Report a problem", href: "/legal/security-disclosure" },
  ],
  terms: [
    { label: "Booking", href: "#booking" },
    { label: "Payments", href: "#payments" },
    { label: "Cancelling", href: "#cancel" },
    { label: "Ad rules", href: "#content" },
  ],
  cookies: [
    { label: "Privacy", href: "/legal/privacy" },
    { label: "Terms", href: "/legal/terms" },
  ],
  disclosure: [
    { label: "How to report", href: "#report" },
    { label: "Security", href: "/security" },
    { label: "Privacy", href: "/legal/privacy" },
  ],
  "government-uae": [
    { label: "Saudi Arabia", href: "/government/saudi" },
    { label: "Security", href: "/security" },
    { label: "Contact", href: "/contact" },
  ],
  "government-saudi": [
    { label: "UAE", href: "/government/uae" },
    { label: "Security", href: "/security" },
    { label: "Contact", href: "/contact" },
  ],
  support: [
    { label: "Ask a question", href: "#main-content" },
    { label: "Guides", href: "/guides" },
    { label: "Common questions", href: "/support#questions" },
  ],
  guides: [
    { label: "Brands", href: "/guides/brands" },
    { label: "Screen owners", href: "/guides/screen-owners" },
    { label: "Support", href: "/support" },
  ],
  "guide-brands": [
    { label: "All guides", href: "/guides" },
    { label: "Support", href: "/support" },
  ],
  "guide-agencies": [
    { label: "All guides", href: "/guides" },
    { label: "Support", href: "/support" },
  ],
  "guide-screen-owners": [
    { label: "All guides", href: "/guides" },
    { label: "Support", href: "/support" },
  ],
  "guide-government": [
    { label: "All guides", href: "/guides" },
    { label: "Support", href: "/support" },
  ],
  "guide-orkiva-team": [
    { label: "All guides", href: "/guides" },
    { label: "Support", href: "/support" },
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
        <ScanLine size={13} />
      </span>
      <span>Orkiva <span className="pg-brand-sub">Grid</span></span>
    </span>
  );
}

function SiteHeader({
  page,
  light,
  dark,
  onTheme,
}: {
  page: PublicExperiencePage;
  light: boolean;
  dark: boolean;
  onTheme: () => void;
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
        <Link href="/government/uae">For government</Link>
        <Link href="/marketplace">Screens</Link>
        <Link href="/pricing">Pricing</Link>
      </nav>
      <div className="pg-nav-actions">
        <button
          className="pg-theme"
          type="button"
          onClick={onTheme}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          title={dark ? "Light mode" : "Dark mode"}
          data-testid="button-site-theme"
        >
          {dark ? <Sun /> : <Moon />}
        </button>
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
            { label: "For government", href: "/government/uae" },
            { label: "Screens", href: "/marketplace" },
            { label: "Pricing", href: "/pricing" },
            { label: "Help", href: "/support" },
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
          <button className="pg-mobile-theme" type="button" onClick={onTheme} data-testid="button-site-theme-mobile">
            {dark ? <Sun size={16} /> : <Moon size={16} />}
            {dark ? "Light mode" : "Dark mode"}
          </button>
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
  return (
    <PublicFrame page={page}>
      <SitePageContent page={page} />
      {!["contact", "privacy", "disclosure", "terms", "cookies"].includes(page) && <SiteClosing government={page.startsWith("government")} />}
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
  const mainRef = useRef<HTMLElement | null>(null);
  useScrollReveal(mainRef, page);
  const [dark, toggleTheme] = useSiteTheme();
  return (
    <div className={`pg-site ${light ? "pg-site-light" : ""} ${dark ? "is-dark" : ""}`}>
      <a className="pg-skip" href="#main-content">
        Skip to main content
      </a>
      <SiteHeader page={page} light={light} dark={dark} onTheme={toggleTheme} />
      <main id="main-content" ref={mainRef}>{children}</main>
      <SiteFooter light={light} />
      <CookieNote />
    </div>
  );
}

/** A one-time note: we store only what the site needs, so there's nothing to consent to. */
function CookieNote() {
  const [open, setOpen] = useState(() => {
    try { return typeof window !== "undefined" && window.localStorage.getItem("orkiva-cookie-note") !== "seen"; } catch { return false; }
  });
  if (!open) return null;
  const close = () => { try { window.localStorage.setItem("orkiva-cookie-note", "seen"); } catch { /* private mode */ } setOpen(false); };
  return (
    <div role="region" aria-label="Cookies" data-testid="cookie-note" className="pg-cookie fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-[560px] items-center gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-[13px] leading-5 text-neutral-700 shadow-lg sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2">
      <p className="flex-1">We don't use tracking cookies. We only keep what's needed to sign you in and remember your choices. <Link href="/legal/cookies" className="font-medium text-neutral-900 underline">More</Link></p>
      <button type="button" onClick={close} data-testid="button-cookie-ok" className="shrink-0 rounded-full bg-neutral-900 px-4 py-1.5 text-[13px] font-medium text-white">OK</button>
    </div>
  );
}

function SiteFooter({ light }: { light: boolean }) {
  const groups = [
    [
      "Platform",
      [
        ["Product", "/product"],
        ["Screens", "/marketplace"],
        ["Demo", "/demo"],
        ["For brands", "/solutions/advertisers"],
        ["For agencies", "/solutions/agencies"],
        ["For screen owners", "/solutions/publishers"],
        ["Government: UAE", "/government/uae"],
        ["Government: Saudi Arabia", "/government/saudi"],
      ],
    ],
    [
      "Trust",
      [
        ["Security", "/security"],
        ["Privacy", "/legal/privacy"],
        ["Terms", "/legal/terms"],
        ["Cookies", "/legal/cookies"],
        ["Report a problem", "/legal/security-disclosure"],
      ],
    ],
    [
      "Help",
      [
        ["Support", "/support"],
        ["Guides", "/guides"],
        ["Guide for brands", "/guides/brands"],
        ["Guide for screen owners", "/guides/screen-owners"],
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
            City screens, booked in minutes.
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
        </div>
      </div>
      <div className="pg-footer-base">
        <span>© 2026 Orkiva Grid</span>
        <span>Dubai, United Arab Emirates</span>
      </div>
    </footer>
  );
}
