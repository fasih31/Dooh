import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  Banknote,
  Bot,
  Check,
  ChevronRight,
  CircleAlert,
  CircleDollarSign,
  ClipboardCheck,
  Cpu,
  CreditCard,
  FileCheck2,
  Gauge,
  HeartPulse,
  Layers3,
  Loader2,
  LockKeyhole,
  Network,
  Palette,
  PlayCircle,
  RefreshCw,
  ScanLine,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  ToggleLeft,
  ToggleRight,
  TrendingUp,
  WifiOff,
  Zap,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import {
  activateBooking,
  approveDeal,
  checkoutOrder,
  decideApproval,
  diagnoseEdge,
  getScreenOS,
  releaseSettlement,
  runCreativePrecheck,
  togglePolicy,
  type ApprovalTask,
  type AuditEvent,
  type Booking,
  type CommerceJourney,
  type CreativeRecord,
  type Deal,
  type EdgeNode,
  type EvidenceLevel,
  type Policy,
  type PublisherAsset,
  type ScreenOSState,
  type Settlement,
} from "@/lib/screenos-client";
import { useWorkspace, type PortalId } from "@/lib/workspace-context";

const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");
const money = (value: number) => `AED ${value.toLocaleString("en-AE")}`;
const compact = (value: number) =>
  value >= 1000
    ? `${(value / 1000).toFixed(value >= 100000 ? 0 : 1)}K`
    : String(value);

const allPortals: PortalId[] = [
  "advertiser",
  "agency",
  "publisher",
  "creative",
  "approver",
  "finance",
  "operations",
  "compliance",
  "ai-admin",
  "admin",
];
const tabs: Array<{
  key: string;
  href: string;
  label: string;
  allowed: PortalId[];
}> = [
  {
    key: "overview",
    href: "/screenos",
    label: "Platform",
    allowed: allPortals,
  },
  {
    key: "exchange",
    href: "/screenos/exchange",
    label: "Exchange",
    allowed: [
      "advertiser",
      "agency",
      "publisher",
      "approver",
      "finance",
      "admin",
    ],
  },
  {
    key: "transactions",
    href: "/screenos/transactions",
    label: "Transactions",
    allowed: [
      "advertiser",
      "agency",
      "publisher",
      "creative",
      "approver",
      "finance",
      "operations",
      "compliance",
      "admin",
    ],
  },
  {
    key: "publisher",
    href: "/screenos/publisher",
    label: "Publisher",
    allowed: ["publisher", "finance", "admin"],
  },
  {
    key: "edge",
    href: "/screenos/edge",
    label: "Edge",
    allowed: ["publisher", "operations", "admin"],
  },
  {
    key: "measure",
    href: "/screenos/measure",
    label: "Measure",
    allowed: allPortals,
  },
  {
    key: "commerce",
    href: "/screenos/commerce",
    label: "Commerce",
    allowed: ["advertiser", "agency", "admin"],
  },
  {
    key: "control",
    href: "/screenos/control",
    label: "AI Control",
    allowed: ["ai-admin", "admin"],
  },
];

