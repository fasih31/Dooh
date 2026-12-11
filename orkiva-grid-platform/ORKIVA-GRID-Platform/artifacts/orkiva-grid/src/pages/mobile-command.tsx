import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BellRing,
  Bot,
  ChevronRight,
  CircleDollarSign,
  Download,
  FileCheck2,
  Loader2,
  Map,
  Palette,
  Radar,
  ShieldCheck,
  Sparkles,
  Target,
  UserCog,
  Wifi,
  WifiOff,
} from "lucide-react";
import { Link } from "wouter";
import { getScreenOS } from "@/lib/screenos-client";
import {
  canInstallPwa,
  installPwa,
  isStandalonePwa,
  subscribePwa,
} from "@/lib/pwa";
import { useWorkspace, type PortalId } from "@/lib/workspace-context";

const actions: Record<
  PortalId,
  Array<{
    label: string;
    detail: string;
    href: string;
    icon: typeof Map;
    tone: string;
  }>
> = {
  advertiser: [
    {
      label: "Live sites",
      detail: "Open availability",
      href: "/marketplace?view=map",
      icon: Map,
      tone: "teal",
    },
    {
      label: "AI plan",
      detail: "Governed draft",
      href: "/planner",
      icon: Sparkles,
      tone: "violet",
    },
    {
      label: "Campaigns",
      detail: "Delivery state",
      href: "/campaigns",
      icon: Target,
      tone: "amber",
    },
    {
      label: "Evidence",
      detail: "Proof and events",
      href: "/activity",
      icon: FileCheck2,
      tone: "blue",
    },
  ],
  agency: [
    {
      label: "AI plan",
      detail: "Client strategy",
      href: "/planner",
      icon: Sparkles,
      tone: "violet",
    },
    {
      label: "Approvals",
      detail: "Decisions due",
      href: "/app/approvals",
      icon: FileCheck2,
      tone: "amber",
    },
    {
      label: "Campaigns",
      detail: "Portfolio delivery",
      href: "/campaigns",
      icon: Target,
      tone: "teal",
    },
    {
      label: "Billing",
      detail: "Client finance",
      href: "/finance",
      icon: CircleDollarSign,
      tone: "blue",
    },
  ],
  publisher: [
    {
      label: "My screens",
      detail: "Availability and pricing",
      href: "/screenos/publisher",
      icon: Map,
      tone: "teal",
    },
    {
      label: "Screen health",
      detail: "Connectivity and uptime",
      href: "/screenos/edge",
      icon: Radar,
      tone: "violet",
    },
    {
      label: "My payouts",
      detail: "Earnings and payment dates",
      href: "/finance",
      icon: CircleDollarSign,
      tone: "amber",
    },
    {
      label: "Bookings",
      detail: "Advertising at my venues",
      href: "/campaigns",
      icon: Target,
      tone: "blue",
    },
  ],
  creative: [
    {
      label: "Studio",
      detail: "Create variants",
      href: "/studio",
      icon: Palette,
      tone: "violet",
    },
    {
      label: "Reviews",
      detail: "Feedback queue",
      href: "/app/approvals",
      icon: FileCheck2,
      tone: "amber",
    },
    {
      label: "Campaigns",
      detail: "Creative context",
      href: "/campaigns",
      icon: Target,
      tone: "teal",
    },
    {
      label: "Activity",
      detail: "Decision history",
      href: "/activity",
      icon: Activity,
      tone: "blue",
    },
  ],
  approver: [
    {
      label: "Decide",
      detail: "Approval queue",
      href: "/app/approvals",
      icon: FileCheck2,
      tone: "amber",
    },
    {
      label: "Campaigns",
      detail: "Budget context",
      href: "/campaigns",
      icon: Target,
      tone: "violet",
    },
    {
      label: "Evidence",
      detail: "Proof bundle",
      href: "/reports",
      icon: ShieldCheck,
      tone: "teal",
    },
    {
      label: "Decision log",
      detail: "Audit trail",
      href: "/activity",
      icon: Activity,
      tone: "blue",
    },
  ],
  finance: [
    {
      label: "Settlements",
      detail: "Reconcile payouts",
      href: "/finance",
      icon: CircleDollarSign,
      tone: "teal",
    },
    {
      label: "Transactions",
      detail: "Ledger state",
      href: "/screenos/transactions",
      icon: FileCheck2,
      tone: "violet",
    },
    {
      label: "Statements",
      detail: "Report output",
      href: "/reports",
      icon: Activity,
      tone: "blue",
    },
    {
      label: "Audit",
      detail: "Finance events",
      href: "/activity",
      icon: ShieldCheck,
      tone: "amber",
    },
  ],
  operations: [
    {
      label: "Screen health",
      detail: "Connectivity and uptime",
      href: "/screenos/edge",
      icon: Radar,
      tone: "teal",
    },
    {
      label: "Incidents",
      detail: "Items needing attention",
      href: "/operations",
      icon: BellRing,
      tone: "amber",
    },
    {
      label: "Campaign health",
      detail: "Delivery state",
      href: "/screenos",
      icon: Target,
      tone: "violet",
    },
    {
      label: "Ops log",
      detail: "Changes and recovery",
      href: "/activity",
      icon: Activity,
      tone: "blue",
    },
  ],
  compliance: [
    {
      label: "Review queue",
      detail: "Policy decisions",
      href: "/app/compliance",
      icon: FileCheck2,
      tone: "amber",
    },
    {
      label: "Trust",
      detail: "Data and controls",
      href: "/app/trust",
      icon: ShieldCheck,
      tone: "teal",
    },
    {
      label: "Creative",
      detail: "Content review",
      href: "/studio",
      icon: Palette,
      tone: "violet",
    },
    {
      label: "Audit",
      detail: "Compliance trail",
      href: "/activity",
      icon: Activity,
      tone: "blue",
    },
  ],
  "ai-admin": [
    {
      label: "AI control",
      detail: "Policy and models",
      href: "/app/ai-control",
      icon: Bot,
      tone: "violet",
    },
    {
      label: "Planner policy",
      detail: "Decision boundary",
      href: "/planner",
      icon: Sparkles,
      tone: "teal",
    },
    {
      label: "Trust",
      detail: "Terms and data",
      href: "/app/trust",
      icon: ShieldCheck,
      tone: "amber",
    },
    {
      label: "AI audit",
      detail: "Agent events",
      href: "/activity",
      icon: Activity,
      tone: "blue",
    },
  ],
  "workspace-admin": [
    {
      label: "People",
      detail: "Profiles and roles",
      href: "/workspace",
      icon: UserCog,
      tone: "violet",
    },
    {
      label: "Security",
      detail: "Control posture",
      href: "/workspace",
      icon: ShieldCheck,
      tone: "teal",
    },
    {
      label: "Access audit",
      detail: "Authority events",
      href: "/activity",
      icon: Activity,
      tone: "amber",
    },
    {
      label: "Settings",
      detail: "Workspace policy",
      href: "/settings",
      icon: Bot,
      tone: "blue",
    },
  ],
  admin: [
    {
      label: "Organizations",
      detail: "Customers and access",
      href: "/workspace",
      icon: UserCog,
      tone: "violet",
    },
    {
      label: "AI control",
      detail: "Platform policy",
      href: "/app/ai-control",
      icon: Bot,
      tone: "teal",
    },
    {
      label: "Compliance",
      detail: "Global policy",
      href: "/app/compliance",
      icon: ShieldCheck,
      tone: "amber",
    },
    {
      label: "Audit",
      detail: "Security and change history",
      href: "/activity",
      icon: Activity,
      tone: "blue",
    },
  ],
};

