import { dirOf, lh, pathIn, siteLang, t, tf } from "@/lib/site-lang";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useScrollReveal } from "@/components/motion";
import { analyticsEnabled, onConsentSettingsOpen, openConsentSettings, setConsent, storedConsent, type ConsentChoice } from "@/lib/analytics";
import {
  ArrowRight,
  ChevronRight,
  Download,
  Menu,
  MessageCircle,
  Moon,
  Sun,
  X,
} from "lucide-react";
import { Link } from "wouter";
import publicSeoData from "@/lib/public-seo.json";
import publicSeoArabic from "@/lib/public-seo.ar.json";
import { forSiteCountry } from "@/lib/seo-country";
import { LanguageSwitch } from "@/components/language-switch";
import { SiteChat } from "@/components/site-chat";
import { canInstallPwa, installPwa, isStandalonePwa, subscribePwa } from "@/lib/pwa";
import { demoAvailable } from "@/lib/demo-link";

// The header's demo button: the role picker that opens the sample-data demo, or booking one.
const DEMO_PAGE = demoAvailable ? "/demo" : "/contact?topic=demo";
import "@/premium-public.css";
import "@/site-pages.css";
import "@/site-dark.css";
import "@/site-rtl.css";
import "@/site-fit.css";
import "@/site-contrast.css";
import { useSiteTheme } from "@/lib/site-theme";
import { useWorkspace } from "@/lib/workspace-context";
import { SITE_COUNTRY } from "@/lib/site-country";

/** The government page a country site points to first. */
const GOV_PAGE = SITE_COUNTRY === "SA" ? "/government/saudi" : "/government/uae";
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
  | "guide-orkiva-team"
  | "guide-help-and-account";

export type PublicExperiencePage = PublicPage | HelpPage | "marketplace" | "demo";

type SeoEntry = {
  path: string;
  metaTitle: string;
  metaDescription: string;
  priority: string;
};

const publicSeo = publicSeoData as Record<PublicExperiencePage, SeoEntry>;
const publicSeoAr = publicSeoArabic as Record<PublicExperiencePage, SeoEntry>;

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
  "guide-help-and-account": [
    { label: "All guides", href: "/guides" },
    { label: "Support", href: "/support" },
    { label: "Contact", href: "/contact" },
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

function usePublicSeo(page: PublicExperiencePage, custom?: { title: string; description: string }) {
  useEffect(() => {
    const lang = siteLang();
    const base: SeoEntry = custom
      ? { path: window.location.pathname.replace(/^\/ar(?=\/|$)/, "") || "/", metaTitle: `${custom.title} | ORKIVA VISION`, metaDescription: custom.description, priority: "0.3" }
      : publicSeo[page];
    const english = { ...base, metaTitle: forSiteCountry(base.metaTitle), metaDescription: forSiteCountry(base.metaDescription) };
    const seo = custom ? { ...english, path: lang === "ar" ? pathIn("ar", english.path) : english.path, metaTitle: `${t(custom.title)} | ORKIVA VISION`, metaDescription: t(custom.description) } : lang === "ar" ? publicSeoAr[page] ?? english : english;
    document.title = seo.metaTitle;
    document.documentElement.lang = lang;
    document.documentElement.dir = dirOf(lang);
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

    // Tell search engines that each page has an English and an Arabic version.
    const alternates: Array<[string, string]> = [
      ["en", english.path],
      ["ar", pathIn("ar", english.path)],
      ["x-default", english.path],
    ];
    document.head.querySelectorAll('link[rel="alternate"][hreflang]').forEach((node) => node.remove());
    for (const [hreflang, path] of alternates) {
      const link = document.createElement("link");
      link.rel = "alternate";
      link.hreflang = hreflang;
      link.href = `${window.location.origin}${path}`;
      document.head.appendChild(link);
    }
    upsertMeta('meta[property="og:locale"]', {
      property: "og:locale",
      content: lang === "ar" ? "ar_AE" : "en_AE",
    });

    let schema = document.getElementById(
      "orkiva-public-schema",
    ) as HTMLScriptElement | null;
    // The page written at build time carries a fuller schema for its own address (questions,
    // breadcrumbs), so it stays while that page is open; other pages get the short one below.
    if (schema?.dataset.path === seo.path) return;
    if (!schema) {
      schema = document.createElement("script");
      schema.id = "orkiva-public-schema";
      schema.type = "application/ld+json";
      document.head.appendChild(schema);
    }
    schema.removeAttribute("data-path");
    schema.text = JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Organization",
          "@id": `${window.location.origin}/#organization`,
          name: "ORKIVA VISION",
          url: window.location.origin,
          logo: `${window.location.origin}/pwa-512.png`,
          parentOrganization: { "@type": "Organization", name: "ORKIVA Group", url: "https://orkiva.io/" },
        },
        {
          "@type": "WebPage",
          "@id": `${window.location.origin}${seo.path}#webpage`,
          url: `${window.location.origin}${seo.path}`,
          name: seo.metaTitle,
          description: seo.metaDescription,
          inLanguage: lang,
          about: { "@id": `${window.location.origin}/#organization` },
        },
      ],
    });
  }, [page, custom?.title, custom?.description]);
}

