import { Suspense, useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Loader2, ShieldCheck } from "lucide-react";
import { Link, Redirect, Route, Switch, useLocation } from "wouter";
import { appLang, basePath, dirOf, isArabicPath, isLocalized, lh, loadSiteArabic, siteArabicReady, siteLang, t } from "@/lib/site-lang";
import { leftMeasuredPages, syncPageContext, trackPageView } from "@/lib/analytics";
import { ErrorBoundary } from "@/components/error-boundary";
import { lazyPage, type LazyPage } from "@/lib/lazy-page";
import { useFocusOnNewPage } from "@/lib/page-focus";
import { spaceOf, type Space } from "@/lib/space";
import { WorkspaceProvider, getStoredSessionToken, useWorkspace, type PortalId } from "@/lib/workspace-context";
import type { HelpPage, PublicPage } from "@/pages/premium-public";

/*
 * Every page is its own download, started from the address (preloadPage) before the session has answered. The
 * website and the signed-in app share only this file and the few libraries both need.
 */

// ------------------------------------------------------------------ the website
const PublicFrame = lazyPage(() => import("@/pages/premium-public"), (m) => m.PublicFrame);
const HomePage = lazyPage(() => import("@/pages/site-home"), (m) => m.HomePage);
const PricingPage = lazyPage(() => import("@/pages/site-pricing"), (m) => m.PricingPage);
const SitePageContent = lazyPage(() => import("@/pages/site-pages"), (m) => m.SitePageContent);
const SiteClosing = lazyPage(() => import("@/pages/site-closing"), (m) => m.SiteClosing);
// The help pages need the guides in the reader's language, which only they and the help chat download.
const help = () => Promise.all([import("@/pages/site-help"), import("@/lib/help-answer").then((m) => m.loadHelp(siteLang()))]).then(([m]) => m);
const SupportPage = lazyPage(help, (m) => m.SupportPage);
const GuidesIndexPage = lazyPage(help, (m) => m.GuidesIndexPage);
const GuidePage = lazyPage(help, (m) => m.GuidePage);
const PublicMarketplace = lazyPage(() => import("@/pages/public-marketplace"), (m) => m.PublicMarketplace);
const PublicDemo = lazyPage(() => import("@/pages/public-demo"), (m) => m.PublicDemo);
const AuthPage = lazyPage(() => import("@/pages/auth"), (m) => m.AuthPage);
const AccountLinkPage = lazyPage(() => import("@/pages/account-pages"), (m) => m.AccountLinkPage);
/** The policies and product pages, and "not found". Only they know which addresses exist, so they say what search engines may keep. */
const CataloguePage = lazyPage(() => import("@/pages/public-detail"), (m) => function CataloguePage() {
  const [location] = useLocation();
  useEffect(() => {
    const exists = m.isCataloguePath(basePath(location.split("?")[0]!.replace(/\/$/, "") || "/"));
    setRobots(exists);
  }, [location]);
  return <m.PublicCatalogueRoute />;
});

