import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Banknote,
  Building2,
  CircleAlert,
  CircleDollarSign,
  CreditCard,
  FileText,
  Landmark,
  Loader2,
  ReceiptText,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import { Link } from "wouter";
import { getScreenOS } from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";

const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");
const money = (value: number) => `AED ${value.toLocaleString("en-AE")}`;

export function Finance() {
  const { role } = useWorkspace();
  const [view, setView] = useState<"advertiser" | "publisher">("advertiser");
  const stateQuery = useQuery({
    queryKey: ["screenos", role],
    queryFn: getScreenOS,
  });
  const state = stateQuery.data;
  if (stateQuery.isLoading)
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-primary" />
      </div>
    );
  if (!state)
    return (
      <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-5 text-[10px] text-destructive">
        Finance state is unavailable.
      </div>
    );
  const checkout = state.transactions.checkout;
  const released = state.transactions.settlements
    .filter((item) => item.status === "Released")
    .reduce((sum, item) => sum + item.net, 0);
  const ready = state.transactions.settlements
    .filter((item) => item.status === "Ready")
    .reduce((sum, item) => sum + item.net, 0);

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
            Finance & billing / F-001 - F-025
          </div>
          <h1 className="mt-2 text-[clamp(30px,4vw,48px)] font-extrabold tracking-[-.06em]">
            Every dirham stays explainable.
          </h1>
          <p className="mt-3 max-w-3xl text-[11px] leading-5 text-muted-foreground">
            Advertiser cost, platform economics, measurement fees, tax,
            publisher net, evidence reconciliation, and payout state remain
            separate and visible.
          </p>
        </div>
        <div className="flex gap-2 rounded-xl border border-border bg-card p-1.5">
          <button
            onClick={() => setView("advertiser")}
            className={cn(
              "rounded-lg px-4 py-2 text-[10px] font-bold",
              view === "advertiser"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground",
            )}
          >
            Advertiser
          </button>
          <button
            onClick={() => setView("publisher")}
            className={cn(
              "rounded-lg px-4 py-2 text-[10px] font-bold",
              view === "publisher"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground",
            )}
          >
            Publisher
          </button>
        </div>
      </header>
      <div className="flex gap-3 rounded-xl border border-sky-600/20 bg-sky-500/10 p-4 text-[10px] leading-5 text-sky-900 dark:text-sky-200">
        <ShieldCheck size={16} className="shrink-0" />
        <span>
          <b>Finance control boundary.</b> Payment authorization and settlement
          release are governed locally, but no bank, card, invoice, tax, or
          payout provider is connected and no money is transferred.
        </span>
      </div>
      {view === "advertiser" ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              icon={WalletCards}
              label="Order total"
              value={money(checkout.total)}
            />
            <Metric
              icon={Banknote}
              label="Media"
              value={money(checkout.mediaCost)}
            />
            <Metric
              icon={CircleDollarSign}
              label="Platform fee"
              value={money(checkout.platformFee)}
            />
            <Metric
              icon={ReceiptText}
              label="Tax"
              value={money(checkout.tax)}
            />
          </div>
          <div className="grid gap-5 xl:grid-cols-[.8fr_1.2fr]">
            <FeeComposition state={state.transactions.checkout} />
            <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
              <Header
                eyebrow="F-005 - F-009"
                title="Orders, transactions, and receipts"
              />
              {state.orders.map((order) => {
                const deal = state.deals.find(
                  (item) => item.id === order.dealId,
                );
                return (
                  <div
                    key={order.id}
                    className="grid gap-3 border-t border-border px-5 py-4 first:border-0 md:grid-cols-[1fr_.55fr_.65fr_.65fr] md:items-center"
                  >
                    <div>
                      <div className="text-[11px] font-bold">
                        {deal?.name ?? order.id}
                      </div>
                      <div className="mt-1 font-mono text-[8px] text-muted-foreground">
                        {order.id}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-[11px]">
                        {money(order.amount)}
                      </div>
                      <div className="text-[8px] text-muted-foreground">
                        order amount
                      </div>
                    </div>
                    <div>
                      <State value={order.state} />
                      <div className="mt-1 text-[8px] text-muted-foreground">
                        {order.payment}
                      </div>
                    </div>
                    <div className="md:text-right">
                      <span className="inline-flex rounded-md border border-border px-2.5 py-2 text-[9px] font-bold text-muted-foreground">
                        Receipt pending payment connection
                      </span>
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
          <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary text-primary">
                  <CreditCard size={18} />
                </span>
                <div>
                  <div className="text-[12px] font-extrabold">
                    Payment methods and billing profile
                  </div>
                  <div className="mt-1 text-[9px] text-muted-foreground">
                    Card vault, bank transfer, purchase order, enterprise terms,
                    and tax documents.
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">
                Payment provider connection pending
              </div>
            </div>
          </section>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              icon={Building2}
              label="Projected revenue"
              value={money(state.publisher.projectedRevenue)}
            />
            <Metric
              icon={Landmark}
              label="Ready to release"
              value={money(ready)}
            />
            <Metric
              icon={CircleDollarSign}
              label="Released"
              value={money(released)}
            />
            <Metric
              icon={ReceiptText}
              label="Payout due"
              value={money(state.publisher.payoutDue)}
            />
          </div>
          <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
            <Header
              eyebrow="F-014 - F-025"
              title="Publisher reconciliation and settlement"
            />
            {state.transactions.settlements.map((item) => (
              <div
                key={item.id}
                className="grid gap-3 border-t border-border px-5 py-4 first:border-0 md:grid-cols-[1fr_.55fr_.55fr_.55fr_.65fr] md:items-center"
              >
                <div>
                  <div className="text-[11px] font-bold">{item.publisher}</div>
                  <div className="mt-1 font-mono text-[8px] text-muted-foreground">
                    {item.id} · due {item.due}
                  </div>
                </div>
                <Amount label="Gross media" value={item.gross} />
                <Amount
                  label="Platform + measure"
                  value={item.platformFee + item.measurementFee}
                />
                <Amount label="Publisher net" value={item.net} accent />
                <div className="md:text-right">
                  <State value={item.status} />
                  <div className="mt-1 text-[8px] text-muted-foreground">
                    Evidence: {item.evidenceStatus}
                  </div>
                </div>
              </div>
            ))}
          </section>
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <Landmark size={18} className="text-primary" />
                <div>
                  <div className="text-[12px] font-extrabold">
                    Settlement account
                  </div>
                  <div className="mt-1 text-[9px] text-muted-foreground">
                    Changing bank details requires reauthentication, approval,
                    reason, and audit.
                  </div>
                </div>
              </div>
              <div className="mt-5 w-full rounded-lg border border-amber-500/20 bg-amber-500/10 px-4 py-2.5 text-center text-[10px] font-bold text-amber-800 dark:text-amber-200">
                Bank changes open after identity and bank verification are connected
              </div>
            </section>
            <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
              <div className="font-mono text-[8px] uppercase tracking-[.15em] text-sidebar-primary">
                Finance authority
              </div>
              <div className="mt-2 text-[13px] font-extrabold">
                Publisher Finance or ORKIVA Admin
              </div>
              <p className="mt-3 text-[9px] leading-4 text-sidebar-foreground/55">
                Only reconciled evidence in Ready state can release a settlement.
                Pricing AI cannot cross a publisher floor.
              </p>
              <Link
                href="/screenos/transactions"
                className="mt-5 inline-block text-[9px] font-bold text-sidebar-primary"
              >
                Open settlement controls →
              </Link>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

function FeeComposition({
  state,
}: {
  state: {
    mediaCost: number;
    platformFee: number;
    measurementFees: number;
    paymentFees: number;
    tax: number;
    total: number;
    currency: string;
    paymentMode: string;
  };
}) {
  const rows = [
    ["Media cost", state.mediaCost],
    ["ORKIVA platform fee", state.platformFee],
    ["Measurement / data", state.measurementFees],
    ["Payment / partner", state.paymentFees],
    ["Tax", state.tax],
  ] as const;
  return (
    <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
      <div className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
        CO-005 / fee composition
      </div>
      <h2 className="mt-1 text-[14px] font-extrabold">
        Advertiser transaction
      </h2>
      <div className="mt-5 space-y-3">
        {rows.map(([label, value]) => (
          <div
            key={label}
            className="flex items-center justify-between text-[10px]"
          >
            <span className="text-muted-foreground">{label}</span>
            <span className="font-mono">{money(value)}</span>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-border pt-4">
        <span className="text-[11px] font-extrabold">Total</span>
        <span className="font-mono text-[17px] text-primary">
          {money(state.total)}
        </span>
      </div>
      <div className="mt-4 rounded-lg bg-secondary/45 p-3 text-[9px] text-muted-foreground">
        {state.paymentMode}
      </div>
    </section>
  );
}
function Metric({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Banknote;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-card-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <Icon size={16} className="text-primary" />
        <span className="font-mono text-[8px] uppercase tracking-[.12em] text-muted-foreground">
          {label}
        </span>
      </div>
      <div className="mt-4 text-[18px] font-extrabold tracking-[-.03em]">
        {value}
      </div>
    </div>
  );
}
function Header({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="border-b border-border bg-secondary/30 px-5 py-4">
      <div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
        {eyebrow}
      </div>
      <h2 className="mt-1 text-[14px] font-extrabold">{title}</h2>
    </div>
  );
}
function State({ value }: { value: string }) {
  const good = /ready|released|confirmed|active|reserved/i.test(value);
  const warning = /pending|awaiting|hold/i.test(value);
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-1 font-mono text-[8px] uppercase",
        good
          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : warning
            ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
            : "bg-secondary text-muted-foreground",
      )}
    >
      {value}
    </span>
  );
}
function Amount({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: boolean;
}) {
  return (
    <div>
      <div className={cn("font-mono text-[11px]", accent && "text-primary")}>
        {money(value)}
      </div>
      <div className="mt-1 text-[8px] text-muted-foreground">{label}</div>
    </div>
  );
}
