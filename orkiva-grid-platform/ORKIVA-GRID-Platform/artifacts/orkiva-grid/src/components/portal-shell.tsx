import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Bot,
  BriefcaseBusiness,
  Building2,
  Check,
  ChevronRight,
  CircleDollarSign,
  ClipboardCheck,
  Compass,
  FileCheck2,
  Gauge,
  Headphones,
  HelpCircle,
  Layers3,
  Loader2,
  LogOut,
  Map,
  Menu,
  Monitor,
  Moon,
  Palette,
  Radar,
  Search,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Sun,
  Target,
  Users,
  X,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { GlobalCommand } from "@/components/global-command";
import { ProductGuide } from "@/components/product-guide";
import { useWorkspace, type PortalId } from "@/lib/workspace-context";

type NavItem = {
  href: string;
  label: string;
  icon: typeof Gauge;
  exact?: boolean;
  group?:
    | "Platform"
    | "Work"
    | "Operate"
    | "Insights"
    | "Govern"
    | "Manage"
    | "Account";
};

const portalNames: Record<PortalId, string> = {
  advertiser: "Advertiser workspace",
  agency: "Agency portfolio",
  publisher: "Publisher OS",
  creative: "Creative workspace",
  approver: "Approvals center",
  finance: "Finance workspace",
  operations: "Network operations",
  compliance: "Compliance control",
  "ai-admin": "AI control",
  "workspace-admin": "Organization administration",
  admin: "Platform administration",
};