// ------------------------------------------------------------------ the signed-in app
const PortalShell = lazyPage(() => import("@/components/portal-shell"), (m) => m.PortalShell);
const ApprovalsQueuePage = lazyPage(() => import("@/pages/reviews"), (m) => m.ApprovalsQueuePage);
const AreaReportsPage = lazyPage(() => import("@/pages/reports"), (m) => m.AreaReportsPage);
const EmergencyPage = lazyPage(() => import("@/pages/emergency"), (m) => m.EmergencyPage);
const PricingAiPage = lazyPage(() => import("@/pages/suggested-prices"), (m) => m.PricingAiPage);
const ResultsPage = lazyPage(() => import("@/pages/results"), (m) => m.ResultsPage);
const ScreenHealthPage = lazyPage(() => import("@/pages/screen-health"), (m) => m.ScreenHealthPage);
const SendAdPage = lazyPage(() => import("@/components/booking/send-ad"), (m) => m.SendAdPage);
const supportDesk = () => import("@/pages/support-desk");
const HelpDeskPage = lazyPage(supportDesk, (m) => m.HelpPage);
const SupportInboxPage = lazyPage(supportDesk, (m) => m.SupportInboxPage);
const commerce = () => import("@/pages/market-commerce");
const AdminOverviewPage = lazyPage(commerce, (m) => m.AdminOverviewPage);
const BillingPage = lazyPage(commerce, (m) => m.BillingPage);
const EarningsPage = lazyPage(commerce, (m) => m.EarningsPage);
const ListingsPage = lazyPage(commerce, (m) => m.ListingsPage);
const TeamPage = lazyPage(commerce, (m) => m.TeamPage);
const countriesAdmin = () => import("@/pages/countries-admin");
const CountriesPage = lazyPage(countriesAdmin, (m) => m.CountriesPage);
const AddCountryPage = lazyPage(countriesAdmin, (m) => m.AddCountryPage);
const CountryPage = lazyPage(countriesAdmin, (m) => m.CountryPage);
const customers = () => import("@/pages/customers");
const CustomersDashboardPage = lazyPage(customers, (m) => m.CustomersDashboardPage);
const CustomersListPage = lazyPage(customers, (m) => m.CustomersListPage);
const CustomerProfilePage = lazyPage(customers, (m) => m.CustomerProfilePage);
const myAds = () => import("@/pages/my-ads");
const BrandHome = lazyPage(myAds, (m) => m.BrandHome);
const MyAdsPage = lazyPage(myAds, (m) => m.MyAdsPage);
const OwnerHome = lazyPage(myAds, (m) => m.OwnerHome);
const AiGuardrailsPage = lazyPage(() => import("@/pages/ai-guardrails"), (m) => m.AiGuardrailsPage);
const PrintJobsPage = lazyPage(() => import("@/pages/print-jobs"), (m) => m.PrintJobsPage);
const WorkflowsPage = lazyPage(() => import("@/pages/workflows"), (m) => m.WorkflowsPage);
const MarketMapPage = lazyPage(() => import("@/pages/market-map"), (m) => m.MarketMapPage);
const RegulatorConsole = lazyPage(() => import("@/pages/regulator"), (m) => m.RegulatorConsole);
const AdMakerPage = lazyPage(() => import("@/pages/creative-studio"), (m) => m.AdMakerPage);
const ActivityPage = lazyPage(() => import("@/pages/activity"), (m) => m.ActivityPage);
const SettingsPage = lazyPage(() => import("@/pages/settings"), (m) => m.SettingsPage);

type Target = string | Partial<Record<Space, string>>;
/**
 * An address of an earlier version of the app. Links to it in old emails and bookmarks still work: the
 * person is sent to the page that does that job now, or to their own home page when there is none.
 */