function Brand({ dark = false }: { dark?: boolean }) {
  return (
    <span className={`pg-brand ${dark ? "pg-brand-dark" : ""}`}>
      {/* The same ring mark as the sign-in pages and the app icon. */}
      <span className="pg-mark" aria-hidden="true">
        <span className="pg-mark-ring" />
        <span className="pg-mark-dot" />
      </span>
      <span>{t("Orkiva")} <span className="pg-brand-sub">{t("Vision")}</span></span>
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
  // Someone already signed in sees a way back to their own pages instead of "Sign in" and "Get started".
  const { session } = useWorkspace();
  const accountHref = session?.homePath ?? null;
  const [installable, setInstallable] = useState(canInstallPwa());
  const [installed, setInstalled] = useState(isStandalonePwa());
  useEffect(() => setOpen(false), [page]);
  const headerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    // A tap anywhere outside the header closes the phone menu too.
    const outside = (event: PointerEvent) => {
      if (headerRef.current && !headerRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", outside);
    };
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
    <header ref={headerRef} className={`pg-nav ${light ? "pg-nav-light" : ""}`}>
      <Link href={lh("/")} aria-label={t("ORKIVA VISION home")}>
        <Brand dark={light} />
      </Link>
      <nav className="pg-nav-links" aria-label={t("Primary navigation")}>
        <a href={lh("/#how-it-works")}>{t("How it works")}</a>
        <Link href={lh("/solutions/advertisers")}>{t("For brands")}</Link>
        <Link href={lh("/solutions/publishers")}>{t("For screen owners")}</Link>
        <Link href={lh(GOV_PAGE)}>{t("For government")}</Link>
        <Link href={lh("/marketplace")}>{t("Screens")}</Link>
        <Link href={lh("/pricing")}>{t("Pricing")}</Link>
      </nav>
      <div className="pg-nav-actions">
        <button
          className="pg-theme"
          type="button"
          onClick={onTheme}
          aria-label={t(dark ? "Switch to light mode" : "Switch to dark mode")}
          title={t(dark ? "Light mode" : "Dark mode")}
          data-testid="button-site-theme"
        >
          {dark ? <Sun /> : <Moon />}
        </button>
        <LanguageSwitch />
        <Link className="pg-nav-signin pg-nav-demo" href={lh(DEMO_PAGE)} data-testid="link-site-demo">
          {t(demoAvailable ? "Try the demo" : "Book a demo")}
        </Link>
        {accountHref ? (
          <Link className="pg-button pg-nav-cta" href={accountHref} data-testid="link-site-account">
            {t("Your account")} <ArrowRight size={14} />
          </Link>
        ) : (
          <>
            <Link className="pg-nav-signin" href={lh("/sign-in")}>
              {t("Sign in")}
            </Link>
            <Link className="pg-button pg-nav-cta" href={lh("/create-account")}>
              {t("Get started")} <ArrowRight size={14} />
            </Link>
          </>
        )}
        {page !== "support" && (
          // Phones open the help chat from here, so no floating button sits over the page.
          <button
            className="pg-menu pg-ask"
            type="button"
            aria-label={t("Ask ORKIVA")}
            data-testid="button-site-ask"
            onClick={(event) => { setOpen(false); window.dispatchEvent(new CustomEvent("orkiva-open-chat", { detail: event.currentTarget })); }}
          >
            <MessageCircle size={20} />
          </button>
        )}
        <button
          className="pg-menu"
          type="button"
          aria-label={t(open ? "Close navigation" : "Open navigation")}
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
          aria-label={t("Mobile navigation")}
        >
          {[
            { label: "How it works", href: "/#how-it-works" },
            { label: "For brands", href: "/solutions/advertisers" },
            { label: "For screen owners", href: "/solutions/publishers" },
            { label: "For government", href: GOV_PAGE },
            { label: "Screens", href: "/marketplace" },
            { label: "Pricing", href: "/pricing" },
            { label: "Help", href: "/support" },
            { label: "Contact", href: "/contact" },
          ].map((item) => (
            <Link key={`mobile-${item.label}`} href={lh(item.href)}>
              <span>{t(item.label)}</span>
              <ChevronRight size={16} />
            </Link>
          ))}
          <div className="pg-mobile-actions">
            <Link className="pg-button-ghost" href={lh(DEMO_PAGE)} data-testid="link-site-demo-mobile">
              {t(demoAvailable ? "Try the demo" : "Book a demo")}
            </Link>
            {accountHref ? (
              <Link className="pg-button" href={accountHref}>
                {t("Your account")}
              </Link>
            ) : (
              <>
                <Link className="pg-button-ghost" href={lh("/sign-in")}>
                  {t("Sign in")}
                </Link>
                <Link className="pg-button" href={lh("/create-account")}>
                  {t("Get started")}
                </Link>
              </>
            )}
          </div>
          <LanguageSwitch className="pg-mobile-lang" />
          <button className="pg-mobile-theme" type="button" onClick={onTheme} data-testid="button-site-theme-mobile">
            {dark ? <Sun size={16} /> : <Moon size={16} />}
            {t(dark ? "Light mode" : "Dark mode")}
          </button>
          {!installed && installable && (
            <button
              className="pg-mobile-install"
              type="button"
              onClick={() => void requestInstall()}
            >
              <Download size={15} />
              {t("Install mobile app")}
            </button>
          )}
          {/* Where the browser can't install it from here, a hint instead of a button that does nothing. */}
          {!installed && !installable && (
            <p className="pg-mobile-install-note"><Download size={15} aria-hidden /> {t("Install from browser menu")}</p>
          )}
        </nav>
      )}
    </header>
  );
}

