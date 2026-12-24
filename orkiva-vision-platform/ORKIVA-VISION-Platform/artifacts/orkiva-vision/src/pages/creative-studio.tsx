import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CircleAlert,
  Clock3,
  FileCheck2,
  Languages,
  Loader2,
  MonitorPlay,
  Palette,
  Plus,
  ScanLine,
  Search,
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
import { t, tf } from "@/lib/site-lang";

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
    <div className="mx-auto max-w-[1040px] space-y-6">
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[clamp(26px,2.6vw,32px)] font-semibold leading-[1.15] tracking-[-.025em]">
            {t("Ad studio")}
          </h1>
          <p className="mt-2 max-w-3xl text-[15px] leading-6 text-muted-foreground">
            {t(
              "Make versions of your ad for each screen, check they follow the rules, and send them for approval.",
            )}
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:flex" role="group" aria-label={t("Ad studio")}>
          <button
            onClick={() => setView("library")}
            aria-pressed={view === "library"}
            className={cn(
              "inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-lg px-2 py-2.5 text-[14px] font-semibold sm:px-4",
              view === "library"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card",
            )}
          >
            {t("Library")}
          </button>
          <button
            onClick={() => setView("generate")}
            data-testid="button-open-creative-generator"
            aria-pressed={view === "generate"}
            className={cn(
              "inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2.5 text-[14px] font-semibold sm:px-4",
              view === "generate"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card",
            )}
          >
            <Plus size={13} />
            {t("New ad version")}
          </button>
          <button
            onClick={() => setView("copilot")}
            data-testid="button-open-creative-copilot"
            aria-pressed={view === "copilot"}
            className={cn(
              "inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-2.5 text-[14px] font-semibold sm:px-4",
              view === "copilot"
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card",
            )}
          >
            <Sparkles size={13} />
            {t("Ask the AI")}
          </button>
        </div>
      </header>

      {!canCreate && (
        <div className="flex gap-3 rounded-xl border border-amber-600/20 bg-amber-500/10 p-4 text-[13px] text-amber-900 dark:text-amber-200">
          <CircleAlert size={15} />
          {t(
            "You can look at ad versions here. To make new ones, ask your company's owner to give you access.",
          )}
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
          onNew={() => setView("generate")}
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
  onNew,
  pendingId,
  loading,
}: {
  creatives: CreativeRecord[];
  query: string;
  setQuery: (value: string) => void;
  canCreate: boolean;
  precheck: (id: string) => void;
  onNew: () => void;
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
        <label className="flex flex-1 items-center gap-2 rounded-lg border border-input bg-secondary/55 px-3 py-2.5 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring">
          <Search size={14} className="text-muted-foreground" aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search by ad name or language")}
            aria-label={t("Search by ad name or language")}
            className="w-full bg-transparent text-[14px] outline-none"
          />
        </label>
        <Link
          href="/campaigns"
          className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-border px-3 py-2.5 text-center text-[14px] font-semibold"
        >
          {t("See your ads in review")}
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
          <div className="mt-3 text-[15px] font-semibold">{query.trim() ? t("No creative matches") : t("No ad versions yet")}</div>
          <p className="mt-1 px-4 text-[14px] text-muted-foreground">
            {query.trim() ? t("Clear the search, or make a new version of your ad.") : t("Make a version of your ad sized for each screen you book.")}
          </p>
          {/* The empty state carries the action that fills it. */}
          {canCreate && !query.trim() && (
            <button type="button" onClick={onNew} className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-[14px] font-semibold text-primary-foreground" data-testid="button-empty-new-version">
              <Plus size={14} aria-hidden /> {t("New ad version")}
            </button>
          )}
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
            <div className="text-[13px] font-semibold">{item.name}</div>
            <div className="mt-1 text-[12px] text-muted-foreground">
              {item.campaign}
            </div>
          </div>
          <span
            className={cn(
              "rounded-full px-2 py-1 text-[12px]",
              checked
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/10 text-amber-700 dark:text-amber-300",
            )}
          >
            {t(item.aiPrecheck)}
          </span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {[
            ["Locale", t(item.locale)],
            ["Format", t(item.format)],
            ["Publisher", t(item.publisherApproval)],
            ["Compliance", item.compliance],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg bg-secondary/45 p-2.5">
              <div className="text-[12px] text-muted-foreground">
                {t(label)}
              </div>
              <div className="mt-1 truncate text-[12px] font-semibold">{value}</div>
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
          <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
            {checked ? (
              <Check size={13} className="text-emerald-600" />
            ) : (
              <Clock3 size={13} />
            )}
            {item.aiScore
              ? tf("AI score {n}", { n: item.aiScore })
              : t("AI score pending")}
          </div>
          <button
            onClick={precheck}
            disabled={!canCreate || pending}
            data-testid={`button-studio-precheck-${item.id}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-2 text-[12px] font-semibold disabled:opacity-40"
          >
            {pending ? (
              <Loader2 size={12} className="animate-spin" />
            ) : (
              <ScanLine size={12} />
            )}
            {t("Run pre-check")}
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
        "relative aspect-video overflow-hidden bg-gradient-to-br p-5 text-foreground",
        palettes[index % palettes.length],
      )}
    >
      <div className="absolute bottom-[-52px] end-8 h-40 w-40 rounded-full bg-muted/50 blur-sm" />
      <div className="relative flex h-full flex-col justify-between">
        <div>
          <div className="max-w-[80%] text-[17px] font-semibold leading-tight tracking-[-.02em]">
            {name}
          </div>
          <div className="mt-2 flex items-center gap-2 text-[12px] text-foreground/80">
            <Languages size={11} />
            {t(locale)}
          </div>
        </div>
        <div className="flex items-end justify-between">
          <span className="rounded bg-white px-2 py-1 text-[12px] font-semibold text-black">
            {t("SCAN OFFER")}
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
            <h2 className="text-[16px] font-semibold">
              {t("Make a version of your ad")}
            </h2>
          </div>
        </div>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Field label={t("Campaign")}>
            <input
              value={form.campaign}
              onChange={(event) =>
                setForm({ ...form, campaign: event.target.value })
              }
              disabled={!canCreate}
              className="field"
            />
          </Field>
          <Field label={t("Creative name")}>
            <input
              value={form.name}
              onChange={(event) =>
                setForm({ ...form, name: event.target.value })
              }
              disabled={!canCreate}
              className="field"
            />
          </Field>
          <Field label={t("Locale")}>
            <select
              value={form.locale}
              onChange={(event) =>
                setForm({ ...form, locale: event.target.value })
              }
              disabled={!canCreate}
              className="field"
            >
              <option value="Arabic + English">{t("Arabic + English")}</option>
              <option value="English">{t("English")}</option>
              <option value="Arabic">{t("Arabic")}</option>
            </select>
          </Field>
          <Field label={t("Format")}>
            <select
              value={form.format}
              onChange={(event) =>
                setForm({ ...form, format: event.target.value })
              }
              disabled={!canCreate}
              className="field"
            >
              <option value="Landscape / 10 sec">{t("Landscape / 10 sec")}</option>
              <option value="Portrait / 10 sec">{t("Portrait / 10 sec")}</option>
              <option value="Landscape / static">{t("Landscape / static")}</option>
              <option value="Portrait / static">{t("Portrait / static")}</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <Field label={t("Prompt and context")}>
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
        <div className="mt-5 rounded-lg border border-amber-600/20 bg-amber-500/10 p-4 text-[13px] leading-5 text-amber-900 dark:text-amber-200">
          <b>{t("Making a version doesn't send it.")}</b>{" "}
          {t("Each version is checked and approved like any other ad before it plays.")}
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
          className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-[14px] font-semibold text-primary-foreground disabled:opacity-40"
        >
          {pending ? (
            <Loader2 size={13} className="animate-spin" />
          ) : (
            <Sparkles size={13} />
          )}
          {t("Make a new version")}
        </button>
        {error && (
          <div className="mt-3 text-[12px] text-destructive">{error}</div>
        )}
      </section>
      <aside className="space-y-5">
        <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
          <div className="text-[12px] text-sidebar-primary">
            {t("This version")}
          </div>
          <div className="mt-4 space-y-3">
            {[
              ["Campaign", form.campaign],
              ["Language", t(form.locale)],
              ["Format", t(form.format)],
              ["Rules", t("Checked against each screen owner's rules")],
            ].map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg border border-sidebar-border bg-sidebar-accent/35 p-3"
              >
                <div className="text-[12px] text-sidebar-foreground/72">
                  {t(label)}
                </div>
                <div className="mt-1 text-[12px] font-semibold">
                  {value}
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="rounded-xl border border-card-border bg-card p-5">
          <div className="flex items-center gap-2 text-[13px] font-semibold">
            <MonitorPlay size={15} className="text-primary" />
            {t("Screen-safe review")}
          </div>
          <div className="mt-3 space-y-2 text-[12px] text-muted-foreground">
            {[
              "Safe-zone and contrast pre-check",
              "QR minimum size and destination",
              "Arabic/English hierarchy",
              "Motion and duration rules",
              "Publisher restrictions",
            ].map((item) => (
              <div key={item} className="flex gap-2">
                <FileCheck2 size={12} className="shrink-0 text-primary" />
                {t(item)}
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
      <span className="mb-1.5 block text-[12px] text-muted-foreground">
        {label}
      </span>
      {children}
    </label>
  );
}