export function MobileCommandCenter() {
  const { session, portal, identity } = useWorkspace();
  const [online, setOnline] = useState(navigator.onLine);
  const [installable, setInstallable] = useState(canInstallPwa());
  const [installed, setInstalled] = useState(isStandalonePwa());
  const stateQuery = useQuery({
    queryKey: ["screenos-mobile", session?.activePerspectiveId],
    queryFn: getScreenOS,
    staleTime: 45_000,
  });
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    const unsubscribe = subscribePwa(() => {
      setInstallable(canInstallPwa());
      setInstalled(isStandalonePwa());
    });
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
      unsubscribe();
    };
  }, []);
  const portalActions = useMemo(
    () => (portal ? actions[portal] : []),
    [portal],
  );
  if (!session || !portal) return null;
  const queue = stateQuery.data?.support.queue;

  return (
    <div className="mx-auto max-w-xl pb-3" data-testid="mobile-command-center">
      <section className="relative overflow-hidden rounded-[28px] border border-white/[.09] bg-[#0b0d18] p-5 text-white shadow-2xl">
        <div className="absolute -right-16 -top-20 h-48 w-48 rounded-full bg-[#7457ff]/25 blur-3xl" />
        <div className="relative">
          <div className="flex items-center justify-between">
            <div className="font-mono text-[8px] uppercase tracking-[.17em] text-[#8f7aff]">
              MOBILE COMMAND / {session.profile}
            </div>
            <span
              className={`flex items-center gap-1.5 rounded-full px-2 py-1 font-mono text-[7px] ${online ? "bg-[#2dd4bf]/10 text-[#2dd4bf]" : "bg-amber-500/10 text-amber-300"}`}
            >
              {online ? <Wifi size={10} /> : <WifiOff size={10} />}
              {online ? "LIVE" : "OFFLINE SAFE"}
            </span>
          </div>
          <h1 className="mt-5 text-[30px] font-extrabold leading-[.98] tracking-[-.055em]">
            Good morning,
            <br />
            {identity.name.split(" ")[0]}.
          </h1>
          <p className="mt-3 max-w-sm text-[10px] leading-5 text-white/45">
            {session.organizationName} · {session.role}. Actions stay inside
            this active perspective.
          </p>
          <div className="mt-5 grid grid-cols-3 gap-2">
            <Pulse label="Approvals" value={String(queue?.approvals ?? "—")} />
            <Pulse
              label="Attention"
              value={String(
                (queue?.edgeIncidents ?? 0) + (queue?.financeHolds ?? 0),
              )}
            />
            <Pulse
              label="Evidence"
              value={`${stateQuery.data?.platform.evidenceCoverage ?? 0}%`}
              live
            />
          </div>
        </div>
      </section>

      <div className="mt-6 flex items-center justify-between">
        <div>
          <div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
            ONE-HANDED ACTIONS
          </div>
          <h2 className="mt-1 text-[17px] font-extrabold">
            What needs you now
          </h2>
        </div>
        {stateQuery.isFetching && (
          <Loader2 size={15} className="animate-spin text-primary" />
        )}
      </div>
      <section className="mt-3 grid grid-cols-2 gap-3">
        {portalActions.map((action) => (
          <Link
            key={action.label}
            href={action.href}
            className="group rounded-2xl border border-card-border bg-card p-4 shadow-sm"
          >
            <span
              className={`flex h-10 w-10 items-center justify-center rounded-xl mobile-tone-${action.tone}`}
            >
              <action.icon size={18} />
            </span>
            <div className="mt-5 flex items-end justify-between gap-2">
              <div>
                <div className="text-[12px] font-extrabold">{action.label}</div>
                <div className="mt-1 text-[8px] text-muted-foreground">
                  {action.detail}
                </div>
              </div>
              <ChevronRight
                size={14}
                className="text-muted-foreground transition-transform group-hover:translate-x-0.5"
              />
            </div>
          </Link>
        ))}
      </section>

      <section className="mt-5 rounded-2xl border border-card-border bg-card p-4">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-primary">
            <ShieldCheck size={16} />
          </span>
          <div>
            <div className="text-[11px] font-extrabold">
              Secure by active perspective
            </div>
            <p className="mt-1 text-[9px] leading-4 text-muted-foreground">
              The PWA never caches authenticated API responses. Reconnect to
              validate authority before reading live data or changing state.
            </p>
          </div>
        </div>
        {!installed && (
          <button
            onClick={async () => {
              const result = await installPwa();
              setInstallable(canInstallPwa());
              setInstalled(result === "accepted" || isStandalonePwa());
            }}
            disabled={!installable}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-[10px] font-bold text-primary-foreground disabled:bg-secondary disabled:text-muted-foreground"
          >
            <Download size={14} />
            {installable
              ? "Install ORKIVA mobile command"
              : "Use browser menu to install this app"}
          </button>
        )}
      </section>
    </div>
  );
}