function Moved({ to }: { to: Target }) {
  const { session } = useWorkspace();
  const target = typeof to === "string" ? to : (session && to[spaceOf(session)]) ?? session?.homePath ?? "/";
  // Words typed for the planner (?ask=) go along to the page that plans today.
  const ask = target === "/send-ad" ? new URLSearchParams(window.location.search).get("ask") : null;
  return <Redirect to={ask ? `${target}?ask=${encodeURIComponent(ask)}` : target} replace />;
}
/** The older addresses, and ones people guess, and where each leads. */
const OLD_ADDRESSES: Record<string, Target> = {
  "/app/creative": { brands: "/studio", owners: "/listings", team: "/admin-overview", government: "/app/regulator" },
  "/app/approvals": { brands: "/campaigns", owners: "/earnings", team: "/approvals-queue", government: "/approvals-queue" },
  "/app/finance": { brands: "/billing", owners: "/earnings", team: "/admin/money", government: "/area-reports" },
  "/app/operations": { brands: "/campaigns", owners: "/screen-health", team: "/screen-health", government: "/app/regulator" },
  "/app/compliance": { brands: "/campaigns", owners: "/listings", team: "/approvals-queue", government: "/approvals-queue" },
  "/app/ai-control": { brands: "/settings", owners: "/settings", team: "/admin/ai-guardrails", government: "/app/regulator" },
  "/app/workspace-admin": { brands: "/team", owners: "/team", team: "/admin-overview", government: "/app/regulator" },
  "/app/admin": { brands: "/campaigns", owners: "/listings", team: "/admin-overview", government: "/app/regulator" },
  "/app/trust": "/settings",
  "/onboarding": {},
  "/operations": { brands: "/help", owners: "/help", government: "/help", team: "/support-inbox" },
  "/workspace": { brands: "/team", owners: "/team", team: "/admin-overview", government: "/app/regulator" },
  "/planner": { brands: "/send-ad" },
  // Booking has a working "moments" step: the ad and its moment go to the reviewer together.
  "/moments": { brands: "/send-ad" },
  "/reports": { brands: "/results", owners: "/earnings", government: "/area-reports", team: "/area-reports" },
  "/finance": { brands: "/billing", owners: "/earnings", team: "/admin/money", government: "/area-reports" },
  "/assets/:id": "/market-map",
  "/screenos/publisher/assets/new": { brands: "/market-map", owners: "/listings", team: "/listings", government: "/app/regulator" },
  "/screenos/publisher/assets/:id": { brands: "/market-map", owners: "/listings", team: "/listings", government: "/app/regulator" },
  "/screenos/exchange": { brands: "/billing", owners: "/earnings", team: "/admin/money", government: "/area-reports" },
  "/screenos/transactions": { brands: "/billing", owners: "/earnings", team: "/admin/money", government: "/area-reports" },
  "/screenos/publisher": { owners: "/listings", team: "/listings", brands: "/market-map", government: "/app/regulator" },
  "/screenos/edge": { brands: "/market-map", owners: "/screen-health", team: "/screen-health", government: "/screen-health" },
  "/screenos/measure": { brands: "/results", owners: "/earnings", team: "/area-reports", government: "/area-reports" },
  "/screenos/commerce": { brands: "/billing", owners: "/earnings", team: "/admin/money", government: "/area-reports" },
  "/screenos/control": { brands: "/settings", owners: "/screen-health", team: "/admin/ai-guardrails", government: "/app/regulator" },
  "/screenos": {},
  "/campaigns/new": { brands: "/send-ad" },
  "/mobile": {},
  "/my-ads": { brands: "/campaigns", owners: "/earnings", team: "/admin-overview", government: "/approvals-queue" },
  "/bills": { brands: "/billing", owners: "/earnings", team: "/admin/money", government: "/area-reports" },
};

type PageParams = Record<string, string>;
type AppPage = {
  path: string;
  /** The spaces that use this page. Anyone else who opens it is sent to `instead`, or their own home, not to a page that can't load. */
  spaces?: Space[];
  instead?: Target;
  /** Portals that may open it. Leave out when every signed-in person can: the server checks each request anyway. */
  allowed?: PortalId[];
  show: (params: PageParams) => ReactNode;
  preload?: () => Promise<void>;
};

/** One row of the list below: an address, who it is for, and its page. */
function at<P extends object>(path: string, spaces: Space[] | undefined, Page: LazyPage<P>, props?: P | ((params: PageParams) => P), more: Partial<AppPage> = {}): AppPage {
  return { path, spaces, preload: Page.preload, show: (params) => <Page {...((typeof props === "function" ? props(params) : props ?? {}) as P)} />, ...more };
}

const notBrands: Target = { owners: "/earnings", government: "/approvals-queue", team: "/admin-overview" };