export function ScreenOS() {
  const [location] = useLocation();
  const { role, identity, portal } = useWorkspace();
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: ["screenos", role],
    queryFn: getScreenOS,
    refetchInterval: 30000,
  });
  const visibleTabs = tabs.filter(
    (tab) => portal && tab.allowed.includes(portal),
  );
  const section =
    visibleTabs.find((tab) => tab.href === location)?.key ?? "overview";
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["screenos"] });
  const dealMutation = useMutation({
    mutationFn: approveDeal,
    onSuccess: refresh,
  });
  const edgeMutation = useMutation({
    mutationFn: diagnoseEdge,
    onSuccess: refresh,
  });
  const policyMutation = useMutation({
    mutationFn: togglePolicy,
    onSuccess: refresh,
  });
  const creativeMutation = useMutation({
    mutationFn: runCreativePrecheck,
    onSuccess: refresh,
  });
  const approvalMutation = useMutation({
    mutationFn: ({
      id,
      decision,
    }: {
      id: string;
      decision: "Approved" | "Rejected";
    }) => decideApproval(id, decision),
    onSuccess: refresh,
  });
  const checkoutMutation = useMutation({
    mutationFn: checkoutOrder,
    onSuccess: refresh,
  });
  const activationMutation = useMutation({
    mutationFn: activateBooking,
    onSuccess: refresh,
  });
  const settlementMutation = useMutation({
    mutationFn: releaseSettlement,
    onSuccess: refresh,
  });

  if (stateQuery.isLoading) return <Loading />;
  if (stateQuery.isError || !stateQuery.data)
    return <ErrorState onRetry={() => stateQuery.refetch()} />;
  const state = stateQuery.data;
  const canApproveDeal = [
    "Campaign Manager",
    "Client Approver",
    "ORKIVA Admin",
  ].includes(role);
  const canDiagnoseEdge = ["Operations / NOC", "ORKIVA Admin"].includes(role);
  const canManagePolicy = ["AI Administrator", "ORKIVA Admin"].includes(role);
  const canPrecheckCreative = [
    "Campaign Manager",
    "Creative / Designer",
    "ORKIVA Admin",
  ].includes(role);
  const canCheckout = [
    "Campaign Manager",
    "Client Approver",
    "ORKIVA Admin",
  ].includes(role);
  const canActivate = ["Operations / NOC", "ORKIVA Admin"].includes(role);
  const canRelease = ["Publisher Finance", "ORKIVA Admin"].includes(role);

  return (
    <div className="mx-auto max-w-[1480px]">
      <div className="mb-7 flex flex-col justify-between gap-5 md:flex-row md:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            ScreenOS / {state.platform.region}
          </div>
          <h1 className="text-[clamp(28px,4vw,42px)] font-extrabold tracking-[-.055em]">
            Physical media, operating as one system.
          </h1>
          <p className="mt-2 max-w-3xl text-[13px] leading-6 text-muted-foreground">
            Demand, transactions, publishers, edge devices, evidence, commerce,
            and AI authority share one governed operating state.
          </p>
        </div>
        <button
          onClick={() => stateQuery.refetch()}
          data-testid="button-refresh-screenos"
          className="flex items-center gap-2 self-start rounded-lg border border-border bg-card px-3 py-2.5 text-[10px] font-bold text-muted-foreground hover:text-foreground md:self-auto"
        >
          <RefreshCw
            size={14}
            className={stateQuery.isFetching ? "animate-spin" : ""}
          />
          Refresh control state
        </button>
      </div>
      <nav
        aria-label="ScreenOS domains"
        className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1.5 shadow-sm"
      >
        {visibleTabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            data-testid={`link-screenos-${tab.key}`}
            className={cn(
              "whitespace-nowrap rounded-lg px-3 py-2 text-[10px] font-bold transition-colors",
              section === tab.key
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <div className="mb-5 flex flex-col justify-between gap-2 rounded-lg border border-border bg-card px-4 py-3 text-[10px] sm:flex-row sm:items-center">
        <span>
          <b>{identity.name}</b> is viewing ScreenOS as <b>{role}</b>.
        </span>
        <span className="font-mono text-[9px] text-muted-foreground">
          ACTION PERMISSIONS FOLLOW THIS ROLE
        </span>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-sidebar-border bg-sidebar px-4 py-3 text-sidebar-foreground">
        <Signal
          icon={Network}
          label="Connected assets"
          value={String(state.platform.connectedAssets)}
        />
        <Signal
          icon={CircleDollarSign}
          label="Active deals"
          value={String(state.platform.activeDeals)}
        />
        <Signal
          icon={Cpu}
          label="Live edge"
          value={String(state.platform.liveEdgeNodes)}
        />
        <Signal
          icon={FileCheck2}
          label="Evidence coverage"
          value={`${state.platform.evidenceCoverage}%`}
        />
        <span className="ml-auto font-mono text-[9px] text-sidebar-foreground/45">
          SYNC{" "}
          {new Date(state.generatedAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
      </div>
      {section === "overview" && (
        <PlatformOverview state={state} portal={portal} />
      )}
      {section === "exchange" && (
        <Exchange
          state={state}
          approve={(id) => dealMutation.mutate(id)}
          pending={dealMutation.isPending}
          error={dealMutation.error?.message}
          canApprove={canApproveDeal}
        />
      )}
      {section === "transactions" && (
        <Transactions
          state={state}
          role={role}
          precheck={(id) => creativeMutation.mutate(id)}
          decide={(id, decision) => approvalMutation.mutate({ id, decision })}
          checkout={(id) => checkoutMutation.mutate(id)}
          activate={(id) => activationMutation.mutate(id)}
          release={(id) => settlementMutation.mutate(id)}
          permissions={{
            canPrecheck: canPrecheckCreative,
            canCheckout,
            canActivate,
            canRelease,
          }}
          pending={
            creativeMutation.isPending ||
            approvalMutation.isPending ||
            checkoutMutation.isPending ||
            activationMutation.isPending ||
            settlementMutation.isPending
          }
          error={
            creativeMutation.error?.message ??
            approvalMutation.error?.message ??
            checkoutMutation.error?.message ??
            activationMutation.error?.message ??
            settlementMutation.error?.message
          }
        />
      )}
      {section === "publisher" && <Publisher state={state} />}
      {section === "edge" && (
        <Edge
          state={state}
          diagnose={(id) => edgeMutation.mutate(id)}
          pending={edgeMutation.isPending}
          canDiagnose={canDiagnoseEdge}
        />
      )}
      {section === "measure" && <Measure state={state} />}
      {section === "commerce" && <Commerce state={state} />}
      {section === "control" && (
        <Control
          state={state}
          toggle={(id) => policyMutation.mutate(id)}
          pending={policyMutation.isPending}
          error={policyMutation.error?.message}
          canManage={canManagePolicy}
        />
      )}
    </div>
  );
}

function PlatformOverview({
  state,
  portal,
}: {
  state: ScreenOSState;
  portal: PortalId | null;
}) {
  const domains: Array<{
    href: string;
    icon: typeof Sparkles;
    name: string;
    metric: string;
    detail: string;
    state: string;
    allowed: PortalId[];
  }> = [
    {
      href: "/planner",
      icon: Sparkles,
      name: "Grid Demand",
      metric: `${state.deals.length} scoped deals`,
      detail: "Objective-led planning and inventory portfolios",
      state: state.deals.length ? "Operational" : "Ready",
      allowed: ["advertiser", "agency", "ai-admin", "admin"],
    },
    {
      href: "/screenos/exchange",
      icon: Layers3,
      name: "Grid Exchange",
      metric: `${state.deals.length} live deals`,
      detail: "Canonical deal, order, fee, and approval state",
      state: "Controlled",
      allowed: [
        "advertiser",
        "agency",
        "publisher",
        "approver",
        "finance",
        "admin",
      ],
    },
    {
      href: "/screenos/transactions",
      icon: ClipboardCheck,
      name: "Grid Transactions",
      metric: `${state.transactions.bookings.length} bookings`,
      detail: "Creative, approvals, checkout, activation, and settlement",
      state: `${state.transactions.approvals.filter((item) => item.status === "Pending").length} pending`,
      allowed: [
        "advertiser",
        "agency",
        "publisher",
        "creative",
        "approver",
        "finance",
        "operations",
        "compliance",
        "admin",
      ],
    },
    {
      href: "/screenos/publisher",
      icon: Store,
      name: "Grid Publisher",
      metric: `${state.publisher.occupancy}% occupancy`,
      detail: "Inventory, yield, availability, and payouts",
      state: state.publisher.assets.length ? "Operational" : "Ready",
      allowed: ["publisher", "finance", "admin"],
    },
    {
      href: "/screenos/edge",
      icon: Cpu,
      name: "Grid Edge",
      metric: `${state.edge.healthy} healthy`,
      detail: "CMS connectors, heartbeat, cache, and diagnostics",
      state: `${state.edge.attention + state.edge.offlineSafe} attention`,
      allowed: ["publisher", "operations", "admin"],
    },
    {
      href: "/screenos/measure",
      icon: ScanLine,
      name: "Grid Measure",
      metric: `${state.measure.evidenceCoverage}% covered`,
      detail: "Evidence ladder with provenance and confidence",
      state: `${state.measure.unresolved} unresolved`,
      allowed: allPortals,
    },
    {
      href: "/screenos/commerce",
      icon: ShoppingBag,
      name: "Grid Commerce",
      metric: money(state.commerce.attributedRevenue),
      detail: "Exposure-to-interaction and outcome journeys",
      state: "Privacy bounded",
      allowed: ["advertiser", "agency", "admin"],
    },
    {
      href: "/screenos/control",
      icon: ShieldCheck,
      name: "Trust & AI Control",
      metric: state.control.autonomy,
      detail: "Executable authority, approval, audit, and kill switch",
      state: `${state.control.policies.length} policies`,
      allowed: ["ai-admin", "admin"],
    },
  ];
  const visibleDomains = domains.filter(
    (domain) => portal && domain.allowed.includes(portal),
  );
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {visibleDomains.map(
        ({ href, icon: Icon, name, metric, detail, state: domainState }) => (
          <Link
            key={name}
            href={href}
            className="group rounded-xl border border-card-border bg-card p-5 shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/30"
          >
            <div className="flex items-center justify-between">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/20 text-primary">
                <Icon size={17} />
              </span>
              <span className="font-mono text-[9px] uppercase text-emerald-700 dark:text-emerald-300">
                {domainState}
              </span>
            </div>
            <h2 className="mt-5 text-[15px] font-extrabold">{name}</h2>
            <div className="mt-2 font-mono text-[22px] tracking-[-.06em]">
              {metric}
            </div>
            <p className="mt-2 text-[10px] leading-5 text-muted-foreground">
              {detail}
            </p>
            <div className="mt-4 flex items-center gap-1 text-[10px] font-bold text-primary">
              Open domain{" "}
              <ArrowRight
                size={13}
                className="transition-transform group-hover:translate-x-1"
              />
            </div>
          </Link>
        ),
      )}
    </div>
  );
}

function Exchange({
  state,
  approve,
  pending,
  error,
  canApprove,
}: {
  state: ScreenOSState;
  approve: (id: string) => void;
  pending: boolean;
  error?: string;
  canApprove: boolean;
}) {
  const primaryDeal = state.deals[0];
  const feeRows = primaryDeal
    ? [
        ["Media cost", money(primaryDeal.mediaCost)],
        ["Platform fee", money(primaryDeal.platformFee)],
        ["Measurement / data", money(primaryDeal.dataFees)],
        ["Payment / tax", "At checkout"],
        ["Current total", money(primaryDeal.amount)],
      ]
    : [
        ["Media cost", "—"],
        ["Platform fee", "—"],
        ["Measurement / data", "—"],
        ["Payment / tax", "—"],
        ["Current total", "—"],
      ];
  return (
    <div className="space-y-5">
      <Intro
        eyebrow="Exchange & trading"
        title="Deterministic transaction state"
        description="Models can recommend a deal. Policy and named approvers authorize reservation, payment, and activation."
      />
      <div className="grid gap-4 lg:grid-cols-[1.25fr_.75fr]">
        <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
          <Header
            label="Canonical deals"
            count={`${state.deals.length} active`}
          />
          {state.deals.length ? (
            state.deals.map((deal) => (
              <DealRow
                key={deal.id}
                deal={deal}
                onApprove={() => approve(deal.id)}
                pending={pending}
                canApprove={canApprove}
              />
            ))
          ) : (
            <EmptyCollection
              title="No deals in this organization scope"
              detail="A deal appears here only when your verified organization is the buyer, assigned agency, publisher, or ORKIVA operator."
            />
          )}
        </section>
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
          <SmallTitle eyebrow="Order state machine" title="What can transact" />
          <div className="space-y-3">
            {state.orders.length ? (
              state.orders.map((order) => (
                <div
                  key={order.id}
                  className="rounded-lg border border-border p-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10px]">{order.id}</span>
                    <Pill value={order.state} />
                  </div>
                  <div className="mt-3 font-mono text-[17px]">
                    {money(order.amount)}
                  </div>
                  <div className="mt-2 space-y-1 text-[9px] text-muted-foreground">
                    <div>Payment · {order.payment}</div>
                    <div>Activation · {order.activation}</div>
                    <div>Reservation · {order.reservationExpires}</div>
                  </div>
                </div>
              ))
            ) : (
              <EmptyCollection
                title="No eligible orders"
                detail="Orders remain hidden until they belong to this workspace relationship."
                compact
              />
            )}
          </div>
        </section>
      </div>
      {error && <InlineError message={error} />}
      <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
        <SmallTitle
          eyebrow="Fee transparency"
          title={primaryDeal ? primaryDeal.name : "No scoped transaction"}
          inverse
        />
        <div className="mt-5 grid gap-3 sm:grid-cols-5">
          {feeRows.map(([label, value]) => (
            <div
              key={label}
              className="rounded-lg border border-sidebar-border bg-sidebar-accent/40 p-3"
            >
              <div className="font-mono text-[9px] uppercase text-sidebar-foreground/45">
                {label}
              </div>
              <div className="mt-2 font-mono text-[13px] text-sidebar-primary">
                {value}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function DealRow({
  deal,
  onApprove,
  pending,
  canApprove,
}: {
  deal: Deal;
  onApprove: () => void;
  pending: boolean;
  canApprove: boolean;
}) {
  return (
    <div className="border-t border-border px-4 py-4 first:border-0 md:px-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-bold">{deal.name}</span>
            <Pill value={deal.status} />
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {deal.type} · {deal.inventory} screens · {deal.publisher}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="font-mono text-[13px]">{money(deal.amount)}</div>
            <div className="text-[9px] text-muted-foreground">
              {deal.evidenceScope}
            </div>
          </div>
          {deal.approvalRequired && (
            <button
              onClick={onApprove}
              disabled={pending || !canApprove}
              data-testid={`button-approve-deal-${deal.id}`}
              title={
                canApprove
                  ? "Approve reservation"
                  : "Campaign Manager, Client Approver, or ORKIVA Admin required"
              }
              className="rounded-lg bg-primary px-3 py-2 text-[10px] font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-45"
            >
              {canApprove ? "Approve reservation" : "Approval role required"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Transactions({
  state,
  role,
  precheck,
  decide,
  checkout,
  activate,
  release,
  permissions,
  pending,
  error,
}: {
  state: ScreenOSState;
  role: string;
  precheck: (id: string) => void;
  decide: (id: string, decision: "Approved" | "Rejected") => void;
  checkout: (id: string) => void;
  activate: (id: string) => void;
  release: (id: string) => void;
  permissions: {
    canPrecheck: boolean;
    canCheckout: boolean;
    canActivate: boolean;
    canRelease: boolean;
  };
  pending: boolean;
  error?: string;
}) {
  const { transactions } = state;
  const checkoutOrder = state.orders[0];
  const checkoutDeal = checkoutOrder
    ? state.deals.find((deal) => deal.id === checkoutOrder.dealId)
    : undefined;
  return (
    <div className="space-y-5">
      <Intro
        eyebrow="Creative → approval → checkout → activation → settlement"
        title="One controlled transaction path"
        description="Each transition has explicit prerequisites, an authorized role, a deterministic result, and an audit event. Reference payment and settlement never move real funds."
      />
      <div className="grid gap-2 sm:grid-cols-5">
        {[
          [Palette, "Creative"],
          [ClipboardCheck, "Approvals"],
          [CreditCard, "Checkout"],
          [PlayCircle, "Activation"],
          [Banknote, "Settlement"],
        ].map(([Icon, label], index) => {
          const FlowIcon = Icon as typeof Palette;
          return (
            <div
              key={label as string}
              className="relative rounded-lg border border-border bg-card p-3"
            >
              <FlowIcon size={15} className="text-primary" />
              <div className="mt-2 text-[10px] font-bold">
                {index + 1}. {label as string}
              </div>
              {index < 4 && (
                <ChevronRight
                  size={13}
                  className="absolute -right-2 top-1/2 z-10 hidden -translate-y-1/2 text-muted-foreground sm:block"
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.08fr_.92fr]">
        <div className="space-y-5">
          <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
            <Header
              label="Creative readiness"
              count={`${transactions.creatives.length} records`}
            />
            {transactions.creatives.length ? (
              transactions.creatives.map((item) => (
                <CreativeRow
                  key={item.id}
                  item={item}
                  run={() => precheck(item.id)}
                  allowed={permissions.canPrecheck}
                  pending={pending}
                />
              ))
            ) : (
              <EmptyCollection
                title="No scoped creatives"
                detail="Creative records appear after a campaign or deal is connected to this organization."
              />
            )}
          </section>
          <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
            <Header
              label="Approval queue"
              count={`${transactions.approvals.filter((item) => item.status === "Pending").length} pending`}
            />
            {transactions.approvals.length ? (
              transactions.approvals.map((item) => (
                <ApprovalRow
                  key={item.id}
                  item={item}
                  role={role}
                  decide={(decision) => decide(item.id, decision)}
                  pending={pending}
                />
              ))
            ) : (
              <EmptyCollection
                title="No approvals assigned"
                detail="This queue only exposes approvals connected to your organization and role."
              />
            )}
          </section>
        </div>
        <div className="space-y-5">
          <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground shadow-sm">
            <SmallTitle
              eyebrow="Checkout composition"
              title={
                checkoutDeal?.name ?? checkoutOrder?.id ?? "No eligible order"
              }
              inverse
            />
            <div className="mt-5 space-y-2">
              {[
                ["Media cost", transactions.checkout.mediaCost],
                ["Platform fee", transactions.checkout.platformFee],
                ["Measurement fees", transactions.checkout.measurementFees],
                ["Tax", transactions.checkout.tax],
              ].map(([label, value]) => (
                <div
                  key={label as string}
                  className="flex items-center justify-between text-[10px]"
                >
                  <span className="text-sidebar-foreground/55">
                    {label as string}
                  </span>
                  <span className="font-mono">
                    {checkoutOrder ? money(value as number) : "—"}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-sidebar-border pt-4">
              <span className="text-[11px] font-bold">Total authorization</span>
              <span className="font-mono text-[18px] text-sidebar-primary">
                {checkoutOrder ? money(transactions.checkout.total) : "—"}
              </span>
            </div>
            <button
              onClick={() => checkoutOrder && checkout(checkoutOrder.id)}
              disabled={pending || !permissions.canCheckout || !checkoutOrder}
              data-testid="button-checkout-order"
              className="mt-5 w-full rounded-lg bg-sidebar-primary px-4 py-2.5 text-[10px] font-bold text-sidebar-primary-foreground disabled:cursor-not-allowed disabled:opacity-45"
            >
              {!checkoutOrder
                ? "No eligible order in scope"
                : permissions.canCheckout
                  ? "Authorize checkout"
                  : "Campaign or approver role required"}
            </button>
            <p className="mt-3 text-[9px] leading-4 text-sidebar-foreground/45">
              {transactions.checkout.paymentMode}. No payment credentials or
              real funds are used.
            </p>
          </section>
          <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
            <Header
              label="Bookings & activation"
              count={`${transactions.bookings.length} bookings`}
            />
            {transactions.bookings.length ? (
              transactions.bookings.map((item) => (
                <BookingRow
                  key={item.id}
                  item={item}
                  activate={() => activate(item.id)}
                  allowed={permissions.canActivate}
                  pending={pending}
                />
              ))
            ) : (
              <EmptyCollection
                title="No bookings in scope"
                detail="Confirmed orders become controlled activation records here."
              />
            )}
          </section>
        </div>
      </div>
      <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
        <Header label="Publisher settlement" count="Evidence-gated" />
        {transactions.settlements.length ? (
          transactions.settlements.map((item) => (
            <SettlementRow
              key={item.id}
              item={item}
              release={() => release(item.id)}
              allowed={permissions.canRelease}
              pending={pending}
            />
          ))
        ) : (
          <EmptyCollection
            title="No settlements in scope"
            detail="Settlement appears only for authorized publisher and finance relationships after evidence reconciliation."
          />
        )}
      </section>
      {error && <InlineError message={error} />}
    </div>
  );
}
function CreativeRow({
  item,
  run,
  allowed,
  pending,
}: {
  item: CreativeRecord;
  run: () => void;
  allowed: boolean;
  pending: boolean;
}) {
  return (
    <div className="grid gap-3 border-t border-border px-4 py-4 first:border-0 md:grid-cols-[1.1fr_.6fr_.65fr_auto] md:items-center md:px-5">
      <div>
        <div className="text-[11px] font-bold">{item.name}</div>
        <div className="mt-1 text-[9px] text-muted-foreground">
          {item.locale} · {item.format} · {item.checksum}
        </div>
      </div>
      <div>
        <Pill value={item.aiPrecheck} />
        <div className="mt-1 font-mono text-[9px] text-muted-foreground">
          AI score {item.aiScore}
        </div>
      </div>
      <div>
        <div className="text-[10px] font-bold">
          Publisher · {item.publisherApproval}
        </div>
        <div className="mt-1 text-[9px] text-muted-foreground">
          {item.compliance}
        </div>
      </div>
      <button
        onClick={run}
        disabled={pending || !allowed}
        data-testid={`button-precheck-${item.id}`}
        className="rounded-lg border border-border px-3 py-2 text-[10px] font-bold hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-45"
      >
        {allowed ? "Run pre-check" : "Creative role required"}
      </button>
    </div>
  );
}
function ApprovalRow({
  item,
  role,
  decide,
  pending,
}: {
  item: ApprovalTask;
  role: string;
  decide: (decision: "Approved" | "Rejected") => void;
  pending: boolean;
}) {
  const allowed = role === item.requiredRole || role === "ORKIVA Admin";
  return (
    <div className="grid gap-3 border-t border-border px-4 py-4 first:border-0 md:grid-cols-[1fr_.7fr_.5fr_auto] md:items-center md:px-5">
      <div>
        <div className="text-[11px] font-bold">{item.subject}</div>
        <div className="mt-1 text-[9px] text-muted-foreground">
          {item.kind} · {item.reason}
        </div>
      </div>
      <div>
        <div className="text-[10px] font-bold">{item.assignee}</div>
        <div className="mt-1 text-[9px] text-muted-foreground">
          requires {item.requiredRole}
        </div>
      </div>
      <div>
        <Pill value={item.status} />
        <div className="mt-1 text-[9px] text-muted-foreground">{item.due}</div>
      </div>
      {item.status === "Pending" ? (
        <div className="flex gap-1.5">
          <button
            onClick={() => decide("Rejected")}
            disabled={pending || !allowed}
            data-testid={`button-reject-${item.id}`}
            className="rounded-md border border-border px-2.5 py-2 text-[9px] font-bold text-muted-foreground disabled:opacity-40"
          >
            Reject
          </button>
          <button
            onClick={() => decide("Approved")}
            disabled={pending || !allowed}
            data-testid={`button-approve-${item.id}`}
            className="rounded-md bg-primary px-2.5 py-2 text-[9px] font-bold text-primary-foreground disabled:opacity-40"
          >
            {allowed ? "Approve" : "Role required"}
          </button>
        </div>
      ) : (
        <Check size={15} className="text-emerald-600" />
      )}
    </div>
  );
}
function BookingRow({
  item,
  activate,
  allowed,
  pending,
}: {
  item: Booking;
  activate: () => void;
  allowed: boolean;
  pending: boolean;
}) {
  return (
    <div className="border-t border-border px-4 py-4 first:border-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-bold">{item.publisher}</div>
          <div className="mt-1 text-[9px] text-muted-foreground">
            {item.slots} slots · {item.start} – {item.end}
          </div>
        </div>
        <Pill value={item.status} />
      </div>
      <div className="mt-3 flex items-center justify-between">
        <div className="text-[9px] text-muted-foreground">
          {item.evidence} · {item.activation}
        </div>
        {item.status === "Confirmed" && (
          <button
            onClick={activate}
            disabled={pending || !allowed}
            data-testid={`button-activate-${item.id}`}
            className="rounded-md border border-border px-2.5 py-2 text-[9px] font-bold disabled:opacity-40"
          >
            {allowed ? "Activate" : "NOC role required"}
          </button>
        )}
      </div>
    </div>
  );
}
function SettlementRow({
  item,
  release,
  allowed,
  pending,
}: {
  item: Settlement;
  release: () => void;
  allowed: boolean;
  pending: boolean;
}) {
  return (
    <div className="grid gap-3 border-t border-border px-4 py-4 first:border-0 md:grid-cols-[1fr_.55fr_.55fr_.55fr_auto] md:items-center md:px-5">
      <div>
        <div className="text-[11px] font-bold">{item.publisher}</div>
        <div className="mt-1 font-mono text-[9px] text-muted-foreground">
          {item.id} · {item.due}
        </div>
      </div>
      <div>
        <div className="font-mono text-[12px]">{money(item.gross)}</div>
        <div className="text-[9px] text-muted-foreground">gross media</div>
      </div>
      <div>
        <div className="font-mono text-[12px]">
          {money(item.platformFee + item.measurementFee)}
        </div>
        <div className="text-[9px] text-muted-foreground">fees</div>
      </div>
      <div>
        <div className="font-mono text-[12px] text-primary">
          {money(item.net)}
        </div>
        <div className="text-[9px] text-muted-foreground">publisher net</div>
      </div>
      <div className="flex items-center gap-2">
        <Pill value={item.status} />
        {item.status === "Ready" && (
          <button
            onClick={release}
            disabled={pending || !allowed}
            data-testid={`button-release-${item.id}`}
            className="rounded-md bg-primary px-2.5 py-2 text-[9px] font-bold text-primary-foreground disabled:opacity-40"
          >
            {allowed ? "Release settlement" : "Finance role required"}
          </button>
        )}
      </div>
    </div>
  );
}

function Publisher({ state }: { state: ScreenOSState }) {
  return (
    <div className="space-y-5">
      <Intro
        eyebrow="Publisher OS / revenue"
        title="Every screen is a trusted revenue object"
        description="Inventory, availability, floor pricing, bookings, evidence, and payout state remain linked to the Screen Passport."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon={CircleDollarSign}
          label="Projected revenue"
          value={money(state.publisher.projectedRevenue)}
        />
        <Kpi
          icon={Gauge}
          label="Occupancy"
          value={`${state.publisher.occupancy}%`}
        />
        <Kpi
          icon={TrendingUp}
          label="Fill rate"
          value={`${state.publisher.fillRate}%`}
        />
        <Kpi
          icon={CircleDollarSign}
          label="Payout due"
          value={money(state.publisher.payoutDue)}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.3fr_.7fr]">
        <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
          <Header
            label="Publisher inventory"
            count={`${state.publisher.assets.length} passports`}
          />
          {state.publisher.assets.length ? (
            state.publisher.assets.map((asset) => (
              <PublisherAssetRow key={asset.id} asset={asset} />
            ))
          ) : (
            <EmptyCollection
              title="No publisher assets in scope"
              detail="Only passports owned by this publisher organization are visible."
            />
          )}
        </section>
        <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
          <SmallTitle
            eyebrow="Revenue Autopilot"
            title="Controlled opportunities"
            inverse
          />
          <div className="mt-5 space-y-3">
            {state.publisher.assets.length ? (
              state.publisher.opportunities.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 p-4"
                >
                  <div className="flex items-start gap-2">
                    <Sparkles
                      size={15}
                      className="mt-0.5 shrink-0 text-sidebar-primary"
                    />
                    <div>
                      <div className="text-[11px] font-bold">{item.title}</div>
                      <div className="mt-2 font-mono text-[13px] text-sidebar-primary">
                        {item.impact}
                      </div>
                      <div className="mt-2 text-[9px] leading-4 text-sidebar-foreground/55">
                        {item.confidence}% confidence · {item.boundary}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            ) : (
              <p className="text-[10px] leading-5 text-sidebar-foreground/55">
                Revenue recommendations stay unavailable until this organization
                owns a verified Screen Passport.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
function PublisherAssetRow({ asset }: { asset: PublisherAsset }) {
  return (
    <div className="grid gap-3 border-t border-border px-4 py-4 first:border-0 md:grid-cols-[1.2fr_.6fr_.6fr_.6fr] md:items-center md:px-5">
      <div>
        <Link
          href={`/screenos/publisher/assets/${asset.id}`}
          className="text-[11px] font-bold hover:text-primary"
        >
          {asset.name}
        </Link>
        <div className="mt-1 text-[9px] text-muted-foreground">
          {asset.network} · passport {asset.passport}
        </div>
      </div>
      <div>
        <div className="font-mono text-[12px]">{asset.occupancy}%</div>
        <div className="text-[9px] text-muted-foreground">occupancy</div>
      </div>
      <div>
        <div className="font-mono text-[12px]">{money(asset.revenue)}</div>
        <div className="text-[9px] text-muted-foreground">projected</div>
      </div>
      <div>
        <div className="font-mono text-[12px]">AED {asset.floor}</div>
        <div className="text-[9px] text-muted-foreground">publisher floor</div>
      </div>
    </div>
  );
}

function Edge({
  state,
  diagnose,
  pending,
  canDiagnose,
}: {
  state: ScreenOSState;
  diagnose: (id: string) => void;
  pending: boolean;
  canDiagnose: boolean;
}) {
  return (
    <div className="space-y-5">
      <Intro
        eyebrow="Edge / CMS operations"
        title="The physical layer stays observable"
        description="Heartbeat, cached playback, connector state, diagnostics, and remote actions remain distinct from campaign delivery claims."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon={HeartPulse}
          label="Healthy"
          value={String(state.edge.healthy)}
        />
        <Kpi
          icon={CircleAlert}
          label="Attention"
          value={String(state.edge.attention)}
        />
        <Kpi
          icon={WifiOff}
          label="Offline safe"
          value={String(state.edge.offlineSafe)}
        />
        <Kpi
          icon={Activity}
          label="Commands pending"
          value={String(state.edge.commandsPending)}
        />
      </div>
      <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
        <Header label="Connected nodes" count="Live telemetry" />
        {state.edge.nodes.length ? (
          state.edge.nodes.map((node) => (
            <EdgeRow
              key={node.id}
              node={node}
              diagnose={() => diagnose(node.id)}
              pending={pending}
              canDiagnose={canDiagnose}
            />
          ))
        ) : (
          <EmptyCollection
            title="No edge nodes in scope"
            detail="Device telemetry is restricted to the owning publisher or ORKIVA operations."
          />
        )}
      </section>
    </div>
  );
}
function EdgeRow({
  node,
  diagnose,
  pending,
  canDiagnose,
}: {
  node: EdgeNode;
  diagnose: () => void;
  pending: boolean;
  canDiagnose: boolean;
}) {
  return (
    <div className="grid gap-3 border-t border-border px-4 py-4 first:border-0 lg:grid-cols-[1.1fr_.8fr_.5fr_.5fr_.7fr_auto] lg:items-center lg:px-5">
      <div>
        <div className="text-[11px] font-bold">{node.asset}</div>
        <div className="mt-1 font-mono text-[9px] text-muted-foreground">
          {node.id}
        </div>
      </div>
      <div>
        <div className="text-[10px] font-bold">{node.cms}</div>
        <div className="mt-1 text-[9px] text-muted-foreground">
          {node.firmware}
        </div>
      </div>
      <div>
        <Pill value={node.status} />
        <div className="mt-1 text-[9px] text-muted-foreground">
          {node.heartbeat}
        </div>
      </div>
      <div>
        <div className="font-mono text-[12px]">{node.uptime}%</div>
        <div className="text-[9px] text-muted-foreground">uptime</div>
      </div>
      <div>
        <div className="font-mono text-[12px]">{node.cache}%</div>
        <div className="text-[9px] text-muted-foreground">
          cache · {node.nextAction}
        </div>
      </div>
      <button
        onClick={diagnose}
        disabled={pending || !canDiagnose}
        data-testid={`button-diagnose-${node.id}`}
        title={
          canDiagnose
            ? "Queue diagnostics"
            : "Operations / NOC or ORKIVA Admin required"
        }
        className="rounded-lg border border-border px-3 py-2 text-[10px] font-bold hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-45"
      >
        {canDiagnose ? "Diagnose" : "NOC role required"}
      </button>
    </div>
  );
}

function Measure({ state }: { state: ScreenOSState }) {
  return (
    <div className="space-y-5">
      <Intro
        eyebrow="Measure / evidence graph"
        title="A play is not an impression"
        description="Each evidence layer carries its own provider, methodology, provenance, freshness, and confidence."
      />
      <div className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]">
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
          <SmallTitle
            eyebrow="Evidence ladder"
            title="Observed first, modeled second"
          />
          <div className="mt-5 space-y-2">
            {state.measure.ladder.map((item) => (
              <EvidenceRow key={item.level} item={item} />
            ))}
          </div>
        </section>
        <aside className="space-y-5">
          <section className="scanline rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
            <div className="font-mono text-[9px] uppercase tracking-[.16em] text-sidebar-primary">
              Coverage
            </div>
            <div className="mt-2 font-mono text-[47px] tracking-[-.1em] text-sidebar-primary">
              {state.measure.evidenceCoverage}%
            </div>
            <div className="mt-4 h-1.5 rounded-full bg-sidebar-foreground/10">
              <div
                className="h-full rounded-full bg-sidebar-primary"
                style={{ width: `${state.measure.evidenceCoverage}%` }}
              />
            </div>
            <p className="mt-4 text-[10px] leading-5 text-sidebar-foreground/55">
              {state.measure.unresolved} evidence items require reconciliation.
              Higher-level outcomes never overwrite lower-level playback facts.
            </p>
          </section>
          <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
            <SmallTitle
              eyebrow="Method boundary"
              title="How to read these claims"
            />
            <p className="mt-3 text-[10px] leading-5 text-muted-foreground">
              Verified and observed values come from direct events. Modeled and
              directional values remain estimates with explicit confidence and
              methodology.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
function EvidenceRow({ item }: { item: EvidenceLevel }) {
  return (
    <details className="group rounded-lg border border-border bg-secondary/25 p-3">
      <summary className="flex cursor-pointer list-none items-center gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-[10px] text-primary-foreground">
          {item.level}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-bold">{item.name}</div>
          <div className="mt-0.5 text-[9px] text-muted-foreground">
            {item.provider} · {item.freshness}
          </div>
        </div>
        <div className="text-right">
          <div className="font-mono text-[11px]">{item.value}</div>
          <div className="mt-0.5 font-mono text-[9px] text-emerald-700 dark:text-emerald-300">
            {item.confidence}% · {item.status}
          </div>
        </div>
        <ChevronRight
          size={13}
          className="text-muted-foreground transition-transform group-open:rotate-90"
        />
      </summary>
      <div className="ml-10 mt-3 border-t border-border pt-3 text-[10px] leading-5 text-muted-foreground">
        Methodology: {item.methodology}
      </div>
    </details>
  );
}

function Commerce({ state }: { state: ScreenOSState }) {
  return (
    <div className="space-y-5">
      <Intro
        eyebrow="Commerce / engagement"
        title="From exposure to a consented action"
        description="QR, NFC, WebAR, landing, conversion, and revenue events remain connected without requiring persistent person-level identity."
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi
          icon={Zap}
          label="Interactions"
          value={compact(state.commerce.interactions)}
        />
        <Kpi
          icon={ShoppingBag}
          label="Conversions"
          value={String(state.commerce.conversions)}
        />
        <Kpi
          icon={CircleDollarSign}
          label="Attributed revenue"
          value={money(state.commerce.attributedRevenue)}
        />
      </div>
      <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
        <Header
          label="Physical-to-digital journeys"
          count={`${state.commerce.journeys.length} active`}
        />
        {state.commerce.journeys.length ? (
          state.commerce.journeys.map((journey) => (
            <CommerceRow key={journey.id} journey={journey} />
          ))
        ) : (
          <EmptyCollection
            title="No commerce journeys in scope"
            detail="Journey data is visible only to the authorized campaign, agency, and ORKIVA operating relationship."
          />
        )}
      </section>
      <section className="rounded-xl border border-primary/20 bg-accent/10 p-4">
        <div className="flex gap-3">
          <ShieldCheck size={17} className="mt-0.5 shrink-0 text-primary" />
          <div>
            <div className="text-[11px] font-bold">Minimal-Use boundary</div>
            <p className="mt-1 text-[10px] leading-5 text-muted-foreground">
              Use the minimum identity, data, sharing, retention, and autonomous
              authority required for the campaign purpose. Sensitive inference
              and biometric recognition are not enabled.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
function CommerceRow({ journey }: { journey: CommerceJourney }) {
  const stages = [
    ["Interactions", journey.interactions],
    ["Landing", journey.landing],
    ["Conversions", journey.conversions],
  ] as const;
  return (
    <div className="border-t border-border px-4 py-4 first:border-0 md:px-5">
      <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold">{journey.name}</span>
            <Pill value={journey.status} />
          </div>
          <div className="mt-1 text-[9px] text-muted-foreground">
            {journey.entry} · {journey.privacy}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-5">
          {stages.map(([label, value], index) => (
            <div key={label} className="flex items-center gap-3">
              <div>
                <div className="font-mono text-[12px]">
                  {value.toLocaleString()}
                </div>
                <div className="text-[9px] text-muted-foreground">{label}</div>
              </div>
              {index < stages.length - 1 && (
                <ChevronRight size={13} className="text-border" />
              )}
            </div>
          ))}
          <div>
            <div className="font-mono text-[12px]">
              {money(journey.revenue)}
            </div>
            <div className="text-[9px] text-muted-foreground">Revenue</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Control({
  state,
  toggle,
  pending,
  error,
  canManage,
}: {
  state: ScreenOSState;
  toggle: (id: string) => void;
  pending: boolean;
  error?: string;
  canManage: boolean;
}) {
  return (
    <div className="space-y-5">
      <Intro
        eyebrow="Trust & AI control plane"
        title="Models reason. Policy authorizes."
        description="Autonomy, authority, confidence, financial limits, data use, approvals, and reversible actions are explicit operating controls."
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi icon={Bot} label="Autonomy" value={state.control.autonomy} />
        <Kpi
          icon={ShieldCheck}
          label="Kill switch"
          value={state.control.killSwitch}
        />
        <Kpi
          icon={FileCheck2}
          label="Audit events"
          value={String(state.control.audit.length)}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.15fr_.85fr]">
        <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
          <Header
            label="Executable policy"
            count={`${state.control.policies.filter((policy) => policy.enabled).length} enabled`}
          />
          {state.control.policies.map((policy) => (
            <PolicyRow
              key={policy.id}
              policy={policy}
              toggle={() => toggle(policy.id)}
              pending={pending}
              canManage={canManage}
            />
          ))}
        </section>
        <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
          <SmallTitle
            eyebrow="Authority ledger"
            title="Recent decisions"
            inverse
          />
          <div className="mt-5 space-y-1">
            {state.control.audit.map((item) => (
              <AuditRow key={item.id} item={item} />
            ))}
          </div>
        </section>
      </div>
      {error && <InlineError message={error} />}
    </div>
  );
}
function PolicyRow({
  policy,
  toggle,
  pending,
  canManage,
}: {
  policy: Policy;
  toggle: () => void;
  pending: boolean;
  canManage: boolean;
}) {
  const locked = policy.risk === "Critical";
  const disabled = pending || locked || !canManage;
  return (
    <div className="grid gap-3 border-t border-border px-4 py-4 first:border-0 md:grid-cols-[1fr_.7fr_.7fr_auto] md:items-center md:px-5">
      <div>
        <div className="flex items-center gap-2 text-[11px] font-bold">
          {policy.name}
          {locked && <LockKeyhole size={12} className="text-destructive" />}
        </div>
        <div className="mt-1 text-[9px] text-muted-foreground">
          {policy.mode} · {policy.lastChange}
        </div>
      </div>
      <div>
        <div className="text-[10px] font-bold">{policy.limit}</div>
        <div className="text-[9px] text-muted-foreground">limit</div>
      </div>
      <div>
        <div className="text-[10px] font-bold">{policy.approval}</div>
        <div className="text-[9px] text-muted-foreground">approval</div>
      </div>
      <button
        onClick={toggle}
        disabled={disabled}
        aria-pressed={policy.enabled}
        data-testid={`button-policy-${policy.id}`}
        title={
          locked
            ? "Critical policy requires owner reauthentication"
            : canManage
              ? "Change policy"
              : "AI Administrator or ORKIVA Admin required"
        }
        className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-[10px] font-bold disabled:cursor-not-allowed disabled:opacity-45"
      >
        {policy.enabled ? (
          <ToggleRight size={17} className="text-emerald-600" />
        ) : (
          <ToggleLeft size={17} />
        )}{" "}
        {locked
          ? "Owner only"
          : !canManage
            ? "Admin role required"
            : policy.enabled
              ? "Enabled"
              : "Disabled"}
      </button>
    </div>
  );
}
function AuditRow({ item }: { item: AuditEvent }) {
  return (
    <div className="border-b border-sidebar-border py-3 last:border-0">
      <div className="flex items-start justify-between gap-2">
        <div className="text-[10px] font-bold">{item.action}</div>
        <span className="shrink-0 font-mono text-[8px] text-sidebar-foreground/40">
          {item.time}
        </span>
      </div>
      <div className="mt-1 text-[9px] text-sidebar-foreground/50">
        {item.actor} · {item.authority}
      </div>
      <div className="mt-2 flex items-center justify-between">
        <span className="font-mono text-[9px] text-sidebar-primary">
          {item.result}
        </span>
        <span className="text-[8px] text-sidebar-foreground/40">
          {item.reversible ? "Reversible" : "Final event"}
        </span>
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="flex min-h-[65vh] flex-col items-center justify-center text-center">
      <Loader2 size={25} className="animate-spin text-primary" />
      <div className="mt-4 text-[13px] font-bold">
        Reading ScreenOS control state
      </div>
      <div className="mt-1 text-[10px] text-muted-foreground">
        Deals, edge telemetry, evidence, and policy are being reconciled.
      </div>
    </div>
  );
}
function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-[65vh] flex-col items-center justify-center text-center">
      <CircleAlert size={25} className="text-destructive" />
      <div className="mt-4 text-[13px] font-bold">
        ScreenOS state is unavailable
      </div>
      <div className="mt-1 text-[10px] text-muted-foreground">
        No action was executed. Restore the API connection and retry.
      </div>
      <button
        onClick={onRetry}
        className="mt-4 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground"
      >
        Retry
      </button>
    </div>
  );
}
function Signal({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Network;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <Icon size={14} className="text-sidebar-primary" />
      <span className="text-[9px] text-sidebar-foreground/50">{label}</span>
      <span className="font-mono text-[10px] text-sidebar-primary">
        {value}
      </span>
    </div>
  );
}
function Intro({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div>
      <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
        {eyebrow}
      </div>
      <h2 className="mt-1 text-[22px] font-extrabold tracking-[-.04em]">
        {title}
      </h2>
      <p className="mt-2 max-w-3xl text-[11px] leading-5 text-muted-foreground">
        {description}
      </p>
    </div>
  );
}
function Header({ label, count }: { label: string; count: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/30 px-4 py-3 md:px-5">
      <span className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">
        {label}
      </span>
      <span className="ml-auto font-mono text-[9px] text-primary">{count}</span>
      {label === "Publisher inventory" && (
        <Link
          href="/screenos/publisher/assets/new"
          data-testid="link-create-publisher-asset"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-[9px] font-bold normal-case text-primary-foreground"
        >
          Add asset <ArrowRight size={11} />
        </Link>
      )}
    </div>
  );
}
function SmallTitle({
  eyebrow,
  title,
  inverse = false,
}: {
  eyebrow: string;
  title: string;
  inverse?: boolean;
}) {
  return (
    <div>
      <div
        className={cn(
          "font-mono text-[9px] uppercase tracking-[.16em]",
          inverse ? "text-sidebar-primary" : "text-muted-foreground",
        )}
      >
        {eyebrow}
      </div>
      <h3
        className={cn(
          "mt-1 text-[15px] font-extrabold",
          inverse && "text-sidebar-foreground",
        )}
      >
        {title}
      </h3>
    </div>
  );
}
function Pill({ value }: { value: string }) {
  const positive =
    /live|active|approved|reserved|healthy|verified|observed|armed/i.test(
      value,
    );
  const caution = /pending|attention|modeled|measuring|awaiting/i.test(value);
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-1 font-mono text-[8px] uppercase tracking-[.08em]",
        positive
          ? "border-emerald-600/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : caution
            ? "border-amber-600/20 bg-amber-500/10 text-amber-800 dark:text-amber-200"
            : "border-border bg-secondary text-muted-foreground",
      )}
    >
      {value}
    </span>
  );
}
function Kpi({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Gauge;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-card-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-mono text-[9px] uppercase tracking-[.13em] text-muted-foreground">
          {label}
        </span>
        <Icon size={15} className="text-primary" />
      </div>
      <div className="mt-4 font-mono text-[24px] tracking-[-.07em]">
        {value}
      </div>
    </div>
  );
}
function EmptyCollection({
  title,
  detail,
  compact = false,
}: {
  title: string;
  detail: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-start justify-center px-5 text-left",
        compact ? "py-5" : "min-h-32 py-7",
      )}
    >
      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-secondary/45 text-primary">
        <ShieldCheck size={15} />
      </div>
      <div className="mt-3 text-[11px] font-bold">{title}</div>
      <p className="mt-1 max-w-xl text-[9px] leading-4 text-muted-foreground">
        {detail}
      </p>
    </div>
  );
}
function InlineError({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-[10px] text-destructive"
    >
      {message}
    </div>
  );
}
