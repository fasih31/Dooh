import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Check,
  ChevronRight,
  CircleAlert,
  FileCheck2,
  Loader2,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Link } from "wouter";
import {
  getScreenOS,
  saveOnboarding,
  type OrganizationProfile,
} from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";

const steps = ["Account", "Organization", "AI policy", "Team", "Review"];
const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");

export function Onboarding() {
  const queryClient = useQueryClient();
  const { role, session, portal } = useWorkspace();
  const stateQuery = useQuery({
    queryKey: ["onboarding-organization", session?.sessionId],
    queryFn: getScreenOS,
    enabled: Boolean(session),
  });
  const [step, setStep] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [complete, setComplete] = useState(false);
  const [hydratedOrganizationId, setHydratedOrganizationId] = useState("");
  const [profile, setProfile] = useState<Partial<OrganizationProfile>>({
    companyName: session?.organizationName ?? "",
    accountType:
      portal === "publisher"
        ? "Publisher"
        : portal === "agency"
          ? "Agency"
          : "Brand",
    market: "United Arab Emirates",
    industry: "",
    currency: "AED",
    timezone: "Asia/Dubai",
    language: "English + Arabic",
    aiAutonomy: "Assisted",
    approvalPolicy: "Human approval before spend and activation",
    teamInvites: 0,
  });
  useEffect(() => {
    const organization = stateQuery.data?.organization;
    if (!organization || organization.id === hydratedOrganizationId) return;
    setProfile(organization);
    setHydratedOrganizationId(organization.id);
  }, [stateQuery.data, hydratedOrganizationId]);
  const save = useMutation({
    mutationFn: (finish: boolean) =>
      saveOnboarding({ ...profile, complete: finish }),
    onSuccess: (data, finish) => {
      setProfile(data);
      queryClient.invalidateQueries({ queryKey: ["screenos"] });
      queryClient.invalidateQueries({ queryKey: ["portal-home-screenos"] });
      if (finish) setComplete(true);
    },
  });
  const canEdit = Boolean(
    session &&
    [
      "Campaign Manager",
      "Advertiser — Individual / SMB",
      "Advertiser — Brand",
      "Advertiser — Enterprise",
      "Agency Administrator",
      "Publisher / Media Owner",
      "Publisher Administrator",
      "Venue Owner / Partner",
      "Internal ORKIVA Admin",
      "ORKIVA Platform Administrator",
      "Super Admin",
    ].includes(session.role),
  );
  const primaryAction =
    portal === "publisher"
      ? { href: "/screenos/publisher/assets/new", label: "Add first asset" }
      : { href: "/planner", label: "Build first campaign" };

  if (complete)
    return (
      <div className="mx-auto flex min-h-[68vh] max-w-2xl flex-col items-center justify-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
          <Check size={26} />
        </div>
        <div className="mt-4 font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
          O-036 / onboarding complete
        </div>
        <h1 className="mt-2 text-[30px] font-extrabold tracking-[-.05em]">
          Your governed workspace is ready.
        </h1>
        <p className="mt-3 max-w-lg text-[11px] leading-5 text-muted-foreground">
          Organization settings are saved. KYB remains pending and transaction
          authority stays inside the selected approval policy.
        </p>
        <div className="mt-6 flex gap-2">
          <Link
            href={primaryAction.href}
            className="rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground"
          >
            {primaryAction.label}
          </Link>
          <Link
            href="/screenos"
            className="rounded-lg border border-border px-4 py-2.5 text-[10px] font-bold"
          >
            Open ScreenOS
          </Link>
        </div>
      </div>
    );

  return (
    <div className="mx-auto max-w-[1120px]">
      <div className="mb-8">
        <div className="font-mono text-[10px] uppercase tracking-[.2em] text-muted-foreground">
          Company onboarding / O-001 – O-043
        </div>
        <h1 className="mt-2 text-[clamp(28px,4vw,42px)] font-extrabold tracking-[-.055em]">
          Set the rules before the grid moves.
        </h1>
        <p className="mt-2 max-w-2xl text-[12px] leading-6 text-muted-foreground">
          Identity, market, AI authority, approvals, and team access become
          reusable organization policy.
        </p>
      </div>
      <div className="mb-5 grid gap-2 sm:grid-cols-5">
        {steps.map((item, index) => (
          <div
            key={item}
            className={cn(
              "rounded-lg border px-3 py-2.5",
              index === step
                ? "border-primary/30 bg-accent/15"
                : index < step
                  ? "border-emerald-500/20 bg-emerald-500/10"
                  : "border-border bg-card",
            )}
          >
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold",
                  index <= step
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-muted-foreground",
                )}
              >
                {index < step ? <Check size={11} /> : index + 1}
              </span>
              <span className="text-[9px] font-bold">{item}</span>
            </div>
          </div>
        ))}
      </div>
      {!canEdit && (
        <div className="mb-5 flex gap-3 rounded-lg border border-amber-600/20 bg-amber-500/10 p-4 text-[10px] text-amber-900 dark:text-amber-200">
          <CircleAlert size={15} className="shrink-0" />
          Organization owner or administrator authority is required to change
          onboarding.
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[1fr_.36fr]">
        <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm md:p-7">
          {step === 0 && (
            <div>
              <Title
                icon={Building2}
                eyebrow="O-002 – O-010"
                title="Choose the operating profile"
          detail="Choose the option that best matches how your organization will use ORKIVA. You can add more roles later."
              />
              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                {[
                  "SMB",
                  "Brand",
                  "Enterprise",
                  "Agency",
                  "Publisher",
                  "Government",
                ].map((item) => (
                  <button
                    key={item}
                    onClick={() =>
                      setProfile({ ...profile, accountType: item })
                    }
                    disabled={!canEdit}
                    className={cn(
                      "rounded-xl border p-4 text-left disabled:opacity-50",
                      profile.accountType === item
                        ? "border-primary bg-accent/15"
                        : "border-border hover:bg-secondary",
                    )}
                  >
                    <div className="text-[11px] font-bold">{item}</div>
                    <div className="mt-1 text-[9px] text-muted-foreground">
                      {item === "Publisher"
                        ? "Supply, revenue, and operations"
                        : "Demand, planning, and measurement"}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
          {step === 1 && (
            <div>
              <Title
                icon={Building2}
                eyebrow="O-011 – O-029"
                title="Organization and market"
          detail="Add the basic company details used for your workspace, billing, and verification."
              />
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <Field label="Company name">
                  <input
                    value={profile.companyName}
                    onChange={(e) =>
                      setProfile({ ...profile, companyName: e.target.value })
                    }
                    disabled={!canEdit}
                    className="field"
                  />
                </Field>
                <Field label="Industry">
                  <input
                    value={profile.industry}
                    onChange={(e) =>
                      setProfile({ ...profile, industry: e.target.value })
                    }
                    disabled={!canEdit}
                    className="field"
                  />
                </Field>
                <Field label="Primary market">
                  <select
                    value={profile.market}
                    onChange={(e) =>
                      setProfile({ ...profile, market: e.target.value })
                    }
                    disabled={!canEdit}
                    className="field"
                  >
                    <option>United Arab Emirates</option>
                    <option>Saudi Arabia</option>
                    <option>Qatar</option>
                    <option>GCC / multi-market</option>
                  </select>
                </Field>
                <Field label="Currency">
                  <select
                    value={profile.currency}
                    onChange={(e) =>
                      setProfile({ ...profile, currency: e.target.value })
                    }
                    disabled={!canEdit}
                    className="field"
                  >
                    <option>AED</option>
                    <option>SAR</option>
                    <option>USD</option>
                  </select>
                </Field>
                <Field label="Time zone">
                  <input
                    value={profile.timezone}
                    onChange={(e) =>
                      setProfile({ ...profile, timezone: e.target.value })
                    }
                    disabled={!canEdit}
                    className="field"
                  />
                </Field>
                <Field label="Language">
                  <select
                    value={profile.language}
                    onChange={(e) =>
                      setProfile({ ...profile, language: e.target.value })
                    }
                    disabled={!canEdit}
                    className="field"
                  >
                    <option>English + Arabic</option>
                    <option>English</option>
                    <option>Arabic</option>
                  </select>
                </Field>
              </div>
            </div>
          )}
          {step === 2 && (
            <div>
              <Title
                icon={Sparkles}
                eyebrow="O-030 – O-032"
          title="AI assistance and approvals"
          detail="Choose how much the AI may help. A person still controls spending and publishing according to your approval rules."
              />
              <div className="mt-6 space-y-3">
                {[
                  ["Copilot", "Recommend only; every change is manual"],
                  ["Assisted", "Low-risk optimizations inside explicit limits"],
                  [
                    "Autopilot",
                    "Policy-authorized actions with approval thresholds",
                  ],
                ].map(([value, detail]) => (
                  <button
                    key={value}
                    onClick={() =>
                      setProfile({ ...profile, aiAutonomy: value })
                    }
                    disabled={!canEdit}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-xl border p-4 text-left disabled:opacity-50",
                      profile.aiAutonomy === value
                        ? "border-primary bg-accent/15"
                        : "border-border",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 h-4 w-4 rounded-full border",
                        profile.aiAutonomy === value
                          ? "border-4 border-primary"
                          : "border-border",
                      )}
                    />
                    <span>
                      <span className="block text-[11px] font-bold">
                        {value}
                      </span>
                      <span className="mt-1 block text-[9px] text-muted-foreground">
                        {detail}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-5">
                <Field label="Campaign approval policy">
                  <select
                    value={profile.approvalPolicy}
                    onChange={(e) =>
                      setProfile({ ...profile, approvalPolicy: e.target.value })
                    }
                    disabled={!canEdit}
                    className="field"
                  >
                    <option>Human approval before spend and activation</option>
                    <option>Human approval above AED 5,000</option>
                    <option>Dual approval for all transactions</option>
                  </select>
                </Field>
              </div>
            </div>
          )}
          {step === 3 && (
            <div>
              <Title
                icon={Users}
                eyebrow="O-033 – O-034"
          title="Invite your team"
          detail="Choose what each person can do. Access begins only after the invitation is accepted."
              />
              <div className="mt-6 rounded-xl border border-border bg-secondary/35 p-5">
                <Field label="Planned team invitations">
                  <input
                    type="number"
                    min="0"
                    max="50"
                    value={profile.teamInvites}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        teamInvites: Number(e.target.value),
                      })
                    }
                    disabled={!canEdit}
                    className="field"
                  />
                </Field>
                <div className="mt-4 grid gap-2 sm:grid-cols-3">
                  {[
                    "Campaign Manager",
                    "Client Approver",
                    "Finance / Billing",
                  ].map((item) => (
                    <div key={item} className="rounded-lg bg-card p-3">
                      <ShieldCheck size={14} className="text-primary" />
                      <div className="mt-2 text-[10px] font-bold">{item}</div>
                      <div className="mt-1 text-[9px] text-muted-foreground">
                        Least-privilege role template
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {step === 4 && (
            <div>
              <Title
                icon={FileCheck2}
                eyebrow="O-035 – O-043"
                title="Review and submit for verification"
                detail="Completing setup starts KYB review; it does not automatically approve the organization."
              />
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                {[
                  ["Company", profile.companyName],
                  ["Account type", profile.accountType],
                  ["Market", profile.market],
                  ["Industry", profile.industry],
                  ["AI autonomy", profile.aiAutonomy],
                  ["Approval policy", profile.approvalPolicy],
                ].map(([label, value]) => (
                  <div
                    key={label as string}
                    className="rounded-lg bg-secondary/55 p-3"
                  >
                    <div className="font-mono text-[8px] uppercase tracking-[.12em] text-muted-foreground">
                      {label as string}
                    </div>
                    <div className="mt-1.5 text-[10px] font-bold">
                      {value as string}
                    </div>
                  </div>
                ))}
              </div>
              <label className="mt-5 flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  disabled={!canEdit}
                  className="mt-0.5 h-4 w-4 accent-[hsl(var(--primary))]"
                />
                <span className="text-[10px] leading-5">
                  <b>I confirm this organization profile is accurate.</b>
                  <span className="block text-muted-foreground">
                    KYB, authorized signatory, and submitted documents remain
                    subject to review.
                  </span>
                </span>
              </label>
            </div>
          )}
          <div className="mt-7 flex items-center justify-between border-t border-border pt-5">
            <button
              onClick={() => setStep((current) => Math.max(0, current - 1))}
              disabled={step === 0 || save.isPending}
              className="rounded-lg px-3.5 py-2.5 text-[10px] font-bold text-muted-foreground disabled:opacity-40"
            >
              Back
            </button>
            <div className="flex gap-2">
              <button
                onClick={() => save.mutate(false)}
                disabled={!canEdit || save.isPending}
                className="rounded-lg border border-border px-3.5 py-2.5 text-[10px] font-bold disabled:opacity-40"
              >
                Save progress
              </button>
              {step < steps.length - 1 ? (
                <button
                  onClick={() => setStep((current) => current + 1)}
                  disabled={!canEdit}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
                >
                  Continue <ChevronRight size={13} />
                </button>
              ) : (
                <button
                  onClick={() => save.mutate(true)}
                  disabled={!canEdit || !confirmed || save.isPending}
                  className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
                >
                  {save.isPending && (
                    <Loader2 size={13} className="animate-spin" />
                  )}
                  Complete setup
                </button>
              )}
            </div>
          </div>
          {save.isError && (
            <div className="mt-3 text-[10px] text-destructive">
              {save.error.message}
            </div>
          )}
        </section>
        <aside className="space-y-5">
          <section className="rounded-xl border border-sidebar-border bg-sidebar p-5 text-sidebar-foreground">
            <div className="font-mono text-[9px] uppercase tracking-[.16em] text-sidebar-primary">
              Trust boundary
            </div>
            <div className="mt-2 text-[13px] font-bold">
              Setup is not verification
            </div>
            <p className="mt-3 text-[10px] leading-5 text-sidebar-foreground/55">
              Company details, signatory authority, tax information, and
              documents require independent review before transaction authority
              expands.
            </p>
          </section>
          <section className="rounded-xl border border-card-border bg-card p-5">
            <div className="text-[11px] font-bold">Current experience role</div>
            <div className="mt-2 font-mono text-[10px] text-primary">
              {session?.role ?? role}
            </div>
            <p className="mt-2 text-[9px] leading-4 text-muted-foreground">
              Editing follows the signed organization-owner or administrator
              role; viewing alone does not grant setup authority.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Title({
  icon: Icon,
  eyebrow,
  title,
  detail,
}: {
  icon: typeof Building2;
  eyebrow: string;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/20 text-primary">
        <Icon size={17} />
      </span>
      <div>
        <div className="font-mono text-[8px] uppercase tracking-[.15em] text-muted-foreground">
          {eyebrow}
        </div>
        <h2 className="mt-1 text-[17px] font-extrabold">{title}</h2>
        <p className="mt-1 text-[10px] leading-5 text-muted-foreground">
          {detail}
        </p>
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