function PublicSubnav({ page, light }: { page: PublicExperiencePage; light: boolean }) {
  const items = pageNavigation[page];
  return <div className={`pg-subnav ${light ? "pg-subnav-light" : ""}`}><div className="pg-subnav-inner"><span className="pg-subnav-label">{t(page === "home" ? "Explore Orkiva Vision" : page === "marketplace" ? "Inventory" : page === "demo" ? "Guided demo" : "In this section")}</span>{items.slice(0, 4).map(item => <Link key={`sub-${page}-${item.label}`} href={lh(item.href)}>{t(item.label)}<ChevronRight size={12} /></Link>)}<Link className="pg-subnav-end" href={lh("/contact")}>{t("Talk to ORKIVA")} <ArrowRight size={12} /></Link></div></div>;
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
  seo,
  children,
}: {
  page: PublicExperiencePage;
  light?: boolean;
  /** Title and description for a page that has no entry of its own in public-seo.json. */
  seo?: { title: string; description: string };
  children: ReactNode;
}) {
  usePublicSeo(page, seo);
  const mainRef = useRef<HTMLElement | null>(null);
  useScrollReveal(mainRef, page);
  const [dark, toggleTheme] = useSiteTheme();
  return (
    <div className={`pg-site ${light ? "pg-site-light" : ""} ${dark ? "is-dark" : ""}`}>
      <a className="pg-skip" href="#main-content">
        {t("Skip to main content")}
      </a>
      <SiteHeader page={page} light={light} dark={dark} onTheme={toggleTheme} />
      <main id="main-content" ref={mainRef}>{children}</main>
      <SiteFooter light={light} />
      <CookieNote />
      <SiteChat />
    </div>
  );
}

