import { TermsUpdateBanner } from "@/components/privacy-security";
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { appLang, loadAppArabic, setAppLang, t, tf } from "@/lib/site-lang";
import { startBidiFix } from "@/lib/bidi-fix";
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
  Sparkles,
  Sun,
  Target,
  Users,
  X,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { useWorkspace, type PortalId } from "@/lib/workspace-context";
import { AskOrkiva } from "@/components/ask-orkiva";
import { SiteChat } from "@/components/site-chat";
import { navigationFor, spaceNames } from "@/components/space-nav";
import { SectionFrame } from "@/components/section-shell";
import { spaceOf } from "@/lib/market-client";
import { BrandMark } from "@/components/brand-mark";
import { useApprovalAuthority } from "@/lib/approval-authority";

type NavItem = {
  more?: boolean;
  href: string;
  label: string;
  short?: string;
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

const workspaceManagerRoles = new Set([
  "Advertiser — Enterprise",
  "Agency Administrator",
  "Publisher Administrator",
]);

function Logo({ href }: { href: string }) {
  return (
    <Link href={href} className="flex min-h-10 items-center">
      <BrandMark markClassName="bg-sidebar-primary text-sidebar-primary-foreground" textClassName="text-sidebar-foreground" subClassName="text-sidebar-foreground/50" />
    </Link>
  );
}

function activePath(location: string, item: NavItem) {
  const href = item.href.split("?")[0];
  return item.exact
    ? location === href
    : location === href || location.startsWith(`${href}/`);
}

function NavLink({ item, active, onPick, small }: { item: NavItem; active: boolean; onPick: () => void; small?: boolean }) {
  return (
    <Link
      href={item.href}
      onClick={onPick}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-lg px-3 ${small ? "py-1.5 text-[14px]": "py-2 text-[14px]"} font-medium transition ${active ? "bg-sidebar-accent text-sidebar-foreground": "text-sidebar-foreground/65 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"}`}
      data-testid={`portal-nav-${item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
    >
      <item.icon size={small ? 15 : 16} strokeWidth={1.6} className="opacity-80" />
      <span>{item.label}</span>
    </Link>
  );
}

export function PortalShell({ children }: { children: ReactNode }) {
  const [location, navigate] = useLocation();
  const { session, portal, identity, logout, switchPerspective } =
    useWorkspace();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [perspectiveOpen, setPerspectiveOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [switchingPerspective, setSwitchingPerspective] = useState<
    string | null
  >(null);
  const [perspectiveError, setPerspectiveError] = useState("");
  const [dark, setDark] = useState(
    () =>
      typeof window !== "undefined" &&
      localStorage.getItem("orkiva-theme") === "dark",
  );
  useEffect(() => {
    // The sign-in pages are always dark; inside the app, use the person's own choice (light unless they picked dark).
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  const [language, setLanguage] = useState<"en" | "ar">(() => appLang());
  const space = session ? spaceOf(session) : "brands";
  const spaceLabel = language === "ar" ? spaceNames[space].ar : spaceNames[space].en;
  const [askOpen, setAskOpen] = useState(false);
  const { mode } = useApprovalAuthority();
  const nav = useMemo<NavItem[]>(() => {
    if (!portal || !session) return [];
    return navigationFor(space, portal, session.role, session.homePath, mode).map((item) => ({
      href: item.href,
      label: language === "ar" ? item.labelAr : item.label,
      short: language === "ar" ? item.shortAr : item.short,
      icon: item.icon,
      exact: item.exact,
      more: item.more,
    }));
  }, [portal, session, space, language, mode]);
  const rtl = language === "ar";
  const closeAsk = useCallback(() => setAskOpen(false), []);
  const isPlatformOwner = portal === "admin";
  const isReferenceIdentity =
    import.meta.env.VITE_REFERENCE_AUTH === "true" ||
    session?.email.endsWith(".demo");
  const mainNav = nav.filter((item) => !item.more);
  const moreNav = nav.filter((item) => item.more);
  const moreActive = moreNav.some((item) => activePath(location, item));
  const [moreOpen, setMoreOpen] = useState(false);
  const showMore = moreOpen || moreActive;
  const mobileNav = mainNav.slice(0, 4);
  const mobileMoreActive = nav
    .filter((item) => !mobileNav.includes(item))
    .some((item) => activePath(location, item));
  // The profile panel holds account things; the menu already lists the pages.
  const profileLinks = nav.filter((item) => ["/settings", "/team", "/help"].includes(item.href));
  // Where the things that wait on this person are listed.
  const needsYouPath =
    space === "government" ? "/approvals-queue" : space === "team" ? "/admin-overview" : session?.homePath ?? "/";

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setAskOpen(true);
      }
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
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
    // Arabic is loaded first, so the page never shows half translated.
    void (next === "ar" ? loadAppArabic() : Promise.resolve()).catch(() => undefined).then(() => {
      setAppLang(next);
      setLanguage(next);
      document.documentElement.lang = next;
      document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
    });
  };
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = rtl ? "rtl" : "ltr";
  }, [language, rtl]);
  const signOut = () => {
    void logout();
    window.location.replace("/sign-in");
  };
  // While ORKIVA Verification reviews ads, a government office has nothing to act on: one clear notice, not empty pages.
  const reviewSwitchedOff = space === "government" && mode === "orkiva";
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
        error instanceof Error ? error.message : t("Perspective switch failed"),
      );
    } finally {
      setSwitchingPerspective(null);
    }
  };

  if (!session || !portal) return null;
  return (
    <div className="orkiva-portal min-h-[100dvh] bg-background text-foreground">
      <aside
        className={`fixed inset-y-0 z-50 flex w-[236px] max-w-[85vw] flex-col bg-sidebar px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] transition-transform md:translate-x-0 ${rtl ? "right-0 border-l border-sidebar-border": "left-0 border-r border-sidebar-border"} ${mobileOpen ? "translate-x-0": rtl ? "translate-x-full": "-translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-2">
          <Logo href={session.homePath} />
          <button
            onClick={() => setMobileOpen(false)}
            className="grid h-10 w-10 place-items-center rounded-lg text-sidebar-foreground/45 md:hidden"
            aria-label={t("Close navigation drawer")}
          >
            <X size={17} />
          </button>
        </div>
        <div className="mx-2 mt-6 flex items-center justify-between gap-2 px-1" data-testid="workspace-label">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-sidebar-foreground">
              {session.organizationName}
            </div>
            <div className="truncate text-[13px] text-sidebar-foreground/50">
              {spaceLabel}
            </div>
          </div>
          {session.perspectives.length > 1 && (
            <button
              type="button"
              onClick={() => setPerspectiveOpen(true)}
              className="shrink-0 rounded-lg border border-sidebar-border px-2 py-1.5 text-[13px] font-semibold text-sidebar-foreground/70 hover:text-sidebar-foreground"
              data-testid="button-active-perspective"
            >
              <ArrowLeftRight size={12} className="inline" /> {rtl ? "تبديل" : "Switch"}
            </button>
          )}
        </div>
        <nav
          className="mt-4 min-h-0 flex-1 space-y-1 overflow-y-auto pe-1"
          aria-label={tf("{space} navigation", { space: spaceLabel })}
        >
          {mainNav.map((item) => (
            <NavLink key={item.href} item={item} active={activePath(location, item)} onPick={() => setMobileOpen(false)} />
          ))}
          {moreNav.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setMoreOpen(!showMore)}
                aria-expanded={showMore}
                className="mt-3 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[14px] font-medium text-sidebar-foreground/50 hover:text-sidebar-foreground"
                data-testid="button-nav-more"
              >
                <ChevronRight size={15} className={`transition ${showMore ? "rotate-90": rtl ? "rotate-180": ""}`} />
                <span>{rtl ? "المزيد" : "More"}</span>
              </button>
              {showMore && moreNav.map((item) => (
                <NavLink key={item.href} item={item} active={activePath(location, item)} onPick={() => setMobileOpen(false)} small />
              ))}
            </>
          )}
        </nav>
        <div className="mt-auto">
          <div className="mx-2 mb-1 grid grid-cols-2 gap-2 md:hidden">
            <button
              onClick={toggleTheme}
              className="rounded-lg border border-sidebar-border px-2 py-2 text-[13px] font-semibold text-sidebar-foreground/55"
              aria-label={t("Toggle theme in navigation")}
            >
              {dark ? t("Light") : t("Dark")}
            </button>
            <button
              onClick={toggleLanguage}
              className="rounded-lg border border-sidebar-border px-2 py-2 text-[13px] font-semibold text-sidebar-foreground/55"
              aria-label={t("Toggle interface language")}
            >
              {rtl ? "English" : "العربية"}
            </button>
          </div>
          <div className="flex items-center gap-1 rounded-xl px-1 py-1">
            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-start hover:bg-sidebar-accent"
              aria-label={t("Open profile and access details")}
              data-testid="button-profile-menu"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-[12px] font-semibold text-sidebar-foreground">
                {identity.initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-sidebar-foreground">
                  {identity.name}
                </span>
                <span className="mt-0.5 block truncate text-[13px] text-sidebar-foreground/42">
                  {t(session.role)}
                </span>
              </span>
              <ChevronRight size={13} className="text-sidebar-foreground/28 rtl:rotate-180" />
            </button>
            <button
              onClick={signOut}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-sidebar-foreground/35 hover:bg-sidebar-accent hover:text-sidebar-foreground"
              aria-label={t("Sign out")}
              data-testid="button-sign-out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>
      {mobileOpen && (
        <button
          aria-label={t("Close navigation")}
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/25 md:hidden"
        />
      )}
      <div
        className={`min-h-screen ${rtl ? "md:pr-[236px]": "md:pl-[236px]"}`}
      >
        <header className="sticky top-0 z-30 flex h-[calc(56px+env(safe-area-inset-top))] items-center gap-1.5 bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-xl sm:gap-3 md:px-6">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-2.5 text-muted-foreground hover:bg-muted md:hidden"
            aria-label={t("Open navigation")}
          >
            <Menu size={17} />
          </button>
          <button
            onClick={() => setAskOpen(true)}
            data-testid="button-ask-orkiva"
            className="me-auto flex w-full max-w-[380px] items-center gap-2 rounded-full border border-border bg-transparent min-h-[38px] px-4 py-2 text-start text-[14px] text-muted-foreground hover:bg-muted/60"
          >
            <Search size={13} />
            <span className="flex-1 truncate">
              {rtl
                ? "ماذا تريد أن تفعل؟"
                : "What do you want to do?"}
            </span>
            <kbd className="hidden rounded border border-border px-1.5 py-0.5 text-[12px] md:inline">
              ⌘K
            </kbd>
          </button>
          <Link
            href={needsYouPath}
            className="rounded-lg p-2.5 text-muted-foreground hover:bg-muted hover:text-foreground md:p-2"
            aria-label={rtl ? "ما ينتظرك" : "What needs you"}
            title={rtl ? "ما ينتظرك" : "What needs you"}
            data-testid="link-needs-you"
          >
            <Bell size={15} />
          </Link>
          <button
            onClick={toggleLanguage}
            className="hidden rounded-lg px-2.5 py-2 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground lg:block"
            aria-label={t("Toggle interface language")}
          >
            {rtl ? "EN" : "AR"}
          </button>
          <button
            onClick={toggleTheme}
            className="hidden rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground sm:block"
            aria-label={t("Toggle theme")}
          >
            {dark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </header>
        <main className="grid-shell min-h-[calc(100dvh-56px)] px-5 py-6 pb-[calc(96px+env(safe-area-inset-bottom))] md:px-10 md:py-10 md:pb-12">
          <TermsUpdateBanner />
          {/* Keyed by language, so the page redraws in the new language when it's switched. */}
          {/* Pages listed in components/admin-sections.ts get their area's own menu beside them. */}
          <Fragment key={language}><BidiFix on={language === "ar"}><SectionFrame space={space} portal={portal}>{reviewSwitchedOff ? <ReviewSwitchedOff onSignOut={signOut} /> : children}</SectionFrame></BidiFix></Fragment>
        </main>
      </div>
      <nav aria-label={t("Main")} className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(68px+env(safe-area-inset-bottom))] grid-cols-5 border-t border-border bg-background/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        {mobileNav.map((item) => (
          <Link
            href={item.href}
            key={item.label}
            aria-current={activePath(location, item) ? "page" : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[12px] font-semibold ${activePath(location, item) ? "text-foreground": "text-muted-foreground"}`}
          >
            <item.icon size={17} strokeWidth={1.6} />
            <span className="w-full truncate text-center">{item.short ?? item.label}</span>
          </Link>
        ))}
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[12px] font-semibold ${mobileMoreActive ? "text-foreground": "text-muted-foreground"}`}
          aria-label={t("Open all role tools")}
          data-testid="button-mobile-more"
        >
          <Menu size={18} />
          <span>{rtl ? "المزيد" : "More"}</span>
        </button>
      </nav>
      <AskOrkiva open={askOpen} onClose={closeAsk} space={space} rtl={rtl} />
      {/* The help chat, with a way to a person. The ORKIVA team answers tickets in its own inbox, so it has none. */}
      {session && space !== "team" && <SiteChat key={language} variant="app" />}
      {profileOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-title"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-border bg-popover p-5 text-popover-foreground shadow-xl md:p-7">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-muted text-base font-semibold text-foreground">
                  {identity.initials}
                </span>
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-muted-foreground">
                    {isPlatformOwner
                      ? t("SIGNED PLATFORM OWNER")
                      : t("SIGNED WORKSPACE PROFILE")}
                  </div>
                  <h2
                    id="profile-title"
                    className="mt-1 truncate text-2xl font-semibold tracking-[-.02em]"
                  >
                    {identity.name}
                  </h2>
                  <p className="mt-1 truncate text-sm text-muted-foreground">
                    {session.email}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setProfileOpen(false)}
                className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"
                aria-label={t("Close profile")}
              >
                <X size={17} />
              </button>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="text-[12px] text-muted-foreground">
                  {t("Assigned role")}
                </div>
                <div className="mt-2 text-sm font-semibold">
                  {t(session.role)}
                </div>
                <div className="mt-1 text-[13px] leading-5 text-muted-foreground">
                  {isPlatformOwner
                    ? t("Full ORKIVA platform administration, with protected checks for high-risk actions.")
                    : tf("{profile} access inside the {space} workspace.", { profile: session.profile, space: spaceLabel })}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="text-[12px] text-muted-foreground">
                  {t("Organization boundary")}
                </div>
                <div className="mt-2 text-sm font-semibold">
                  {session.organizationName}
                </div>
                <div className="mt-1 text-[13px] leading-5 text-muted-foreground">
                  {t("Tenant access stays explicit; organization impersonation is never automatic.")}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="text-[12px] text-muted-foreground">
                  {t("Identity provider")}
                </div>
                <div className="mt-2 text-sm font-semibold">
                  {isReferenceIdentity
                    ? t("Reference identity")
                    : "Microsoft Entra ID"}
                </div>
                <div className="mt-1 text-[13px] leading-5 text-muted-foreground">
                  {isReferenceIdentity
                    ? t("Isolated demo authentication; never accepted by production.")
                    : t("Directory identity, assigned group and production MFA are verified server-side.")}
                </div>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="text-[12px] text-muted-foreground">
                  {t("Privileged actions")}
                </div>
                <div className="mt-2 text-sm font-semibold">
                  {t("Protected and audited")}
                </div>
                <div className="mt-1 text-[13px] leading-5 text-muted-foreground">
                  {t("Visible actions follow this perspective. Critical changes still require explicit confirmation or step-up.")}
                </div>
              </div>
            </div>
            <div className="mt-5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {profileLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setProfileOpen(false)}
                  className="flex items-center gap-3 rounded-xl border border-border bg-muted/40 p-3 text-[14px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <item.icon size={16} className="text-accent" />
                  {item.label}
                </Link>
              ))}
            </div>
            <div className="mt-6 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="max-w-lg text-[12px] leading-5 text-muted-foreground">
                {isPlatformOwner
                  ? t("Platform controls are available here without silently impersonating a customer organization. Every action remains attributable to your signed identity.")
                  : t("Only tools authorized for this active role and organization are shown. Switch perspective when one person has several assigned responsibilities.")}
              </p>
              <button
                onClick={signOut}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-2.5 text-[13px] font-semibold text-destructive"
              >
                <LogOut size={14} />
                {t("Sign out")}
              </button>
            </div>
          </div>
        </div>
      )}
      {perspectiveOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perspective-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-border bg-popover p-5 text-popover-foreground shadow-xl md:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="perspective-title"
                  className="mt-2 text-[22px] font-semibold tracking-[-.02em]"
                >
                  {t("Choose an assigned perspective")}
                </h2>
                <p className="mt-2 text-[12px] leading-5 text-muted-foreground">
                  {t("Each perspective opens its own navigation, permissions, and data boundary. Switching rotates the signed session and creates an audit event.")}
                </p>
              </div>
              <button
                onClick={() => setPerspectiveOpen(false)}
                className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground"
                aria-label={t("Close perspective chooser")}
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
                    className={`flex w-full items-center gap-3 rounded-xl border p-3 text-start transition ${active ? "border-foreground/30 bg-muted": "border-border bg-muted/40 hover:bg-muted"}`}
                  >
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${active ? "bg-foreground text-background": "bg-muted text-foreground"}`}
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
                      <span className="block text-[13px] font-semibold">
                        {t(item.label)}
                      </span>
                      <span className="mt-1 block truncate text-[13px] text-muted-foreground">
                        {t(item.role)} · {tf("{profile} profile", { profile: t(item.profile) })}
                      </span>
                    </span>
                    {active && (
                      <span className="rounded-full bg-muted px-2 py-1 text-[13px] text-muted-foreground">
                        {t("ACTIVE")}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {perspectiveError && (
              <div className="mt-4 rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-[13px] text-destructive">
                {perspectiveError}
              </div>
            )}
            <div className="mt-5 flex items-start gap-2 border-t border-border pt-4 text-[13px] leading-4 text-muted-foreground">
              <ShieldCheck
                size={13}
                className="mt-0.5 shrink-0 text-muted-foreground"
              />
              {t("You cannot create or impersonate a perspective here. An authorized workspace administrator must assign it first.")}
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
        <h1 className="mt-2 text-[24px] font-semibold tracking-[-.02em]">
          {t("This portal is not assigned to you")}
        </h1>
        <p className="mt-3 text-[13px] leading-5 text-muted-foreground">
          {tf("Your signed session grants the {current} perspective. The requested {portal} workspace remains isolated.", { current: session?.portal ?? "", portal })}
        </p>
        <Link
          href={session?.homePath ?? "/sign-in"}
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[12px] font-semibold text-primary-foreground"
        >
          {t("Return to your workspace")} <ChevronRight size={13} className="rtl:rotate-180" />
        </Link>
      </div>
    </div>
  );
}

