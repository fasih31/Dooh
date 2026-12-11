import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CircleAlert,
  Clock3,
  Database,
  FileCheck2,
  KeyRound,
  Loader2,
  LockKeyhole,
  Scale,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { Link } from "wouter";
import {
  acceptAITerms,
  getScreenOS,
  submitPrivacyRequest,
} from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";

const tabs = [
  "Overview",
  "Minimal Use",
  "Security",
  "Data inventory",
  "Requests",
] as const;
type Tab = (typeof tabs)[number];
const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");

export function TrustCenter() {
  const { role, identity } = useWorkspace();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("Overview");
  const [confirmed, setConfirmed] = useState(false);
  const [requestForm, setRequestForm] = useState({
    type: "Access report",
    scope: "Campaign and evidence data",
    detail: "",
  });
  const stateQuery = useQuery({
    queryKey: ["screenos", role],
    queryFn: getScreenOS,
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["screenos"] });
  const requestMutation = useMutation({
    mutationFn: submitPrivacyRequest,
    onSuccess: () => {
      refresh();
      setRequestForm((current) => ({ ...current, detail: "" }));
    },
  });
  const termsMutation = useMutation({
    mutationFn: acceptAITerms,
    onSuccess: refresh,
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
      <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-5 text-[11px] text-destructive">
        Trust state could not be loaded.
      </div>
    );

  const canAccept =
    role === "Campaign Manager" ||
    role === "AI Administrator" ||
    role === "ORKIVA Admin";
  const accepted = state.trust.aiTerms.status.startsWith("Accepted");
  const commissioned = state.trust.security.filter((item) =>
    item.state.includes("Enforced"),
  ).length;

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
            Trust center / privacy, security, and AI authority
          </div>
          <h1 className="mt-2 text-[clamp(30px,4vw,48px)] font-extrabold tracking-[-.06em]">
            Operational trust, with honest boundaries.
          </h1>
          <p className="mt-3 max-w-3xl text-[11px] leading-5 text-muted-foreground">
            The Minimal-Use Commitment is executable policy. Local enforcement
            is separated from identity, payments, hosting, and security controls
            that still require production commissioning.
          </p>
        </div>
        <div className="rounded-xl border border-card-border bg-card px-4 py-3 shadow-sm">
          <div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
            Current authority
          </div>
          <div className="mt-1 text-[11px] font-bold">{identity.name}</div>
          <div className="mt-0.5 text-[9px] text-primary">{role}</div>
        </div>
      </header>

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1.5">
        {tabs.map((item) => (
          <button
            key={item}
            onClick={() => setTab(item)}
            data-testid={`button-trust-${item.toLowerCase().replace(/ /g, "-")}`}
            className={cn(
              "shrink-0 rounded-lg px-3.5 py-2 text-[10px] font-bold",
              tab === item
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary",
            )}
          >
            {item}
          </button>
        ))}
      </div>

      {tab === "Overview" && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              icon={ShieldCheck}
              label="MUC controls"
              value={`${state.trust.minimalUse.length} declared`}
              tone="good"
            />
            <Metric
              icon={KeyRound}
              label="Local enforcement"
              value={`${commissioned} controls`}
              tone="good"
            />
            <Metric
              icon={FileCheck2}
              label="AI Terms"
              value={accepted ? "Accepted" : "Pending"}
              tone={accepted ? "good" : "warn"}
            />
            <Metric
              icon={Clock3}
              label="Rights requests"
              value={`${state.trust.requests.filter((item) => item.status === "Open").length} open`}
            />
          </div>
          <div className="grid gap-5 xl:grid-cols-[1.1fr_.9fr]">
            <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
              <SectionHeader
                eyebrow="Decision authority"
                title="Models reason; policy authorizes; services transact."
              />
              <div className="grid gap-3 p-5 sm:grid-cols-3">
                <Authority
                  title="AI agents"
                  detail="Analyze, explain, recommend, simulate, and pre-check."
                  state="No independent spend"
                />
                <Authority
                  title="Policy service"
                  detail="Evaluates role, limits, confidence, approvals, and MUC."
                  state="Deterministic gate"
                />
                <Authority
                  title="Transaction services"
                  detail="Reserve, activate, record evidence, and release settlement."
                  state="Authorized actions only"
                />
              </div>
              <div className="border-t border-border p-5">
                <Link
                  href="/screenos/control"
                  className="text-[10px] font-bold text-primary"
                >
                  Open executable AI policies and authority ledger →
                </Link>
              </div>
            </section>
            <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
              <div className="font-mono text-[8px] uppercase tracking-[.16em] text-sidebar-primary">
                Commissioning boundary
              </div>
              <h2 className="mt-2 text-[17px] font-extrabold">
                Local proof is not production certification.
              </h2>
              <div className="mt-5 space-y-3">
                {state.trust.security
                  .filter((item) => item.state.includes("required"))
                  .map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 p-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[10px] font-bold">
                          {item.control}
                        </span>
                        <span className="rounded-full bg-amber-500/15 px-2 py-1 font-mono text-[8px] text-amber-300">
                          PENDING
                        </span>
                      </div>
                      <p className="mt-2 text-[9px] leading-4 text-sidebar-foreground/55">
                        {item.detail}
                      </p>
                    </div>
                  ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {tab === "Minimal Use" && (
        <div className="grid gap-5 xl:grid-cols-[1.1fr_.9fr]">
          <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
            <SectionHeader
              eyebrow="MUC-01 - MUC-06"
              title="Minimal-Use Commitment"
            />
            {state.trust.minimalUse.map((item) => (
              <div
                key={item.id}
                className="grid gap-2 border-t border-border px-5 py-4 first:border-0 sm:grid-cols-[80px_1fr_auto] sm:items-center"
              >
                <span className="font-mono text-[10px] text-primary">
                  {item.id}
                </span>
                <div>
                  <div className="text-[11px] font-bold">{item.commitment}</div>
                  <p className="mt-1 text-[9px] leading-4 text-muted-foreground">
                    {item.detail}
                  </p>
                </div>
                <State value={item.state} />
              </div>
            ))}
          </section>
          <section className="h-fit rounded-xl border border-card-border bg-card p-5 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/20 text-primary">
                <Scale size={18} />
              </span>
              <div>
                <div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
                  AI Terms
                </div>
                <div className="mt-1 text-[12px] font-bold">
                  {state.trust.aiTerms.version}
                </div>
              </div>
            </div>
            <div className="mt-5 rounded-lg bg-secondary/45 p-4 text-[10px] leading-5 text-muted-foreground">
              Acceptance records the organization’s reference-workspace
              acknowledgement. It does not replace production legal execution,
              identity verification, or signed customer terms.
            </div>
            <label className="mt-5 flex gap-3">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                disabled={accepted || !canAccept}
                className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
              />
              <span className="text-[10px] leading-5">
                <b>I accept the current AI Terms and MUC.</b>
                <span className="block text-muted-foreground">
                  I have authority for this workspace.
                </span>
              </span>
            </label>
            <button
              onClick={() => termsMutation.mutate(state.trust.aiTerms.version)}
              disabled={
                accepted || !canAccept || !confirmed || termsMutation.isPending
              }
              data-testid="button-accept-ai-terms"
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
            >
              {termsMutation.isPending && (
                <Loader2 size={13} className="animate-spin" />
              )}
              {accepted
                ? "Reference acceptance recorded"
                : canAccept
                  ? "Accept terms"
                  : "Authorized role required"}
            </button>
            {termsMutation.isError && (
              <ErrorText>{termsMutation.error.message}</ErrorText>
            )}
            {accepted && (
              <div className="mt-4 flex gap-2 rounded-lg border border-emerald-600/20 bg-emerald-500/10 p-3 text-[9px] text-emerald-800 dark:text-emerald-200">
                <Check size={14} />
                Accepted by {state.trust.aiTerms.acceptedBy}.
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "Security" && (
        <div className="grid gap-5 lg:grid-cols-2">
          {state.trust.security.map((item) => (
            <section
              key={item.id}
              className="rounded-xl border border-card-border bg-card p-5 shadow-sm"
            >
              <div className="flex items-start gap-3">
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
                    item.state.includes("Enforced")
                      ? "bg-emerald-500/10 text-emerald-600"
                      : "bg-amber-500/10 text-amber-600",
                  )}
                >
                  {item.state.includes("Enforced") ? (
                    <LockKeyhole size={18} />
                  ) : (
                    <CircleAlert size={18} />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[8px] text-muted-foreground">
                      {item.id}
                    </span>
                    <State value={item.state} />
                  </div>
                  <h2 className="mt-2 text-[14px] font-extrabold">
                    {item.control}
                  </h2>
                  <p className="mt-2 text-[10px] leading-5 text-muted-foreground">
                    {item.detail}
                  </p>
                </div>
              </div>
            </section>
          ))}
        </div>
      )}

      {tab === "Data inventory" && (
        <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
          <SectionHeader
            eyebrow="Privacy register"
            title="Purpose, identity, retention, and sharing"
          />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-secondary/35 font-mono text-[8px] uppercase tracking-[.12em] text-muted-foreground">
                <tr>
                  {[
                    "Source",
                    "Purpose",
                    "Identity posture",
                    "Retention",
                    "Sharing",
                  ].map((item) => (
                    <th key={item} className="px-5 py-3 font-medium">
                      {item}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.trust.dataInventory.map((item) => (
                  <tr
                    key={item.source}
                    className="border-t border-border text-[10px]"
                  >
                    <td className="px-5 py-4 font-bold">{item.source}</td>
                    <td className="px-5 py-4 text-muted-foreground">
                      {item.purpose}
                    </td>
                    <td className="px-5 py-4 text-muted-foreground">
                      {item.identity}
                    </td>
                    <td className="px-5 py-4 font-mono text-[9px]">
                      {item.retention}
                    </td>
                    <td className="px-5 py-4 text-muted-foreground">
                      {item.sharing}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "Requests" && (
        <div className="grid gap-5 xl:grid-cols-[.8fr_1.2fr]">
          <section className="h-fit rounded-xl border border-card-border bg-card p-5 shadow-sm">
            <SectionHeader
              eyebrow="Data rights"
              title="Submit a governed request"
            />
            <div className="mt-5 space-y-4">
              <Field label="Request type">
                <select
                  value={requestForm.type}
                  onChange={(event) =>
                    setRequestForm({ ...requestForm, type: event.target.value })
                  }
                  className="field"
                >
                  <option>Access report</option>
                  <option>Export</option>
                  <option>Correction</option>
                  <option>Deletion review</option>
                </select>
              </Field>
              <Field label="Scope">
                <select
                  value={requestForm.scope}
                  onChange={(event) =>
                    setRequestForm({
                      ...requestForm,
                      scope: event.target.value,
                    })
                  }
                  className="field"
                >
                  <option>Campaign and evidence data</option>
                  <option>Commerce interaction data</option>
                  <option>Organization and user data</option>
                  <option>All workspace data</option>
                </select>
              </Field>
              <Field label="Context">
                <textarea
                  value={requestForm.detail}
                  onChange={(event) =>
                    setRequestForm({
                      ...requestForm,
                      detail: event.target.value,
                    })
                  }
                  placeholder="Optional details for the privacy operator"
                  className="field min-h-24 resize-y"
                />
              </Field>
              <button
                onClick={() => requestMutation.mutate(requestForm)}
                disabled={requestMutation.isPending}
                data-testid="button-submit-privacy-request"
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
              >
                {requestMutation.isPending && (
                  <Loader2 size={13} className="animate-spin" />
                )}
                Submit data request
              </button>
              {requestMutation.isError && (
                <ErrorText>{requestMutation.error.message}</ErrorText>
              )}
              {requestMutation.isSuccess && (
                <div className="flex gap-2 rounded-lg border border-emerald-600/20 bg-emerald-500/10 p-3 text-[9px] text-emerald-800 dark:text-emerald-200">
                  <Check size={14} />
                  Request persisted and added to the authority ledger.
                </div>
              )}
            </div>
          </section>
          <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
            <SectionHeader
              eyebrow="Request register"
              title={`${state.trust.requests.length} governed requests`}
            />
            {state.trust.requests.map((item) => (
              <div
                key={item.id}
                className="grid gap-3 border-t border-border px-5 py-4 first:border-0 md:grid-cols-[1fr_.8fr_.5fr] md:items-center"
              >
                <div>
                  <div className="text-[11px] font-bold">{item.type}</div>
                  <div className="mt-1 font-mono text-[8px] text-muted-foreground">
                    {item.id} · {new Date(item.createdAt).toLocaleDateString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px]">{item.scope}</div>
                  <div className="mt-1 text-[9px] text-muted-foreground">
                    {item.requester} · {item.execution}
                  </div>
                </div>
                <div className="md:text-right">
                  <State value={item.status} />
                  <div className="mt-1 text-[8px] text-muted-foreground">
                    {item.due}
                  </div>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof ShieldCheck;
  label: string;
  value: string;
  tone?: "good" | "warn";
}) {
  return (
    <div className="rounded-xl border border-card-border bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <Icon
          size={16}
          className={
            tone === "good"
              ? "text-emerald-600"
              : tone === "warn"
                ? "text-amber-600"
                : "text-primary"
          }
        />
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
function SectionHeader({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <div className="border-b border-border bg-secondary/30 px-5 py-4">
      <div className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
        {eyebrow}
      </div>
      <h2 className="mt-1 text-[14px] font-extrabold">{title}</h2>
    </div>
  );
}
function Authority({
  title,
  detail,
  state,
}: {
  title: string;
  detail: string;
  state: string;
}) {
  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/20 text-primary">
        {title === "AI agents" ? (
          <Database size={15} />
        ) : title === "Policy service" ? (
          <UserCheck size={15} />
        ) : (
          <FileCheck2 size={15} />
        )}
      </div>
      <div className="mt-3 text-[11px] font-bold">{title}</div>
      <p className="mt-1 text-[9px] leading-4 text-muted-foreground">
        {detail}
      </p>
      <div className="mt-3 font-mono text-[8px] uppercase text-primary">
        {state}
      </div>
    </div>
  );
}
function State({ value }: { value: string }) {
  const good =
    /enforced|configured|disabled|locked|accepted|open/i.test(value) &&
    !/required/i.test(value);
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-1 font-mono text-[8px] uppercase",
        good
          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "bg-amber-500/10 text-amber-700 dark:text-amber-300",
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
function ErrorText({ children }: { children: ReactNode }) {
  return <div className="mt-3 text-[9px] text-destructive">{children}</div>;
}
