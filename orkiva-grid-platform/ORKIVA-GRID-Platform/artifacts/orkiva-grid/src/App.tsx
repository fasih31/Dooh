import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { QueryClient, QueryClientProvider, useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  CircleDollarSign,
  Compass,
  FileCheck2,
  Filter,
  Gauge,
  Globe2,
  Layers3,
  LayoutDashboard,
  Lightbulb,
  Loader2,
  MapPin,
  Menu,
  Monitor,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Target,
  TrendingUp,
  X,
  Zap,
} from "lucide-react";
import {
  getGetAssetQueryKey,
  getGetCampaignQueryKey,
  useApplyRecommendation,
  useCreateCampaign,
  useGetAsset,
  useGetCampaign,
  useGetGridOverview,
  useListActivity,
  useListAssets,
  useListCampaigns,
  useListRecommendations,
  usePauseCampaign,
} from "@workspace/api-client-react";
import type {
  Activity,
  Asset,
  CampaignInput,
  GridOverview,
} from "@workspace/api-client-react";
import { Link, Route, Switch, useLocation, useParams } from "wouter";
import { ErrorBoundary } from "@/components/error-boundary";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Planner } from "@/pages/planner";
import { ApprovalsQueuePage, AreaReportsPage, EmergencyPage, HelpPage, PricingAiPage, ResultsPage, ScreenHealthPage, SendAdPage, SupportInboxPage } from "@/pages/market";
import { AdminOverviewPage, BillingPage, EarningsPage, ListingsPage, TeamPage } from "@/pages/market-commerce";
import { spaceOf } from "@/lib/market-client";
import { BrandHome, MyAdsPage, OwnerHome } from "@/pages/my-ads";
import { MarketMapPage } from "@/pages/market-map";
import { Moments } from "@/pages/moments";
import { RegulatorConsole } from "@/pages/regulator";
import { ScreenPlayer } from "@/pages/screen-player";
import { CampaignBuilder } from "@/pages/campaign-builder";
import { ScreenOS } from "@/pages/screenos";
import {
  WorkspaceProvider,
  useWorkspace,
  type PortalId,
} from "@/lib/workspace-context";
import { GlobalCommand } from "@/components/global-command";
import { PortalShell } from "@/components/portal-shell";
import { PublicSite } from "@/pages/premium-public";
import { AuthPage } from "@/pages/auth";
import { PortalHome } from "@/pages/portal-home";
import { PublicCatalogueRoute } from "@/pages/public-detail";
import { AuthStatePage } from "@/pages/auth-state";
import { AccountLinkPage } from "@/pages/account-pages";
import { Onboarding } from "@/pages/onboarding";
import { PublisherAssetBuilder } from "@/pages/publisher-asset-builder";
import { PublisherAssetDetail } from "@/pages/publisher-asset-detail";
import { TrustCenter } from "@/pages/trust-center";
import { CreativeStudio } from "@/pages/creative-studio";
import { Reports } from "@/pages/reports";
import { Finance } from "@/pages/finance";
import { WorkspaceAdmin } from "@/pages/workspace-admin";
import { OperationsCenter } from "@/pages/operations-center";
import { MobileCommandCenter, MobilePwaLanding } from "@/pages/mobile-command";
import { PublicMarketplace } from "@/pages/public-marketplace";
import { PublicDemo } from "@/pages/public-demo";
import { getCampaignJourney, runCampaignJourneyAction, type CampaignJourneyAction } from "@/lib/campaign-journey";
import { getWorkspacePreferences, updateWorkspacePreferences, type WorkspacePreferences } from "@/lib/screenos-client";

const queryClient = new QueryClient();
const LiveInventoryMap = lazy(() =>
  import("@/components/live-inventory-map").then((module) => ({
    default: module.LiveInventoryMap,
  })),
);

const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");
const formatMoney = (value = 0) =>
  `AED ${value.toLocaleString("en-AE", { maximumFractionDigits: 0 })}`;
const formatCompact = (value = 0) =>
  value >= 1000000
    ? `${(value / 1000000).toFixed(1)}M`
    : value >= 1000
      ? `${(value / 1000).toFixed(value >= 100000 ? 0 : 1)}K`
      : value.toLocaleString();
const statusLabel = (status: string) => status.replace(/[-_]/g, " ");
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

function StatusPill({ status }: { status: string }) {
  const tone = status.toLowerCase();
  return (
    <span
      data-testid={`status-pill-${tone}`}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[.12em]",
        tone === "live" ||
          tone === "verified" ||
          tone === "ready" ||
          tone === "indexed"
          ? "border-emerald-700/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : tone === "attention" || tone === "review"
            ? "border-orange-700/20 bg-orange-500/10 text-orange-700 dark:text-orange-300"
            : tone === "paused"
              ? "border-slate-500/20 bg-slate-500/10 text-slate-600 dark:text-slate-300"
              : "border-amber-700/20 bg-amber-500/10 text-amber-700 dark:text-amber-300",
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          tone === "live" ||
            tone === "verified" ||
            tone === "ready" ||
            tone === "indexed"
            ? "bg-emerald-500"
            : tone === "attention" || tone === "review"
              ? "bg-orange-500"
              : tone === "paused"
                ? "bg-slate-400"
                : "bg-amber-500",
        )}
      />
      {statusLabel(status)}
    </span>
  );
}

function Logo() {
  return (
    <Link href="/" data-testid="link-logo" className="flex items-center gap-3">
      <span className="relative flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg bg-[hsl(var(--accent))] text-[hsl(var(--sidebar))]">
        <span className="absolute h-5 w-5 rounded-full border-[1.5px] border-current" />
        <span className="absolute h-2 w-2 rounded-full bg-current" />
        <span className="absolute h-8 w-px rotate-45 bg-current/60" />
      </span>
      <span className="font-mono text-[15px] font-medium tracking-[-.06em] text-sidebar-foreground">
        ORKIVA <b className="text-sidebar-primary">GRID</b>
      </span>
    </Link>
  );
}

function NavIcon({ name }: { name: string }) {
  const props = { size: 17, strokeWidth: 1.8 };
  if (name === "overview") return <LayoutDashboard {...props} />;
  if (name === "campaigns") return <Target {...props} />;
  if (name === "marketplace") return <Compass {...props} />;
  if (name === "planner") return <Sparkles {...props} />;
  if (name === "moments") return <Zap {...props} />;
  if (name === "studio") return <Monitor {...props} />;
  if (name === "reports") return <BarChart3 {...props} />;
  if (name === "finance") return <CircleDollarSign {...props} />;
  if (name === "screenos") return <Layers3 {...props} />;
  if (name === "activity") return <FileCheck2 {...props} />;
  return <Settings2 {...props} />;
}

function Shell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [dark, setDark] = useState(
    () =>
      typeof window !== "undefined" &&
      localStorage.getItem("orkiva-theme") === "dark",
  );
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  const [globalOverlay, setGlobalOverlay] = useState<
    "search" | "notifications" | null
  >(null);
  const { role, identity } = useWorkspace();
  const nav = [
    { href: "/", label: "Command center", key: "overview" },
    { href: "/planner", label: "AI campaign planner", key: "planner" },
    { href: "/studio", label: "Creative Studio", key: "studio" },
    { href: "/moments", label: "Gulf moments", key: "moments" },
    { href: "/screenos", label: "ScreenOS platform", key: "screenos" },
    { href: "/campaigns", label: "Campaigns", key: "campaigns" },
    { href: "/marketplace", label: "Marketplace", key: "marketplace" },
    { href: "/activity", label: "Evidence & activity", key: "activity" },
    { href: "/reports", label: "Reports", key: "reports" },
    { href: "/finance", label: "Finance & billing", key: "finance" },
  ];
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("orkiva-theme", next ? "dark" : "light");
  };
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setGlobalOverlay("search");
      }
      if (event.key === "Escape") setGlobalOverlay(null);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);
  return (
    <div className="noise min-h-[100dvh] bg-background text-foreground">
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar px-4 py-5 transition-transform duration-300 md:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="mb-9 flex items-center justify-between px-2">
          <Logo />
          <button
            onClick={() => setMobileOpen(false)}
            data-testid="button-close-mobile-nav"
            className="rounded-md p-1 text-sidebar-foreground/60 md:hidden"
          >
            <X size={18} />
          </button>
        </div>
        <div className="mb-3 px-3 font-mono text-[9px] uppercase tracking-[.2em] text-sidebar-foreground/40">
          Workspace / grid ops
        </div>
        <nav className="space-y-1">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              data-testid={`link-nav-${item.key}`}
              className={cn(
                "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] font-semibold transition-colors",
                location === item.href ||
                  (item.href !== "/" && location.startsWith(item.href))
                  ? "bg-sidebar-accent text-sidebar-foreground"
                  : "text-sidebar-foreground/58 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
              )}
            >
              <NavIcon name={item.key} />
              <span>{item.label}</span>
              {item.key === "activity" && (
                <span className="ml-auto rounded bg-sidebar-primary/15 px-1.5 py-0.5 font-mono text-[9px] text-sidebar-primary">
                  5
                </span>
              )}
            </Link>
          ))}
        </nav>
        <div className="mt-9 px-3 font-mono text-[9px] uppercase tracking-[.2em] text-sidebar-foreground/40">
          System
        </div>
        <nav className="mt-3 space-y-1">
          <Link
            href="/trust"
            onClick={() => setMobileOpen(false)}
            data-testid="link-nav-trust"
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] font-semibold transition-colors",
              location === "/trust"
                ? "bg-sidebar-accent text-sidebar-foreground"
                : "text-sidebar-foreground/58 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
            )}
          >
            <ShieldCheck size={17} strokeWidth={1.8} />
            <span>Trust center</span>
          </Link>
          <Link
            href="/operations"
            onClick={() => setMobileOpen(false)}
            data-testid="link-nav-operations"
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] font-semibold transition-colors",
              location === "/operations"
                ? "bg-sidebar-accent text-sidebar-foreground"
                : "text-sidebar-foreground/58 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
            )}
          >
            <Radar size={17} strokeWidth={1.8} />
            <span>Operations & support</span>
          </Link>
          <Link
            href="/workspace"
            onClick={() => setMobileOpen(false)}
            data-testid="link-nav-workspace"
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] font-semibold transition-colors",
              location === "/workspace"
                ? "bg-sidebar-accent text-sidebar-foreground"
                : "text-sidebar-foreground/58 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
            )}
          >
            <Globe2 size={17} strokeWidth={1.8} />
            <span>Team & integrations</span>
          </Link>
          <Link
            href="/settings"
            onClick={() => setMobileOpen(false)}
            data-testid="link-nav-settings"
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] font-semibold transition-colors",
              location === "/settings"
                ? "bg-sidebar-accent text-sidebar-foreground"
                : "text-sidebar-foreground/58 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
            )}
          >
            <NavIcon name="settings" />
            <span>Workspace settings</span>
          </Link>
        </nav>
        <div className="mt-auto rounded-xl border border-sidebar-border bg-sidebar-accent/45 p-3">
          <div className="flex items-center gap-2 text-[11px] font-bold text-sidebar-foreground">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            Grid systems nominal
          </div>
          <div className="mt-2 flex items-center justify-between font-mono text-[9px] text-sidebar-foreground/45">
            <span>LAST SYNC</span>
            <span>08:42:19 UTC</span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-sidebar-foreground/10">
            <div className="h-full w-[92%] rounded-full bg-sidebar-primary" />
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2 px-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#d7a45b] font-mono text-[11px] font-bold text-sidebar">
            {identity.initials}
          </div>
          <div className="min-w-0">
            <div className="truncate text-[11px] font-bold text-sidebar-foreground">
              {identity.name}
            </div>
            <div className="truncate text-[10px] text-sidebar-foreground/45">
              {identity.organization} · {role}
            </div>
          </div>
          <button
            onClick={toggleTheme}
            data-testid="button-toggle-theme"
            className="ml-auto rounded-md p-1.5 text-sidebar-foreground/55 hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            {dark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </aside>
      {mobileOpen && (
        <button
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          data-testid="button-mobile-overlay"
          className="fixed inset-0 z-30 bg-sidebar/40 backdrop-blur-sm md:hidden"
        />
      )}
      <div className="md:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-border/80 bg-background/90 px-5 backdrop-blur-md md:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              data-testid="button-open-mobile-nav"
              className="rounded-lg border border-border p-2 md:hidden"
            >
              <Menu size={18} />
            </button>
            <div className="hidden items-center gap-2 font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground sm:flex">
              <span className="text-foreground/45">NORTHSTAR</span>
              <ChevronRight size={12} />
              <span>GRID OPERATIONS</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setGlobalOverlay("search")}
              data-testid="button-global-search"
              className="hidden items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-[11px] text-muted-foreground transition-colors hover:border-foreground/30 sm:flex"
            >
              <Search size={14} /> Search anything{" "}
              <kbd className="ml-3 rounded border border-border px-1.5 py-0.5 font-mono text-[9px]">
                ⌘ K
              </kbd>
            </button>
            <button
              onClick={() => setGlobalOverlay("notifications")}
              data-testid="button-notifications"
              className="relative rounded-lg border border-border bg-card p-2 text-muted-foreground hover:text-foreground"
            >
              <Bell size={16} />
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[hsl(var(--accent))]" />
            </button>
            <Link
              href="/settings"
              data-testid="link-header-settings"
              className="rounded-lg border border-border bg-card p-2 text-muted-foreground hover:text-foreground"
            >
              <Settings2 size={16} />
            </Link>
          </div>
        </header>
        <main className="grid-shell min-h-[calc(100dvh-68px)] px-5 py-7 md:px-8 md:py-9">
          {children}
        </main>
      </div>
      {globalOverlay && (
        <GlobalCommand
          mode={globalOverlay}
          onClose={() => setGlobalOverlay(null)}
        />
      )}
    </div>
  );
}

