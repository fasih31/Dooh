import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChevronRight, Loader2, ShieldCheck } from "lucide-react";
import { Link, Redirect, Route, Switch, useLocation } from "wouter";
import { appLang, basePath, dirOf, isArabicPath, isLocalized, lh, t } from "@/lib/site-lang";
import { syncPageContext, track, trackPageView } from "@/lib/analytics";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { spaceOf } from "@/lib/market-client";
import {
  WorkspaceProvider,
  useWorkspace,
  type PortalId,
} from "@/lib/workspace-context";
import { PortalShell } from "@/components/portal-shell";
import { GuardrailsSection } from "@/components/guardrails-section";
import { AiLearned } from "@/components/ai-learned";
import { PublicFrame, PublicSite, type HelpPage } from "@/pages/premium-public";
import { GuidePage, GuidesIndexPage, SupportPage } from "@/pages/site-help";
import { guidesFor } from "@/lib/support-answer";
import { AuthPage } from "@/pages/auth";
import { isCataloguePath, PublicCatalogueRoute } from "@/pages/public-detail";
import { AccountLinkPage } from "@/pages/account-pages";

// Reads are already repeated while the server starts (lib/wake-retry), so a second round of retries would only add minutes.
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
// Pages load when first opened, so the website and sign-in stay light.
const ApprovalsQueuePage = lazy(() => import("@/pages/market").then((m) => ({ default: m.ApprovalsQueuePage })));
const AreaReportsPage = lazy(() => import("@/pages/market").then((m) => ({ default: m.AreaReportsPage })));
const EmergencyPage = lazy(() => import("@/pages/market").then((m) => ({ default: m.EmergencyPage })));
const HelpPage = lazy(() => import("@/pages/support-desk").then((m) => ({ default: m.HelpPage })));
const PricingAiPage = lazy(() => import("@/pages/market").then((m) => ({ default: m.PricingAiPage })));
const ResultsPage = lazy(() => import("@/pages/market").then((m) => ({ default: m.ResultsPage })));
const ScreenHealthPage = lazy(() => import("@/pages/market").then((m) => ({ default: m.ScreenHealthPage })));
const SendAdPage = lazy(() => import("@/pages/market").then((m) => ({ default: m.SendAdPage })));
const SupportInboxPage = lazy(() => import("@/pages/support-desk").then((m) => ({ default: m.SupportInboxPage })));
const AdminOverviewPage = lazy(() => import("@/pages/market-commerce").then((m) => ({ default: m.AdminOverviewPage })));
const CountriesPage = lazy(() => import("@/pages/countries-admin").then((m) => ({ default: m.CountriesPage })));
const AddCountryPage = lazy(() => import("@/pages/countries-admin").then((m) => ({ default: m.AddCountryPage })));
const CountryPage = lazy(() => import("@/pages/countries-admin").then((m) => ({ default: m.CountryPage })));
const CustomersDashboardPage = lazy(() => import("@/pages/customers").then((m) => ({ default: m.CustomersDashboardPage })));
const CustomersListPage = lazy(() => import("@/pages/customers").then((m) => ({ default: m.CustomersListPage })));
const CustomerProfilePage = lazy(() => import("@/pages/customers").then((m) => ({ default: m.CustomerProfilePage })));
const BillingPage = lazy(() => import("@/pages/market-commerce").then((m) => ({ default: m.BillingPage })));
const EarningsPage = lazy(() => import("@/pages/market-commerce").then((m) => ({ default: m.EarningsPage })));
const ListingsPage = lazy(() => import("@/pages/market-commerce").then((m) => ({ default: m.ListingsPage })));
const TeamPage = lazy(() => import("@/pages/market-commerce").then((m) => ({ default: m.TeamPage })));
const PrintJobsPage = lazy(() => import("@/pages/print-jobs").then((m) => ({ default: m.PrintJobsPage })));
const BrandHome = lazy(() => import("@/pages/my-ads").then((m) => ({ default: m.BrandHome })));
const MyAdsPage = lazy(() => import("@/pages/my-ads").then((m) => ({ default: m.MyAdsPage })));
const WorkflowsPage = lazy(() => import("@/pages/workflows").then((m) => ({ default: m.WorkflowsPage })));
const OwnerHome = lazy(() => import("@/pages/my-ads").then((m) => ({ default: m.OwnerHome })));
const MarketMapPage = lazy(() => import("@/pages/market-map").then((m) => ({ default: m.MarketMapPage })));
const RegulatorConsole = lazy(() => import("@/pages/regulator").then((m) => ({ default: m.RegulatorConsole })));
const ScreenPlayer = lazy(() => import("@/pages/screen-player").then((m) => ({ default: m.ScreenPlayer })));
const AdMakerPage = lazy(() => import("@/pages/creative-studio").then((m) => ({ default: m.AdMakerPage })));
const ActivityPage = lazy(() => import("@/pages/activity").then((m) => ({ default: m.ActivityPage })));
const SettingsPage = lazy(() => import("@/pages/settings").then((m) => ({ default: m.SettingsPage })));
const PublicMarketplace = lazy(() => import("@/pages/public-marketplace").then((m) => ({ default: m.PublicMarketplace })));
const PublicDemo = lazy(() => import("@/pages/public-demo").then((m) => ({ default: m.PublicDemo })));
const allHumanPortals: PortalId[] = [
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
/** The older addresses and where each leads. */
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
};