/** Every signed-in page. An address with a fixed last part comes before the one with a record's id there. */
const APP_PAGES: AppPage[] = [
  at("/app/advertiser", undefined, BrandHome, undefined, { allowed: ["advertiser"] }),
  at("/app/agency", undefined, BrandHome, undefined, { allowed: ["agency"] }),
  at("/app/publisher", undefined, OwnerHome, undefined, { allowed: ["publisher"] }),
  at("/app/regulator", undefined, RegulatorConsole, undefined, { allowed: ["compliance", "publisher", "operations", "admin"] }),
  at("/send-ad", ["brands"], SendAdPage),
  at("/campaigns", ["brands"], MyAdsPage, undefined, { instead: notBrands }),
  at("/campaigns/:id", ["brands"], MyAdsPage, ({ id }) => ({ focus: id }), { instead: notBrands }),
  at("/results", ["brands"], ResultsPage),
  at("/billing", ["brands", "team"], BillingPage),
  at("/studio", undefined, AdMakerPage, undefined, { allowed: ["advertiser", "agency", "publisher", "creative", "approver", "compliance", "admin"] }),
  at("/listings", ["owners", "team"], ListingsPage),
  at("/earnings", ["owners"], EarningsPage),
  at("/pricing-ai", ["owners", "team"], PricingAiPage),
  at("/print-jobs", ["owners", "team", "government"], PrintJobsPage),
  at("/screen-health", ["owners", "team", "government"], ScreenHealthPage),
  at("/approvals-queue", ["government", "team"], ApprovalsQueuePage),
  at("/emergency", ["government", "team"], EmergencyPage),
  at("/area-reports", ["government", "team"], AreaReportsPage),
  at("/market-map", undefined, MarketMapPage),
  at("/team", undefined, TeamPage, undefined, { allowed: ["advertiser", "agency", "publisher", "workspace-admin"] }),
  at("/workflows", ["brands", "owners", "team"], WorkflowsPage),
  at("/activity", undefined, ActivityPage),
  at("/help", undefined, HelpDeskPage),
  at("/settings", undefined, SettingsPage),
  // The admin's parts, each its own page in the admin menu (components/admin-sections.ts).
  at("/admin-overview", ["team"], AdminOverviewPage),
  at("/admin/money", ["team"], AdminOverviewPage, { part: "money" }),
  at("/admin/commission", ["team"], AdminOverviewPage, { part: "commission" }),
  at("/admin/pricing", ["team"], AdminOverviewPage, { part: "pricing" }),
  at("/admin/company-checks", ["team"], AdminOverviewPage, { part: "checks" }),
  at("/admin/settings", ["team"], AdminOverviewPage, { part: "settings" }),
  at("/admin/people", ["team"], AdminOverviewPage, { part: "people" }),
  at("/admin/partners", ["team"], AdminOverviewPage, { part: "partners" }),
  at("/admin/ai-guardrails", ["team"], AiGuardrailsPage),
  at("/support-inbox", ["team"], SupportInboxPage),
  // Country and city onboarding (Admin settings, Countries). The server lets only a Super Admin in.
  at("/admin/countries", ["team"], CountriesPage),
  at("/admin/countries/new", ["team"], AddCountryPage),
  at("/admin/countries/:code", ["team"], CountryPage, ({ code }) => ({ code: code! })),
  // Customer management. The ORKIVA team: every onboarded company. The server picks the list from the session.
  at("/admin/customers", ["team"], CustomersDashboardPage),
  at("/admin/customers/list", ["team"], CustomersListPage),
  at("/admin/customers/:id", ["team"], CustomerProfilePage, ({ id }) => ({ id: id! })),
  // A screen owner's customers: the brands that booked its screens. Brands and agencies are told they have none.
  at("/customers", ["owners", "brands"], CustomersDashboardPage),
  at("/customers/list", ["owners", "brands"], CustomersListPage),
  at("/customers/:id", ["owners", "brands"], CustomerProfilePage, ({ id }) => ({ id: id! })),
  ...Object.entries(OLD_ADDRESSES).map(([path, to]): AppPage => ({ path, show: () => <Moved to={to} /> })),
];
const ADDRESSES = APP_PAGES.map((page) => ({
  page, names: [...page.path.matchAll(/:(\w+)/g)].map((m) => m[1]!), pattern: new RegExp(`^${page.path.replace(/:\w+/g, "([^/]+)")}/?$`, "i"),
}));

/** The signed-in page at an address, or null for the website's own pages. */
function appPageAt(path: string): { page: AppPage; params: PageParams } | null {
  for (const { page, names, pattern } of ADDRESSES) {
    const found = pattern.exec(path);
    if (found) return { page, params: Object.fromEntries(names.map((name, i) => [name, decode(found[i + 1]!)])) };
  }
  return null;
}
const decode = (part: string) => { try { return decodeURIComponent(part); } catch { return part; } };

const GUIDES = ["brands", "agencies", "screen-owners", "government", "orkiva-team", "help-and-account"] as const;
const isGuide = (id: string): id is (typeof GUIDES)[number] => (GUIDES as readonly string[]).includes(id);

