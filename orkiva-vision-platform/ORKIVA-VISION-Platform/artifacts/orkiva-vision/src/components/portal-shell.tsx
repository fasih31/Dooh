import { DemoRoleBar } from "@/components/demo-role-bar";
import { TermsUpdateBanner } from "@/components/privacy-security";
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { appLang, loadAppArabic, pathIn, setAppLang, t, tf } from "@/lib/site-lang";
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
  MessageCircle,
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
import { managesCompany, spaceOf } from "@/lib/market-client";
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

function Logo({ href }: { href: string }) {
  return (
    <Link href={href} className="flex min-h-10 items-center">
      <BrandMark markClassName="bg-sidebar-primary text-sidebar-primary-foreground" textClassName="text-sidebar-foreground" subClassName="text-sidebar-foreground/72" />
    </Link>
  );
}

/** Plain names for the account roles, shown under the person's name. */
const ROLE_NAMES: Record<string, [string, string]> = {
  "Advertiser — Brand": ["Brand", "علامة تجارية"],
  "Advertiser — Individual / SMB": ["Small business", "منشأة صغيرة"],
  "Advertiser — Enterprise": ["Large company", "شركة كبيرة"],
  "Agency Administrator": ["Agency admin", "مسؤول الوكالة"],
  "Agency Manager": ["Agency manager", "مدير الوكالة"],
  "Agency User": ["Agency team member", "عضو في فريق الوكالة"],
  "Publisher Administrator": ["Screen owner admin", "مسؤول الشاشات"],
  "Publisher / Media Owner": ["Screen owner", "مالك شاشات"],
  "Publisher Operations User": ["Screen operations", "تشغيل الشاشات"],
  "Publisher Finance User": ["Finance", "المالية"],
  "Venue Owner / Partner": ["Screen owner", "مالك شاشات"],
  "Organization Owner": ["Company owner", "مالك الشركة"],
  "Campaign Manager": ["Ad manager", "مدير الإعلانات"],
  "Creative / Designer": ["Designer", "مصمم"],
  "Client Approver": ["Approver", "مسؤول الموافقة"],
  "Finance / Billing User": ["Finance", "المالية"],
  "Compliance Reviewer": ["Content reviewer", "مراجع المحتوى"],
  "Regulator": ["Government reviewer", "المراجع الحكومي"],
  "Super Admin": ["ORKIVA administrator", "مسؤول ORKIVA"],
  "ORKIVA Platform Administrator": ["ORKIVA administrator", "مسؤول ORKIVA"],
  "Internal ORKIVA Admin": ["ORKIVA administrator", "مسؤول ORKIVA"],
  "ORKIVA Finance Admin": ["ORKIVA finance", "مالية ORKIVA"],
  "ORKIVA Compliance Admin": ["ORKIVA review team", "فريق المراجعة في ORKIVA"],
  "ORKIVA AI Administrator": ["ORKIVA AI rules", "ضوابط الذكاء الاصطناعي في ORKIVA"],
  "Operations / NOC User": ["ORKIVA screen operations", "تشغيل الشاشات في ORKIVA"],
  "Support Agent": ["ORKIVA support", "دعم ORKIVA"],
};
export function roleName(role: string, rtl: boolean) {
  const known = ROLE_NAMES[role];
  if (known) return rtl ? known[1] : known[0];
  return t(role).replace(/\s+[—–-]\s+/g, ", ");
}

function activePath(location: string, item: NavItem) {
  const href = item.href.split("?")[0];
  return item.exact
    ? location === href
    : location === href || location.startsWith(`${href}/`);
}

