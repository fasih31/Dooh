import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CircleAlert,
  ClipboardCheck,
  FileWarning,
  Headphones,
  HeartPulse,
  Loader2,
  LockKeyhole,
  MessageSquarePlus,
  ShieldAlert,
} from "lucide-react";
import { Link } from "wouter";
import {
  createSupportTicket,
  getScreenOS,
  resolveSupportTicket,
} from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";

const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");

export function OperationsCenter() {
  const { role, portal } = useWorkspace();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    category: "Platform",
    subject: "",
    detail: "",
    priority: "Normal",
  });
  const stateQuery = useQuery({
    queryKey: ["screenos", role],
    queryFn: getScreenOS,
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["screenos"] });
  const createMutation = useMutation({
    mutationFn: createSupportTicket,
    onSuccess: () => {
      refresh();
      setForm((current) => ({ ...current, subject: "", detail: "" }));
    },
  });
  const resolveMutation = useMutation({
    mutationFn: (id: string) =>
      resolveSupportTicket(id, "Resolved from operations queue"),
    onSuccess: refresh,
  });
  const state = stateQuery.data;
  const canResolve = role === "Operations / NOC" || role === "ORKIVA Admin";
  const canOpenTransactions = [
    "advertiser",
    "agency",
    "publisher",
    "creative",
    "approver",
    "finance",
    "operations",
    "compliance",
    "admin",
  ].includes(portal ?? "");
  const canOpenEdge = ["publisher", "operations", "admin"].includes(
    portal ?? "",
  );
  const canOpenFinance = [
    "advertiser",
    "agency",
    "publisher",
    "finance",
    "admin",
  ].includes(portal ?? "");
  if (stateQuery.isLoading)
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-primary" />
      </div>
    );
  if (!state)
    return (
      <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-5 text-[10px] text-destructive">
        Operations state is unavailable.
      </div>
    );

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <header>
        <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
          Support, compliance, admin, and NOC
        </div>
        <h1 className="mt-2 text-[clamp(30px,4vw,48px)] font-extrabold tracking-[-.06em]">
          One queue for decisions that need people.
        </h1>
        <p className="mt-3 max-w-3xl text-[11px] leading-5 text-muted-foreground">
          Approvals, incidents, privacy requests, finance holds, and support
          tickets remain linked to the role, authority, evidence, and recovery
          path that can resolve them.
        </p>
      </header>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <QueueMetric
          icon={ClipboardCheck}
          label="Pending approvals"
          value={state.support.queue.approvals}
          href={canOpenTransactions ? "/screenos/transactions" : "/activity"}
        />
        <QueueMetric
          icon={HeartPulse}
          label="Edge incidents"
          value={state.support.queue.edgeIncidents}
          href={canOpenEdge ? "/screenos/edge" : "/operations"}
        />
        <QueueMetric
          icon={LockKeyhole}
          label="Privacy requests"
          value={state.support.queue.privacyRequests}
          href="/app/trust"
        />
        <QueueMetric
          icon={FileWarning}
          label="Finance holds"
          value={state.support.queue.financeHolds}
          href={canOpenFinance ? "/finance" : "/reports"}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[1.2fr_.8fr]">
        <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
          <Header
            eyebrow="52 / support register"
            title={`${state.support.tickets.length} tickets`}
          />
          {state.support.tickets.map((item) => (
            <div
              key={item.id}
              className="grid gap-3 border-t border-border px-5 py-4 first:border-0 md:grid-cols-[1fr_.65fr_auto] md:items-center"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "h-2 w-2 rounded-full",
                      item.priority === "High" ? "bg-red-500" : "bg-sky-500",
                    )}
                  />
                  <div className="text-[11px] font-bold">{item.subject}</div>
                </div>
                <p className="mt-2 text-[9px] leading-4 text-muted-foreground">
                  {item.detail}
                </p>
                <div className="mt-2 font-mono text-[8px] text-muted-foreground">
                  {item.id} · {new Date(item.createdAt).toLocaleDateString()} ·{" "}
                  {item.requester}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-bold">{item.category}</div>
                <div className="mt-1 text-[8px] text-muted-foreground">
                  Owner: {item.owner}
                </div>
              </div>
              <div className="flex items-center gap-2 md:justify-end">
                <State value={item.status} />
                {item.status !== "Resolved" && (
                  <button
                    onClick={() => resolveMutation.mutate(item.id)}
                    disabled={!canResolve || resolveMutation.isPending}
                    data-testid={`button-resolve-ticket-${item.id}`}
                    className="rounded-md border border-border px-2.5 py-2 text-[9px] font-bold disabled:opacity-40"
                  >
                    {canResolve ? "Resolve" : "NOC/Admin"}
                  </button>
                )}
              </div>
            </div>
          ))}
        </section>
        <section className="h-fit rounded-xl border border-card-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/20 text-primary">
              <MessageSquarePlus size={18} />
            </span>
            <div>
              <div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
                S-005 / create ticket
              </div>
              <div className="mt-1 text-[13px] font-extrabold">
                Request help with context
              </div>
            </div>
          </div>
          <div className="mt-5 space-y-4">
            <Field label="Category">
              <select
                value={form.category}
                onChange={(event) =>
                  setForm({ ...form, category: event.target.value })
                }
                className="field"
              >
                <option>Platform</option>
                <option>Campaign</option>
                <option>Creative</option>
                <option>Booking</option>
                <option>Payment</option>
                <option>Measurement</option>
                <option>Edge / device</option>
                <option>Security</option>
                <option>Compliance</option>
              </select>
            </Field>
            <Field label="Subject">
              <input
                value={form.subject}
                onChange={(event) =>
                  setForm({ ...form, subject: event.target.value })
                }
                className="field"
              />
            </Field>
            <Field label="Detail">
              <textarea
                value={form.detail}
                onChange={(event) =>
                  setForm({ ...form, detail: event.target.value })
                }
                className="field min-h-28 resize-y"
              />
            </Field>
            <Field label="Priority">
              <select
                value={form.priority}
                onChange={(event) =>
                  setForm({ ...form, priority: event.target.value })
                }
                className="field"
              >
                <option>Normal</option>
                <option>High</option>
              </select>
            </Field>
            <button
              onClick={() => createMutation.mutate(form)}
              disabled={
                !form.subject.trim() ||
                !form.detail.trim() ||
                createMutation.isPending
              }
              data-testid="button-create-support-ticket"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
            >
              {createMutation.isPending ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Headphones size={13} />
              )}
              Create ticket
            </button>
            {createMutation.isError && (
              <div className="text-[9px] text-destructive">
                {createMutation.error.message}
              </div>
            )}
            {createMutation.isSuccess && (
              <div className="flex gap-2 text-[9px] text-emerald-700 dark:text-emerald-300">
                <Check size={13} />
                Ticket persisted and added to the authority ledger.
              </div>
            )}
          </div>
        </section>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
          <div className="font-mono text-[8px] uppercase tracking-[.15em] text-sidebar-primary">
            Compliance path
          </div>
          <div className="mt-4 space-y-3">
            {state.transactions.approvals
              .filter(
                (item) =>
                  item.kind === "Compliance" || item.status === "Pending",
              )
              .map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 p-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-[10px] font-bold">{item.subject}</div>
                    <State value={item.status} />
                  </div>
                  <div className="mt-2 text-[8px] text-sidebar-foreground/45">
                    {item.kind} · {item.requiredRole} · {item.reason}
                  </div>
                </div>
              ))}
          </div>
          <Link
            href="/screenos/transactions"
            className="mt-5 inline-block text-[9px] font-bold text-sidebar-primary"
          >
            Open decision queue →
          </Link>
        </section>
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600">
              <ShieldAlert size={18} />
            </span>
            <div>
              <div className="text-[13px] font-extrabold">
                Critical action safeguards
              </div>
              <p className="mt-2 text-[9px] leading-4 text-muted-foreground">
                Deletion, large refund, settlement account changes, financial
                authority increases, full Autopilot, emergency display override,
                asset decommissioning, owner revocation, and evidence deletion
                require confirmation phrase, reason, reauthentication/MFA, and
                audit.
              </p>
              <div className="mt-4 flex gap-2 rounded-lg border border-amber-600/20 bg-amber-500/10 p-3 text-[9px] text-amber-900 dark:text-amber-200">
                <CircleAlert size={13} className="shrink-0" />
                These destructive operations remain unavailable until a
                production identity provider and recovery controls are
                commissioned.
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function QueueMetric({
  icon: Icon,
  label,
  value,
  href,
}: {
  icon: typeof ClipboardCheck;
  label: string;
  value: number;
  href: string;
}) {
  return (
    <Link
      href={href}
      className="rounded-xl border border-card-border bg-card p-4 shadow-sm transition-colors hover:bg-secondary/35"
    >
      <div className="flex items-center justify-between">
        <Icon size={16} className="text-primary" />
        <span className="font-mono text-[8px] uppercase tracking-[.12em] text-muted-foreground">
          {label}
        </span>
      </div>
      <div className="mt-4 text-[22px] font-extrabold">{value}</div>
    </Link>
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
  const good = /resolved|approved/i.test(value);
  const warn = /open|pending|investigating/i.test(value);
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-1 font-mono text-[8px] uppercase",
        good
          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : warn
            ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
            : "bg-secondary text-muted-foreground",
      )}
    >
      {value}
    </span>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}