/** In Arabic, keeps English text from the server reading left to right. */
function BidiFix({ on, children }: { on: boolean; children: ReactNode }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useEffect(() => (on && box ? startBidiFix(box) : undefined), [on, box]);
  return <div ref={setBox} className="contents">{children}</div>;
}

/** What a government reviewer sees while the ORKIVA team has switched government review off. */
function ReviewSwitchedOff({ onSignOut }: { onSignOut: () => void }) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center" data-testid="review-switched-off">
      <div className="w-full rounded-2xl border border-card-border bg-card p-6 text-center shadow-sm md:p-8">
        <ShieldCheck size={24} strokeWidth={1.6} className="mx-auto text-primary" />
        <h1 className="mt-4 text-[22px] font-semibold tracking-[-.02em]">{t("Government review is switched off")}</h1>
        <p className="mt-2 text-[15px] leading-6 text-muted-foreground">
          {t("ORKIVA Verification reviews ads, screen permits and emergency messages for now. Your office can sign in again when the ORKIVA team switches government review back on.")}
        </p>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-4 py-2 text-[14px] font-medium text-primary-foreground hover:opacity-90"
          data-testid="button-review-off-sign-out"
        >
          <LogOut size={15} className="rtl:rotate-180" /> {t("Sign out")}
        </button>
      </div>
    </div>
  );
}