const navigation: Record<PortalId, NavItem[]> = {
  advertiser: [
    {
      href: "/app/advertiser",
      label: "Overview",
      icon: Gauge,
      exact: true,
      group: "Work",
    },
    {
      href: "/marketplace",
      label: "Marketplace",
      icon: Compass,
      group: "Work",
    },
    {
      href: "/marketplace?view=map",
      label: "Live site map",
      icon: Map,
      group: "Work",
    },
    {
      href: "/planner",
      label: "AI campaign planner",
      icon: Sparkles,
      group: "Work",
    },
    { href: "/buy", label: "Easy buy (AED)", icon: ShoppingBag, group: "Work" },
    { href: "/campaigns", label: "Campaigns", icon: Target, group: "Work" },
    { href: "/studio", label: "Creative Studio", icon: Palette, group: "Work" },
    {
      href: "/finance",
      label: "Billing & spend",
      icon: CircleDollarSign,
      group: "Insights",
    },
    {
      href: "/reports",
      label: "Reports & evidence",
      icon: BarChart3,
      group: "Insights",
    },
    { href: "/proof", label: "Proof & AI approvals", icon: ShieldCheck, group: "Insights" },
    {
      href: "/app/trust",
      label: "Trust & data rights",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  agency: [
    {
      href: "/app/agency",
      label: "Client portfolio",
      icon: BriefcaseBusiness,
      exact: true,
      group: "Work",
    },
    {
      href: "/marketplace",
      label: "Marketplace",
      icon: Compass,
      group: "Work",
    },
    { href: "/planner", label: "Client plans", icon: Sparkles, group: "Work" },
    { href: "/buy", label: "Easy buy (AED)", icon: ShoppingBag, group: "Work" },
    {
      href: "/app/approvals",
      label: "Approvals",
      icon: ClipboardCheck,
      group: "Work",
    },
    { href: "/campaigns", label: "Campaigns", icon: Target, group: "Work" },
    { href: "/studio", label: "Creative Studio", icon: Palette, group: "Work" },
    {
      href: "/finance",
      label: "Client billing",
      icon: CircleDollarSign,
      group: "Insights",
    },
    {
      href: "/reports",
      label: "Client reports",
      icon: BarChart3,
      group: "Insights",
    },
    { href: "/proof", label: "Proof & AI approvals", icon: ShieldCheck, group: "Insights" },
    {
      href: "/activity",
      label: "Activity & evidence",
      icon: Activity,
      group: "Insights",
    },
    {
      href: "/app/trust",
      label: "Trust & data rights",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  publisher: [
    {
      href: "/app/publisher",
      label: "My overview",
      icon: Gauge,
      exact: true,
      group: "Operate",
    },
    {
      href: "/screenos/publisher",
      label: "My screens",
      icon: Monitor,
      group: "Operate",
    },
    {
      href: "/screenos/publisher/assets/new",
      label: "Add a screen",
      icon: Compass,
      group: "Operate",
    },
    { href: "/venues", label: "Local venues", icon: Store, group: "Operate" },
    {
      href: "/screenos/exchange",
      label: "Bookings & pricing",
      icon: Layers3,
      group: "Operate",
    },
    {
      href: "/campaigns",
      label: "Advertising campaigns",
      icon: Target,
      group: "Operate",
    },
    {
      href: "/screenos/edge",
      label: "Screen health",
      icon: Radar,
      group: "Operate",
    },
    {
      href: "/finance",
      label: "Revenue & payouts",
      icon: CircleDollarSign,
      group: "Insights",
    },
    {
      href: "/reports",
      label: "Revenue & proof reports",
      icon: BarChart3,
      group: "Insights",
    },
    {
      href: "/activity",
      label: "Network activity",
      icon: Activity,
      group: "Insights",
    },
    {
      href: "/app/trust",
      label: "Trust & data rights",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  creative: [
    {
      href: "/app/creative",
      label: "Production overview",
      icon: Gauge,
      exact: true,
      group: "Work",
    },
    { href: "/studio", label: "Creative Studio", icon: Palette, group: "Work" },
    {
      href: "/app/approvals",
      label: "Reviews & feedback",
      icon: ClipboardCheck,
      group: "Work",
    },
    {
      href: "/campaigns",
      label: "Campaign context",
      icon: Target,
      group: "Work",
    },
    {
      href: "/reports",
      label: "Evidence reports",
      icon: FileCheck2,
      group: "Insights",
    },
    {
      href: "/activity",
      label: "Decision history",
      icon: Activity,
      group: "Insights",
    },
    {
      href: "/app/trust",
      label: "Policies & data rights",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  approver: [
    {
      href: "/app/approvals",
      label: "Decision queue",
      icon: ClipboardCheck,
      exact: true,
      group: "Work",
    },
    { href: "/proof", label: "AI purchase approvals", icon: ShieldCheck, group: "Work" },
    {
      href: "/campaigns",
      label: "Campaign review",
      icon: Target,
      group: "Work",
    },
    { href: "/studio", label: "Creative review", icon: Palette, group: "Work" },
    {
      href: "/screenos/transactions",
      label: "Transaction context",
      icon: Layers3,
      group: "Work",
    },
    { href: "/reports", label: "Evidence", icon: FileCheck2, group: "Govern" },
    {
      href: "/activity",
      label: "Decision log",
      icon: Activity,
      group: "Govern",
    },
    {
      href: "/app/trust",
      label: "Policies & data rights",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  finance: [
    {
      href: "/app/finance",
      label: "Finance overview",
      icon: Gauge,
      exact: true,
      group: "Work",
    },
    {
      href: "/finance",
      label: "Billing & settlements",
      icon: CircleDollarSign,
      group: "Work",
    },
    {
      href: "/screenos/transactions",
      label: "Orders & transactions",
      icon: Layers3,
      group: "Work",
    },
    {
      href: "/reports",
      label: "Statements & reports",
      icon: BarChart3,
      group: "Insights",
    },
    {
      href: "/activity",
      label: "Finance audit",
      icon: Activity,
      group: "Govern",
    },
    {
      href: "/app/trust",
      label: "Trust & data rights",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  operations: [
    {
      href: "/app/operations",
      label: "Operations overview",
      icon: Gauge,
      exact: true,
      group: "Operate",
    },
    { href: "/venues", label: "Venue reviews", icon: Store, group: "Operate" },
    {
      href: "/screenos/edge",
      label: "Device fleet",
      icon: Radar,
      group: "Operate",
    },
    {
      href: "/screenos",
      label: "Campaign health",
      icon: Target,
      group: "Operate",
    },
    {
      href: "/operations",
      label: "Incidents & support",
      icon: Headphones,
      group: "Operate",
    },
    {
      href: "/reports",
      label: "Operational evidence",
      icon: FileCheck2,
      group: "Insights",
    },
    {
      href: "/activity",
      label: "Operations log",
      icon: Activity,
      group: "Govern",
    },
    {
      href: "/app/trust",
      label: "Security & trust",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  compliance: [
    {
      href: "/app/compliance",
      label: "Review overview",
      icon: ClipboardCheck,
      exact: true,
      group: "Work",
    },
    {
      href: "/screenos/transactions",
      label: "Decision queue",
      icon: Layers3,
      group: "Work",
    },
    {
      href: "/studio",
      label: "Creative compliance",
      icon: Palette,
      group: "Work",
    },
    {
      href: "/app/trust",
      label: "Policies & data rights",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/activity",
      label: "Compliance audit",
      icon: Activity,
      group: "Govern",
    },
    {
      href: "/reports",
      label: "Evidence exports",
      icon: FileCheck2,
      group: "Insights",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  "ai-admin": [
    {
      href: "/app/ai-control",
      label: "AI overview",
      icon: Bot,
      exact: true,
      group: "Operate",
    },
    {
      href: "/screenos/control",
      label: "Models & authority",
      icon: ShieldCheck,
      group: "Operate",
    },
    {
      href: "/planner",
      label: "Planner evaluation",
      icon: Sparkles,
      group: "Operate",
    },
    {
      href: "/app/trust",
      label: "Terms & data policy",
      icon: ShieldCheck,
      group: "Govern",
    },
    { href: "/activity", label: "AI audit", icon: Activity, group: "Govern" },
    {
      href: "/reports",
      label: "Model reports",
      icon: BarChart3,
      group: "Insights",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  "workspace-admin": [
    {
      href: "/app/workspace-admin",
      label: "Access overview",
      icon: ShieldCheck,
      exact: true,
      group: "Manage",
    },
    {
      href: "/workspace",
      label: "Members & profiles",
      icon: Users,
      group: "Manage",
    },
    {
      href: "/app/trust",
      label: "Security & trust",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/reports",
      label: "Governance reports",
      icon: FileCheck2,
      group: "Insights",
    },
    {
      href: "/activity",
      label: "Access audit",
      icon: Activity,
      group: "Govern",
    },
    {
      href: "/operations",
      label: "Support",
      icon: Headphones,
      group: "Account",
    },
    {
      href: "/settings",
      label: "Workspace settings",
      icon: Settings2,
      group: "Account",
    },
  ],
  admin: [
    {
      href: "/app/admin",
      label: "Owner overview",
      icon: Gauge,
      exact: true,
      group: "Platform",
    },
    {
      href: "/workspace",
      label: "Organizations & access",
      icon: Building2,
      group: "Platform",
    },
    {
      href: "/marketplace",
      label: "Marketplace",
      icon: Compass,
      group: "Operate",
    },
    { href: "/campaigns", label: "Campaigns", icon: Target, group: "Operate" },
    {
      href: "/screenos/publisher",
      label: "Inventory & publishers",
      icon: Monitor,
      group: "Operate",
    },
    {
      href: "/screenos/exchange",
      label: "Exchange & pricing",
      icon: Layers3,
      group: "Operate",
    },
    { href: "/venues", label: "Venue reviews", icon: Store, group: "Operate" },
    {
      href: "/studio",
      label: "Creative Studio",
      icon: Palette,
      group: "Operate",
    },
    {
      href: "/finance",
      label: "Finance & settlement",
      icon: CircleDollarSign,
      group: "Operate",
    },
    { href: "/buy", label: "Easy buy (AED)", icon: ShoppingBag, group: "Operate" },
    {
      href: "/operations",
      label: "Operations & incidents",
      icon: Radar,
      group: "Operate",
    },
    {
      href: "/app/ai-control",
      label: "AI control",
      icon: Bot,
      group: "Govern",
    },
    {
      href: "/app/compliance",
      label: "Compliance & policies",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/app/trust",
      label: "Security & trust",
      icon: ShieldCheck,
      group: "Govern",
    },
    {
      href: "/activity",
      label: "Audit trail",
      icon: Activity,
      group: "Govern",
    },
    {
      href: "/reports",
      label: "Reports & evidence",
      icon: BarChart3,
      group: "Govern",
    },
    { href: "/proof", label: "Proof & AI approvals", icon: ShieldCheck, group: "Insights" },
    {
      href: "/settings",
      label: "Profile & settings",
      icon: Settings2,
      group: "Account",
    },
  ],
};

const workspaceManagerRoles = new Set([
  "Advertiser — Enterprise",
  "Agency Administrator",
  "Publisher Administrator",
]);

function Logo({ href }: { href: string }) {
  return (
    <Link href={href} className="flex items-center gap-2.5">
      <span className="relative flex h-8 w-8 items-center justify-center rounded-[10px] bg-sidebar-primary text-white shadow-[0_0_22px_hsl(var(--sidebar-primary)/.28)]">
        <span className="absolute h-4 w-4 rounded-full border border-current" />
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      </span>
      <span className="text-[14px] font-extrabold tracking-[-.055em] text-sidebar-foreground">
        ORKIVA <span className="text-sidebar-primary">GRID</span>
      </span>
    </Link>
  );
}

function activePath(location: string, item: NavItem) {
  const href = item.href.split("?")[0];
  return item.exact
    ? location === href
    : location === href || location.startsWith(`${href}/`);
}

export function PortalShell({ children }: { children: ReactNode }) {
  const [location, navigate] = useLocation();
  const { session, portal, identity, logout, switchPerspective } =
    useWorkspace();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [overlay, setOverlay] = useState<"search" | "notifications" | null>(
    null,
  );
  const [perspectiveOpen, setPerspectiveOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [switchingPerspective, setSwitchingPerspective] = useState<
    string | null
  >(null);
  const [perspectiveError, setPerspectiveError] = useState("");
  const [dark, setDark] = useState(
    () =>
      typeof document === "undefined" ||
      document.documentElement.classList.contains("dark"),
  );
  const [language, setLanguage] = useState<"en" | "ar">(() =>
    typeof window !== "undefined" &&
    localStorage.getItem("orkiva-language") === "ar"
      ? "ar"
      : "en",
  );
  const nav = useMemo(() => {
    if (!portal) return [];
    const base = navigation[portal];
    if (!session || !workspaceManagerRoles.has(session.role)) return base;
    const manageItem: NavItem = {
      href: "/workspace",
      label: "Team & access",
      icon: Users,
      group: "Manage",
    };
    const insertionPoint = base.findIndex((item) =>
      ["Govern", "Account"].includes(item.group ?? ""),
    );
    return insertionPoint < 0
      ? [...base, manageItem]
      : [
          ...base.slice(0, insertionPoint),
          manageItem,
          ...base.slice(insertionPoint),
        ];
  }, [portal, session]);
  const rtl = language === "ar";
  const isPlatformOwner = portal === "admin";
  const isReferenceIdentity =
    import.meta.env.VITE_REFERENCE_AUTH === "true" ||
    session?.email.endsWith(".demo");
  const mobileNav = nav.slice(0, 3);
  const mobileMoreActive = nav
    .slice(3)
    .some((item) => activePath(location, item));
  const profileLinks = nav
    .filter(
      (item, index, items) =>
        items.findIndex(
          (candidate) =>
            candidate.href.split("?")[0] === item.href.split("?")[0],
        ) === index,
    )
    .slice(0, 6);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOverlay("search");
      }
      if (event.key === "Escape") setOverlay(null);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("orkiva-theme", next ? "dark" : "light");
  };
  const toggleLanguage = () => {
    const next = language === "en" ? "ar" : "en";
    setLanguage(next);
    document.documentElement.lang = next;
    document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
    localStorage.setItem("orkiva-language", next);
  };
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = rtl ? "rtl" : "ltr";
  }, [language, rtl]);
  const signOut = () => {
    void logout();
    window.location.replace("/sign-in");
  };
  const activatePerspective = async (perspectiveId: string) => {
    if (perspectiveId === session?.activePerspectiveId) {
      setPerspectiveOpen(false);
      return;
    }
    setPerspectiveError("");
    setSwitchingPerspective(perspectiveId);
    try {
      const next = await switchPerspective(perspectiveId);
      setPerspectiveOpen(false);
      navigate(next.homePath);
    } catch (error) {
      setPerspectiveError(
        error instanceof Error ? error.message : "Perspective switch failed",
      );
    } finally {
      setSwitchingPerspective(null);
    }
  };

  if (!session || !portal) return null;
  return (
    <div className="orkiva-portal min-h-[100dvh] bg-background text-foreground">
      <aside
        className={`fixed inset-y-0 z-50 flex w-[236px] flex-col bg-sidebar px-3 py-4 transition-transform md:translate-x-0 ${rtl ? "right-0 border-l border-sidebar-border" : "left-0 border-r border-sidebar-border"} ${mobileOpen ? "translate-x-0" : rtl ? "translate-x-full" : "-translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-2">
          <Logo href={session.homePath} />
          <button
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-sidebar-foreground/45 md:hidden"
            aria-label="Close navigation drawer"
          >
            <X size={17} />
          </button>
        </div>
        <button
          type="button"
          onClick={() =>
            session.perspectives.length > 1 && setPerspectiveOpen(true)
          }
          className="mx-2 mt-7 rounded-lg border border-sidebar-border bg-sidebar-accent/45 px-3 py-2.5 text-left disabled:cursor-default"
          disabled={session.perspectives.length < 2}
          data-testid="button-active-perspective"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="font-mono text-[9px] uppercase tracking-[.14em] text-sidebar-foreground/42">
              ACTIVE PERSPECTIVE
            </div>
            {session.perspectives.length > 1 && (
              <ArrowLeftRight size={12} className="text-sidebar-primary" />
            )}
          </div>
          <div className="mt-1.5 truncate text-[12px] font-bold text-sidebar-foreground">
            {portalNames[portal]}
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-sidebar-foreground/42">
            <span className="truncate">{session.organizationName}</span>
            {session.perspectives.length > 1 && (
              <span>{session.perspectives.length} assigned</span>
            )}
          </div>
        </button>
        <nav
          className="mt-4 min-h-0 flex-1 space-y-1 overflow-y-auto pr-1"
          aria-label={`${portalNames[portal]} navigation`}
        >
          {nav.map((item, index) => (
            <div key={`${item.href}-${item.label}`}>
              {item.group && item.group !== nav[index - 1]?.group && (
                <div
                  className={`${index ? "mt-4" : "mt-1"} px-3 pb-1 font-mono text-[8px] uppercase tracking-[.16em] text-sidebar-foreground/30`}
                >
                  {item.group}
                </div>
              )}
              <Link
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[12px] font-semibold transition ${activePath(location, item) ? "bg-sidebar-accent text-sidebar-foreground shadow-[inset_2px_0_0_hsl(var(--sidebar-primary))]" : "text-sidebar-foreground/52 hover:bg-sidebar-accent/55 hover:text-sidebar-foreground"}`}
                data-testid={`portal-nav-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              >
                <item.icon size={17} strokeWidth={1.8} />
                <span>{item.label}</span>
              </Link>
            </div>
          ))}
        </nav>
        <div className="mt-auto">
          <div className="mx-2 mb-3 rounded-xl border border-sidebar-border bg-sidebar-accent/35 p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[9px] font-bold text-sidebar-foreground/72">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#2dd4bf]" />
                AI READY
              </span>
              <span className="font-mono text-[7px] text-sidebar-foreground/28">
                POLICY OK
              </span>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-sidebar-foreground/[.07]">
              <div className="h-full w-[94%] rounded-full bg-gradient-to-r from-sidebar-primary to-[#2dd4bf]" />
            </div>
          </div>
          <div className="mx-2 mb-1 grid grid-cols-2 gap-2 md:hidden">
            <button
              onClick={toggleTheme}
              className="rounded-lg border border-sidebar-border px-2 py-2 text-[8px] font-bold text-sidebar-foreground/55"
              aria-label="Toggle theme in navigation"
            >
              {dark ? "Light" : "Dark"}
            </button>
            <button
              onClick={toggleLanguage}
              className="rounded-lg border border-sidebar-border px-2 py-2 text-[8px] font-bold text-sidebar-foreground/55"
              aria-label="Toggle interface language"
            >
              {rtl ? "English" : "العربية"}
            </button>
          </div>
          <div className="flex items-center gap-1 rounded-xl px-1 py-1">
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-left hover:bg-sidebar-accent"
              aria-label="Open profile and access details"
              data-testid="button-profile-menu"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary/18 font-mono text-[10px] font-bold text-sidebar-primary">
                {identity.initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11px] font-bold text-sidebar-foreground">
                  {identity.name}
                </span>
                <span className="mt-0.5 block truncate text-[9px] text-sidebar-foreground/42">
                  {session.role}
                </span>
              </span>
              <ChevronRight size={13} className="text-sidebar-foreground/28" />
            </button>
            <button
              onClick={signOut}
              className="rounded-lg p-2 text-sidebar-foreground/35 hover:bg-sidebar-accent hover:text-sidebar-foreground"
              aria-label="Sign out"
              data-testid="button-sign-out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>
      {mobileOpen && (
        <button
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm md:hidden"
        />
      )}
      <div
        className={`min-h-screen ${rtl ? "md:pr-[236px]" : "md:pl-[236px]"}`}
      >
        <header className="sticky top-0 z-30 flex h-[62px] items-center gap-3 border-b border-border bg-background/88 px-4 backdrop-blur-xl md:px-6">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg border border-border bg-card p-2 md:hidden"
            aria-label="Open navigation"
          >
            <Menu size={17} />
          </button>
          <div className="hidden min-w-0 items-center gap-2 font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground sm:flex">
            <span className="truncate">{session.organizationName}</span>
            <ChevronRight size={10} className={rtl ? "rotate-180" : ""} />
            <span className="truncate text-foreground/65">
              {portalNames[portal]}
            </span>
          </div>
          <button
            onClick={() => setOverlay("search")}
            className="mx-auto flex w-full max-w-[460px] items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left text-[9px] text-muted-foreground hover:border-primary/40"
          >
            <Search size={13} />
            <span className="flex-1 truncate">
              {rtl
                ? "اسأل أوركيفا أو ابحث في مساحة العمل…"
                : "Ask ORKIVA or search your workspace…"}
            </span>
            <kbd className="rounded border border-border px-1.5 py-0.5 font-mono text-[7px]">
              ⌘K
            </kbd>
          </button>
          <span className="hidden items-center gap-1.5 rounded-md border border-[#2dd4bf]/20 bg-[#2dd4bf]/[.07] px-2 py-1.5 font-mono text-[7px] text-[#2dd4bf] xl:flex">
            <span className="h-1 w-1 rounded-full bg-current" />
            AI READY
          </span>
          <button
            onClick={() => setGuideOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card p-2 text-muted-foreground hover:border-primary/35 hover:text-foreground sm:px-2.5"
            aria-label="Open product guide"
            data-testid="button-product-guide"
          >
            <HelpCircle size={15} />
            <span className="hidden text-[8px] font-bold lg:inline">Guide</span>
          </button>
          <button
            onClick={() => setOverlay("notifications")}
            className="rounded-lg border border-border bg-card p-2 text-muted-foreground hover:text-foreground"
            aria-label="Open notifications"
          >
            <Bell size={15} />
          </button>
          <button
            onClick={toggleLanguage}
            className="hidden rounded-lg border border-border bg-card px-2.5 py-2 font-mono text-[8px] font-bold text-muted-foreground hover:text-foreground lg:block"
            aria-label="Toggle interface language"
          >
            {rtl ? "EN" : "AR"}
          </button>
          <button
            onClick={toggleTheme}
            className="hidden rounded-lg border border-border bg-card p-2 text-muted-foreground hover:text-foreground sm:block"
            aria-label="Toggle theme"
          >
            {dark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </header>
        <main className="grid-shell min-h-[calc(100dvh-62px)] px-4 py-5 pb-24 md:px-6 md:py-7 md:pb-7">
          {children}
        </main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid h-[68px] grid-cols-4 border-t border-border bg-background/95 px-2 backdrop-blur-xl md:hidden">
        {mobileNav.map((item) => (
          <Link
            href={item.href}
            key={item.label}
            aria-current={activePath(location, item) ? "page" : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold ${activePath(location, item) ? "text-primary" : "text-muted-foreground"}`}
          >
            <item.icon size={17} />
            <span className="w-full truncate text-center">{item.label}</span>
          </Link>
        ))}
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[10px] font-semibold ${mobileMoreActive ? "text-primary" : "text-muted-foreground"}`}
          aria-label="Open all role tools"
          data-testid="button-mobile-more"
        >
          <Menu size={18} />
          <span>All tools</span>
        </button>
      </nav>
      {overlay && (
        <GlobalCommand mode={overlay} onClose={() => setOverlay(null)} />
      )}
      <ProductGuide open={guideOpen} onOpenChange={setGuideOpen} />
      {profileOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/72 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-title"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-white/10 bg-[#0b0d18] p-5 text-white shadow-2xl md:p-7">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#7457ff]/18 font-mono text-base font-bold text-[#9b8aff]">
                  {identity.initials}
                </span>
                <div className="min-w-0">
                  <div className="font-mono text-[9px] uppercase tracking-[.16em] text-[#2dd4bf]">
                    {isPlatformOwner
                      ? "SIGNED PLATFORM OWNER"
                      : "SIGNED WORKSPACE PROFILE"}
                  </div>
                  <h2
                    id="profile-title"
                    className="mt-1 truncate text-2xl font-extrabold tracking-[-.04em]"
                  >
                    {identity.name}
                  </h2>
                  <p className="mt-1 truncate text-sm text-white/48">
                    {session.email}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setProfileOpen(false)}
                className="rounded-lg border border-white/10 p-2 text-white/50 hover:text-white"
                aria-label="Close profile"
              >
                <X size={17} />
              </button>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/[.08] bg-white/[.025] p-4">
                <div className="font-mono text-[9px] uppercase text-white/35">
                  Assigned role
                </div>
                <div className="mt-2 text-sm font-extrabold">
                  {session.role}
                </div>
                <div className="mt-1 text-[11px] leading-5 text-white/45">
                  {isPlatformOwner
                    ? "Full ORKIVA platform administration, with protected checks for high-risk actions."
                    : `${session.profile} access inside the ${portalNames[portal]} workspace.`}
                </div>
              </div>
              <div className="rounded-xl border border-white/[.08] bg-white/[.025] p-4">
                <div className="font-mono text-[9px] uppercase text-white/35">
                  Organization boundary
                </div>
                <div className="mt-2 text-sm font-extrabold">
                  {session.organizationName}
                </div>
                <div className="mt-1 text-[11px] leading-5 text-white/45">
                  Tenant access stays explicit; organization impersonation is
                  never automatic.
                </div>
              </div>
              <div className="rounded-xl border border-white/[.08] bg-white/[.025] p-4">
                <div className="font-mono text-[9px] uppercase text-white/35">
                  Identity provider
                </div>
                <div className="mt-2 text-sm font-extrabold">
                  {isReferenceIdentity
                    ? "Reference identity"
                    : "Microsoft Entra ID"}
                </div>
                <div className="mt-1 text-[11px] leading-5 text-white/45">
                  {isReferenceIdentity
                    ? "Isolated demo authentication; never accepted by production."
                    : "Directory identity, assigned group and production MFA are verified server-side."}
                </div>
              </div>
              <div className="rounded-xl border border-white/[.08] bg-white/[.025] p-4">
                <div className="font-mono text-[9px] uppercase text-white/35">
                  Privileged actions
                </div>
                <div className="mt-2 text-sm font-extrabold">
                  Protected and audited
                </div>
                <div className="mt-1 text-[11px] leading-5 text-white/45">
                  Visible actions follow this perspective. Critical changes
                  still require explicit confirmation or step-up.
                </div>
              </div>
            </div>
            <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {profileLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-3 rounded-xl border border-white/[.08] bg-white/[.025] p-3 text-[12px] font-bold text-white/72 hover:border-[#7457ff]/40 hover:bg-[#7457ff]/10 hover:text-white"
                >
                  <item.icon size={16} className="text-[#9b8aff]" />
                  {item.label}
                </Link>
              ))}
            </div>
            <div className="mt-6 flex flex-col gap-3 border-t border-white/[.08] pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-lg text-[10px] leading-5 text-white/38">
                {isPlatformOwner
                  ? "Platform controls are available here without silently impersonating a customer organization. Every action remains attributable to your signed identity."
                  : "Only tools authorized for this active role and organization are shown. Switch perspective when one person has several assigned responsibilities."}
              </p>
              <button
                onClick={signOut}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-red-400/20 bg-red-400/10 px-4 py-2.5 text-[11px] font-bold text-red-200"
              >
                <LogOut size={14} />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}
      {perspectiveOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/72 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perspective-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#0b0d18] p-5 text-white shadow-2xl md:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="font-mono text-[8px] uppercase tracking-[.18em] text-[#8f7aff]">
                  SERVER-AUTHORIZED ACCESS
                </div>
                <h2
                  id="perspective-title"
                  className="mt-2 text-[22px] font-extrabold tracking-[-.04em]"
                >
                  Choose an assigned perspective
                </h2>
                <p className="mt-2 text-[10px] leading-5 text-white/45">
                  Each perspective opens its own navigation, permissions, and
                  data boundary. Switching rotates the signed session and
                  creates an audit event.
                </p>
              </div>
              <button
                onClick={() => setPerspectiveOpen(false)}
                className="rounded-lg border border-white/10 p-2 text-white/50 hover:text-white"
                aria-label="Close perspective chooser"
              >
                <X size={16} />
              </button>
            </div>
            <div className="mt-5 space-y-2">
              {session.perspectives.map((item) => {
                const active = item.id === session.activePerspectiveId;
                return (
                  <button
                    key={item.id}
                    onClick={() => void activatePerspective(item.id)}
                    disabled={Boolean(switchingPerspective)}
                    data-testid={`button-perspective-${item.id}`}
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${active ? "border-[#2dd4bf]/35 bg-[#2dd4bf]/[.08]" : "border-white/[.08] bg-white/[.025] hover:border-[#8f7aff]/35 hover:bg-[#7457ff]/[.08]"}`}
                  >
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${active ? "bg-[#2dd4bf]/15 text-[#2dd4bf]" : "bg-[#7457ff]/15 text-[#8f7aff]"}`}
                    >
                      {switchingPerspective === item.id ? (
                        <Loader2 size={17} className="animate-spin" />
                      ) : active ? (
                        <Check size={17} />
                      ) : (
                        <ArrowLeftRight size={16} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-extrabold">
                        {item.label}
                      </span>
                      <span className="mt-1 block truncate text-[8px] text-white/38">
                        {item.role} · {item.profile} profile
                      </span>
                    </span>
                    {active && (
                      <span className="rounded-full bg-[#2dd4bf]/12 px-2 py-1 font-mono text-[7px] text-[#2dd4bf]">
                        ACTIVE
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {perspectiveError && (
              <div className="mt-4 rounded-lg border border-red-500/20 bg-red-500/10 p-3 text-[9px] text-red-200">
                {perspectiveError}
              </div>
            )}
            <div className="mt-5 flex items-start gap-2 border-t border-white/[.08] pt-4 text-[8px] leading-4 text-white/35">
              <ShieldCheck
                size={13}
                className="mt-0.5 shrink-0 text-[#2dd4bf]"
              />
              You cannot create or impersonate a perspective here. An authorized
              workspace administrator must assign it first.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function AccessDenied({ portal }: { portal: PortalId }) {
  const { session } = useWorkspace();
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-xl items-center justify-center">
      <div className="w-full rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
          <ShieldCheck size={22} />
        </span>
        <div className="mt-5 font-mono text-[9px] uppercase tracking-[.18em] text-destructive">
          PERMISSION BOUNDARY
        </div>
        <h1 className="mt-2 text-[24px] font-extrabold tracking-[-.045em]">
          This portal is not assigned to you
        </h1>
        <p className="mt-3 text-[11px] leading-5 text-muted-foreground">
          Your signed session grants the {session?.portal} perspective. The
          requested {portal} workspace remains isolated.
        </p>
        <Link
          href={session?.homePath ?? "/sign-in"}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground"
        >
          Return to your workspace <ChevronRight size={13} />
        </Link>
      </div>
    </div>
  );
}
