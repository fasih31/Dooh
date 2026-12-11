import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarClock,
  Check,
  CircleAlert,
  Download,
  FileBarChart2,
  FileText,
  Loader2,
  Mail,
  ShieldCheck,
} from "lucide-react";
import {
  createReportSchedule,
  getScreenOS,
  type ScreenOSState,
} from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";

const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");

export function Reports() {
  const { role, session } = useWorkspace();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState("report-evidence");
  const [form, setForm] = useState(() => ({
    name: "Weekly evidence digest",
    reportType: "Campaign + proof-of-play",
    cadence: "Weekly / Monday 08:00 GST",
    recipients: session?.email ?? "",
  }));
  const stateQuery = useQuery({
    queryKey: ["screenos", role],
    queryFn: getScreenOS,
  });
  const scheduleMutation = useMutation({
    mutationFn: createReportSchedule,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["screenos"] }),
  });
  const state = stateQuery.data;
  const canSchedule =
    role === "Campaign Manager" ||
    role === "Client Approver" ||
    role === "Publisher Finance" ||
    role === "ORKIVA Admin";

  if (stateQuery.isLoading)
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-primary" />
      </div>
    );
  if (!state)
    return (
      <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-5 text-[10px] text-destructive">
        Reporting state is unavailable.
      </div>
    );
  const template =
    state.reports.templates.find((item) => item.id === selected) ??
    state.reports.templates[0];

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <header>
        <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
          Reporting / R-001 - R-016
        </div>
        <h1 className="mt-2 text-[clamp(30px,4vw,48px)] font-extrabold tracking-[-.06em]">
          Evidence before decoration.
        </h1>
        <p className="mt-3 max-w-3xl text-[11px] leading-5 text-muted-foreground">
          Build reports from declared evidence levels, provider, freshness,
          confidence, methodology, and unresolved state. Modeled exposure is
          never silently relabeled as playback.
        </p>
      </header>
      <div className="grid gap-5 xl:grid-cols-[.68fr_1.32fr]">
        <aside className="space-y-2">
          {state.reports.templates.map((item) => (
            <button
              key={item.id}
              onClick={() => setSelected(item.id)}
              className={cn(
                "w-full rounded-xl border p-4 text-left transition-colors",
                selected === item.id
                  ? "border-primary/30 bg-accent/15"
                  : "border-card-border bg-card hover:bg-secondary/40",
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-secondary text-primary">
                    <FileBarChart2 size={16} />
                  </span>
                  <div>
                    <div className="text-[11px] font-extrabold">
                      {item.name}
                    </div>
                    <div className="mt-1 font-mono text-[8px] text-muted-foreground">
                      {item.formats.join(" / ")}
                    </div>
                  </div>
                </div>
                {selected === item.id && (
                  <Check size={15} className="text-primary" />
                )}
              </div>
              <p className="mt-3 text-[9px] leading-4 text-muted-foreground">
                {item.scope}
              </p>
            </button>
          ))}
        </aside>
        <ReportPreview
          state={state}
          name={template.name}
          onExport={() => exportEvidenceCsv(state)}
          canCsv={template.formats.includes("CSV")}
        />
      </div>
      <div className="grid gap-5 xl:grid-cols-[.78fr_1.22fr]">
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/20 text-primary">
              <CalendarClock size={18} />
            </span>
            <div>
              <div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
                R-011 / schedule
              </div>
              <h2 className="mt-1 text-[14px] font-extrabold">
                Deliver on a governed cadence
              </h2>
            </div>
          </div>
          {!canSchedule && (
            <div className="mt-4 flex gap-2 rounded-lg border border-amber-600/20 bg-amber-500/10 p-3 text-[9px] text-amber-900 dark:text-amber-200">
              <CircleAlert size={13} />
              Authorized reporting role required.
            </div>
          )}
          <div className="mt-5 space-y-4">
            <Field label="Schedule name">
              <input
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                disabled={!canSchedule}
                className="field"
              />
            </Field>
            <Field label="Report type">
              <select
                value={form.reportType}
                onChange={(event) =>
                  setForm({ ...form, reportType: event.target.value })
                }
                disabled={!canSchedule}
                className="field"
              >
                <option>Campaign + proof-of-play</option>
                <option>Executive summary</option>
                <option>Publisher revenue</option>
                <option>Attribution and commerce</option>
              </select>
            </Field>
            <Field label="Cadence">
              <select
                value={form.cadence}
                onChange={(event) =>
                  setForm({ ...form, cadence: event.target.value })
                }
                disabled={!canSchedule}
                className="field"
              >
                <option>Weekly / Monday 08:00 GST</option>
                <option>Daily / 08:00 GST</option>
                <option>Monthly / first day</option>
              </select>
            </Field>
            <Field label="Recipients">
              <input
                type="email"
                value={form.recipients}
                onChange={(event) =>
                  setForm({ ...form, recipients: event.target.value })
                }
                disabled={!canSchedule}
                className="field"
              />
            </Field>
            <button
              onClick={() => scheduleMutation.mutate(form)}
              disabled={!canSchedule || scheduleMutation.isPending}
              data-testid="button-schedule-report"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
            >
              {scheduleMutation.isPending ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Mail size={13} />
              )}
              Schedule delivery
            </button>
            {scheduleMutation.isError && (
              <div className="text-[9px] text-destructive">
                {scheduleMutation.error.message}
              </div>
            )}
            {scheduleMutation.isSuccess && (
              <div className="flex gap-2 text-[9px] text-emerald-700 dark:text-emerald-300">
                <Check size={13} />
                Schedule persisted.
              </div>
            )}
          </div>
        </section>
        <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
          <div className="border-b border-border bg-secondary/30 px-5 py-4">
            <div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
              Scheduled reports
            </div>
            <h2 className="mt-1 text-[14px] font-extrabold">
              Delivery register
            </h2>
          </div>
          {state.reports.schedules.map((item) => (
            <div
              key={item.id}
              className="grid gap-3 border-t border-border px-5 py-4 first:border-0 md:grid-cols-[1fr_.85fr_.65fr] md:items-center"
            >
              <div>
                <div className="text-[11px] font-bold">{item.name}</div>
                <div className="mt-1 text-[9px] text-muted-foreground">
                  {item.reportType}
                </div>
              </div>
              <div>
                <div className="text-[10px]">{item.cadence}</div>
                <div className="mt-1 text-[8px] text-muted-foreground">
                  {item.recipients}
                </div>
              </div>
              <div className="md:text-right">
                <span className="rounded-full bg-emerald-500/10 px-2 py-1 font-mono text-[8px] uppercase text-emerald-700 dark:text-emerald-300">
                  {item.status}
                </span>
                <div className="mt-1 text-[8px] text-muted-foreground">
                  {item.nextRun} · {item.delivery}
                </div>
              </div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

function ReportPreview({
  state,
  name,
  onExport,
  canCsv,
}: {
  state: ScreenOSState;
  name: string;
  onExport: () => void;
  canCsv: boolean;
}) {
  return (
    <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground shadow-xl md:p-7">
      <div className="flex flex-col gap-3 border-b border-sidebar-border pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="font-mono text-[8px] uppercase tracking-[.16em] text-sidebar-primary">
            Live report preview
          </div>
          <h2 className="mt-2 text-[20px] font-extrabold">{name}</h2>
          <div className="mt-1 text-[9px] text-sidebar-foreground/45">
            {state.organization.companyName} · {state.organization.market} ·
            generated from current scoped state
          </div>
        </div>
        <button
          onClick={onExport}
          disabled={!canCsv}
          data-testid="button-export-evidence-csv"
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-sidebar-primary px-3 py-2.5 text-[9px] font-bold text-sidebar disabled:opacity-40"
        >
          <Download size={13} />
          {canCsv ? "Export CSV" : "PDF template"}
        </button>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <ReportMetric
          label="Evidence coverage"
          value={`${state.measure.evidenceCoverage}%`}
        />
        <ReportMetric
          label="Interactions"
          value={state.commerce.interactions.toLocaleString()}
        />
        <ReportMetric
          label="Attributed revenue"
          value={`AED ${state.commerce.attributedRevenue.toLocaleString()}`}
        />
      </div>
      <div className="mt-5 space-y-2">
        {state.measure.ladder.map((item) => (
          <div
            key={item.level}
            className="grid gap-2 rounded-lg border border-sidebar-border bg-sidebar-accent/30 p-3 sm:grid-cols-[30px_1fr_.65fr_auto] sm:items-center"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded bg-sidebar-primary/15 font-mono text-[9px] text-sidebar-primary">
              L{item.level}
            </span>
            <div>
              <div className="text-[10px] font-bold">{item.name}</div>
              <div className="mt-1 text-[8px] text-sidebar-foreground/45">
                {item.methodology}
              </div>
            </div>
            <div>
              <div className="font-mono text-[10px]">{item.value}</div>
              <div className="mt-1 text-[8px] text-sidebar-foreground/45">
                {item.provider} · {item.freshness}
              </div>
            </div>
            <span className="rounded-full bg-sidebar-primary/10 px-2 py-1 font-mono text-[8px] text-sidebar-primary">
              {item.confidence}%
            </span>
          </div>
        ))}
      </div>
      <div className="mt-5 flex gap-3 rounded-lg border border-sidebar-border p-4 text-[9px] leading-4 text-sidebar-foreground/55">
        <ShieldCheck size={15} className="shrink-0 text-sidebar-primary" />
        Higher evidence levels may be observed, modeled, or directional. The
        report keeps each label, methodology, provider, freshness, and
        confidence visible.
      </div>
    </section>
  );
}
function ReportMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/30 p-3">
      <div className="font-mono text-[7px] uppercase tracking-[.13em] text-sidebar-foreground/40">
        {label}
      </div>
      <div className="mt-2 text-[16px] font-extrabold text-sidebar-primary">
        {value}
      </div>
    </div>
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

function exportEvidenceCsv(state: ScreenOSState) {
  const rows = [
    [
      "Level",
      "Evidence",
      "Value",
      "Provider",
      "Freshness",
      "Confidence",
      "Status",
      "Methodology",
    ],
    ...state.measure.ladder.map((item) => [
      String(item.level),
      item.name,
      item.value,
      item.provider,
      item.freshness,
      String(item.confidence),
      item.status,
      item.methodology,
    ]),
  ];
  const csv = rows
    .map((row) =>
      row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","),
    )
    .join("\n");
  const url = URL.createObjectURL(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "orkiva-grid-evidence-report.csv";
  anchor.click();
  URL.revokeObjectURL(url);
}