/** The downloads a public address needs. */
function publicParts(path: string): Array<() => Promise<void>> {
  const site = (...content: Array<LazyPage<never>>) => [PublicFrame.preload, ...content.map((part) => part.preload)];
  const any = (page: unknown) => page as LazyPage<never>;
  if (path === "/") return site(any(HomePage), any(SiteClosing));
  if (path === "/marketplace") return [PublicMarketplace.preload];
  if (path === "/demo") return [PublicDemo.preload];
  if (path === "/pricing") return site(any(PricingPage), any(SiteClosing));
  if (path === "/support") return site(any(SupportPage));
  if (path === "/guides") return site(any(GuidesIndexPage));
  if (path.startsWith("/guides/")) return site(any(GuidePage));
  if (/^\/(sign-in|create-account)$/.test(path)) return [AuthPage.preload];
  if (path.startsWith("/auth/")) return [AccountLinkPage.preload];
  if (SITE_PATHS.has(path)) return site(any(SitePageContent), any(SiteClosing));
  return [CataloguePage.preload];
}
/** The website's pages in pages/site-pages.tsx. */
const SITE_PATHS = new Set([
  "/product", "/solutions/advertisers", "/solutions/agencies", "/solutions/publishers", "/government/uae", "/government/saudi",
  "/security", "/legal/privacy", "/legal/security-disclosure", "/legal/terms", "/legal/cookies", "/trust-center", "/contact",
]);
const PUBLIC_PATHS = new Set(["/", ...SITE_PATHS, "/pricing", "/marketplace", "/demo", "/support", "/guides"]);

/**
 * Starts the downloads for an address, before the session has answered. Ready for a public page means it can be
 * drawn at once, so the page written at build time stays on screen until then. Signed-in pages don't wait.
 */
export function preloadPage(pathname: string): Promise<unknown> {
  const quiet = (work: Promise<unknown>) => work.catch(() => undefined);
  const found = appPageAt(pathname);
  const signedIn = Boolean(getStoredSessionToken());
  if (found && signedIn) {
    void quiet(PortalShell.preload());
    if (found.page.preload) void quiet(found.page.preload());
    return Promise.resolve();
  }
  // Without a session a signed-in page leads to sign-in.
  const path = found ? "/sign-in" : basePath(pathname.replace(/\/$/, "") || "/");
  return quiet(Promise.all(publicParts(path).map((start) => start())));
}

/** A calm wait that fills the page, so nothing jumps when the page arrives. */
function Opening({ text }: { text?: string }) {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background text-foreground" role="status" aria-label={text ? undefined : t("Loading")}>
      <div className="text-center">
        <Loader2 className="mx-auto animate-spin text-muted-foreground" size={24} aria-hidden />
        {text && <div className="mt-3 text-[13px] text-muted-foreground">{text}</div>}
      </div>
    </div>
  );
}

function PageLoading({ tall }: { tall?: boolean }) {
  return (
    <div role="status" aria-label={t("Loading")} className={`flex items-center justify-center ${tall ? "min-h-[100dvh]" : "min-h-[40vh]"}`}>
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-foreground" />
    </div>
  );
}

/**
 * The signed-in area: one frame (the menu and the top bar) that stays while the page inside it changes, and the
 * rules for who may see which page.
 */
