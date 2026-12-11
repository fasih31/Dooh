import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  Gauge,
  Loader2,
  LockKeyhole,
  Monitor,
  ShieldCheck,
} from "lucide-react";
import { Link, useParams } from "wouter";
import { getScreenOS, publishPublisherAsset } from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";

const money = (value: number) => `AED ${value.toLocaleString("en-AE")}`;

export function PublisherAssetDetail() {
  const { id = "" } = useParams<{ id: string }>();
  const { identity, role } = useWorkspace();
  const stateQuery = useQuery({
    queryKey: ["screenos", role],
    queryFn: getScreenOS,
  });
  const publish = useMutation({
    mutationFn: () => publishPublisherAsset(id),
    onSuccess: () => stateQuery.refetch(),
  });
  const asset = stateQuery.data?.publisher.assets.find(
    (item) => item.id === id,
  );

  if (stateQuery.isLoading)
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center">
        <Loader2 size={24} className="animate-spin text-primary" />
        <p className="mt-3 text-[10px] text-muted-foreground">
          Reading the organization-scoped passport
        </p>
      </div>
    );
  if (stateQuery.isError)
    return (
      <AssetState
        icon={CircleAlert}
        title="Passport state is unavailable"
        detail="No fallback publisher data is being shown. Restore the API connection and retry."
      />
    );
  if (!asset)
    return (
      <AssetState
        icon={LockKeyhole}
        title="Screen Passport is outside your scope"
        detail="The record does not exist or is not owned by the organization in this signed session."
      />
    );

  const isPublished = ["verified", "available", "live"].includes(
    asset.status.toLowerCase(),
  );

  const gates = [
    ["Ownership and authority", asset.passport >= 20],
    ["Location and permit", asset.passport >= 40],
    ["Technical specifications", asset.passport >= 60],
    ["CMS and Edge evidence", asset.passport >= 80],
    ["Marketplace publication", isPublished],
  ] as const;

  return (
    <div className="mx-auto max-w-[1120px]">
      <Link
        href="/screenos/publisher"
        className="inline-flex items-center gap-2 font-mono text-[9px] uppercase tracking-[.15em] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={13} />
        Publisher OS / inventory
      </Link>
      <div className="mt-5 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <div className="mb-3 inline-flex rounded-full border border-amber-600/20 bg-amber-500/10 px-2.5 py-1 font-mono text-[8px] uppercase tracking-[.12em] text-amber-800 dark:text-amber-200">
            {asset.status}
          </div>
          <h1 className="text-[clamp(28px,4vw,42px)] font-extrabold tracking-[-.055em]">
            {asset.name}
          </h1>
          <p className="mt-2 text-[11px] text-muted-foreground">
            {asset.network} · {asset.id}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-card px-4 py-3 text-right">
          <div className="font-mono text-[8px] uppercase tracking-[.14em] text-muted-foreground">
            Signed organization
          </div>
          <div className="mt-1 text-[11px] font-bold">
            {identity.organization}
          </div>
        </div>
      </div>

      <div className="mt-7 grid gap-5 lg:grid-cols-[1.1fr_.9fr]">
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-mono text-[9px] uppercase tracking-[.16em] text-muted-foreground">
                Screen Passport
              </div>
              <h2 className="mt-1 text-[19px] font-extrabold">
                Verification record
              </h2>
            </div>
            <ShieldCheck size={22} className="text-primary" />
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <Metric
              icon={Gauge}
              label="Passport completeness"
              value={`${asset.passport}%`}
            />
            <Metric
              icon={Monitor}
              label="Availability"
              value={asset.availability}
            />
            <Metric
              icon={CheckCircle2}
              label="Publisher floor"
              value={`AED ${asset.floor} CPM`}
            />
            <Metric
              icon={Gauge}
              label="Occupancy"
              value={`${asset.occupancy}%`}
            />
          </div>
          <div className="mt-6 rounded-lg border border-primary/20 bg-accent/10 p-4">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-bold">Verification completion</span>
              <span className="font-mono text-primary">{asset.passport}%</span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${asset.passport}%` }}
              />
            </div>
            <p className="mt-3 text-[9px] leading-4 text-muted-foreground">
              This draft remains unavailable to marketplace buyers until the
              evidence and publication gates are complete.
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground shadow-sm md:p-6">
          <div className="font-mono text-[9px] uppercase tracking-[.16em] text-sidebar-primary">
            Publication gate
          </div>
          <h2 className="mt-1 text-[18px] font-extrabold">
            Controlled readiness
          </h2>
          <div className="mt-5 space-y-2">
            {gates.map(([label, passed]) => (
              <div
                key={label}
                className="flex items-center justify-between gap-3 rounded-lg border border-sidebar-border bg-sidebar-accent/35 px-3 py-3"
              >
                <span className="text-[10px] font-semibold">{label}</span>
                <span
                  className={`font-mono text-[8px] uppercase ${passed ? "text-emerald-300" : "text-sidebar-foreground/40"}`}
                >
                  {passed ? "passed" : "pending"}
                </span>
              </div>
            ))}
          </div>
          <div className="mt-5 border-t border-sidebar-border pt-4">
            <div className="text-[9px] text-sidebar-foreground/50">
              Projected revenue
            </div>
            <div className="mt-1 font-mono text-[22px] text-sidebar-primary">
              {money(asset.revenue)}
            </div>
          </div>
          {["ORKIVA Admin", "Compliance Reviewer"].includes(role) &&
            !isPublished && (
              <button
                onClick={() => publish.mutate()}
                disabled={publish.isPending}
                className="mt-5 w-full rounded-lg bg-sidebar-primary px-4 py-3 text-sm font-bold text-sidebar-primary-foreground disabled:opacity-50"
                data-testid="button-publish-asset"
              >
                {publish.isPending ? "Publishing…" : "Verify and publish"}
              </button>
            )}
          {publish.isError && (
            <p className="mt-3 text-sm text-red-300">{publish.error.message}</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Gauge;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-secondary/35 p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[8px] uppercase tracking-[.12em] text-muted-foreground">
          {label}
        </span>
        <Icon size={14} className="text-primary" />
      </div>
      <div className="mt-3 text-[14px] font-bold">{value}</div>
    </div>
  );
}

function AssetState({
  icon: Icon,
  title,
  detail,
}: {
  icon: typeof CircleAlert;
  title: string;
  detail: string;
}) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center">
      <div className="w-full rounded-2xl border border-border bg-card p-8 text-center">
        <Icon size={25} className="mx-auto text-destructive" />
        <h1 className="mt-4 text-[22px] font-extrabold">{title}</h1>
        <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
          {detail}
        </p>
        <Link
          href="/screenos/publisher"
          className="mt-5 inline-flex rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground"
        >
          Return to Publisher OS
        </Link>
      </div>
    </div>
  );
}