/**
 * Where the server has turned analytics on, visitors choose: Accept or Decline, both equal.
 * Until they accept, Google's tag runs with every kind of storage denied.
 */
function ConsentBanner() {
  const [open, setOpen] = useState(() => storedConsent() === null);
  const firstButton = useRef<HTMLButtonElement | null>(null);
  const reopened = useRef(false);
  useEffect(() => onConsentSettingsOpen(() => { reopened.current = true; setOpen(true); }), []);
  useEffect(() => {
    if (open && reopened.current) firstButton.current?.focus();
  }, [open]);
  if (!open) return null;
  const choose = (choice: ConsentChoice) => { setConsent(choice); reopened.current = false; setOpen(false); };
  const button = "inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full bg-neutral-900 px-5 text-[14px] font-medium text-white";
  return (
    <div role="region" aria-labelledby="consent-text" data-testid="consent-banner" className="pg-cookie fixed inset-x-2 bottom-2 z-50 mx-auto flex max-w-[560px] flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-neutral-200 bg-white px-4 py-3 text-[14px] leading-5 text-neutral-700 shadow-lg sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2">
      <p id="consent-text" className="min-w-[220px] flex-1">{t("May we use Google Analytics cookies to see how the site is used? Never for ads. You can change this any time in Cookie settings.")} <Link href={lh("/legal/cookies")} className="font-medium text-neutral-900 underline">{t("More")}</Link></p>
      <div className="flex flex-1 justify-end gap-2 sm:flex-none">
        <button ref={firstButton} type="button" onClick={() => choose("granted")} data-testid="button-consent-accept" className={button}>{t("Accept")}</button>
        <button type="button" onClick={() => choose("denied")} data-testid="button-consent-decline" className={button}>{t("Decline")}</button>
      </div>
    </div>
  );
}

/** The consent banner where analytics is on; otherwise the usual note. */
function CookieNote() {
  if (analyticsEnabled()) return <ConsentBanner />;
  return <EssentialCookieNote />;
}

/** A one-time note: we store only what the site needs, so there's nothing to consent to. */
function EssentialCookieNote() {
  const [open, setOpen] = useState(() => {
    try { return typeof window !== "undefined" && window.localStorage.getItem("orkiva-cookie-note") !== "seen"; } catch { return false; }
  });
  if (!open) return null;
  const close = () => { try { window.localStorage.setItem("orkiva-cookie-note", "seen"); } catch { /* private mode */ } setOpen(false); };
  return (
    <div role="region" aria-label={t("Cookies")} data-testid="cookie-note" className="pg-cookie fixed inset-x-2 bottom-2 z-50 mx-auto flex max-w-[560px] items-center gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-2.5 text-[14px] leading-5 text-neutral-700 shadow-lg sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2">
      <p className="flex-1">{t("We only use the cookies needed to sign you in and remember your choices.")} <Link href={lh("/legal/cookies")} className="font-medium text-neutral-900 underline">{t("More")}</Link></p>
      <button type="button" onClick={close} data-testid="button-cookie-ok" className="inline-flex min-h-[44px] min-w-[56px] shrink-0 items-center justify-center rounded-full bg-neutral-900 px-5 text-[14px] font-medium text-white">{t("OK")}</button>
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
            {t("City screens, booked in minutes.")}
          </p>
        </div>
        <div className="pg-footer-links">
          {groups.map(([title, links]) => (
            <div key={title}>
              <strong>{t(title)}</strong>
              {links.map(([label, href]) => (
                <Link key={href} href={lh(href)}>
                  {t(label)}
                </Link>
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="pg-footer-base">
        <span>{t("© 2026 Orkiva Vision")}</span>
        {analyticsEnabled() && (
          <button type="button" onClick={openConsentSettings} data-testid="button-cookie-settings" style={{ font: "inherit", color: "inherit", background: "none", border: 0, padding: 0, textDecoration: "underline", cursor: "pointer" }}>
            {t("Cookie settings")}
          </button>
        )}
        <span>{t("Dubai, United Arab Emirates")}</span>
        <a href="https://orkiva.io/">{t("Part of ORKIVA Group")}</a>
      </div>
    </footer>
  );
}