function ProtectedArea({ page, params }: { page: AppPage; params: PageParams }) {
  const [location, navigate] = useLocation();
  const { status, portal, session, refreshSession } = useWorkspace();
  useEffect(() => {
    // Sign-in in the language the person picked, and back to this page afterwards where sign-in allows it.
    if (status === "anonymous") navigate(`${appLang() === "ar" ? "/ar" : ""}/sign-in?returnTo=${encodeURIComponent(`${location}${window.location.search}${window.location.hash}`)}`);
  }, [status, navigate, location]);
  if (status === "loading") return <Opening text={t("Opening your page…")} />;
  if (status === "unreachable")
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6 text-foreground" data-testid="server-unreachable">
        <div className="max-w-sm text-center" role="alert">
          <h1 className="text-[20px] font-semibold tracking-[-.02em]">{t("We couldn't reach ORKIVA")}</h1>
          <p className="mt-2 text-[15px] leading-6 text-muted-foreground">{t("You're still signed in. Check your connection and try again.")}</p>
          <button type="button" onClick={() => void refreshSession()} className="mt-5 inline-flex min-h-[44px] items-center rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground">{t("Try again")}</button>
        </div>
      </div>
    );
  if (status !== "authenticated" || !portal || !session) return null;
  // The menu stays while a page loads, and when a page fails.
  return (
    <Suspense fallback={<Opening text={t("Opening your page…")} />}>
      <PortalShell>
        {/* A page starts afresh at a new address, and when the person changes role or company. */}
        <ErrorBoundary key={`${location} ${session.sub} ${session.activePerspectiveId}`} FallbackComponent={PageFailed}>
          <Suspense fallback={<PageLoading />}>
            <RoleGate allowed={page.allowed} spaces={page.spaces} instead={page.instead}>{page.show(params)}</RoleGate>
          </Suspense>
        </ErrorBoundary>
      </PortalShell>
    </Suspense>
  );
}

/** Shows a page only to the people it is for. The server checks the role on every request as well. */
function RoleGate({ allowed, spaces, instead = {}, children }: Pick<AppPage, "allowed" | "spaces" | "instead"> & { children: ReactNode }) {
  const { session, portal } = useWorkspace();
  if (!session || !portal) return null;
  if (allowed && !allowed.includes(portal)) return <NotYourRole home={session.homePath} />;
  if (spaces && !spaces.includes(spaceOf(session))) return <Moved to={instead} />;
  return <>{children}</>;
}

function PageFailed({ resetError }: { resetError: () => void }) {
  return (
    <div className="mx-auto flex min-h-[50vh] max-w-xl items-center justify-center text-center" role="alert">
      <div>
        <h1 className="text-[22px] font-semibold tracking-[-.02em]">{t("This page didn't open")}</h1>
        <p className="mt-2 text-[15px] leading-6 text-muted-foreground">{t("The rest of ORKIVA still works. Try this page again, or pick another from the menu.")}</p>
        <button type="button" onClick={resetError} className="mt-6 inline-flex min-h-[44px] items-center rounded-lg bg-primary px-4 text-[14px] font-medium text-primary-foreground hover:opacity-90">{t("Try again")}</button>
      </div>
    </div>
  );
}

function NotYourRole({ home }: { home: string }) {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-xl items-center justify-center">
      <div className="w-full text-center">
        <ShieldCheck size={22} strokeWidth={1.6} className="mx-auto text-muted-foreground" aria-hidden />
        <h1 className="mt-4 text-[22px] font-semibold tracking-[-.02em]">{t("This page isn't part of your role")}</h1>
        <p className="mt-2 text-[15px] leading-6 text-muted-foreground">{t("You're signed in, but your role can't open this page. Ask your workspace owner if you need it.")}</p>
        <Link href={home} className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-[14px] font-medium text-primary-foreground hover:opacity-90">
          {t("Go to your home")} <ChevronRight size={14} className="rtl:rotate-180" aria-hidden />
        </Link>
      </div>
    </div>
  );
}

// Signed-in brands browse and book screens in one place.
const BOOK_INSTEAD: AppPage = { path: "/marketplace", allowed: ["advertiser", "agency", "admin"], show: () => <Moved to={{ brands: "/send-ad" }} /> };

function MarketplaceExperience() {
  const { status } = useWorkspace();
  if (status === "loading") return <Opening text={t("Preparing marketplace")} />;
  if (status === "anonymous" || status === "unreachable") return <PublicMarketplace />;
  return <ProtectedArea page={BOOK_INSTEAD} params={{}} />;
}

/** Pages that end without the closing call to action. */
const NO_CLOSING = ["contact", "privacy", "disclosure", "terms", "cookies"];