export function MobilePwaLanding() {
  const [installable, setInstallable] = useState(canInstallPwa());
  const [installed, setInstalled] = useState(isStandalonePwa());
  useEffect(() => {
    const unsubscribe = subscribePwa(() => {
      setInstallable(canInstallPwa());
      setInstalled(isStandalonePwa());
    });
    return () => {
      unsubscribe();
    };
  }, []);
  const requestInstall = async () => {
    const result = await installPwa();
    setInstallable(canInstallPwa());
    setInstalled(result === "accepted" || isStandalonePwa());
  };
  return (
    <main className="mobile-pwa-landing" data-testid="mobile-pwa-landing">
      <div className="mobile-pwa-card">
        <div className="mobile-pwa-kicker">
          <span className="mobile-pwa-dot" /> ORKIVA GRID / MOBILE
        </div>
        <h1>
          Your work,
          <br />
          <em>in reach.</em>
        </h1>
        <p>
          Open a focused command center for approvals, live sites, evidence, and
          ScreenOS operations.
        </p>
        <div className="mobile-pwa-actions">
          <Link href="/sign-in" className="mobile-pwa-primary">
            Sign in to continue <ChevronRight size={16} />
          </Link>
          {!installed && (
            <button
              type="button"
              className="mobile-pwa-install"
              onClick={() => void requestInstall()}
            >
              {installable ? (
                <>
                  <Download size={15} /> Install app
                </>
              ) : (
                <>
                  <Download size={15} /> Add to home screen
                </>
              )}
            </button>
          )}
        </div>
        <div className="mobile-pwa-note">
          <ShieldCheck size={15} /> Your signed perspective controls what
          appears here. No authenticated API data is cached.
        </div>
      </div>
    </main>
  );
}

function Pulse({
  label,
  value,
  live = false,
}: {
  label: string;
  value: string;
  live?: boolean;
}) {
  return (
    <div className="rounded-xl border border-white/[.08] bg-white/[.025] p-3">
      <div className="font-mono text-[6px] uppercase tracking-[.12em] text-white/30">
        {label}
      </div>
      <div
        className={`mt-2 font-mono text-[17px] ${live ? "text-[#2dd4bf]" : "text-white"}`}
      >
        {value}
      </div>
    </div>
  );
}
