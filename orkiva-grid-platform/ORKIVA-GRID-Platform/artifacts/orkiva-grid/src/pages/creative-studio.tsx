import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CircleAlert,
  Clock3,
  FileCheck2,
  Languages,
  LayoutGrid,
  Loader2,
  MonitorPlay,
  Palette,
  Plus,
  ScanLine,
  Sparkles,
  WandSparkles,
} from "lucide-react";
import { Link } from "wouter";
import {
  createCreativeVariant,
  getScreenOS,
  runCreativePrecheck,
  type CreativeRecord,
} from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";
import { CreativeCopilot } from "@/components/ai/creative-copilot";

const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");

export function CreativeStudio() {
  const { role } = useWorkspace();
  const queryClient = useQueryClient();
  const [view, setView] = useState<"library" | "generate" | "copilot">("library");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState({
    campaign: "Dubai Marina evening intent",
    name: "Marina golden-hour variant",
    prompt:
      "Premium bilingual restaurant launch with a clear QR offer, warm evening atmosphere, high contrast, and safe margins.",
    locale: "Arabic + English",
    format: "Landscape / 10 sec",
  });
  const stateQuery = useQuery({
    queryKey: ["screenos", role],
    queryFn: getScreenOS,
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["screenos"] });
  const createMutation = useMutation({
    mutationFn: createCreativeVariant,
    onSuccess: () => {
      refresh();
      setView("library");
    },
  });
  const precheckMutation = useMutation({
    mutationFn: runCreativePrecheck,
    onSuccess: refresh,
  });
  const canCreate =
    role === "Campaign Manager" ||
    role === "Creative / Designer" ||
    role === "ORKIVA Admin";
  const creatives = useMemo(
    () =>
      (stateQuery.data?.transactions.creatives ?? []).filter((item) =>
        `${item.name} ${item.campaign} ${item.locale}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
    [query, stateQuery.data],
  );

  return (
    <div className="mx-auto max-w-[1180px] space-y-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
            Creative Studio / CR-001 - CR-036
          </div>
          <h1 className="mt-2 text-[clamp(30px,4vw,48px)] font-extrabold tracking-[-.06em]">
            Create for the physical context.
          </h1>
          <p className="mt-3 max-w-3xl text-[11px] leading-5 text-muted-foreground">
            Generate governed variants, inspect screen-safe composition, run
            compliance pre-checks, and move work into advertiser and publisher
            approval without bypassing human authority.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setView("library")}
            className={cn(
              "rounded-lg px-4 py-2.5 text-[10px] font-bold",
              view === "library"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card",
            )}
          >
            Library
          </button>
          <button
            onClick={() => setView("generate")}
            data-testid="button-open-creative-generator"
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-[10px] font-bold",
              view === "generate"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card",
            )}
          >
            <Plus size={13} />
            New variant
          </button>
          <button
            onClick={() => setView("copilot")}
            data-testid="button-open-creative-copilot"
            className={cn(
              "inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-[10px] font-bold",
              view === "copilot"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card",
            )}
          >
            <Sparkles size={13} />
            AI copilot
          </button>
        </div>
      </header>

      {!canCreate && (
        <div className="flex gap-3 rounded-xl border border-amber-600/20 bg-amber-500/10 p-4 text-[10px] text-amber-900 dark:text-amber-200">
          <CircleAlert size={15} />
          Switch to Campaign Manager, Creative / Designer, or ORKIVA Admin to
          author and pre-check creative.
        </div>
      )}

      {view === "copilot" ? (
        <CreativeCopilot />
      ) : view === "library" ? (
        <Library
          creatives={creatives}
          query={query}
          setQuery={setQuery}
          canCreate={canCreate}
          precheck={(id) => precheckMutation.mutate(id)}
          pendingId={
            precheckMutation.isPending ? precheckMutation.variables : undefined
          }
          loading={stateQuery.isLoading}
        />
      ) : (
        <Generator
          form={form}
          setForm={setForm}
          canCreate={canCreate}
          pending={createMutation.isPending}
          submit={() => createMutation.mutate(form)}
          error={
            createMutation.isError ? createMutation.error.message : undefined
          }
        />
      )}
    </div>
  );
}

function Library({
  creatives,
  query,
  setQuery,
  canCreate,
  precheck,
  pendingId,
  loading,
}: {
  creatives: CreativeRecord[];
  query: string;
  setQuery: (value: string) => void;
  canCreate: boolean;
  precheck: (id: string) => void;
  pendingId?: string;
  loading: boolean;
}) {
  if (loading)
    return (
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-72 animate-pulse rounded-xl bg-secondary"
          />
        ))}
      </div>
    );
  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded-xl border border-card-border bg-card p-4 shadow-sm sm:flex-row sm:items-center">
        <label className="flex flex-1 items-center gap-2 rounded-lg bg-secondary/55 px-3 py-2.5">
          <LayoutGrid size={14} className="text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search creative, campaign, or language"
            className="w-full bg-transparent text-[10px] outline-none"
          />
        </label>
        <Link
          href="/screenos/transactions"
          className="rounded-lg border border-border px-3 py-2.5 text-center text-[10px] font-bold"
        >
          Open approval queue
        </Link>
      </div>
      {creatives.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {creatives.map((item, index) => (
            <CreativeCard
              key={item.id}
              item={item}
              index={index}
              canCreate={canCreate}
              precheck={() => precheck(item.id)}
              pending={pendingId === item.id}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border py-20 text-center">
          <Palette size={24} className="mx-auto text-muted-foreground" />
          <div className="mt-3 text-[12px] font-bold">No creative matches</div>
          <p className="mt-1 text-[9px] text-muted-foreground">
            Clear the search or create a governed variant.
          </p>
        </div>
      )}
    </div>
  );
}

function CreativeCard({
  item,
  index,
  canCreate,
  precheck,
  pending,
}: {
  item: CreativeRecord;
  index: number;
  canCreate: boolean;
  precheck: () => void;
  pending: boolean;
}) {
  const checked = item.aiPrecheck === "Passed";
  return (
    <article className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
      <CreativePreview index={index} name={item.name} locale={item.locale} />
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold">{item.name}</div>
            <div className="mt-1 text-[9px] text-muted-foreground">
              {item.campaign}
            </div>
          </div>
          <span
            className={cn(
              "rounded-full px-2 py-1 font-mono text-[8px] uppercase",
              checked
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/10 text-amber-700 dark:text-amber-300",
            )}
          >
            {item.aiPrecheck}
          </span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {[
            ["Locale", item.locale],
            ["Format", item.format],
            ["Publisher", item.publisherApproval],
            ["Compliance", item.compliance],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg bg-secondary/45 p-2.5">
              <div className="font-mono text-[7px] uppercase text-muted-foreground">
                {label}
              </div>
              <div className="mt-1 truncate text-[9px] font-bold">{value}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
          <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
            {checked ? (
              <Check size={13} className="text-emerald-600" />
            ) : (
              <Clock3 size={13} />
            )}
            AI score {item.aiScore || "pending"}
          </div>
          <button
            onClick={precheck}
            disabled={!canCreate || pending}
            data-testid={`button-studio-precheck-${item.id}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-[9px] font-bold disabled:opacity-40"
          >
            {pending ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <ScanLine size={12} />
            )}
            Run pre-check
          </button>
        </div>
      </div>
    </article>
  );
}