/** One page of the website in its frame. The frame (header, footer, help chat) stays while the page inside it changes. */
function PublicSite({ page }: { page: PublicPage | HelpPage }) {
  const guide = page.startsWith("guide-");
  const helpPage = guide || page === "support" || page === "guides";
  return (
    <PublicFrame page={page}>
      <Suspense fallback={<PageLoading tall />}>
        {guide ? <GuidePage key={page} id={page.slice(6)} />
          : page === "guides" ? <GuidesIndexPage />
          : page === "support" ? <SupportPage />
          : page === "home" ? <HomePage />
          : page === "pricing" ? <PricingPage />
          : <SitePageContent key={page} page={page as Exclude<PublicPage, "home" | "pricing">} />}
        {!helpPage && !NO_CLOSING.includes(page) && <SiteClosing government={page.startsWith("government")} />}
      </Suspense>
    </PublicFrame>
  );
}

/** What search engines may do with the page that is open. */
function setRobots(isPublic: boolean) {
  let robots = document.head.querySelector<HTMLMetaElement>('meta[name="robots"]');
  if (!robots) {
    robots = document.createElement("meta");
    robots.name = "robots";
    document.head.appendChild(robots);
  }
  robots.content = isPublic ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" : "noindex, nofollow, noarchive";
  if (!isPublic) document.head.querySelector('link[rel="canonical"]')?.remove();
}

/** True once the words of this address's language are here. They are loaded before the first page; this is for a later change of language. */
function useLanguageReady(): boolean {
  const [, draw] = useState(0);
  const ready = siteLang() !== "ar" || siteArabicReady();
  useEffect(() => {
    if (!ready) void loadSiteArabic().catch(() => undefined).then(() => draw((n) => n + 1));
  }, [ready]);
  return ready;
}