const notBrands: Target = { owners: "/earnings", government: "/approvals-queue", team: "/admin-overview" };

type Space = "brands" | "owners" | "government" | "team";
/**
 * A marketplace page that only some spaces use. Anyone else who opens its
 * address is sent to their own home page instead of a page that can't load.
 */
function OnlyFor({ spaces, instead = {}, children }: { spaces: Space[]; instead?: Target; children: ReactNode }) {
  const { session, status } = useWorkspace();
  if (status !== "authenticated" || !session || spaces.includes(spaceOf(session))) return <>{children}</>;
  return <Moved to={instead} />;
}

function ProtectedArea({
  children,
  allowed,
  allowedRoles,
}: {
  children: ReactNode;
  allowed?: PortalId[];
  allowedRoles?: string[];
}) {
  const [location, navigate] = useLocation();
  const { status, portal, session, refreshSession } = useWorkspace();
  useEffect(() => {
    // Sign-in in the language the person picked, and back to this page afterwards where sign-in allows it.
    if (status === "anonymous") navigate(`${appLang() === "ar" ? "/ar" : ""}/sign-in?returnTo=${encodeURIComponent(`${location}${window.location.search}${window.location.hash}`)}`);
  }, [status, navigate, location]);
  if (status === "loading")
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background text-foreground">
        <div className="text-center">
          <Loader2 className="mx-auto animate-spin text-muted-foreground" size={24} />
          <div className="mt-3 text-[13px] text-muted-foreground">
            {t("Opening your page…")}
          </div>
        </div>
      </div>
    );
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
  if (
    (allowed && !allowed.includes(portal)) ||
    (allowedRoles && !allowedRoles.includes(session.role))
  )
    return (
      <PortalShell>
        <div className="mx-auto flex min-h-[65vh] max-w-xl items-center justify-center">
          <div className="w-full text-center">
            <ShieldCheck size={22} strokeWidth={1.6} className="mx-auto text-muted-foreground" />
            <h1 className="mt-4 text-[22px] font-semibold tracking-[-.02em]">
              {t("This page isn't part of your role")}
            </h1>
            <p className="mt-2 text-[15px] leading-6 text-muted-foreground">
              {t("You're signed in, but your role can't open this page. Ask your workspace owner if you need it.")}
            </p>
            <Link
              href={session.homePath}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-[14px] font-medium text-primary-foreground hover:opacity-90"
            >
              {t("Go to your home")} <ChevronRight size={14} className="rtl:rotate-180" />
            </Link>
          </div>
        </div>
      </PortalShell>
    );
  // The menu stays while a page loads for the first time.
  return <PortalShell><Suspense fallback={<PageLoading />}>{children}</Suspense></PortalShell>;
}