function CreativePreview({
  index,
  name,
  locale,
}: {
  index: number;
  name: string;
  locale: string;
}) {
  const palettes = [
    "from-[#071a21] via-[#0b3c47] to-[#d5a65b]",
    "from-[#101329] via-[#31305f] to-[#e16d61]",
    "from-[#11170c] via-[#3b5423] to-[#d6be69]",
  ];
  return (
    <div
      className={cn(
        "relative aspect-video overflow-hidden bg-gradient-to-br p-5 text-white",
        palettes[index % palettes.length],
      )}
    >
      <div className="absolute -right-9 -top-8 h-36 w-36 rounded-full border border-white/20" />
      <div className="absolute bottom-[-52px] right-8 h-40 w-40 rounded-full bg-white/10 blur-sm" />
      <div className="relative flex h-full flex-col justify-between">
        <div className="font-mono text-[8px] uppercase tracking-[.2em] text-white/60">
          ORKIVA SCREEN CREATIVE
        </div>
        <div>
          <div className="max-w-[80%] text-[17px] font-extrabold leading-tight tracking-[-.04em]">
            {name}
          </div>
          <div className="mt-2 flex items-center gap-2 text-[8px] text-white/60">
            <Languages size={11} />
            {locale}
          </div>
        </div>
        <div className="flex items-end justify-between">
          <span className="rounded bg-white px-2 py-1 text-[8px] font-bold text-black">
            SCAN OFFER
          </span>
          <span className="grid h-9 w-9 grid-cols-4 gap-px bg-white p-1">
            {Array.from({ length: 16 }).map((_, cell) => (
              <i
                key={cell}
                className={
                  cell % 3 === 0 || cell === 10 ? "bg-black" : "bg-white"
                }
              />
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

function Generator({
  form,
  setForm,
  canCreate,
  pending,
  submit,
  error,
}: {
  form: {
    campaign: string;
    name: string;
    prompt: string;
    locale: string;
    format: string;
  };
  setForm: (form: {
    campaign: string;
    name: string;
    prompt: string;
    locale: string;
    format: string;
  }) => void;
  canCreate: boolean;
  pending: boolean;
  submit: () => void;
  error?: string;
}) {
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_.72fr]">
      <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/20 text-primary">
            <WandSparkles size={18} />
          </span>
          <div>
            <div className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
              CR-004 / governed generation
            </div>
            <h2 className="mt-1 text-[16px] font-extrabold">
              Generate a context-aware variant
            </h2>
          </div>
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Field label="Campaign">
            <input
              value={form.campaign}
              onChange={(event) =>
                setForm({ ...form, campaign: event.target.value })
              }
              disabled={!canCreate}
              className="field"
            />
          </Field>
          <Field label="Creative name">
            <input
              value={form.name}
              onChange={(event) =>
                setForm({ ...form, name: event.target.value })
              }
              disabled={!canCreate}
              className="field"
            />
          </Field>
          <Field label="Locale">
            <select
              value={form.locale}
              onChange={(event) =>
                setForm({ ...form, locale: event.target.value })
              }
              disabled={!canCreate}
              className="field"
            >
              <option>Arabic + English</option>
              <option>English</option>
              <option>Arabic</option>
            </select>
          </Field>
          <Field label="Format">
            <select
              value={form.format}
              onChange={(event) =>
                setForm({ ...form, format: event.target.value })
              }
              disabled={!canCreate}
              className="field"
            >
              <option>Landscape / 10 sec</option>
              <option>Portrait / 10 sec</option>
              <option>Landscape / static</option>
              <option>Portrait / static</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Prompt and context">
              <textarea
                value={form.prompt}
                onChange={(event) =>
                  setForm({ ...form, prompt: event.target.value })
                }
                disabled={!canCreate}
                className="field min-h-36 resize-y"
              />
            </Field>
          </div>
        </div>
        <div className="mt-5 rounded-lg border border-amber-600/20 bg-amber-500/10 p-4 text-[10px] leading-5 text-amber-900 dark:text-amber-200">
          <b>Generation does not publish.</b> The created variant starts with
          pre-check, advertiser, publisher, and compliance gates unresolved.
        </div>
        <button
          onClick={submit}
          disabled={
            !canCreate ||
            pending ||
            !form.campaign.trim() ||
            !form.name.trim() ||
            !form.prompt.trim()
          }
          data-testid="button-generate-creative"
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
        >
          {pending ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Sparkles size={13} />
          )}
          Create governed variant
        </button>
        {error && (
          <div className="mt-3 text-[9px] text-destructive">{error}</div>
        )}
      </section>
      <aside className="space-y-5">
        <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
          <div className="font-mono text-[8px] uppercase tracking-[.15em] text-sidebar-primary">
            Creative matrix
          </div>
          <div className="mt-4 space-y-3">
            {[
              ["Place", "Dubai Marina / destination intent"],
              ["Time", "Golden hour + evening"],
              ["Language", form.locale],
              ["Evidence", "QR interaction + playback"],
              ["Restrictions", "Venue and UAE content review"],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 p-3"
              >
                <div className="font-mono text-[7px] uppercase text-sidebar-foreground/40">
                  {label}
                </div>
                <div className="mt-1 text-[9px] font-bold">{value}</div>
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-xl border border-card-border bg-card p-5">
          <div className="flex items-center gap-2 text-[10px] font-bold">
            <MonitorPlay size={15} className="text-primary" />
            Screen-safe review
          </div>
          <div className="mt-3 space-y-2 text-[9px] text-muted-foreground">
            {[
              "Safe-zone and contrast pre-check",
              "QR minimum size and destination",
              "Arabic/English hierarchy",
              "Motion and duration rules",
              "Publisher restrictions",
            ].map((item) => (
              <div key={item} className="flex gap-2">
                <FileCheck2 size={12} className="shrink-0 text-primary" />
                {item}
              </div>
            ))}
          </div>
        </section>
      </aside>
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
