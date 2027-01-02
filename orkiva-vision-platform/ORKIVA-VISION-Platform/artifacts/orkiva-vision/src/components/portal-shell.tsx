import { DemoRoleBar } from "@/components/demo-role-bar";
import { TermsUpdateBanner } from "@/components/privacy-security";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { appLang, loadAppArabic, pathIn, setAppLang, t, tf } from "@/lib/site-lang";
import { startBidiFix } from "@/lib/bidi-fix";
import {
  ArrowLeftRight,
  Bell,
  BriefcaseBusiness,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Loader2,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { useWorkspace, type PortalId } from "@/lib/workspace-context";
import { AskOrkiva, type SearchPage } from "@/components/ask-orkiva";
import { AppDialog } from "@/components/app-dialog";
import { SessionEnd } from "@/components/session-end";
import { SiteChat } from "@/components/site-chat";
import { moreGroups, navigationFor, spaceNames, type MoreGroup, type SpaceNavItem } from "@/components/space-nav";
import { SECTION_AREAS } from "@/components/admin-sections";
import { SectionFrame } from "@/components/section-shell";
import { managesCompany, spaceOf } from "@/lib/space";
import { useDialog } from "@/lib/use-dialog";
import { useNeedsYouCount } from "@/lib/needs-you";
import { Queries } from "@/lib/query-client";
import { SkipLink } from "@/components/skip-link";
import { quiet } from "@/components/app-ui";
import { BrandMark } from "@/components/brand-mark";
import { useApprovalAuthority } from "@/lib/approval-authority";

type NavItem = {
  more?: boolean;
  group?: MoreGroup;
  href: string;
  label: string;
  short?: string;
  testId: string;
  icon: SpaceNavItem["icon"];
  exact?: boolean;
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

/** One page of the menu: its picture and its name. The page someone is on has a tinted row, its picture in colour and stronger text. */
function NavLink({ item, active, onPick }: { item: NavItem; active: boolean; onPick: () => void }) {
  return (
    <Link
      href={item.href}
      onClick={onPick}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-[48px] items-center gap-3 rounded-xl px-3 py-2 text-[16px] leading-5 transition-colors lg:min-h-[40px] lg:py-1.5 lg:text-[15px] ${active ? "bg-accent/12 font-semibold text-sidebar-foreground" : "font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"}`}
      data-testid={`portal-nav-${item.testId}`}
    >
      <item.icon size={20} strokeWidth={1.75} className={`shrink-0 ${active ? "text-accent" : "opacity-80"}`} aria-hidden />
      <span className="min-w-0 break-words">{item.label}</span>
    </Link>
  );
}

/** The app's frame: the menu, the top bar, and the page inside. It stays in place from page to page (App.tsx). */
export function PortalShell({ children }: { children: ReactNode }) {
  return <Queries><Shell>{children}</Shell></Queries>;
}

function Shell({ children }: { children: ReactNode }) {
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
      testId: item.testId ?? item.label.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      icon: item.icon,
      exact: item.exact,
      more: item.more,
      group: item.group ?? "tools",
    }));
  }, [portal, session, space, language, mode]);
  // Every page this person can open, for the search box: the menu, and the pages inside an area (the team's admin).
  const searchPages = useMemo<SearchPage[]>(() => {
    if (!portal || !session) return [];
    const ar = language === "ar";
    const menu = navigationFor(space, portal, session.role, session.homePath, mode, managesCompany(session));
    const inside = (SECTION_AREAS[space] ?? []).flatMap((area) => area.sections.flatMap((section) => section.items)).filter((item) => !item.allowed || item.allowed.includes(portal));
    return [...menu, ...inside]
      .filter((item, index, all) => all.findIndex((other) => other.href === item.href) === index)
      .map((item) => ({ href: item.href, label: ar ? item.labelAr : item.label, other: ar ? item.label : item.labelAr, icon: item.icon }));
  }, [portal, session, space, language, mode]);
  const waiting = useNeedsYouCount();
  const searchButton = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMobileOpen(false), []);
  const menuPanel = useDialog<HTMLElement>(mobileOpen, closeMenu);
  // A window made wide while the phone menu is open shows the menu at the side instead.
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 1024px)");
    const change = () => { if (wide.matches) setMobileOpen(false); };
    wide.addEventListener("change", change);
    return () => wide.removeEventListener("change", change);
  }, []);
  // The company's own administration is not another role: its owner already has those pages (Team, Activity) in
  // the company's menu. So it is offered only to someone who is in it now, as the way back.
  const perspectives = useMemo(() => (session?.perspectives ?? []).filter((item) => item.portal !== "workspace-admin" || item.id === session?.activePerspectiveId
    || !session?.perspectives.some((other) => other.portal !== "workspace-admin" && other.organizationId === item.organizationId)), [session]);
  const rtl = language === "ar";
  const closeAsk = useCallback(() => setAskOpen(false), []);
  const isPlatformOwner = portal === "admin";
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

  // The frame stays from page to page, so what was open over the last page closes here.
  useEffect(() => { setMobileOpen(false); setProfileOpen(false); setPerspectiveOpen(false); setAskOpen(false); }, [location]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setAskOpen(true);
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
    window.dispatchEvent(new CustomEvent("orkiva-open-chat", { detail: searchButton.current ?? undefined }));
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
      <SkipLink />
      <aside
        id="app-menu"
        ref={menuPanel}
        tabIndex={-1}
        {...(mobileOpen ? { role: "dialog", "aria-modal": true, "aria-label": t("Menu") } : {})}
        className={`fixed inset-y-0 z-50 flex w-[296px] outline-none max-w-[88vw] flex-col lg:w-[236px] bg-sidebar px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] transition-[transform,visibility] lg:visible lg:translate-x-0 ${mobileOpen ? "visible" : "invisible"} ${rtl ? "right-0 border-l border-sidebar-border": "left-0 border-r border-sidebar-border"} ${mobileOpen ? "translate-x-0": rtl ? "translate-x-full": "-translate-x-full"}`}
      >
        <div className="flex items-center justify-between px-2">
          <Logo href={session.homePath} />
          <button
            onClick={() => setMobileOpen(false)}
            className="grid h-11 w-11 place-items-center rounded-lg text-sidebar-foreground/72 lg:hidden"
            aria-label={t("Close navigation drawer")}
          >
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="mx-2 mt-5 flex items-center justify-between gap-2 px-1 lg:mt-4" data-testid="workspace-label">
          <div className="min-w-0">
            <div className="break-words text-[15px] font-semibold leading-5 text-sidebar-foreground">
              {session.organizationName}
            </div>
            <div className="break-words text-[14px] leading-5 text-sidebar-foreground/72">
              {spaceLabel}
            </div>
          </div>
          {perspectives.length > 1 && (
            <button
              type="button"
              onClick={() => { setMobileOpen(false); setPerspectiveOpen(true); }}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-sidebar-border px-2.5 text-[14px] font-semibold text-sidebar-foreground/80 hover:text-sidebar-foreground"
              data-testid="button-active-perspective"
            >
              <ArrowLeftRight size={15} aria-hidden /> {t("Switch")}<span className="sr-only"> {t("role")}</span>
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
                className="mt-2 flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[16px] font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground lg:min-h-[40px] lg:py-1.5 lg:text-[15px]"
                data-testid="button-nav-more"
              >
                <Ellipsis size={20} strokeWidth={1.75} aria-hidden className="shrink-0 opacity-80" />
                <span className="flex-1 text-start">{t("More")}</span>
                <ChevronDown size={18} aria-hidden className={`shrink-0 transition-transform ${showMore ? "rotate-180" : ""}`} />
              </button>
              {showMore && moreGroups.map((group) => {
                const items = moreNav.filter((item) => item.group === group.id);
                if (!items.length) return null;
                const headingId = `menu-${group.id}`;
                return (
                  <div key={group.id} role="group" aria-labelledby={headingId} className="space-y-1 pt-2 lg:space-y-0.5">
                    <p id={headingId} className="px-3 pb-0.5 text-[13px] leading-5 text-sidebar-foreground/72">{rtl ? group.labelAr : group.label}</p>
                    {items.map((item) => <NavLink key={item.href} item={item} active={activePath(location, item)} onPick={() => setMobileOpen(false)} />)}
                  </div>
                );
              })}
            </>
          )}
        </nav>
        <div className="mt-auto">
          {space !== "team" && (
            <button
              type="button"
              onClick={() => { setMobileOpen(false); openChat(); }}
              className="mb-2 flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-[16px] font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground lg:min-h-[40px] lg:text-[15px]"
              data-testid="button-drawer-chat"
            >
              <MessageCircle size={20} strokeWidth={1.75} className="shrink-0 opacity-80" aria-hidden />
              {t("Help chat")}
            </button>
          )}
          <div className="mx-2 mb-1 grid grid-cols-2 gap-2 lg:hidden">
            <button
              onClick={toggleTheme}
              className="min-h-[44px] rounded-lg border border-sidebar-border px-2 py-2 text-[15px] font-medium text-sidebar-foreground/80"
            >
              {dark ? t("Light mode") : t("Dark mode")}
            </button>
            <button
              onClick={toggleLanguage}
              className="min-h-[44px] rounded-lg border border-sidebar-border px-2 py-2 text-[15px] font-medium text-sidebar-foreground/80"
              lang={rtl ? "en" : "ar"}
            >
              {rtl ? "English" : "العربية"}
            </button>
          </div>
          <div className="flex items-center gap-1 rounded-xl px-1 py-1">
            <button
              type="button"
              onClick={() => { setMobileOpen(false); setProfileOpen(true); }}
              className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 text-start hover:bg-sidebar-accent"
              aria-haspopup="dialog"
              data-testid="button-profile-menu"
            >
              <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-[13px] font-semibold text-sidebar-foreground">
                {identity.initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[15px] font-semibold leading-5 text-sidebar-foreground">
                  {identity.name}
                </span>
                <span className="block break-words text-[14px] leading-5 text-sidebar-foreground/72 lg:text-[13px]">
                  {roleName(session.role, rtl)}
                </span>
                <span className="sr-only">{t("Profile and access")}</span>
              </span>
              <ChevronRight size={17} aria-hidden className="text-sidebar-foreground/72 rtl:rotate-180 lg:hidden" />
            </button>
            <button
              onClick={signOut}
              className="grid h-11 w-11 shrink-0 lg:h-9 lg:w-9 place-items-center rounded-lg text-sidebar-foreground/72 hover:bg-sidebar-accent hover:text-sidebar-foreground"
              aria-label={t("Sign out")}
              data-testid="button-sign-out"
            >
              <LogOut size={18} className="rtl:rotate-180" aria-hidden />
            </button>
          </div>
        </div>
      </aside>
      {mobileOpen && (
        <div data-backdrop onClick={() => setMobileOpen(false)} className="fixed inset-0 z-40 bg-black/25 lg:hidden" />
      )}
      <div
        className={`min-h-screen ${rtl ? "lg:pr-[236px]": "lg:pl-[236px]"}`}
      >
        <header className="sticky top-0 z-30 flex h-[calc(56px+env(safe-area-inset-top))] items-center gap-1.5 bg-background/90 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-xl sm:gap-3 md:px-6">
          <button
            onClick={() => setMobileOpen(true)}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted lg:hidden"
            aria-label={t("Menu")}
            aria-expanded={mobileOpen}
            aria-controls="app-menu"
          >
            <Menu size={21} aria-hidden />
          </button>
          <button
            ref={searchButton}
            type="button"
            onClick={() => setAskOpen(true)}
            aria-haspopup="dialog"
            aria-keyshortcuts="Control+K Meta+K"
            data-testid="button-ask-orkiva"
            className="me-auto flex w-full max-w-[380px] items-center gap-2 rounded-full border border-border bg-transparent min-h-[44px] min-w-0 px-4 py-2 text-start text-[16px] text-muted-foreground hover:bg-muted/60 lg:text-[15px]"
          >
            <Search size={18} className="shrink-0" aria-hidden />
            <span className="flex-1 truncate">{t("Search or ask")}</span>
            <kbd aria-hidden className="hidden rounded border border-border px-1.5 py-0.5 text-[13px] lg:inline">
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
            className="relative grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label={waiting ? tf("What needs you: {n}", { n: waiting }) : t("What needs you")}
            title={t("What needs you")}
            data-testid="link-needs-you"
          >
            <Bell size={20} aria-hidden />
            {Boolean(waiting) && <span aria-hidden className="absolute end-0.5 top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[13px] font-semibold leading-none tabular-nums text-primary-foreground" data-testid="needs-you-count">{waiting! > 99 ? "99+" : waiting}</span>}
          </Link>
          <button
            onClick={toggleLanguage}
            className="hidden min-h-[44px] rounded-lg px-2.5 py-2 text-[15px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground lg:block"
            lang={rtl ? "en" : "ar"}
            data-testid="button-app-language"
          >
            {rtl ? "English" : "العربية"}
          </button>
          <button
            onClick={toggleTheme}
            className="hidden h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground sm:grid"
            aria-label={dark ? t("Switch to light mode") : t("Switch to dark mode")}
          >
            {dark ? <Sun size={19} aria-hidden /> : <Moon size={19} aria-hidden />}
          </button>
        </header>
        <main id="app-main" tabIndex={-1} className="grid-shell outline-none min-h-[calc(100dvh-56px)] px-5 py-6 pb-[calc(96px+env(safe-area-inset-bottom))] md:px-10 md:pt-10 lg:pb-12">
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
            className={`flex min-w-0 flex-col items-center justify-center gap-0.5 text-[13px] ${activePath(location, item) ? "font-semibold text-foreground" : "font-medium text-muted-foreground"}`}
          >
            <span aria-hidden className={`grid h-8 w-12 place-items-center rounded-full ${activePath(location, item) ? "bg-accent/12 text-accent" : ""}`}><item.icon size={21} strokeWidth={1.75} /></span>
            <span className="w-full truncate text-center leading-4">{item.short ?? item.label}</span>
          </Link>
        ))}
        <button
          type="button"
          onClick={() => { setMoreOpen(true); setMobileOpen(true); }}
          className={`flex min-w-0 flex-col items-center justify-center gap-0.5 text-[13px] ${mobileMoreActive ? "font-semibold text-foreground" : "font-medium text-muted-foreground"}`}
          aria-expanded={mobileOpen}
          aria-controls="app-menu"
          data-testid="button-mobile-more"
        >
          <span aria-hidden className={`grid h-8 w-12 place-items-center rounded-full ${mobileMoreActive ? "bg-accent/12 text-accent" : ""}`}><Menu size={21} strokeWidth={1.75} /></span>
          <span className="leading-4">{t("More")}</span>
        </button>
      </nav>
      <AskOrkiva open={askOpen} onClose={closeAsk} space={space} rtl={rtl} pages={searchPages} onChat={space === "team" ? undefined : openChat} />
      {/* The help chat, with a way to a person. The ORKIVA team answers tickets in its own inbox, so it has none. */}
      {session && space !== "team" && <SiteChat key={language} variant="app" />}
      {profileOpen && (
        <AppDialog testId="profile-dialog" onClose={() => setProfileOpen(false)} title={identity.name} line={<span dir="ltr" className="[overflow-wrap:anywhere]">{session.email}</span>}>
          <dl className="mt-4 grid gap-4 rounded-xl bg-muted/50 p-4 text-[16px] sm:grid-cols-2">
            <div><dt className="text-[14px] text-muted-foreground">{t("Your role")}</dt><dd className="mt-1 font-semibold">{roleName(session.role, rtl)}</dd></div>
            <div className="min-w-0"><dt className="text-[14px] text-muted-foreground">{t("Company")}</dt><dd className="mt-1 break-words font-semibold">{session.organizationName}</dd><dd className="text-[14px] text-muted-foreground">{spaceLabel}</dd></div>
          </dl>
          {profileLinks.length > 0 && (
            <ul className="mt-4 divide-y divide-border">
              {profileLinks.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} onClick={() => setProfileOpen(false)} className="flex min-h-[52px] items-center gap-3 rounded-lg px-2 py-2 text-[16px] font-medium hover:bg-muted">
                    <item.icon size={20} className="shrink-0 text-muted-foreground" aria-hidden />
                    <span className="flex-1">{item.label}</span>
                    <ChevronRight size={18} className="text-muted-foreground rtl:-scale-x-100" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="min-w-0 flex-1 basis-[220px] text-[14px] leading-5 text-muted-foreground">
              {isPlatformOwner ? t("Everything you do here is recorded under your own name.") : t("You see the pages and actions your role allows in this company.")}
            </p>
            <button type="button" onClick={signOut} className={quiet} data-testid="button-profile-sign-out">
              <LogOut size={14} className="rtl:rotate-180" aria-hidden />
              {t("Sign out")}
            </button>
          </div>
        </AppDialog>
      )}
      {perspectiveOpen && (
        <AppDialog testId="role-dialog" onClose={() => setPerspectiveOpen(false)} title={t("Switch role")} line={t("Each role has its own menu and pages. The switch is recorded.")}>
          <div className="mt-4 space-y-2">
            {perspectives.map((item) => {
              const active = item.id === session.activePerspectiveId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void activatePerspective(item.id)}
                  disabled={Boolean(switchingPerspective)}
                  aria-current={active || undefined}
                  data-testid={`button-perspective-${item.id}`}
                  className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border p-3 text-start transition ${active ? "border-accent bg-accent/10" : "border-border hover:bg-muted/60"}`}
                >
                  <span aria-hidden className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${active ? "bg-foreground text-background" : "bg-muted text-foreground"}`}>
                    {switchingPerspective === item.id ? <Loader2 size={16} className="animate-spin" /> : active ? <Check size={16} /> : <BriefcaseBusiness size={16} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[16px] font-semibold">{roleName(item.role, rtl)}</span>
                    <span className="mt-0.5 block break-words text-[14px] text-muted-foreground">{item.organizationName}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {perspectiveError && <div role="alert" className="mt-4 rounded-lg bg-destructive/10 p-3 text-[15px] text-destructive">{perspectiveError}</div>}
        </AppDialog>
      )}
      <SessionEnd />
    </div>
  );
}

/** In Arabic, keeps English text from the server reading left to right, on the page and in the sheets drawn over it. */
function BidiFix({ on, children }: { on: boolean; children: ReactNode }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!on || !box) return undefined;
    const stop = startBidiFix(box);
    // A sheet sits at the end of the document, outside the page's own box, so each one is watched while it is open.
    const sheets = new Map<HTMLElement, () => void>();
    const look = () => {
      for (const [sheet, end] of sheets) if (!sheet.isConnected) { end(); sheets.delete(sheet); }
      for (const child of document.body.children)
        if (child instanceof HTMLElement && !sheets.has(child) && !child.contains(box) && !/^(SCRIPT|STYLE)$/.test(child.tagName)) sheets.set(child, startBidiFix(child));
    };
    look();
    const watch = new MutationObserver(look);
    watch.observe(document.body, { childList: true });
    return () => { stop(); watch.disconnect(); for (const end of sheets.values()) end(); };
  }, [on, box]);
  return <div ref={setBox} className="contents">{children}</div>;
}

/** What a government reviewer sees while the ORKIVA team has switched government review off. */
function ReviewSwitchedOff({ onSignOut }: { onSignOut: () => void }) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center" data-testid="review-switched-off">
      <div className="w-full rounded-2xl border border-card-border bg-card p-6 text-center shadow-sm md:p-8">
        <ShieldCheck size={24} strokeWidth={1.6} className="mx-auto text-primary" />
        <h1 className="mt-4 text-[22px] font-semibold tracking-[-.02em]">{t("Government review is switched off")}</h1>
        <p className="mt-2 text-[16px] leading-6 text-muted-foreground">
          {t("ORKIVA Verification reviews ads, screen permits and emergency messages for now. Your office can sign in again when the ORKIVA team switches government review back on.")}
        </p>
        <button
          type="button"
          onClick={onSignOut}
          className="mt-6 inline-flex min-h-[50px] items-center gap-2 rounded-xl bg-primary px-6 py-2 text-[16px] font-semibold text-primary-foreground hover:opacity-90"
          data-testid="button-review-off-sign-out"
        >
          <LogOut size={15} className="rtl:rotate-180" /> {t("Sign out")}
        </button>
      </div>
    </div>
  );
}