function MarketplaceExperience({ allowed }: { allowed: PortalId[] }) {
  const { status } = useWorkspace();
  if (status === "loading")
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-background text-foreground">
        <div className="text-center">
          <Loader2 className="mx-auto animate-spin text-muted-foreground" size={24} />
          <div className="mt-3 text-[13px] text-muted-foreground">
            {t("Preparing marketplace")}
          </div>
        </div>
      </div>
    );
  if (status === "anonymous" || status === "unreachable") return <PublicMarketplace />;
  // Signed-in brands browse and book screens in one place.
  return (
    <ProtectedArea allowed={allowed}><Moved to={{ brands: "/send-ad" }} /></ProtectedArea>
  );
}

function Router() {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    const fullPath = location.split("?")[0];
    // Arabic pages (/ar/...) follow the same rules as their English pages.
    const path = basePath(fullPath);
    if (isArabicPath(fullPath) || isLocalized(path)) {
      const lang = isArabicPath(fullPath) ? "ar" : "en";
      document.documentElement.lang = lang;
      document.documentElement.dir = dirOf(lang);
    }
    const publicPaths = new Set([
      "/",
      "/product",
      "/solutions/advertisers",
      "/solutions/agencies",
      "/solutions/publishers",
      "/government/uae",
      "/government/saudi",
      "/security",
      "/legal/privacy",
      "/legal/security-disclosure",
      "/legal/terms",
      "/legal/cookies",
      "/trust-center",
      "/pricing",
      "/contact",
      "/marketplace",
      "/demo",
      "/support",
      "/guides",
    ]);
    const isPublic =
      publicPaths.has(path) || path.startsWith("/guides/") || isCataloguePath(path);
    let robots = document.head.querySelector<HTMLMetaElement>(
      'meta[name="robots"]',
    );
    if (!robots) {
      robots = document.createElement("meta");
      robots.name = "robots";
      document.head.appendChild(robots);
    }
    robots.content = isPublic
      ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
      : "noindex, nofollow, noarchive";
    if (!isPublic) {
      document.head.querySelector('link[rel="canonical"]')?.remove();
    }
  }, [location]);
  // Signed-in pages are named after their heading, so tabs, history and screen readers tell them apart.
  useEffect(() => {
    if (document.head.querySelector('meta[name="robots"]')?.getAttribute("content")?.startsWith("index")) return;
    let last = "";
    const name = () => {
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
  const buyerPortals: PortalId[] = ["advertiser", "agency", "admin"];
  // The public website, once in English and once in Arabic under /ar.
  const publicRoutes = (prefix: "" | "/ar") => (
    <>
          <Route path={prefix || "/"} component={() => <PublicSite page="home" />} />
          <Route
            path={`${prefix}/product`}
            component={() => <PublicSite page="product" />}
          />
          <Route
            path={`${prefix}/solutions/advertisers`}
            component={() => <PublicSite page="advertisers" />}
          />
          <Route
            path={`${prefix}/solutions/agencies`}
            component={() => <PublicSite page="agencies" />}
          />
          <Route
            path={`${prefix}/solutions/publishers`}
            component={() => <PublicSite page="publishers" />}
          />
          <Route
            path={`${prefix}/security`}
            component={() => <PublicSite page="security" />}
          />
          <Route path={`${prefix}/government/uae`} component={() => <PublicSite page="government-uae" />} />
          <Route path={`${prefix}/government/saudi`} component={() => <PublicSite page="government-saudi" />} />
          <Route path={`${prefix}/government`}>{() => <Redirect to={`${prefix}/government/uae`} />}</Route>
          <Route path={`${prefix}/support`} component={() => <PublicFrame page="support"><SupportPage /></PublicFrame>} />
          <Route path={`${prefix}/guides`} component={() => <PublicFrame page="guides"><GuidesIndexPage /></PublicFrame>} />
          <Route path={`${prefix}/guides/:id`}>{(params: { id: string }) => {
            const guide = guidesFor(prefix ? "ar" : "en").find((item) => item.id === params.id);
            return guide ? <PublicFrame page={`guide-${guide.id}` as HelpPage}><GuidePage guide={guide} /></PublicFrame> : <Redirect to={`${prefix}/guides`} />;
          }}</Route>
          <Route path={`${prefix}/legal/privacy`} component={() => <PublicSite page="privacy" />} />
          <Route path={`${prefix}/legal/security-disclosure`} component={() => <PublicSite page="disclosure" />} />
          <Route path={`${prefix}/legal/terms`} component={() => <PublicSite page="terms" />} />
          <Route path={`${prefix}/legal/cookies`} component={() => <PublicSite page="cookies" />} />
          <Route
            path={`${prefix}/trust-center`}
            component={() => <PublicSite page="trust" />}
          />
          <Route
            path={`${prefix}/pricing`}
            component={() => <PublicSite page="pricing" />}
          />
          <Route
            path={`${prefix}/contact`}
            component={() => <PublicSite page="contact" />}
          />
          <Route path={`${prefix}/demo`} component={PublicDemo} />
          <Route path={`${prefix}/sign-in`} component={() => <AuthPage mode="sign-in" />} />
          <Route
            path={`${prefix}/create-account`}
            component={() => <AuthPage mode="create-account" />}
          />
          {/* Addresses people type or say out loud: send them to the real page instead of "not found". */}
          {["sign-up", "signup", "register", "join"].map((alias) => <Route key={alias} path={`${prefix}/${alias}`}>{() => <Redirect to={`${prefix}/create-account`} />}</Route>)}
          {["login", "log-in", "signin"].map((alias) => <Route key={alias} path={`${prefix}/${alias}`}>{() => <Redirect to={`${prefix}/sign-in`} />}</Route>)}
          <Route path={`${prefix}/how-it-works`}>{() => <Redirect to={`${prefix}/product`} />}</Route>
      {prefix ? (
        <Route
          path="/ar/marketplace"
          component={() => <MarketplaceExperience allowed={buyerPortals} />}
        />
      ) : null}
    </>
  );
  return (
    <ErrorBoundary resetKey={location}>
      <Suspense fallback={<PageLoading />}>
      <Switch>
        {publicRoutes("")}
        {publicRoutes("/ar")}
        <Route path="/auth/verify-email" component={() => <AccountLinkPage kind="verify" />} />
        <Route path="/auth/forgot-password" component={() => <AccountLinkPage kind="forgot" />} />
        <Route path="/auth/reset-password" component={() => <AccountLinkPage kind="reset" />} />
        <Route path="/auth/accept-invite" component={() => <AccountLinkPage kind="invite" />} />
        {/* No other account page exists: old addresses go to the sign-in page. */}
        <Route path="/auth/:state">{() => <Redirect to={lh("/sign-in")} replace />}</Route>

        <Route
          path="/app/advertiser"
          component={() => (
            <ProtectedArea allowed={["advertiser"]}>
              <BrandHome />
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/agency"
          component={() => (
            <ProtectedArea allowed={["agency"]}>
              <BrandHome />
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/publisher"
          component={() => (
            <ProtectedArea allowed={["publisher"]}>
              <OwnerHome />
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/regulator"
          component={() => (
            <ProtectedArea allowed={["compliance", "publisher", "operations", "admin"]}>
              <RegulatorConsole />
            </ProtectedArea>
          )}
        />
        <Route path="/screen-player" component={ScreenPlayer} />
        <Route
          path="/send-ad"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["brands"]}><SendAdPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/approvals-queue"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["government", "team"]}><ApprovalsQueuePage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/emergency"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["government", "team"]}><EmergencyPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/area-reports"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["government", "team"]}><AreaReportsPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/results"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["brands"]}><ResultsPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/pricing-ai"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["owners", "team"]}><PricingAiPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/print-jobs"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["owners", "team", "government"]}><PrintJobsPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/screen-health"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["owners", "team", "government"]}><ScreenHealthPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/help"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <HelpPage />
            </ProtectedArea>
          )}
        />
        <Route
          path="/market-map"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <MarketMapPage />
            </ProtectedArea>
          )}
        />
        <Route
          path="/team"
          component={() => (
            <ProtectedArea allowed={["advertiser", "agency", "publisher", "workspace-admin"]}>
              <TeamPage />
            </ProtectedArea>
          )}
        />
        <Route
          path="/listings"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["owners", "team"]}><ListingsPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/workflows"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["brands", "owners", "team"]}><WorkflowsPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/billing"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["brands", "team"]}><BillingPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/earnings"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["owners"]}><EarningsPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin-overview"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><AdminOverviewPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        {/* The admin's other parts, each its own page in the admin menu (components/admin-sections.ts). */}
        <Route
          path="/admin/money"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><AdminOverviewPage part="money" /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/commission"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><AdminOverviewPage part="commission" /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/pricing"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><AdminOverviewPage part="pricing" /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/company-checks"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><AdminOverviewPage part="checks" /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/ai-guardrails"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><div className="mx-auto max-w-[1040px] space-y-10">
                <header>
                  <h1 className="text-[clamp(26px,2.6vw,32px)] font-semibold leading-[1.15] tracking-[-.025em]">{t("AI guardrails")}</h1>
                  <p className="mt-2 max-w-lg text-[15px] leading-6 text-muted-foreground">{t("What the AI may do and say, for everyone on ORKIVA.")}</p>
                </header>
                <GuardrailsSection testId="admin-guardrails" />
                <AiLearned />
              </div></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/settings"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><AdminOverviewPage part="settings" /></OnlyFor>
            </ProtectedArea>
          )}
        />
        {(["people", "partners"] as const).map((part) => <Route key={part} path={`/admin/${part}`}>{() => (
          <ProtectedArea allowed={allHumanPortals}>
            <OnlyFor spaces={["team"]}><AdminOverviewPage part={part} /></OnlyFor>
          </ProtectedArea>
        )}</Route>)}
        {/* Country and city onboarding (Admin settings, Countries). The server lets only a Super Admin in. */}
        <Route
          path="/admin/countries"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><CountriesPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/countries/new"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><AddCountryPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/countries/:code"
          component={({ params }: { params: { code: string } }) => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><CountryPage code={params.code} /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/support-inbox"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><SupportInboxPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        {/* Customer management. The ORKIVA team: every onboarded company. The server picks the list from the session. */}
        <Route
          path="/admin/customers/list"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><CustomersListPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/customers/:id"
          component={({ params }: { params: { id: string } }) => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><CustomerProfilePage id={params.id} /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/admin/customers"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><CustomersDashboardPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        {/* A screen owner's customers: the brands that booked its screens. Brands and agencies are told they have none. */}
        <Route
          path="/customers/list"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["owners", "brands"]}><CustomersListPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/customers/:id"
          component={({ params }: { params: { id: string } }) => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["owners", "brands"]}><CustomerProfilePage id={params.id} /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/customers"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["owners", "brands"]}><CustomersDashboardPage /></OnlyFor>
            </ProtectedArea>
          )}
        />

        <Route
          path="/studio"
          component={() => (
            <ProtectedArea
              allowed={[
                "advertiser",
                "agency",
                "publisher",
                "creative",
                "approver",
                "compliance",
                "admin",
              ]}
            >
              <AdMakerPage />
            </ProtectedArea>
          )}
        />
        {Object.entries(OLD_ADDRESSES).map(([path, to]) => <Route key={path} path={path}>{() => <ProtectedArea allowed={allHumanPortals}><Moved to={to} /></ProtectedArea>}</Route>)}
        <Route
          path="/campaigns/:id"
          component={({ params }: { params: { id: string } }) => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["brands"]} instead={notBrands}><MyAdsPage focus={params.id} /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/campaigns"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["brands"]} instead={notBrands}><MyAdsPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/marketplace"
          component={() => <MarketplaceExperience allowed={buyerPortals} />}
        />
        <Route
          path="/activity"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <ActivityPage />
            </ProtectedArea>
          )}
        />
        <Route
          path="/settings"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <SettingsPage />
            </ProtectedArea>
          )}
        />
        <Route component={PublicCatalogueRoute} />
      </Switch>
      </Suspense>
    </ErrorBoundary>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceProvider>
        <TooltipProvider>
          <Router />
          <Toaster />
        </TooltipProvider>
      </WorkspaceProvider>
    </QueryClientProvider>
  );
}

export default App;

function PageLoading() {
  return (
    <div role="status" aria-label={t("Loading")} className="flex min-h-[40vh] items-center justify-center">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-foreground" />
    </div>
  );
}
