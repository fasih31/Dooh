import { JoinLink } from "@/components/join-link";
import { dirOf, lh, pathIn, siteLang, t, tf } from "@/lib/site-lang";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MotionToggle, useScrollReveal } from "@/components/motion";
import { CompanyBlock, NotGovernment } from "@/components/legal-details";
import { useMotionPaused } from "@/lib/motion-pref";
import { analyticsEnabled, onConsentSettingsOpen, openConsentSettings, setConsent, storedConsent, type ConsentChoice } from "@/lib/analytics";
import {
  ArrowRight,
  Download,
  Landmark,
  LifeBuoy,
  ListOrdered,
  Mail,
  Megaphone,
  Menu,
  MessageCircle,
  MonitorPlay,
  MonitorUp,
  Moon,
  Play,
  Sun,
  Tag,
  X,
  type LucideIcon,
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
import "@/site-look.css";
import { useSiteTheme } from "@/lib/site-theme";
import { useWorkspace } from "@/lib/workspace-context";
import { SITE_COUNTRY } from "@/lib/site-country";

/** The government page a country site points to first. */
const GOV_PAGE = SITE_COUNTRY === "SA" ? "/government/saudi" : "/government/uae";

type MenuItem = { label: string; href: string; icon: LucideIcon; page?: PublicExperiencePage };
/** Most used first: the screens, how it works and the price. Then a page for each kind of visitor, then help. */
const MENU: { main: MenuItem[]; who: MenuItem[]; help: MenuItem[] } = {
  main: [
    { label: "Screens", href: "/marketplace", icon: MonitorPlay, page: "marketplace" },
    { label: "How it works", href: "/#how-it-works", icon: ListOrdered },
    { label: "Pricing", href: "/pricing", icon: Tag, page: "pricing" },
  ],
  who: [
    { label: "For brands", href: "/solutions/advertisers", icon: Megaphone, page: "advertisers" },
    { label: "For screen owners", href: "/solutions/publishers", icon: MonitorUp, page: "publishers" },
    { label: "For government", href: GOV_PAGE, icon: Landmark, page: SITE_COUNTRY === "SA" ? "government-saudi" : "government-uae" },
  ],
  help: [
    { label: "Help", href: "/guides", icon: LifeBuoy, page: "guides" },
    { label: "Contact", href: "/contact", icon: Mail, page: "contact" },
  ],
};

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

export type PublicExperiencePage = PublicPage | HelpPage | "marketplace" | "demo" | "policies" | "accessibility";

type SeoEntry = {
  path: string;
  metaTitle: string;
  metaDescription: string;
  priority: string;
};

const publicSeo = publicSeoData as Record<PublicExperiencePage, SeoEntry>;
const publicSeoAr = publicSeoArabic as Record<PublicExperiencePage, SeoEntry>;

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

/** One link of the menu. The page someone is on is marked, for the eye and for screen readers. */
function MenuLink({ item, page, icon = false }: { item: MenuItem; page: PublicExperiencePage; icon?: boolean }) {
  const inside = <>{icon && <item.icon size={20} aria-hidden />} <span>{t(item.label)}</span></>;
  // A plain link for a part of the home page, so the browser moves there by itself.
  return item.href.includes("#")
    ? <a href={lh(item.href)}>{inside}</a>
    : <Link href={lh(item.href)} aria-current={item.page === page ? "page" : undefined}>{inside}</Link>;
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
        {[...MENU.main, ...MENU.who].map((item) => <MenuLink key={item.label} item={item} page={page} />)}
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
            <JoinLink className="pg-button pg-nav-cta" to="/create-account" closed="hide">
              {t("Get started")} <ArrowRight size={14} />
            </JoinLink>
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
            <MessageCircle size={18} aria-hidden /> <span>{t("Ask")}</span>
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
          onClick={(event) => { if ((event.target as HTMLElement).closest("a")) setOpen(false); }}
        >
          <div className="pg-mobile-actions">
            {accountHref ? (
              <Link className="pg-button" href={accountHref}>
                {t("Your account")}
              </Link>
            ) : (
              <>
                <JoinLink className="pg-button" to="/create-account" closed="hide">
                  {t("Get started")}
                </JoinLink>
                <Link className="pg-button-ghost" href={lh("/sign-in")}>
                  {t("Sign in")}
                </Link>
              </>
            )}
          </div>
          {[MENU.main, MENU.who, MENU.help].map((group, i) => (
            <div key={i} className="pg-mobile-group">
              {group.map((item) => <MenuLink key={item.label} item={item} page={page} icon />)}
              {i === 0 && <Link href={lh(DEMO_PAGE)} aria-current={page === "demo" ? "page" : undefined} data-testid="link-site-demo-mobile"><Play size={20} aria-hidden /> <span>{t(demoAvailable ? "Try the demo" : "Book a demo")}</span></Link>}
            </div>
          ))}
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
  const [still] = useMotionPaused();
  return (
    <div className={`pg-site ${light ? "pg-site-light" : ""} ${dark ? "is-dark" : ""} ${still ? "is-still" : ""}`}>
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
 * Until they accept, Google's tag isn't loaded and nothing is sent.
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
        ["Trust center", "/trust-center"],
        ["Smart features", "/product/ai"],
        ["How we measure", "/methodology/measurement"],
        ["Report a security problem", "/legal/security-disclosure"],
      ],
    ],
    [
      "Legal",
      [
        ["Terms", "/legal/terms"],
        ["Privacy", "/legal/privacy"],
        ["Cookies", "/legal/cookies"],
        ["Refunds", "/legal/refunds"],
        ["What ads may show", "/legal/content-policy"],
        ["Complaints", "/legal/complaints"],
        ["All policies", "/legal"],
      ],
    ],
    [
      "Help",
      [
        ["Support", "/support"],
        ["Guides", "/guides"],
        ["Contact", "/contact"],
        ["Accessibility", "/accessibility"],
        ["Sign in", "/sign-in"],
        ["Create account", "/create-account"],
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
          <CompanyBlock className="pg-footer-company" />
        </div>
        <div className="pg-footer-links">
          {groups.map(([title, links]) => (
            <div key={title}>
              <strong>{t(title)}</strong>
              {links.map(([label, href]) => (
                // "Create account" goes while accounts are closed: the demo and the contact page are listed already.
                <JoinLink key={href} to={href!} closed="hide">{t(label)}</JoinLink>
              ))}
            </div>
          ))}
        </div>
      </div>
      <NotGovernment className="pg-footer-note" />
      <div className="pg-footer-base">
        <span>{tf("© {year} Orkiva Vision", { year: new Date().getFullYear() })}</span>
        {analyticsEnabled() && (
          <button type="button" onClick={openConsentSettings} data-testid="button-cookie-settings" style={{ font: "inherit", color: "inherit", background: "none", border: 0, padding: 0, textDecoration: "underline", cursor: "pointer" }}>
            {t("Cookie settings")}
          </button>
        )}
        <MotionToggle />
        <span>{t("Dubai, United Arab Emirates")}</span>
        <a href="https://orkiva.io/">{t("Part of ORKIVA Group")}</a>
      </div>
    </footer>
  );
}