function NavLink({ item, active, onPick, small }: { item: NavItem; active: boolean; onPick: () => void; small?: boolean }) {
  void small;
  return (
    <Link
      href={item.href}
      onClick={onPick}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-[14px] font-medium transition lg:min-h-[36px] lg:py-1.5 ${active ? "bg-sidebar-accent text-sidebar-foreground": "text-sidebar-foreground/72 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"}`}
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
    return navigationFor(space, portal, session.role, session.homePath, mode, managesCompany(session)).map((item) => ({
      href: item.href,
      label: language === "ar" ? item.labelAr : item.label,
      short: language === "ar" ? item.shortAr : item.short,
      icon: item.icon,
      exact: item.exact,
      more: item.more,
    }));
  }, [portal, session, space, language, mode]);
  // The company's own administration is not another role: its owner already has those pages (Team, Activity) in
  // the company's menu. So it is offered only to someone who is in it now, as the way back.
  const perspectives = useMemo(() => (session?.perspectives ?? []).filter((item) => item.portal !== "workspace-admin" || item.id === session?.activePerspectiveId
    || !session?.perspectives.some((other) => other.portal !== "workspace-admin" && other.organizationId === item.organizationId)), [session]);
  const rtl = language === "ar";
  const closeAsk = useCallback(() => setAskOpen(false), []);
  const isPlatformOwner = portal === "admin";
  const isReferenceIdentity =
    import.meta.env.VITE_REFERENCE_AUTH === "true" ||
    session?.email.endsWith(".demo");
  const mainNav = nav.filter((item) => !item.more);
  const moreNav = nav.filter((item) => item.more);
  const moreActive = moreNav.some((item) => activePath(location, item));
  // More opens by itself on one of its pages, and the person can still fold it there.
  const [moreOpen, setMoreOpen] = useState<boolean | null>(null);
  useEffect(() => { if (moreActive) setMoreOpen(null); }, [location, moreActive]);
  const showMore = moreOpen ?? moreActive;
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
        setProfileOpen(false);
        setPerspectiveOpen(false);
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
  // The help chat. Help has the same assistant on the page itself, so there the button goes to its question box.
  const openChat = () => {
    if (location === "/help") {
      const box = document.querySelector<HTMLInputElement>('[data-testid="input-support-question"]');
      box?.scrollIntoView({ behavior: "smooth", block: "center" });
      box?.focus({ preventScroll: true });
      return;
    }
    window.dispatchEvent(new Event("orkiva-open-chat"));
  };
  const signOut = () => {
    void logout().then((leaving) => { if (!leaving) window.location.replace(pathIn(language, "/sign-in")); });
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
        className={`fixed inset-y-0 z-50 flex w-[236px] max-w-[85vw] flex-col bg-sidebar px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] transition-[transform,visibility] lg:visible lg:translate-x-0 ${mobileOpen ? "visible" : "invisible"} ${rtl ? "right-0 border-l border-sidebar-border": "left-0 border-r border-sidebar-border"} ${mobileOpen ? "translate-x-0": rtl ? "translate-x-full": "-translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-2">
          <Logo href={session.homePath} />
          <button
            onClick={() => setMobileOpen(false)}
            className="grid h-11 w-11 place-items-center rounded-lg text-sidebar-foreground/72 lg:hidden"
            aria-label={t("Close navigation drawer")}
          >
            <X size={17} />
          </button>
        </div>
        <div className="mx-2 mt-5 flex items-center justify-between gap-2 px-1 lg:mt-4" data-testid="workspace-label">
          <div className="min-w-0">
            <div className="break-words text-[13px] font-semibold leading-5 text-sidebar-foreground">
              {session.organizationName}
            </div>
            <div className="break-words text-[13px] leading-5 text-sidebar-foreground/72">
              {spaceLabel}
            </div>
          </div>
          {perspectives.length > 1 && (
            <button
              type="button"
              onClick={() => { setMobileOpen(false); setPerspectiveOpen(true); }}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-sidebar-border px-2.5 text-[13px] font-semibold text-sidebar-foreground/70 hover:text-sidebar-foreground"
              data-testid="button-active-perspective"
            >
              <ArrowLeftRight size={13} /> {rtl ? "تبديل" : "Switch"}
            </button>
          )}
        </div>
        <nav
          className="mt-4 min-h-0 flex-1 space-y-1 overflow-y-auto pe-1 lg:mt-3 lg:space-y-0.5"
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
                className="mt-3 flex min-h-[44px] w-full items-center gap-3 rounded-lg px-3 py-2 text-[14px] font-medium text-sidebar-foreground/72 hover:text-sidebar-foreground lg:mt-2 lg:min-h-[36px] lg:py-1.5"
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
          {space !== "team" && (
            <button
              type="button"
              onClick={() => { setMobileOpen(false); openChat(); }}
              className="mx-2 mb-2 flex min-h-[44px] w-[calc(100%-1rem)] items-center gap-3 rounded-lg bg-sidebar-accent/70 px-3 text-[14px] font-semibold text-sidebar-foreground lg:hidden"
              data-testid="button-drawer-chat"
            >
              <MessageCircle size={16} strokeWidth={1.8} />
              {t("Ask ORKIVA")}
            </button>
          )}
          <div className="mx-2 mb-1 grid grid-cols-2 gap-2 lg:hidden">
            <button
              onClick={toggleTheme}
              className="min-h-[44px] rounded-lg border border-sidebar-border px-2 py-2 text-[13px] font-semibold text-sidebar-foreground/72"
              aria-label={t("Toggle theme in navigation")}
            >
              {dark ? t("Light") : t("Dark")}
            </button>
            <button
              onClick={toggleLanguage}
              className="min-h-[44px] rounded-lg border border-sidebar-border px-2 py-2 text-[13px] font-semibold text-sidebar-foreground/72"
              aria-label={t("Toggle interface language")}
            >
              {rtl ? "English" : "العربية"}
            </button>
          </div>
          <div className="flex items-center gap-1 rounded-xl px-1 py-1">
            <button
              type="button"
              onClick={() => { setMobileOpen(false); setProfileOpen(true); }}
              className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-start hover:bg-sidebar-accent"
              aria-label={t("Open profile and access details")}
              data-testid="button-profile-menu"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-[12px] font-semibold text-sidebar-foreground lg:h-8 lg:w-8">
                {identity.initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[13px] font-semibold leading-5 text-sidebar-foreground">
                  {identity.name}
                </span>
                <span className="block break-words text-[13px] leading-5 text-sidebar-foreground/72 lg:text-[12px] lg:leading-4">
                  {roleName(session.role, rtl)}
                </span>
              </span>
              <ChevronRight size={13} className="text-sidebar-foreground/55 rtl:rotate-180 lg:hidden" />
            </button>
            <button
              onClick={signOut}
              className="grid h-11 w-11 shrink-0 lg:h-9 lg:w-9 place-items-center rounded-lg text-sidebar-foreground/72 hover:bg-sidebar-accent hover:text-sidebar-foreground"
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
          className="fixed inset-0 z-40 bg-black/25 lg:hidden"
        />
      )}
      <div
        className={`min-h-screen ${rtl ? "lg:pr-[236px]": "lg:pl-[236px]"}`}
      >
        <header className="sticky top-0 z-30 flex h-[calc(56px+env(safe-area-inset-top))] items-center gap-1.5 bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-xl sm:gap-3 md:px-6">
          <button
            onClick={() => setMobileOpen(true)}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted lg:hidden"
            aria-label={t("Open navigation")}
          >
            <Menu size={17} />
          </button>
          <button
            onClick={() => setAskOpen(true)}
            data-testid="button-ask-orkiva"
            className="me-auto flex w-full max-w-[380px] items-center gap-2 rounded-full border border-border bg-transparent min-h-[44px] min-w-0 px-4 py-2 text-start text-[14px] text-muted-foreground hover:bg-muted/60"
          >
            <Search size={13} />
            <span className="flex-1 truncate">
              {rtl
                ? "ماذا تريد أن تفعل؟"
                : "What do you want to do?"}
            </span>
            <kbd className="hidden rounded border border-border px-1.5 py-0.5 text-[12px] lg:inline">
              {/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"}
            </kbd>
          </button>
          <Link
            href={needsYouPath}
            onClick={(event) => {
              // Brands and owners: the home page lists what waits on them. Already there, go straight to that list.
              if (space !== "brands" && space !== "owners") return;
              window.sessionStorage.setItem("orkiva-show-needs-you", "1");
              if (location === needsYouPath) { event.preventDefault(); window.dispatchEvent(new Event("orkiva-show-needs-you")); }
            }}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={rtl ? "ما ينتظرك" : "What needs you"}
            title={rtl ? "ما ينتظرك" : "What needs you"}
            data-testid="link-needs-you"
          >
            <Bell size={15} />
          </Link>
          {space !== "team" && (
            <button
              type="button"
              onClick={openChat}
              className="hidden min-h-[44px] shrink-0 items-center gap-2 rounded-lg px-3 text-[14px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground lg:inline-flex"
              data-testid="button-header-chat"
            >
              <MessageCircle size={15} />
              <span className="hidden xl:inline">{t("Ask ORKIVA")}</span>
              <span className="sr-only xl:hidden">{t("Ask ORKIVA")}</span>
            </button>
          )}
          <button
            onClick={toggleLanguage}
            className="hidden min-h-[44px] rounded-lg px-2.5 py-2 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground lg:block"
            aria-label={t("Toggle interface language")}
          >
            {rtl ? "EN" : "AR"}
          </button>
          <button
            onClick={toggleTheme}
            className="hidden h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:grid"
            aria-label={t("Toggle theme")}
          >
            {dark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </header>
        <main className="grid-shell min-h-[calc(100dvh-56px)] px-5 py-6 pb-[calc(96px+env(safe-area-inset-bottom))] md:px-10 md:pt-10 lg:pb-12">
          <TermsUpdateBanner />
          <DemoRoleBar />
          {/* Keyed by language, so the page redraws in the new language when it's switched. */}
          {/* Pages listed in components/admin-sections.ts get their area's own menu beside them. */}
          <Fragment key={language}><BidiFix on={language === "ar"}><SectionFrame space={space} portal={portal}>{reviewSwitchedOff ? <ReviewSwitchedOff onSignOut={signOut} /> : children}</SectionFrame></BidiFix></Fragment>
        </main>
      </div>
      <nav aria-label={t("Main")} className="fixed inset-x-0 bottom-0 z-30 grid h-[calc(68px+env(safe-area-inset-bottom))] grid-cols-5 border-t border-border bg-background/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden">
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
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/30 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-title"
          onClick={(event) => { if (event.target === event.currentTarget) setProfileOpen(false); }}
        >
          <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-popover p-5 text-popover-foreground shadow-xl md:p-7">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-muted text-base font-semibold text-foreground">
                  {identity.initials}
                </span>
                <div className="min-w-0">
                  <h2
                    id="profile-title"
                    className="break-words text-[20px] font-semibold leading-tight tracking-[-.02em]"
                  >
                    {identity.name}
                  </h2>
                </div>
              </div>
              <button
                onClick={() => setProfileOpen(false)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground"
                aria-label={t("Close profile")}
              >
                <X size={17} />
              </button>
            </div>
            <p className="mt-2 text-[14px] text-muted-foreground [overflow-wrap:anywhere]">
              <span dir="ltr">{session.email}</span>
            </p>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="text-[13px] text-muted-foreground">{t("Your role")}</div>
                <div className="mt-1 text-[15px] font-semibold">{roleName(session.role, rtl)}</div>
              </div>
              <div className="rounded-xl border border-border bg-muted/40 p-4">
                <div className="text-[13px] text-muted-foreground">{t("Company")}</div>
                <div className="mt-1 break-words text-[15px] font-semibold">{session.organizationName}</div>
                <div className="mt-0.5 text-[13px] text-muted-foreground">{spaceLabel}</div>
              </div>
            </div>
            {profileLinks.length > 0 && (
              <div className="mt-4 grid gap-2 sm:grid-cols-3">
                {profileLinks.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setProfileOpen(false)}
                    className="flex min-h-[44px] items-center gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2 text-[14px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <item.icon size={16} className="text-accent" />
                    {item.label}
                  </Link>
                ))}
              </div>
            )}
            <div className="mt-5 flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[13px] leading-5 text-muted-foreground">
                {isPlatformOwner
                  ? t("Everything you do here is recorded under your own name.")
                  : t("You see the pages and actions your role allows in this company.")}
              </p>
              <button
                onClick={signOut}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg border border-destructive/20 bg-destructive/5 px-4 py-2.5 text-[14px] font-semibold text-destructive"
                data-testid="button-profile-sign-out"
              >
                <LogOut size={14} className="rtl:rotate-180" />
                {t("Sign out")}
              </button>
            </div>
          </div>
        </div>
      )}
      {perspectiveOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30 p-3 backdrop-blur-sm sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perspective-title"
          onClick={(event) => { if (event.target === event.currentTarget) setPerspectiveOpen(false); }}
        >
          <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-popover p-5 text-popover-foreground shadow-xl md:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2
                  id="perspective-title"
                  className="mt-2 text-[22px] font-semibold tracking-[-.02em]"
                >
                  {t("Switch role")}
                </h2>
                <p className="mt-2 text-[14px] leading-5 text-muted-foreground">
                  {t("Each role has its own menu and pages. The switch is recorded.")}
                </p>
              </div>
              <button
                onClick={() => setPerspectiveOpen(false)}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground"
                aria-label={t("Close perspective chooser")}
              >
                <X size={16} />
              </button>
            </div>
            <div className="mt-5 space-y-2">
              {perspectives.map((item) => {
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
                        {roleName(item.role, rtl)}
                      </span>
                    </span>
                    {active && (
                      <span className="rounded-full bg-muted px-2 py-1 text-[13px] text-muted-foreground">
                        {t("Active")}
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
              {t("A company admin gives each person their roles.")}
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