function PageIntro({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
      <div>
        <div className="mb-2 font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">
          {eyebrow}
        </div>
        <h1 className="font-sans text-[clamp(28px,4vw,42px)] font-extrabold tracking-[-.055em] text-foreground">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-2xl text-[13px] leading-6 text-muted-foreground">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  action,
}: {
  eyebrow: string;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-end justify-between">
      <div>
        <div className="font-mono text-[9px] uppercase tracking-[.2em] text-muted-foreground">
          {eyebrow}
        </div>
        <h2 className="mt-1 text-[17px] font-extrabold tracking-[-.03em]">
          {title}
        </h2>
      </div>
      {action}
    </div>
  );
}

function MetricCard({
  label,
  value,
  change,
  icon: Icon,
  accent = false,
}: {
  label: string;
  value: string;
  change?: number;
  icon: typeof Gauge;
  accent?: boolean;
}) {
  return (
    <div
      data-testid={`metric-${label.toLowerCase().replace(/\s/g, "-")}`}
      className={cn(
        "relative overflow-hidden rounded-xl border p-4 shadow-sm transition-transform hover:-translate-y-0.5",
        accent
          ? "border-sidebar bg-sidebar text-sidebar-foreground"
          : "border-card-border bg-card",
      )}
    >
      <div className="flex items-center justify-between">
        <span
          className={cn(
            "font-mono text-[9px] uppercase tracking-[.16em]",
            accent ? "text-sidebar-foreground/55" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
        <span
          className={cn(
            "rounded-md p-1.5",
            accent
              ? "bg-sidebar-primary/15 text-sidebar-primary"
              : "bg-secondary text-primary",
          )}
        >
          <Icon size={15} />
        </span>
      </div>
      <div className="mt-5 flex items-end justify-between gap-2">
        <strong className="font-mono text-[25px] font-medium tracking-[-.08em]">
          {value}
        </strong>
        {change !== undefined && (
          <span
            className={cn(
              "mb-1 flex items-center gap-0.5 font-mono text-[10px]",
              change >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-destructive",
            )}
          >
            {change >= 0 ? (
              <ArrowUpRight size={12} />
            ) : (
              <ArrowDownRight size={12} />
            )}
            {Math.abs(change).toFixed(1)}%
          </span>
        )}
      </div>
      {accent && (
        <div className="absolute -bottom-10 -right-5 h-28 w-28 rounded-full border border-sidebar-primary/20" />
      )}
    </div>
  );
}

function MiniSparkline({ warm = false }: { warm?: boolean }) {
  return (
    <svg
      viewBox="0 0 120 32"
      className="h-8 w-full overflow-visible"
      aria-hidden="true"
    >
      <path
        d="M1 27 C10 26, 12 19, 22 22 S34 13, 43 18 S54 15, 62 16 S73 6, 80 11 S92 7, 100 9 S110 3, 119 5"
        fill="none"
        stroke={warm ? "hsl(42 91% 62%)" : "hsl(193 39% 31%)"}
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Overview() {
  const { identity } = useWorkspace();
  const overviewQuery = useGetGridOverview();
  const recommendationsQuery = useListRecommendations();
  const activityQuery = useListActivity();
  const overview: GridOverview = overviewQuery.data ?? {
    greeting: `Welcome, ${identity.name.split(/\s+/)[0] ?? identity.name}`,
    dateLabel: "VERIFIED WORKSPACE",
    activeCampaigns: 0,
    totalSpend: 0,
    totalReach: 0,
    evidenceRate: 0,
    liveScreens: 0,
    spendChange: 0,
    reachChange: 0,
    campaigns: [],
    recommendations: [],
    activity: [],
  };
  const recommendations =
    overviewQuery.data?.recommendations ?? recommendationsQuery.data ?? [];
  const activity = overviewQuery.data?.activity ?? activityQuery.data ?? [];
  const averagePacing = overview.campaigns.length
    ? Math.round(
        overview.campaigns.reduce(
          (sum, campaign) => sum + campaign.progress,
          0,
        ) / overview.campaigns.length,
      )
    : 0;
  const [applied, setApplied] = useState<string[]>([]);
  const applyRecommendation = useApplyRecommendation();
  const handleApply = (id: string) => {
    setApplied((current) => [...current, id]);
    applyRecommendation.mutate({ id });
  };
  return (
    <div className="mx-auto max-w-[1440px]">
      <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-start">
        <div className="animate-rise">
          <div className="mb-3 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.18em] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {overview.dateLabel}
          </div>
          <h1
            data-testid="text-greeting"
            className="text-[clamp(29px,4vw,45px)] font-extrabold leading-[1.04] tracking-[-.065em]"
          >
            {overview.greeting}
          </h1>
          <p className="mt-3 max-w-xl text-[13px] leading-6 text-muted-foreground">
            {overview.activeCampaigns
              ? `${overview.activeCampaigns} campaign${overview.activeCampaigns === 1 ? "" : "s"} are active inside this verified organization scope.`
              : "Your verified organization workspace is ready for its first governed campaign."}
          </p>
        </div>
        <div className="flex items-center gap-2 animate-rise delay-1">
          <button
            data-testid="button-refresh-overview"
            onClick={() => overviewQuery.refetch()}
            className="rounded-lg border border-border bg-card p-2.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            <RefreshCw
              size={16}
              className={overviewQuery.isFetching ? "animate-spin" : ""}
            />
          </button>
          <Link
            href="/campaigns"
            data-testid="link-view-campaigns"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[12px] font-bold text-primary-foreground shadow-sm transition-transform hover:-translate-y-0.5"
          >
            View campaigns <ChevronRight size={15} />
          </Link>
        </div>
      </div>
      {overviewQuery.isError && (
        <div
          data-testid="status-overview-error"
          className="mb-5 flex items-center justify-between rounded-lg border border-orange-500/20 bg-orange-500/10 px-4 py-3 text-[12px] text-orange-800 dark:text-orange-200"
        >
          <span>
            Live overview is unavailable. No fallback organization data is being
            exposed.
          </span>
          <button
            onClick={() => overviewQuery.refetch()}
            data-testid="button-retry-overview"
            className="font-bold underline"
          >
            Retry
          </button>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="animate-rise">
          <MetricCard
            label="Active campaigns"
            value={String(overview.activeCampaigns)}
            icon={Target}
            accent
          />
        </div>
        <div className="animate-rise delay-1">
          <MetricCard
            label="Spend this month"
            value={formatMoney(overview.totalSpend)}
            change={overview.spendChange}
            icon={TrendingUp}
          />
        </div>
        <div className="animate-rise delay-2">
          <MetricCard
            label="Verified reach"
            value={formatCompact(overview.totalReach)}
            change={overview.reachChange}
            icon={Radar}
          />
        </div>
        <div className="animate-rise delay-3">
          <MetricCard
            label="Evidence rate"
            value={`${overview.evidenceRate.toFixed(1)}%`}
            icon={ShieldCheck}
          />
        </div>
        <div className="animate-rise delay-4">
          <MetricCard
            label="Live screens"
            value={String(overview.liveScreens)}
            icon={Monitor}
          />
        </div>
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_.85fr]">
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
          <SectionHeading
            eyebrow="Live portfolio / 01"
            title="Campaign pulse"
            action={
              <Link
                href="/campaigns"
                data-testid="link-campaign-pulse"
                className="flex items-center gap-1 text-[11px] font-bold text-primary"
              >
                All campaigns <ChevronRight size={14} />
              </Link>
            }
          />
          <div className="mb-4 grid grid-cols-3 gap-2 border-y border-border py-3">
            <div>
              <div className="font-mono text-[9px] uppercase text-muted-foreground">
                Avg pacing
              </div>
              <div className="mt-1 font-mono text-[16px]">{averagePacing}%</div>
            </div>
            <div>
              <div className="font-mono text-[9px] uppercase text-muted-foreground">
                Evidence
              </div>
              <div className="mt-1 font-mono text-[16px]">
                {overview.evidenceRate.toFixed(1)}%
              </div>
            </div>
            <div>
              <div className="font-mono text-[9px] uppercase text-muted-foreground">
                Live screens
              </div>
              <div className="mt-1 font-mono text-[16px]">
                {overview.liveScreens}
              </div>
            </div>
          </div>
          <div className="space-y-1">
            {overview.campaigns.length ? (
              overview.campaigns.slice(0, 4).map((campaign) => (
                <Link
                  href={`/campaigns/${campaign.id}`}
                  key={campaign.id}
                  data-testid={`row-campaign-${campaign.id}`}
                  className="group grid grid-cols-[1fr_auto] gap-3 rounded-lg px-2 py-3 transition-colors hover:bg-secondary/60 md:grid-cols-[1.3fr_.8fr_.5fr_.6fr] md:items-center"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[12px] font-bold">
                      {campaign.name}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                      <MapPin size={11} />
                      {campaign.market}
                    </div>
                  </div>
                  <div className="hidden md:block">
                    <StatusPill status={campaign.status} />
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-[12px]">
                      {formatCompact(campaign.reach)}
                    </div>
                    <div className="mt-1 text-[10px] text-muted-foreground">
                      reach
                    </div>
                  </div>
                  <div className="col-span-2 md:col-span-1">
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${campaign.progress}%` }}
                        />
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {campaign.progress}%
                      </span>
                    </div>
                  </div>
                </Link>
              ))
            ) : (
              <div className="py-10 text-center text-[11px] text-muted-foreground">
                No campaigns are assigned to this organization yet.
              </div>
            )}
          </div>
        </section>
        <section className="scanline relative overflow-hidden rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground shadow-sm md:p-6">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-mono text-[9px] uppercase tracking-[.2em] text-sidebar-primary">
                Network telemetry
              </div>
              <h2 className="mt-1 text-[17px] font-extrabold tracking-[-.03em]">
                The grid is awake
              </h2>
            </div>
            <div className="relative flex h-10 w-10 items-center justify-center rounded-full border border-sidebar-primary/40 text-sidebar-primary">
              <span className="absolute h-7 w-7 animate-ping rounded-full border border-sidebar-primary/25" />
              <Radar size={19} />
            </div>
          </div>
          <div className="mt-5 flex items-end justify-between border-b border-sidebar-border pb-4">
            <div>
              <div className="font-mono text-[34px] tracking-[-.09em] text-sidebar-primary">
                {overview.evidenceRate.toFixed(1)}%
              </div>
              <div className="font-mono text-[9px] uppercase tracking-[.14em] text-sidebar-foreground/45">
                evidence coverage
              </div>
            </div>
            <div className="text-right font-mono text-[10px] leading-5 text-sidebar-foreground/55">
              {overview.liveScreens} live screens
              <br />
              <span className="text-emerald-300">organization scoped</span>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-7 gap-1.5">
            {Array.from({ length: 35 }).map((_, index) => (
              <div
                key={index}
                className={cn(
                  "h-2 rounded-[2px]",
                  index % 9 === 0
                    ? "bg-orange-300"
                    : index % 5 === 0
                      ? "bg-sidebar-primary/60"
                      : "bg-sidebar-primary/20",
                )}
              />
            ))}
          </div>
          <div className="mt-5 flex items-center justify-between">
            <span className="flex items-center gap-2 text-[10px] text-sidebar-foreground/55">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              No critical interruptions
            </span>
            <Link
              href="/marketplace"
              data-testid="link-explore-inventory"
              className="text-[10px] font-bold text-sidebar-primary hover:underline"
            >
              Explore inventory →
            </Link>
          </div>
        </section>
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
          <SectionHeading
            eyebrow="Decision layer / 02"
            title="Recommended next moves"
            action={
              <span className="rounded-full bg-secondary px-2 py-1 font-mono text-[9px] text-muted-foreground">
                {recommendations.length} queued
              </span>
            }
          />
          <div className="space-y-2">
            {recommendations.map((item) => (
              <div
                key={item.id}
                data-testid={`card-recommendation-${item.id}`}
                className="group flex gap-3 rounded-lg border border-border/75 p-3 transition-colors hover:border-primary/30 hover:bg-secondary/30"
              >
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent/25 text-primary">
                  <Sparkles size={14} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="text-[12px] font-bold leading-5">
                      {item.title}
                    </h3>
                    <span className="font-mono text-[9px] text-emerald-700 dark:text-emerald-300">
                      {Math.round(
                        item.confidence > 1
                          ? item.confidence
                          : item.confidence * 100,
                      )}
                      % confidence
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                    {item.description}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="rounded bg-accent/20 px-1.5 py-1 font-mono text-[9px] font-medium text-foreground">
                      {item.impact}
                    </span>
                    <button
                      onClick={() => handleApply(item.id)}
                      disabled={
                        applied.includes(item.id) ||
                        applyRecommendation.isPending
                      }
                      data-testid={`button-apply-recommendation-${item.id}`}
                      className="ml-auto flex items-center gap-1 text-[10px] font-bold text-primary disabled:opacity-60"
                    >
                      {applied.includes(item.id) ? (
                        <>
                          <Check size={12} />
                          Applied
                        </>
                      ) : applyRecommendation.isPending ? (
                        <>
                          <Loader2 size={12} className="animate-spin" />
                          Applying
                        </>
                      ) : (
                        <>
                          Review & apply <ChevronRight size={12} />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {recommendations.length === 0 && (
              <div className="py-10 text-center text-[11px] text-muted-foreground">
                No recommendation is ready for this organization scope.
              </div>
            )}
          </div>
        </section>
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
          <SectionHeading
            eyebrow="Audit stream / 03"
            title="Recent activity"
            action={
              <Link
                href="/activity"
                data-testid="link-view-activity"
                className="text-[11px] font-bold text-primary"
              >
                Open log →
              </Link>
            }
          />
          {activity.length ? (
            <ActivityList items={activity.slice(0, 5)} compact />
          ) : (
            <div className="py-10 text-center text-[11px] text-muted-foreground">
              No scoped activity has been recorded yet.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ActivityList({
  items,
  compact = false,
}: {
  items: Activity[];
  compact?: boolean;
}) {
  return (
    <div className="relative space-y-1 before:absolute before:bottom-3 before:left-[13px] before:top-3 before:w-px before:bg-border">
      {items.map((item) => (
        <div
          key={item.id}
          data-testid={`row-activity-${item.id}`}
          className={cn(
            "relative flex gap-3 rounded-lg px-1 py-3",
            compact ? "" : "border-b border-border/70",
          )}
        >
          <div
            className={cn(
              "relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border bg-card",
              item.status === "attention"
                ? "border-orange-500/40 text-orange-600"
                : "border-emerald-500/35 text-emerald-600",
            )}
          >
            <CheckCircle2 size={13} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="text-[12px] font-bold">{item.title}</div>
              <time className="shrink-0 font-mono text-[9px] text-muted-foreground">
                {item.time}
              </time>
            </div>
            <div className="mt-1 text-[10px] leading-4 text-muted-foreground">
              {item.detail}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Campaigns() {
  const { portal } = useWorkspace();
  const campaignsQuery = useListCampaigns();
  const campaigns = campaignsQuery.data ?? [];
  const create = useCreateCampaign();
  const canCreate =
    portal === "advertiser" || portal === "agency" || portal === "admin";
  const [showCreate, setShowCreate] = useState(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<CampaignInput>({
    name: "",
    objective: "Reach priority audiences",
    budget: 25000,
    market: "Dubai Marina / JLT",
  });
  const filtered = campaigns.filter(
    (c) =>
      (filter === "all" || c.status.toLowerCase() === filter) &&
      c.name.toLowerCase().includes(query.toLowerCase()),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate(
      { data: { ...form, budget: Number(form.budget) } },
      {
        onSuccess: () => {
          setShowCreate(false);
          campaignsQuery.refetch();
        },
      },
    );
  };
  return (
    <div className="mx-auto max-w-[1440px]">
      <PageIntro
        eyebrow="Portfolio / campaigns"
        title="Campaigns"
        description="One view for every brief, flight, and proof boundary available to your signed organization and role."
        action={
          canCreate ? (
            <button
              onClick={() => setShowCreate(true)}
              data-testid="button-create-campaign"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[12px] font-bold text-primary-foreground shadow-sm transition-transform hover:-translate-y-0.5"
            >
              <Plus size={16} /> New campaign
            </button>
          ) : (
            <span className="rounded-lg border border-border bg-card px-3 py-2 font-mono text-[9px] uppercase tracking-[.12em] text-muted-foreground">
              View-only portfolio
            </span>
          )
        }
      />
      <div className="mb-5 flex flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-sm md:flex-row md:items-center">
        <div className="flex flex-1 items-center gap-2 rounded-lg bg-secondary/60 px-3 py-2">
          <Search size={15} className="text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            data-testid="input-search-campaigns"
            placeholder="Search campaigns..."
            className="w-full bg-transparent text-[12px] outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="flex items-center gap-2 overflow-x-auto">
          <Filter size={14} className="text-muted-foreground" />
          {["all", "live", "scheduled", "draft", "paused"].map((item) => (
            <button
              key={item}
              onClick={() => setFilter(item)}
              data-testid={`button-filter-campaigns-${item}`}
              className={cn(
                "whitespace-nowrap rounded-md px-3 py-2 text-[10px] font-bold capitalize transition-colors",
                filter === item
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-secondary",
              )}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
        <div className="hidden grid-cols-[1.35fr_.7fr_.65fr_.7fr_.65fr_24px] gap-4 border-b border-border bg-secondary/35 px-5 py-3 font-mono text-[9px] uppercase tracking-[.15em] text-muted-foreground md:grid">
          <span>Campaign</span>
          <span>Status</span>
          <span>Investment</span>
          <span>Reach</span>
          <span>Flight</span>
          <span />
        </div>
        {campaignsQuery.isLoading && (
          <div className="space-y-2 p-5">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-16 animate-pulse rounded-lg bg-secondary"
              />
            ))}
          </div>
        )}
        {!campaignsQuery.isLoading && filtered.length === 0 && (
          <div
            data-testid="empty-campaigns"
            className="flex flex-col items-center justify-center px-6 py-20 text-center"
          >
            <div className="rounded-xl bg-secondary p-4">
              <Target size={24} className="text-muted-foreground" />
            </div>
            <h3 className="mt-4 text-[14px] font-bold">
              No campaigns in this lane
            </h3>
            <p className="mt-1 max-w-xs text-[11px] leading-5 text-muted-foreground">
              {canCreate
                ? "Adjust your search or start a new campaign brief for the grid."
                : "No campaign relationship is currently assigned to this organization and role."}
            </p>
          </div>
        )}
        {filtered.map((campaign) => (
          <Link
            href={`/campaigns/${campaign.id}`}
            key={campaign.id}
            data-testid={`row-campaign-list-${campaign.id}`}
            className="group grid gap-3 border-b border-border/70 px-4 py-4 transition-colors last:border-0 hover:bg-secondary/35 md:grid-cols-[1.35fr_.7fr_.65fr_.7fr_.65fr_24px] md:items-center md:gap-4 md:px-5"
          >
            <div>
              <div className="text-[12px] font-bold">{campaign.name}</div>
              <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                <MapPin size={11} />
                {campaign.market} <span className="mx-1 text-border">/</span>{" "}
                {campaign.objective}
              </div>
            </div>
            <div>
              <StatusPill status={campaign.status} />
            </div>
            <div className="flex justify-between text-[11px] md:block">
              <span className="text-muted-foreground md:hidden">Spend</span>
              <span className="font-mono">
                {formatMoney(campaign.spent)}{" "}
                <span className="text-muted-foreground">
                  / {formatMoney(campaign.budget)}
                </span>
              </span>
            </div>
            <div className="flex justify-between text-[11px] md:block">
              <span className="text-muted-foreground md:hidden">Reach</span>
              <span className="font-mono">{formatCompact(campaign.reach)}</span>
            </div>
            <div className="flex justify-between text-[11px] md:block">
              <span className="text-muted-foreground md:hidden">Progress</span>
              <span className="font-mono">{campaign.progress}%</span>
              <div className="mt-1 hidden h-1 w-16 overflow-hidden rounded-full bg-secondary md:block">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${campaign.progress}%` }}
                />
              </div>
            </div>
            <ChevronRight
              size={15}
              className="hidden text-muted-foreground transition-transform group-hover:translate-x-0.5 md:block"
            />
          </Link>
        ))}
      </section>
      {showCreate && (
        <Modal
          title="Start a campaign draft"
          onClose={() => setShowCreate(false)}
        >
          <form onSubmit={submit} className="space-y-4">
            <Field label="Campaign name">
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                data-testid="input-campaign-name"
                placeholder="e.g. Meridian / Summer signal"
                className="field"
              />
            </Field>
            <Field label="Objective">
              <select
                value={form.objective}
                onChange={(e) =>
                  setForm({ ...form, objective: e.target.value })
                }
                data-testid="select-campaign-objective"
                className="field"
              >
                <option>Reach priority audiences</option>
                <option>Drive venue footfall</option>
                <option>Build product consideration</option>
                <option>Test contextual creative</option>
              </select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Working budget (AED)">
                <input
                  required
                  type="number"
                  min="1"
                  value={form.budget}
                  onChange={(e) =>
                    setForm({ ...form, budget: Number(e.target.value) })
                  }
                  data-testid="input-campaign-budget"
                  className="field"
                />
              </Field>
              <Field label="Market">
                <input
                  required
                  value={form.market}
                  onChange={(e) => setForm({ ...form, market: e.target.value })}
                  data-testid="input-campaign-market"
                  className="field"
                />
              </Field>
            </div>
            {create.isError && (
              <div
                data-testid="status-create-error"
                className="text-[11px] text-destructive"
              >
                The draft could not be created. Check the brief and try again.
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                data-testid="button-cancel-campaign"
                className="rounded-lg px-4 py-2.5 text-[11px] font-bold text-muted-foreground hover:bg-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={create.isPending}
                data-testid="button-submit-campaign"
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground disabled:opacity-60"
              >
                {create.isPending && (
                  <Loader2 size={13} className="animate-spin" />
                )}
                Create draft
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}

function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-sidebar/40 p-0 backdrop-blur-sm sm:items-center sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-lg rounded-t-2xl border border-border bg-card p-5 shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <div className="mb-6 flex items-center justify-between">
          <h2 className="text-[17px] font-extrabold tracking-[-.03em]">
            {title}
          </h2>
          <button
            onClick={onClose}
            data-testid="button-close-modal"
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CampaignDetail() {
  const { portal } = useWorkspace();
  const { id = "" } = useParams<{ id: string }>();
  const campaignQuery = useGetCampaign(id, {
    query: { enabled: !!id, queryKey: getGetCampaignQueryKey(id) },
  });
  const campaign = campaignQuery.data;
  const pause = usePauseCampaign();
  const journeyQuery = useQuery({ queryKey: ["campaign-journey", id], queryFn: () => getCampaignJourney(id), enabled: Boolean(id && campaign) });
  const journeyAction = useMutation({ mutationFn: (action: CampaignJourneyAction) => runCampaignJourneyAction(id, action), onSuccess: async () => { await Promise.all([journeyQuery.refetch(), campaignQuery.refetch()]); } });
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (campaign) setPaused(campaign.status.toLowerCase() === "paused");
  }, [campaign]);
  if (campaignQuery.isLoading)
    return (
      <div className="flex min-h-[55vh] items-center justify-center">
        <Loader2 className="animate-spin text-primary" size={24} />
      </div>
    );
  if (!campaign)
    return (
      <div className="mx-auto flex min-h-[55vh] max-w-xl items-center justify-center">
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <ShieldCheck size={24} className="mx-auto text-primary" />
          <h1 className="mt-4 text-[22px] font-extrabold">
            Campaign is unavailable in this scope
          </h1>
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            The campaign does not exist, or your verified organization is not
            part of its advertiser, agency, or ORKIVA operating relationship.
          </p>
          <Link
            href="/campaigns"
            className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground"
          >
            Return to campaigns
          </Link>
        </div>
      </div>
    );
  const displayStatus = paused ? "paused" : campaign.status;
  const canManage =
    portal === "advertiser" || portal === "agency" || portal === "admin";
  const handlePause = () => {
    setPaused(!paused);
    pause.mutate({ id }, { onSuccess: () => campaignQuery.refetch() });
  };
  return (
    <div className="mx-auto max-w-[1440px]">
      <div className="mb-6 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
        <Link
          href="/campaigns"
          data-testid="link-back-campaigns"
          className="hover:text-foreground"
        >
          Campaigns
        </Link>
        <ChevronRight size={12} />
        <span className="truncate text-foreground/60">{campaign.name}</span>
      </div>
      <div className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <div className="mb-3 flex items-center gap-2">
            <StatusPill status={displayStatus} />
            <span className="font-mono text-[10px] text-muted-foreground">
              ID / {campaign.id}
            </span>
          </div>
          <h1
            data-testid="text-campaign-title"
            className="text-[clamp(28px,4vw,43px)] font-extrabold tracking-[-.06em]"
          >
            {campaign.name}
          </h1>
          <p className="mt-2 text-[13px] text-muted-foreground">
            {campaign.objective} <span className="mx-2 text-border">·</span>{" "}
            {campaign.market}
          </p>
        </div>
        {canManage ? (
          <div className="flex gap-2">
            <button
              onClick={handlePause}
              disabled={pause.isPending || campaign.status === "draft"}
              data-testid="button-pause-campaign"
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2.5 text-[11px] font-bold hover:bg-secondary disabled:opacity-50"
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              {paused ? "Resume" : "Pause campaign"}
            </button>
            <button
              data-testid="button-campaign-more"
              className="rounded-lg border border-border bg-card p-2.5 text-muted-foreground hover:text-foreground"
            >
              <MoreHorizontal size={16} />
            </button>
          </div>
        ) : (
          <span className="self-start rounded-lg border border-border bg-card px-3 py-2 font-mono text-[9px] uppercase tracking-[.12em] text-muted-foreground md:self-auto">
            View-only campaign relationship
          </span>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Budget committed"
          value={formatMoney(campaign.budget)}
          icon={BarChart3}
        />
        <MetricCard
          label="Spent to date"
          value={formatMoney(campaign.spent)}
          change={
            campaign.budget ? (campaign.spent / campaign.budget) * 100 : 0
          }
          icon={TrendingUp}
        />
        <MetricCard
          label="Verified reach"
          value={formatCompact(campaign.reach)}
          icon={Radar}
          accent
        />
        <MetricCard
          label="Proof coverage"
          value={campaign.evidence}
          icon={FileCheck2}
        />
      </div>
      <section className="mt-5 rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6" data-testid="campaign-journey">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="font-mono text-xs uppercase tracking-[.14em] text-primary">Governed transaction journey</div>
            <h2 className="mt-2 text-xl font-extrabold tracking-tight">From brief to verified outcome</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Every state change is tenant-scoped, persisted and written to the authority ledger.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {journeyQuery.data?.availableActions.map((action) => (
              <button key={action} onClick={() => journeyAction.mutate(action)} disabled={journeyAction.isPending}
                data-testid={`button-journey-${action}`} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50">
                {action === "record_evidence" ? "Record evidence" : action.charAt(0).toUpperCase() + action.slice(1)}
              </button>
            ))}
          </div>
        </div>
        {journeyQuery.isLoading && <div className="mt-5 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 size={15} className="animate-spin" />Reading durable journey</div>}
        {journeyQuery.isError && <div className="mt-5 rounded-lg border border-amber-500/25 bg-amber-500/10 p-3 text-sm text-amber-200">{journeyQuery.error.message}</div>}
        {journeyAction.isError && <div className="mt-5 rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-sm text-destructive">{journeyAction.error.message}</div>}
        {journeyQuery.data && (
          <div className="mt-6 grid gap-3 md:grid-cols-3">
            <JourneyStage label="Approval" value={journeyQuery.data.approvals.at(-1)?.status ?? "Not requested"} detail={`${journeyQuery.data.approvals.length} decision record(s)`} />
            <JourneyStage label="Booking" value={journeyQuery.data.bookings.at(-1)?.status ?? "Not reserved"} detail={`${journeyQuery.data.bookings.length} publisher booking(s)`} />
            <JourneyStage label="Evidence" value={journeyQuery.data.evidence.at(-1)?.status ?? "Not received"} detail={`${journeyQuery.data.evidence.length} immutable event(s)`} />
          </div>
        )}
      </section>
      <div className="mt-5 grid gap-5 xl:grid-cols-[1.35fr_.65fr]">
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
          <SectionHeading
            eyebrow="Delivery / live read"
            title="Pacing against plan"
            action={
              <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                {campaign.status.toUpperCase()}
              </span>
            }
          />
          <div className="mb-7 flex items-end justify-between">
            <div>
              <div className="font-mono text-[40px] tracking-[-.1em]">
                {campaign.progress}%
              </div>
              <div className="text-[11px] text-muted-foreground">
                of planned budget delivered
              </div>
            </div>
            <div className="text-right">
              <div className="font-mono text-[13px]">
                {formatMoney(campaign.budget - campaign.spent)}
              </div>
              <div className="text-[10px] text-muted-foreground">remaining</div>
            </div>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-secondary">
            <div
              className="relative h-full rounded-full bg-primary"
              style={{ width: `${campaign.progress}%` }}
            >
              <span className="absolute right-0 top-0 h-full w-1 bg-accent" />
            </div>
          </div>
          <div className="mt-2 flex justify-between font-mono text-[9px] uppercase text-muted-foreground">
            <span>{campaign.startDate}</span>
            <span>Current state</span>
            <span>{campaign.endDate}</span>
          </div>
          <div className="mt-8 rounded-lg border border-border/80 bg-secondary/30 p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">
                Seven day signal
              </span>
              <span className="flex items-center gap-1 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                <ArrowUpRight size={12} /> verified
              </span>
            </div>
            <MiniSparkline />
          </div>
        </section>
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
          <SectionHeading
            eyebrow="Boundaries / verified"
            title="Campaign health"
          />
          <div className="space-y-4">
            {[
              ["Inventory delivery", "99.1%", "Within policy", "emerald"],
              [
                "Evidence freshness",
                campaign.evidence,
                "Last 15 min",
                "emerald",
              ],
              ["Frequency guardrail", "2.7×", "Below 4.0× cap", "amber"],
              ["Creative readiness", "12 / 12", "All approved", "emerald"],
            ].map(([label, value, detail, tone]) => (
              <div
                key={label}
                className="flex items-center justify-between border-b border-border/70 pb-3 last:border-0 last:pb-0"
              >
                <div>
                  <div className="text-[11px] font-bold">{label}</div>
                  <div className="mt-1 text-[10px] text-muted-foreground">
                    {detail}
                  </div>
                </div>
                <div
                  className={cn(
                    "font-mono text-[13px]",
                    tone === "emerald"
                      ? "text-emerald-700 dark:text-emerald-300"
                      : "text-amber-700 dark:text-amber-300",
                  )}
                >
                  {value}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-8 rounded-lg border border-sidebar-border bg-sidebar p-4 text-sidebar-foreground">
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <ShieldCheck size={15} className="text-sidebar-primary" />
              Confidence boundary
            </div>
            <p className="mt-2 text-[10px] leading-5 text-sidebar-foreground/60">
              All health signals are based on verified delivery events. Modeled
              reach remains separate until proof closes.
            </p>
          </div>
        </section>
      </div>
      <section className="mt-5 rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
        <SectionHeading
          eyebrow="Inventory / attached"
          title="Screen coverage"
          action={
            canManage ? (
              <Link
                href="/marketplace"
                data-testid="link-campaign-inventory"
                className="text-[11px] font-bold text-primary"
              >
                Manage inventory →
              </Link>
            ) : portal === "publisher" ? (
              <Link
                href="/screenos/publisher"
                data-testid="link-campaign-inventory"
                className="text-[11px] font-bold text-primary"
              >
                View network inventory →
              </Link>
            ) : undefined
          }
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg bg-secondary/60 p-4">
            <Monitor size={17} className="text-primary" />
            <div className="mt-4 font-mono text-[23px]">{campaign.assets}</div>
            <div className="text-[10px] text-muted-foreground">
              screens attached
            </div>
          </div>
          <div className="rounded-lg bg-secondary/60 p-4">
            <Globe2 size={17} className="text-primary" />
            <div className="mt-4 font-mono text-[23px]">
              {campaign.market.split("·")[0].trim()}
            </div>
            <div className="text-[10px] text-muted-foreground">
              primary market
            </div>
          </div>
          <div className="rounded-lg bg-secondary/60 p-4">
            <Clock3 size={17} className="text-primary" />
            <div className="mt-4 font-mono text-[23px]">24 / 7</div>
            <div className="text-[10px] text-muted-foreground">
              flight monitoring
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function JourneyStage({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="rounded-xl border border-border bg-secondary/30 p-4"><div className="font-mono text-xs uppercase tracking-[.12em] text-muted-foreground">{label}</div><div className="mt-3 text-base font-extrabold capitalize">{value.replaceAll("_", " ")}</div><div className="mt-1 text-sm text-muted-foreground">{detail}</div></div>;
}

function Marketplace() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [plannedIds, setPlannedIds] = useState<string[]>([]);
  const [view, setView] = useState<"list" | "map">(() =>
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("view") === "map"
      ? "map"
      : "list",
  );
  const assetsQuery = useListAssets({
    query: query || undefined,
    category: category || undefined,
  });
  const assets = assetsQuery.data ?? [];
  const categories = useMemo(
    () => [
      "All inventory",
      ...Array.from(new Set(assets.map((asset) => asset.category))),
    ],
    [assets],
  );
  return (
    <div className="mx-auto max-w-[1440px]">
      <PageIntro
        eyebrow="Supply / live inventory discovery"
        title="Marketplace"
        description="Discover verified screens by real-world location, current openings, quality, and the conditions that make an impression count."
        action={
          <div className="flex items-center gap-1 rounded-lg border border-border bg-card p-1 shadow-sm">
            <button
              onClick={() => setView("list")}
              className={cn(
                "rounded-md px-3 py-2 text-[9px] font-bold",
                view === "list"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground",
              )}
            >
              Inventory cards
            </button>
            <button
              onClick={() => setView("map")}
              data-testid="button-marketplace-map"
              className={cn(
                "rounded-md px-3 py-2 text-[9px] font-bold",
                view === "map"
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground",
              )}
            >
              Live map
            </button>
          </div>
        }
      />
      {view === "map" ? (
        <Suspense
          fallback={
            <div className="flex min-h-[520px] items-center justify-center rounded-xl border border-card-border bg-card">
              <Loader2 className="animate-spin text-primary" />
            </div>
          }
        >
          <LiveInventoryMap />
        </Suspense>
      ) : (
        <>
          <div className="mb-5 grid gap-3 md:grid-cols-[1fr_auto]">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2.5 shadow-sm">
              <Search size={15} className="text-muted-foreground" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                data-testid="input-search-assets"
                placeholder="Search venue, city, or screen ID..."
                className="w-full bg-transparent text-[12px] outline-none placeholder:text-muted-foreground"
              />
            </div>
            <div className="flex items-center gap-2 overflow-x-auto rounded-lg border border-border bg-card p-1 shadow-sm">
              <SlidersHorizontal
                size={14}
                className="ml-2 text-muted-foreground"
              />
              {categories.map((item) => (
                <button
                  key={item}
                  onClick={() =>
                    setCategory(item === "All inventory" ? "" : item)
                  }
                  data-testid={`button-category-${item.toLowerCase().replace(/\s/g, "-")}`}
                  className={cn(
                    "whitespace-nowrap rounded-md px-3 py-2 text-[10px] font-bold",
                    category === item || (!category && item === "All inventory")
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-secondary",
                  )}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div
            data-testid="marketplace-plan-summary"
            className="mb-5 flex flex-col justify-between gap-3 rounded-xl border border-primary/20 bg-accent/10 p-4 sm:flex-row sm:items-center"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Layers3 size={16} />
              </div>
              <div>
                <div className="text-[12px] font-bold">Plan basket</div>
                <div className="mt-0.5 text-[10px] text-muted-foreground">
                  {plannedIds.length
                    ? `${plannedIds.length} verified screen${plannedIds.length === 1 ? "" : "s"} selected for availability review.`
                    : "Select verified screens to compare availability and build a plan."}
                </div>
              </div>
            </div>
            {plannedIds.length > 0 && (
              <button
                onClick={() => setPlannedIds([])}
                data-testid="button-clear-plan"
                className="self-start rounded-md border border-border bg-card px-3 py-2 text-[10px] font-bold text-muted-foreground hover:text-foreground sm:self-auto"
              >
                Clear selection
              </button>
            )}
          </div>
          {assetsQuery.isError && (
            <div
              data-testid="status-assets-error"
              className="mb-4 rounded-lg border border-orange-500/20 bg-orange-500/10 px-4 py-3 text-[12px] text-orange-800 dark:text-orange-200"
            >
              Inventory is unavailable. No unverified fallback supply is being
              displayed.
            </div>
          )}
          {assetsQuery.isLoading && (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-72 animate-pulse rounded-xl bg-secondary"
                />
              ))}
            </div>
          )}
          {!assetsQuery.isLoading && assets.length === 0 && (
            <div
              data-testid="empty-assets"
              className="rounded-xl border border-dashed border-border bg-card py-20 text-center"
            >
              <Compass size={26} className="mx-auto text-muted-foreground" />
              <h3 className="mt-3 text-[14px] font-bold">
                No inventory matches that route
              </h3>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Try a different city, venue, or category.
              </p>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {assets.map((asset) => (
              <AssetCard
                key={asset.id}
                asset={asset}
                planned={plannedIds.includes(asset.id)}
                onAdd={() =>
                  setPlannedIds((current) =>
                    current.includes(asset.id)
                      ? current.filter((id) => id !== asset.id)
                      : [...current, asset.id],
                  )
                }
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function AssetArt({ asset }: { asset: Asset }) {
  return (
    <div className="relative h-40 overflow-hidden bg-[hsl(var(--sidebar))]">
      <div
        className="absolute inset-0 opacity-70"
        style={{
          background: asset.orientation.toLowerCase().includes("portrait")
            ? "linear-gradient(125deg, transparent 22%, hsl(42 91% 62% / .75) 22.5%, hsl(42 91% 62% / .75) 23%, transparent 23.5%), repeating-linear-gradient(90deg, transparent 0 28px, hsl(193 39% 45% / .35) 29px 30px)"
            : "linear-gradient(155deg, transparent 36%, hsl(42 91% 62% / .75) 36.5%, hsl(42 91% 62% / .75) 37%, transparent 37.5%), repeating-linear-gradient(0deg, transparent 0 27px, hsl(193 39% 45% / .35) 28px 29px)",
        }}
      />
      <div className="scanline absolute inset-0 opacity-40" />
      <div className="absolute inset-0 flex items-center justify-center">
        <div
          className={cn(
            "border border-sidebar-primary/50 bg-sidebar/60 p-2 backdrop-blur-sm",
            asset.orientation.toLowerCase().includes("portrait")
              ? "h-28 w-16"
              : "h-16 w-28",
          )}
        >
          <div className="h-full w-full border border-sidebar-primary/25 p-1">
            <div className="h-1/2 bg-sidebar-primary/20" />
          </div>
        </div>
      </div>
      <div className="absolute left-3 top-3 flex items-center gap-1.5 rounded bg-sidebar/80 px-2 py-1 font-mono text-[9px] text-sidebar-primary">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
        {asset.status}
      </div>
      <div className="absolute bottom-3 right-3 rounded bg-sidebar/80 px-2 py-1 font-mono text-[9px] text-sidebar-foreground/65">
        {asset.id}
      </div>
    </div>
  );
}

function AssetCard({
  asset,
  planned = false,
  onAdd,
}: {
  asset: Asset;
  planned?: boolean;
  onAdd?: () => void;
}) {
  return (
    <div
      data-testid={`card-asset-${asset.id}`}
      className="group overflow-hidden rounded-xl border border-card-border bg-card shadow-sm transition-all hover:-translate-y-1 hover:border-primary/30 hover:shadow-md"
    >
      <Link href={`/assets/${asset.id}`} className="block">
        <AssetArt asset={asset} />
        <div className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[13px] font-extrabold tracking-[-.02em]">
                {asset.name}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                <MapPin size={11} />
                {asset.location}
              </div>
            </div>
            <div className="flex items-center gap-1 rounded-md bg-accent/25 px-1.5 py-1 font-mono text-[10px] font-medium text-foreground">
              <Zap size={11} />
              {asset.score}
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 border-y border-border/70 py-3">
            <div>
              <div className="font-mono text-[13px]">{asset.uptime}%</div>
              <div className="text-[9px] text-muted-foreground">uptime</div>
            </div>
            <div>
              <div className="font-mono text-[13px]">
                {formatCompact(asset.footfall)}
              </div>
              <div className="text-[9px] text-muted-foreground">
                daily footfall
              </div>
            </div>
            <div>
              <div className="font-mono text-[13px]">
                AED {asset.cpm.toFixed(2)}
              </div>
              <div className="text-[9px] text-muted-foreground">CPM</div>
            </div>
          </div>
          <div className="mt-3 flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground">
              {asset.venue} <span className="mx-1 text-border">·</span>{" "}
              {asset.category}
            </span>
            {asset.verified && (
              <span className="flex items-center gap-1 font-mono text-[9px] font-medium text-emerald-700 dark:text-emerald-300">
                <ShieldCheck size={12} /> verified
              </span>
            )}
          </div>
        </div>
      </Link>
      {onAdd && (
        <div className="border-t border-border/70 p-3">
          <button
            onClick={onAdd}
            data-testid={`button-plan-asset-${asset.id}`}
            className={cn(
              "flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-[10px] font-bold transition-colors",
              planned
                ? "bg-emerald-600 text-white hover:bg-emerald-700"
                : "bg-secondary text-primary hover:bg-accent/30",
            )}
          >
            <Check size={13} />
            {planned ? "Added to plan" : "Add to plan"}
          </button>
        </div>
      )}
    </div>
  );
}

function AssetDetail() {
  const { id = "" } = useParams<{ id: string }>();
  const assetQuery = useGetAsset(id, {
    query: { enabled: !!id, queryKey: getGetAssetQueryKey(id) },
  });
  const asset = assetQuery.data;
  if (assetQuery.isLoading)
    return (
      <div className="flex min-h-[55vh] items-center justify-center">
        <Loader2 className="animate-spin text-primary" size={24} />
      </div>
    );
  if (!asset)
    return (
      <div className="mx-auto flex min-h-[55vh] max-w-xl items-center justify-center">
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <ShieldCheck size={24} className="mx-auto text-primary" />
          <h1 className="mt-4 text-[22px] font-extrabold">
            Screen Passport is unavailable
          </h1>
          <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
            This inventory record does not exist or is not available to the
            current marketplace session.
          </p>
          <Link
            href="/marketplace"
            className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground"
          >
            Return to marketplace
          </Link>
        </div>
      </div>
    );
  return (
    <div className="mx-auto max-w-[1200px]">
      <div className="mb-6 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.16em] text-muted-foreground">
        <Link
          href="/marketplace"
          data-testid="link-back-marketplace"
          className="hover:text-foreground"
        >
          Marketplace
        </Link>
        <ChevronRight size={12} />
        <span>Screen passport</span>
      </div>
      <div className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <div className="mb-3 flex items-center gap-2">
            <StatusPill status={asset.status} />
            {asset.verified && (
              <span className="flex items-center gap-1 font-mono text-[9px] text-emerald-700 dark:text-emerald-300">
                <ShieldCheck size={12} /> VERIFIED OWNER DATA
              </span>
            )}
          </div>
          <h1
            data-testid="text-asset-title"
            className="text-[clamp(28px,4vw,42px)] font-extrabold tracking-[-.06em]"
          >
            {asset.name}
          </h1>
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <MapPin size={14} />
            {asset.venue} · {asset.location}
          </p>
        </div>
        <button
          data-testid="button-request-asset"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground"
        >
          <Plus size={14} /> Add to plan
        </button>
      </div>
      {assetQuery.isError && (
        <div
          data-testid="status-asset-error"
          className="mb-5 rounded-lg border border-orange-500/20 bg-orange-500/10 px-4 py-3 text-[12px] text-orange-800 dark:text-orange-200"
        >
          Passport refresh delayed. Displaying indexed asset details.
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[.9fr_1.1fr]">
        <section className="overflow-hidden rounded-xl border border-sidebar-border bg-sidebar shadow-sm">
          <AssetArt asset={asset} />
          <div className="p-5 text-sidebar-foreground">
            <div className="font-mono text-[9px] uppercase tracking-[.18em] text-sidebar-primary">
              Passport confidence
            </div>
            <div className="mt-2 flex items-end gap-2">
              <div className="font-mono text-[48px] tracking-[-.12em] text-sidebar-primary">
                {asset.score}
              </div>
              <div className="mb-2 text-[11px] text-sidebar-foreground/50">
                / 100 quality score
              </div>
            </div>
            <div className="mt-4 h-1.5 rounded-full bg-sidebar-foreground/10">
              <div
                className="h-full rounded-full bg-sidebar-primary"
                style={{ width: `${asset.score}%` }}
              />
            </div>
            <p className="mt-5 text-[11px] leading-5 text-sidebar-foreground/60">
              Score combines uptime, proof recency, environment quality, and
              owner-supplied telemetry. It is not a forecast of campaign
              outcomes.
            </p>
          </div>
        </section>
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
          <SectionHeading
            eyebrow="Screen passport / technical record"
            title="What this screen can prove"
          />
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {[
              ["Orientation", asset.orientation],
              ["Native resolution", asset.resolution],
              ["Average uptime", `${asset.uptime}%`],
              ["Daily footfall", formatCompact(asset.footfall)],
              ["Indicative CPM", `AED ${asset.cpm.toFixed(2)}`],
              ["Evidence freshness", "14 minutes"],
            ].map(([label, value]) => (
              <div key={label} className="border-b border-border/70 pb-3">
                <div className="font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">
                  {label}
                </div>
                <div
                  data-testid={`text-asset-${label.toLowerCase().replace(/\s/g, "-")}`}
                  className="mt-1.5 text-[13px] font-bold"
                >
                  {value}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-7">
            <div className="mb-3 font-mono text-[9px] uppercase tracking-[.14em] text-muted-foreground">
              Capabilities
            </div>
            <div className="flex flex-wrap gap-2">
              {asset.capabilities.map((capability) => (
                <span
                  key={capability}
                  className="rounded-md border border-border bg-secondary/50 px-2.5 py-1.5 text-[10px] font-bold"
                >
                  {capability}
                </span>
              ))}
            </div>
          </div>
          <div className="mt-7 flex items-center gap-3 rounded-lg bg-accent/15 p-3">
            <CheckCircle2 size={17} className="shrink-0 text-emerald-600" />
            <div>
              <div className="text-[11px] font-bold">
                Owner telemetry verified
              </div>
              <div className="mt-1 text-[10px] text-muted-foreground">
                Validated within the current evidence freshness window
              </div>
            </div>
          </div>
        </section>
      </div>
      <section className="mt-5 rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
        <SectionHeading
          eyebrow="Campaign-dependent intelligence"
          title="Why this asset fits the Dubai Marina store-visit plan"
          action={
            <span className="rounded-full bg-accent/20 px-2.5 py-1 font-mono text-[9px] text-primary">
              MATCH {Math.min(98, asset.score + 2)} / 100
            </span>
          }
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Trust", asset.verified ? "96" : "72", "Owner and permit record"],
            ["Context fit", "93", "Evening destination intent"],
            ["Conversion potential", "88", "QR and proximity signals"],
            ["Price efficiency", "84", "Within publisher floor"],
          ].map(([label, score, detail]) => (
            <div key={label} className="rounded-lg bg-secondary/55 p-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[9px] uppercase tracking-[.12em] text-muted-foreground">
                  {label}
                </span>
                <span className="font-mono text-[12px] text-primary">
                  {score}
                </span>
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-background">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${score}%` }}
                />
              </div>
              <div className="mt-2 text-[9px] text-muted-foreground">
                {detail}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-col justify-between gap-3 rounded-lg border border-primary/20 bg-accent/10 p-4 sm:flex-row sm:items-center">
          <p className="max-w-3xl text-[10px] leading-5 text-muted-foreground">
            <b className="text-foreground">Campaign-specific score.</b> This
            rank applies to the current store-visit objective, Dubai Marina
            geography, evening daypart, evidence requirements, and budget. A
            different brief can produce a different rank.
          </p>
          <Link
            href="/planner"
            data-testid="link-asset-to-planner"
            className="shrink-0 text-[10px] font-bold text-primary"
          >
            Compare in planner →
          </Link>
        </div>
      </section>
    </div>
  );
}

function ActivityPage() {
  const activityQuery = useListActivity();
  const items = activityQuery.data ?? [];
  const [filter, setFilter] = useState("all");
  const visible =
    filter === "all"
      ? items
      : items.filter((item) => item.type === filter || item.status === filter);
  return (
    <div className="mx-auto max-w-[1100px]">
      <PageIntro
        eyebrow="Trust layer / audit log"
        title="Evidence & activity"
        description="A readable chain of what happened, when it happened, and how certain the grid is about it."
        action={
          <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 font-mono text-[10px] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            SCOPED STREAM
          </div>
        }
      />
      <div className="mb-5 flex items-center gap-2 overflow-x-auto">
        {["all", "evidence", "ai", "booking", "device"].map((item) => (
          <button
            key={item}
            onClick={() => setFilter(item)}
            data-testid={`button-filter-activity-${item}`}
            className={cn(
              "rounded-md px-3 py-2 text-[10px] font-bold capitalize",
              filter === item
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-muted-foreground hover:bg-secondary",
            )}
          >
            {item === "all" ? "All events" : item}
          </button>
        ))}
      </div>
      <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7">
        <div className="mb-7 flex items-center justify-between border-b border-border pb-4">
          <div>
            <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
              VERIFIED ORGANIZATION SCOPE
            </div>
            <h2 className="mt-1 text-[16px] font-extrabold">
              Operational record
            </h2>
          </div>
          <button
            onClick={() => activityQuery.refetch()}
            data-testid="button-refresh-activity"
            className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"
          >
            <RefreshCw
              size={15}
              className={activityQuery.isFetching ? "animate-spin" : ""}
            />
          </button>
        </div>
        {activityQuery.isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded bg-secondary"
              />
            ))}
          </div>
        ) : visible.length ? (
          <ActivityList items={visible} />
        ) : (
          <div
            data-testid="empty-activity"
            className="py-16 text-center text-[12px] text-muted-foreground"
          >
            No events in this organization scope or filter.
          </div>
        )}
      </section>
    </div>
  );
}

function Settings() {
  const { identity, session, role, portal } = useWorkspace();
  const [saved, setSaved] = useState(false);
  const [policy, setPolicy] = useState(true);
  const [confidence, setConfidence] = useState<WorkspacePreferences["confidence"]>("balanced");
  const [workspaceName, setWorkspaceName] = useState(identity.organization);
  const [primaryMarket, setPrimaryMarket] = useState("United Arab Emirates");
  const [notifications, setNotifications] = useState({ campaignHealth: true, evidenceBundles: true, weeklyDigest: false });
  const preferencesQuery = useQuery({ queryKey: ["workspace-preferences", identity.organization], queryFn: getWorkspacePreferences });
  useEffect(() => {
    const value = preferencesQuery.data?.preferences;
    if (!value) return;
    setWorkspaceName(value.workspaceName);
    setPrimaryMarket(value.primaryMarket);
    setPolicy(value.requireVerifiedEvidence);
    setConfidence(value.confidence);
    setNotifications(value.notifications);
  }, [preferencesQuery.data]);
  const savePreferencesMutation = useMutation({
    mutationFn: updateWorkspacePreferences,
    onSuccess: () => { setSaved(true); window.setTimeout(() => setSaved(false), 2500); },
  });
  return (
    <div className="mx-auto max-w-[1000px]">
      <PageIntro
        eyebrow="System / workspace"
        title="Settings"
        description={`Tune the guardrails, notification surfaces, and decision policy for ${identity.organization}.`}
        action={
          saved ? (
            <span
              data-testid="status-settings-saved"
              className="flex items-center gap-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
            >
              <Check size={15} /> Preferences saved
            </span>
          ) : undefined
        }
      />
      <div className="grid gap-5 lg:grid-cols-[.65fr_1.35fr]">
        <aside className="space-y-1 rounded-xl border border-card-border bg-card p-3 shadow-sm">
          <div className="rounded-lg bg-secondary px-3 py-2.5 text-[11px] font-bold">
            Workspace preferences
          </div>
          <div className="px-3 py-2.5 text-[11px] text-muted-foreground">
            Decision policy
          </div>
          <div className="px-3 py-2.5 text-[11px] text-muted-foreground">
            Notifications
          </div>
          <div className="px-3 py-2.5 text-[11px] text-muted-foreground">
            Team & access
          </div>
          <div className="px-3 py-2.5 text-[11px] text-muted-foreground">
            Data connections
          </div>
        </aside>
        <div className="space-y-5">
          <section id="profile" className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6" data-testid="profile-access-summary">
            <SectionHeading
              eyebrow={portal === "admin" ? "ORKIVA owner profile" : "Signed profile"}
              title={identity.name}
            />
            <p className="mb-5 text-[12px] leading-5 text-muted-foreground">Your identity and authority come from the commissioned identity provider and assigned role groups. They cannot be silently elevated from this screen.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                ["Sign-in account", identity.email || "Directory managed"],
                ["Assigned role", session?.role ?? "Not available"],
                ["Effective authority", role],
                ["Active portal", portal === "admin" ? "Platform administration" : portal ?? "Not available"],
                ["Organization", session?.organizationName ?? identity.organization],
                ["Assigned perspectives", String(session?.perspectives.length ?? 0)],
              ].map(([label, value]) => <div key={label} className="rounded-xl border border-border bg-secondary/35 p-4"><div className="font-mono text-[9px] uppercase tracking-[.12em] text-muted-foreground">{label}</div><div className="mt-2 break-words text-[12px] font-bold">{value}</div></div>)}
            </div>
            {portal === "admin" && <div className="mt-4 flex flex-col gap-3 rounded-xl border border-[#2dd4bf]/20 bg-[#2dd4bf]/[.06] p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-3"><ShieldCheck size={18} className="mt-0.5 shrink-0 text-[#2dd4bf]" /><div><div className="text-[12px] font-extrabold">Full ORKIVA platform authority</div><p className="mt-1 text-[10px] leading-5 text-muted-foreground">All platform modules are available. High-risk changes remain protected by confirmation, reason capture, MFA or dual approval.</p></div></div><Link href="/activity" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-[11px] font-bold">Review access audit <ChevronRight size={13} /></Link></div>}
          </section>
          <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
            <SectionHeading
              eyebrow="Workspace identity"
              title={identity.organization}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Workspace name">
                <input
                  value={workspaceName}
                  onChange={(event) => setWorkspaceName(event.target.value)}
                  data-testid="input-workspace-name"
                  className="field"
                />
              </Field>
              <Field label="Primary market">
                <input
                  value={primaryMarket}
                  onChange={(event) => setPrimaryMarket(event.target.value)}
                  data-testid="input-primary-market"
                  className="field"
                />
              </Field>
            </div>
          </section>
          <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
            <SectionHeading
              eyebrow="AI decision layer"
              title="Policy boundaries"
            />
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[12px] font-bold">
                    Require verified evidence for optimization
                  </div>
                  <div className="mt-1 text-[10px] leading-4 text-muted-foreground">
                    Recommendations can only act on closed proof sets, not
                    modeled delivery.
                  </div>
                </div>
                <button
                  onClick={() => setPolicy(!policy)}
                  data-testid="button-toggle-evidence-policy"
                  aria-pressed={policy}
                  className={cn(
                    "relative h-6 w-11 rounded-full transition-colors",
                    policy ? "bg-primary" : "bg-secondary",
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-1 h-4 w-4 rounded-full bg-card transition-transform",
                      policy ? "translate-x-6" : "translate-x-1",
                    )}
                  />
                </button>
              </div>
              <div>
                <div className="mb-3 text-[12px] font-bold">
                  Recommendation confidence floor
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    ["conservative", "90%+", "Fewer, stronger calls"],
                    ["balanced", "75%+", "Recommended"],
                    ["exploratory", "60%+", "More surface area"],
                  ].map(([value, score, detail]) => (
                    <button
                      key={value}
                      onClick={() => setConfidence(value as WorkspacePreferences["confidence"])}
                      data-testid={`button-confidence-${value}`}
                      className={cn(
                        "rounded-lg border p-3 text-left transition-colors",
                        confidence === value
                          ? "border-primary bg-accent/15"
                          : "border-border hover:bg-secondary",
                      )}
                    >
                      <div className="font-mono text-[10px] uppercase">
                        {value}
                      </div>
                      <div className="mt-2 font-mono text-[15px]">{score}</div>
                      <div className="mt-1 text-[9px] text-muted-foreground">
                        {detail}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
          <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
            <SectionHeading
              eyebrow="Notifications"
              title="Keep the signal useful"
            />
            <div className="space-y-4">
              {[
                [
                  "Campaign health changes",
                  "When delivery leaves its policy boundary",
                ],
                ["New evidence bundles", "When a proof set closes for review"],
                ["Weekly grid digest", "Every Monday at 08:00 local time"],
              ].map(([label, detail], index) => (
                <label
                  key={label}
                  className="flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="text-[12px] font-bold">{label}</div>
                    <div className="mt-1 text-[10px] text-muted-foreground">
                      {detail}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={index === 0 ? notifications.campaignHealth : index === 1 ? notifications.evidenceBundles : notifications.weeklyDigest}
                    onChange={(event) => setNotifications((current) => ({
                      ...current,
                      ...(index === 0 ? { campaignHealth: event.target.checked } : index === 1 ? { evidenceBundles: event.target.checked } : { weeklyDigest: event.target.checked }),
                    }))}
                    data-testid={`input-notification-${index}`}
                    className="h-4 w-4 accent-[hsl(var(--primary))]"
                  />
                </label>
              ))}
            </div>
          </section>
          <button
            onClick={() => {
              savePreferencesMutation.mutate({ workspaceName, primaryMarket, requireVerifiedEvidence: policy, confidence, notifications });
            }}
            disabled={savePreferencesMutation.isPending || workspaceName.trim().length < 2 || primaryMarket.trim().length < 2}
            data-testid="button-save-settings"
            className="rounded-lg bg-primary px-5 py-2.5 text-[11px] font-bold text-primary-foreground shadow-sm"
          >
            {savePreferencesMutation.isPending ? "Saving…" : "Save preferences"}
          </button>
          {savePreferencesMutation.isError && <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-[11px] text-destructive">{savePreferencesMutation.error.message}</div>}
        </div>
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center text-center">
      <div className="font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">
        GRID / 404
      </div>
      <h1 className="mt-3 text-4xl font-extrabold tracking-[-.06em]">
        Signal not found.
      </h1>
      <p className="mt-2 text-[12px] text-muted-foreground">
        This route is outside the current operating map.
      </p>
      <Link
        href="/"
        data-testid="link-return-command-center"
        className="mt-6 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-bold text-primary-foreground"
      >
        Return to command center
      </Link>
    </div>
  );
}

/**
 * The older workspace pages ran a second, demo-style system. On the live site they
 * send people to the marketplace page that does the same job; the reference sandbox
 * and local development keep them.
 */
const keepOlderPages = import.meta.env.DEV || import.meta.env.VITE_REFERENCE_SANDBOX === "true";
type MovedTarget = string | Partial<Record<"brands" | "owners" | "government" | "team", string>>;
function Moved({ to, children }: { to: MovedTarget; children: ReactNode }) {
  const { session, status } = useWorkspace();
  const [, navigate] = useLocation();
  const target = keepOlderPages || status !== "authenticated" || !session
    ? null
    : typeof to === "string" ? to : to[spaceOf(session)] ?? session.homePath ?? "/";
  useEffect(() => { if (target) navigate(target, { replace: true }); }, [target, navigate]);
  if (keepOlderPages || status !== "authenticated") return <>{children}</>;
  return null;
}

/**
 * A page that only brands have in the marketplace. Other spaces are sent to
 * their own page; the reference sandbox keeps the older page.
 */
function BrandsOnly({ older, others, children }: { older: ReactNode; others: MovedTarget; children: ReactNode }) {
  const { session, status } = useWorkspace();
  if (keepOlderPages) return <>{older}</>;
  if (status === "authenticated" && session && spaceOf(session) !== "brands") return <Moved to={others}>{null}</Moved>;
  return <>{children}</>;
}

const notBrands: MovedTarget = { owners: "/earnings", government: "/approvals-queue", team: "/admin-overview" };

type Space = "brands" | "owners" | "government" | "team";
/**
 * A marketplace page that only some spaces use. Anyone else who opens its
 * address is sent to their own home page instead of a page that can't load.
 */
function OnlyFor({ spaces, children }: { spaces: Space[]; children: ReactNode }) {
  const { session, status } = useWorkspace();
  if (keepOlderPages || status !== "authenticated" || !session || spaces.includes(spaceOf(session))) return <>{children}</>;
  return <Moved to={session.homePath ?? "/"}>{null}</Moved>;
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
  const [, navigate] = useLocation();
  const { status, portal, session } = useWorkspace();
  useEffect(() => {
    if (status === "anonymous") navigate("/sign-in");
  }, [status, navigate]);
  if (status === "loading")
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070812] text-white">
        <div className="text-center">
          <Loader2 className="mx-auto animate-spin text-[#8f7aff]" size={24} />
          <div className="mt-3 font-mono text-[9px] uppercase tracking-[.18em] text-white/35">
            Verifying workspace authority
          </div>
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
          <div className="w-full rounded-2xl border border-border bg-card p-8 text-center">
            <ShieldCheck size={24} className="mx-auto text-destructive" />
            <div className="mt-4 font-mono text-[8px] uppercase tracking-[.18em] text-destructive">
              ROLE PERMISSION REQUIRED
            </div>
            <h1 className="mt-2 text-[23px] font-extrabold tracking-[-.045em]">
              This module is outside your assigned perspective
            </h1>
            <p className="mt-3 text-[10px] leading-5 text-muted-foreground">
              Your signed session is valid, but this module is not part of the
              active role and organization boundary.
            </p>
            <Link
              href={session.homePath}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground"
            >
              Return to your portal <ChevronRight size={13} />
            </Link>
          </div>
        </div>
      </PortalShell>
    );
  return <PortalShell>{children}</PortalShell>;
}

function MobileRoute() {
  const { status } = useWorkspace();
  if (status === "loading")
    return (
      <div className="mobile-pwa-loading">
        <Loader2 className="animate-spin text-primary" size={22} />
        <span>Preparing mobile command</span>
      </div>
    );
  if (status === "anonymous") return <MobilePwaLanding />;
  return (
    <ProtectedArea allowed={allHumanPortals}>
      <MobileCommandCenter />
    </ProtectedArea>
  );
}

function MarketplaceExperience({ allowed }: { allowed: PortalId[] }) {
  const { status } = useWorkspace();
  if (status === "loading")
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070812] text-white">
        <div className="text-center">
          <Loader2 className="mx-auto animate-spin text-[#8f7aff]" size={24} />
          <div className="mt-3 font-mono text-[9px] uppercase tracking-[.18em] text-white/35">
            Preparing marketplace
          </div>
        </div>
      </div>
    );
  if (status === "anonymous") return <PublicMarketplace />;
  return (
    <ProtectedArea allowed={allowed}>
      <Marketplace />
    </ProtectedArea>
  );
}

function Router() {
  const [location] = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    const path = location.split("?")[0];
    const publicPaths = new Set([
      "/",
      "/product",
      "/solutions/advertisers",
      "/solutions/agencies",
      "/solutions/publishers",
      "/security",
      "/trust-center",
      "/pricing",
      "/contact",
      "/marketplace",
      "/demo",
    ]);
    let robots = document.head.querySelector<HTMLMetaElement>(
      'meta[name="robots"]',
    );
    if (!robots) {
      robots = document.createElement("meta");
      robots.name = "robots";
      document.head.appendChild(robots);
    }
    robots.content = publicPaths.has(path)
      ? "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
      : "noindex, nofollow, noarchive";
    if (!publicPaths.has(path)) {
      document.title = "ORKIVA GRID | Secure Workspace";
      document.head.querySelector('link[rel="canonical"]')?.remove();
    }
  }, [location]);
  const buyerPortals: PortalId[] = ["advertiser", "agency", "admin"];
  const campaignPortals: PortalId[] = [
    "advertiser",
    "agency",
    "creative",
    "approver",
    "publisher",
    "admin",
  ];
  const exchangePortals: PortalId[] = [
    "advertiser",
    "agency",
    "publisher",
    "approver",
    "finance",
    "admin",
  ];
  const transactionPortals: PortalId[] = [
    "advertiser",
    "agency",
    "publisher",
    "creative",
    "approver",
    "finance",
    "operations",
    "compliance",
    "admin",
  ];
  return (
    <ErrorBoundary resetKey={location}>
      <Switch>
        <Route path="/" component={() => <PublicSite page="home" />} />
        <Route
          path="/product"
          component={() => <PublicSite page="product" />}
        />
        <Route
          path="/solutions/advertisers"
          component={() => <PublicSite page="advertisers" />}
        />
        <Route
          path="/solutions/agencies"
          component={() => <PublicSite page="agencies" />}
        />
        <Route
          path="/solutions/publishers"
          component={() => <PublicSite page="publishers" />}
        />
        <Route
          path="/security"
          component={() => <PublicSite page="security" />}
        />
        <Route
          path="/trust-center"
          component={() => <PublicSite page="trust" />}
        />
        <Route
          path="/pricing"
          component={() => <PublicSite page="pricing" />}
        />
        <Route
          path="/contact"
          component={() => <PublicSite page="contact" />}
        />
        <Route path="/demo" component={PublicDemo} />
        <Route path="/sign-in" component={() => <AuthPage mode="sign-in" />} />
        <Route
          path="/create-account"
          component={() => <AuthPage mode="create-account" />}
        />
        <Route path="/auth/verify-email" component={() => <AccountLinkPage kind="verify" />} />
        <Route path="/auth/forgot-password" component={() => <AccountLinkPage kind="forgot" />} />
        <Route path="/auth/reset-password" component={() => <AccountLinkPage kind="reset" />} />
        <Route path="/auth/accept-invite" component={() => <AccountLinkPage kind="invite" />} />
        <Route path="/auth/:state" component={AuthStatePage} />

        <Route
          path="/app/advertiser"
          component={() => (
            <ProtectedArea allowed={["advertiser"]}>
              {keepOlderPages ? <PortalHome expectedPortal="advertiser" /> : <BrandHome />}
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/agency"
          component={() => (
            <ProtectedArea allowed={["agency"]}>
              {keepOlderPages ? <PortalHome expectedPortal="agency" /> : <BrandHome />}
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/publisher"
          component={() => (
            <ProtectedArea allowed={["publisher"]}>
              {keepOlderPages ? <PortalHome expectedPortal="publisher" /> : <OwnerHome />}
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/creative"
          component={() => (
            <ProtectedArea allowed={["creative"]}>
              <PortalHome expectedPortal="creative" />
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/approvals"
          component={() => (
            <ProtectedArea
              allowed={["approver", "agency", "creative", "admin"]}
            >
              <PortalHome
                expectedPortal="approver"
                allowedPortals={["approver", "agency", "creative", "admin"]}
              />
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/finance"
          component={() => (
            <ProtectedArea allowed={["finance"]}>
              <PortalHome expectedPortal="finance" />
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/operations"
          component={() => (
            <ProtectedArea allowed={["operations"]}>
              <PortalHome expectedPortal="operations" />
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/compliance"
          component={() => (
            <ProtectedArea allowed={["compliance", "admin"]}>
              <PortalHome
                expectedPortal="compliance"
                allowedPortals={["compliance", "admin"]}
              />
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
        <Route
          path="/support-inbox"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OnlyFor spaces={["team"]}><SupportInboxPage /></OnlyFor>
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/ai-control"
          component={() => (
            <ProtectedArea allowed={["ai-admin", "admin"]}>
              <PortalHome
                expectedPortal="ai-admin"
                allowedPortals={["ai-admin", "admin"]}
              />
            </ProtectedArea>
          )}
        />
        <Route
          path="/app/workspace-admin"
          component={() => (
            <Moved to={{ brands: "/team", owners: "/team", team: "/admin-overview", government: "/app/regulator" }}><ProtectedArea allowed={["workspace-admin"]}>
              <WorkspaceAdmin />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/app/admin"
          component={() => (
            <Moved to="/admin-overview"><ProtectedArea allowed={["admin"]}>
              <PortalHome expectedPortal="admin" />
            </ProtectedArea></Moved>
          )}
        />

        <Route
          path="/onboarding"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <Onboarding />
            </ProtectedArea>
          )}
        />
        <Route
          path="/mobile"
          component={MobileRoute}
        />
        <Route
          path="/app/trust"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <TrustCenter />
            </ProtectedArea>
          )}
        />
        <Route
          path="/operations"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <OperationsCenter />
            </ProtectedArea>
          )}
        />
        <Route
          path="/workspace"
          component={() => (
            <Moved to={{ brands: "/team", owners: "/team", team: "/admin-overview", government: "/app/regulator" }}><ProtectedArea
              allowed={[
                "advertiser",
                "agency",
                "publisher",
                "workspace-admin",
                "admin",
              ]}
              allowedRoles={[
                "Organization Owner",
                "Advertiser — Enterprise",
                "Agency Administrator",
                "Publisher Administrator",
                "Internal ORKIVA Admin",
                "ORKIVA Platform Administrator",
                "Super Admin",
              ]}
            >
              <WorkspaceAdmin />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/planner"
          component={() => (
            <ProtectedArea
              allowed={["advertiser", "agency", "ai-admin", "admin"]}
            >
              <Planner />
            </ProtectedArea>
          )}
        />
        <Route
          path="/moments"
          component={() => (
            <ProtectedArea
              allowed={["advertiser", "agency", "publisher", "ai-admin", "admin"]}
            >
              <Moments />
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
              <CreativeStudio />
            </ProtectedArea>
          )}
        />
        <Route
          path="/reports"
          component={() => (
            <ProtectedArea allowed={allHumanPortals}>
              <Reports />
            </ProtectedArea>
          )}
        />
        <Route
          path="/finance"
          component={() => (
            <Moved to={{ brands: "/billing", owners: "/earnings", team: "/admin-overview", government: "/area-reports" }}><ProtectedArea
              allowed={[
                "advertiser",
                "agency",
                "publisher",
                "finance",
                "admin",
              ]}
            >
              <Finance />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/publisher/assets/new"
          component={() => (
            <Moved to={"/listings"}><ProtectedArea allowed={["publisher", "admin"]}>
              <PublisherAssetBuilder />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/publisher/assets/:id"
          component={() => (
            <Moved to={"/listings"}><ProtectedArea allowed={["publisher", "finance", "compliance", "admin"]}>
              <PublisherAssetDetail />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/exchange"
          component={() => (
            <Moved to={{ brands: "/billing", owners: "/earnings", team: "/admin-overview", government: "/area-reports" }}><ProtectedArea allowed={exchangePortals}>
              <ScreenOS />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/transactions"
          component={() => (
            <Moved to={{ brands: "/billing", owners: "/earnings", team: "/admin-overview", government: "/area-reports" }}><ProtectedArea allowed={transactionPortals}>
              <ScreenOS />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/publisher"
          component={() => (
            <Moved to={{ owners: "/listings", team: "/listings", brands: "/market-map", government: "/app/regulator" }}><ProtectedArea allowed={["publisher", "finance", "admin"]}>
              <ScreenOS />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/edge"
          component={() => (
            <Moved to={"/screen-health"}><ProtectedArea allowed={["publisher", "operations", "admin"]}>
              <ScreenOS />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/measure"
          component={() => (
            <Moved to={{ brands: "/results", owners: "/earnings", team: "/area-reports", government: "/area-reports" }}><ProtectedArea allowed={allHumanPortals}>
              <ScreenOS />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/commerce"
          component={() => (
            <Moved to={{ brands: "/billing", owners: "/earnings", team: "/admin-overview", government: "/area-reports" }}><ProtectedArea allowed={buyerPortals}>
              <ScreenOS />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos/control"
          component={() => (
            <Moved to={"/screen-health"}><ProtectedArea allowed={["ai-admin", "admin"]}>
              <ScreenOS />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/screenos"
          component={() => (
            <Moved to={{}}><ProtectedArea allowed={allHumanPortals}>
              <ScreenOS />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/campaigns/new"
          component={() => (
            <Moved to="/send-ad"><ProtectedArea allowed={["advertiser", "agency", "admin"]}>
              <CampaignBuilder />
            </ProtectedArea></Moved>
          )}
        />
        <Route
          path="/campaigns/:id"
          component={({ params }: { params: { id: string } }) => (
            <ProtectedArea allowed={keepOlderPages ? campaignPortals : allHumanPortals}>
              <BrandsOnly older={<CampaignDetail />} others={notBrands}><MyAdsPage focus={params.id} /></BrandsOnly>
            </ProtectedArea>
          )}
        />
        <Route
          path="/campaigns"
          component={() => (
            <ProtectedArea allowed={keepOlderPages ? campaignPortals : allHumanPortals}>
              <BrandsOnly older={<Campaigns />} others={notBrands}><MyAdsPage /></BrandsOnly>
            </ProtectedArea>
          )}
        />
        <Route
          path="/marketplace"
          component={() => <MarketplaceExperience allowed={buyerPortals} />}
        />
        <Route
          path="/assets/:id"
          component={() => (
            <ProtectedArea allowed={buyerPortals}>
              <AssetDetail />
            </ProtectedArea>
          )}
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
              <Settings />
            </ProtectedArea>
          )}
        />
        <Route component={PublicCatalogueRoute} />
      </Switch>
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