function Router() {
  const [location] = useLocation();
  const fullPath = location.split("?")[0]!;
  const found = appPageAt(fullPath);
  const ready = useLanguageReady();
  // Google's tag may not be on sign-in or signed-in pages. Once it has loaded in this tab only a fresh page is free of it.
  const fresh = leftMeasuredPages(fullPath);
  useEffect(() => { if (fresh) window.location.reload(); }, [fresh]);
  useFocusOnNewPage(location);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    // Arabic pages (/ar/...) follow the same rules as their English pages.
    const path = basePath(fullPath);
    if (isArabicPath(fullPath) || isLocalized(path)) {
      const lang = isArabicPath(fullPath) ? "ar" : "en";
      document.documentElement.lang = lang;
      document.documentElement.dir = dirOf(lang);
    }
    // The policies, the product pages and "not found" say this for themselves (CataloguePage).
    if (found || path.startsWith("/auth/") || path === "/sign-in" || path === "/create-account") setRobots(false);
    else if (PUBLIC_PATHS.has(path) || path.startsWith("/guides/")) setRobots(true);
  }, [location]); // eslint-disable-line react-hooks/exhaustive-deps
  // Signed-in pages are named after their heading, so tabs, history and screen readers tell them apart.
  useEffect(() => {
    let last = "";
    const name = () => {
      // The website's pages name themselves.
      if (document.head.querySelector('meta[name="robots"]')?.getAttribute("content")?.startsWith("index")) return;
      const heading = document.querySelector("main h1, h1")?.textContent?.trim().slice(0, 80) ?? "";
      const next = heading ? `${heading} | ORKIVA VISION` : "ORKIVA VISION";
      if (next !== last) { last = next; document.title = next; }
    };
    name();
    let waiting = 0;
    const watcher = new MutationObserver(() => {
      if (waiting) return;
      waiting = window.setTimeout(() => { waiting = 0; name(); }, 150);
    });
    watcher.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => { watcher.disconnect(); window.clearTimeout(waiting); };
  }, [location]);
  // One page view per address, once the page has set its title. Does nothing unless analytics is on.
  // The cleaned address is set at once, so anything sent before the page view uses it too, and pages
  // with a secret in the address (account links, sign-in tokens) send nothing.
  useEffect(() => {
    syncPageContext();
    const timer = window.setTimeout(trackPageView, 300);
    return () => window.clearTimeout(timer);
  }, [location]);
  if (fresh || !ready) return <Opening />;
  // The public website, once in English and once in Arabic under /ar.
  const publicRoutes = (prefix: "" | "/ar") => (
    <>
      <Route path={prefix || "/"}>{() => <PublicSite page="home" />}</Route>
      <Route path={`${prefix}/product`}>{() => <PublicSite page="product" />}</Route>
      <Route path={`${prefix}/solutions/advertisers`}>{() => <PublicSite page="advertisers" />}</Route>
      <Route path={`${prefix}/solutions/agencies`}>{() => <PublicSite page="agencies" />}</Route>
      <Route path={`${prefix}/solutions/publishers`}>{() => <PublicSite page="publishers" />}</Route>
      <Route path={`${prefix}/security`}>{() => <PublicSite page="security" />}</Route>
      <Route path={`${prefix}/government/uae`}>{() => <PublicSite page="government-uae" />}</Route>
      <Route path={`${prefix}/government/saudi`}>{() => <PublicSite page="government-saudi" />}</Route>
      <Route path={`${prefix}/government`}>{() => <Redirect to={`${prefix}/government/uae`} />}</Route>
      <Route path={`${prefix}/support`}>{() => <PublicSite page="support" />}</Route>
      <Route path={`${prefix}/guides`}>{() => <PublicSite page="guides" />}</Route>
      <Route path={`${prefix}/guides/:id`}>{({ id }: { id: string }) => (isGuide(id) ? <PublicSite page={`guide-${id}`} /> : <Redirect to={`${prefix}/guides`} />)}</Route>
      <Route path={`${prefix}/legal/privacy`}>{() => <PublicSite page="privacy" />}</Route>
      <Route path={`${prefix}/legal/security-disclosure`}>{() => <PublicSite page="disclosure" />}</Route>
      <Route path={`${prefix}/legal/terms`}>{() => <PublicSite page="terms" />}</Route>
      <Route path={`${prefix}/legal/cookies`}>{() => <PublicSite page="cookies" />}</Route>
      <Route path={`${prefix}/trust-center`}>{() => <PublicSite page="trust" />}</Route>
      <Route path={`${prefix}/pricing`}>{() => <PublicSite page="pricing" />}</Route>
      <Route path={`${prefix}/contact`}>{() => <PublicSite page="contact" />}</Route>
      <Route path={`${prefix}/demo`}>{() => <PublicDemo />}</Route>
      <Route path={`${prefix}/sign-in`}>{() => <AuthPage key="sign-in" mode="sign-in" />}</Route>
      <Route path={`${prefix}/create-account`}>{() => <AuthPage key="create-account" mode="create-account" />}</Route>
      {/* Addresses people type or say out loud: send them to the real page instead of "not found". */}
      {["sign-up", "signup", "register", "join"].map((alias) => <Route key={alias} path={`${prefix}/${alias}`}>{() => <Redirect to={`${prefix}/create-account`} />}</Route>)}
      {["login", "log-in", "signin"].map((alias) => <Route key={alias} path={`${prefix}/${alias}`}>{() => <Redirect to={`${prefix}/sign-in`} />}</Route>)}
      <Route path={`${prefix}/how-it-works`}>{() => <Redirect to={`${prefix}/product`} />}</Route>
      <Route path={`${prefix}/marketplace`}>{() => <MarketplaceExperience />}</Route>
    </>
  );
  return (
    <ErrorBoundary resetKey={location}>
      <Suspense fallback={<Opening />}>
        {found ? <ProtectedArea page={found.page} params={found.params} /> : (
          <Switch>
            {publicRoutes("")}
            {publicRoutes("/ar")}
            <Route path="/auth/verify-email">{() => <AccountLinkPage key="verify" kind="verify" />}</Route>
            <Route path="/auth/forgot-password">{() => <AccountLinkPage key="forgot" kind="forgot" />}</Route>
            <Route path="/auth/reset-password">{() => <AccountLinkPage key="reset" kind="reset" />}</Route>
            <Route path="/auth/accept-invite">{() => <AccountLinkPage key="invite" kind="invite" />}</Route>
            {/* No other account page exists: old addresses go to the sign-in page. */}
            <Route path="/auth/:state">{() => <Redirect to={lh("/sign-in")} replace />}</Route>
            <Route>{() => <CataloguePage />}</Route>
          </Switch>
        )}
      </Suspense>
    </ErrorBoundary>
  );
}

function App() {
  return (
    <WorkspaceProvider>
      <Router />
    </WorkspaceProvider>
  );
}

export default App;
