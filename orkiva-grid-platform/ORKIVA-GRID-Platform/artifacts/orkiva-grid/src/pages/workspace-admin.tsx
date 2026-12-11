import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BadgeCheck,
  Check,
  CircleAlert,
  KeyRound,
  Link2,
  Loader2,
  LockKeyhole,
  MailPlus,
  Network,
  ShieldCheck,
  UserCog,
} from "lucide-react";
import {
  assignAccessProfile,
  getScreenOS,
  inviteWorkspaceMember,
  type AccessProfile,
} from "@/lib/screenos-client";
import { useWorkspace } from "@/lib/workspace-context";

const tabs = [
  "Members & profiles",
  "Authority matrix",
  "Security controls",
  "Integrations",
] as const;
type Tab = (typeof tabs)[number];
const cn = (...classes: Array<string | false | undefined>) =>
  classes.filter(Boolean).join(" ");

const authorityActions = [
  {
    action: "Plan and create campaigns",
    roles: ["Campaign Manager", "Agency Administrator"],
  },
  {
    action: "Create creative variants",
    roles: ["Creative / Designer", "Campaign Manager"],
  },
  { action: "Approve advertiser spend", roles: ["Client Approver"] },
  {
    action: "Manage publisher inventory",
    roles: ["Publisher Operations", "Publisher Administrator"],
  },
  { action: "Release settlement", roles: ["Publisher Finance"] },
  { action: "Review policy and evidence", roles: ["Compliance Reviewer"] },
  {
    action: "Invite and assign profiles",
    roles: [
      "Organization Owner",
      "Agency Administrator",
      "Publisher Administrator",
    ],
  },
];

function profileAllows(profile: AccessProfile, requiredRoles: string[]) {
  return profile.roles.some((role) => requiredRoles.includes(role));
}

export function WorkspaceAdmin() {
  const { role, session } = useWorkspace();
  const [tab, setTab] = useState<Tab>("Members & profiles");
  const [invite, setInvite] = useState({
    email: "",
    profileId: "campaign-specialist",
  });
  const [selections, setSelections] = useState<Record<string, string>>({});
  const queryClient = useQueryClient();
  const stateQuery = useQuery({
    queryKey: ["screenos", session?.activePerspectiveId],
    queryFn: getScreenOS,
  });
  const inviteMutation = useMutation({
    mutationFn: inviteWorkspaceMember,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["screenos"] });
      setInvite((current) => ({ ...current, email: "" }));
    },
  });
  const accessMutation = useMutation({
    mutationFn: ({ id, profileId }: { id: string; profileId: string }) =>
      assignAccessProfile(id, profileId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["screenos"] }),
  });
  const state = stateQuery.data;
  const canManage =
    role === "Organization Owner" ||
    role === "ORKIVA Admin" ||
    [
      "Agency Administrator",
      "Publisher Administrator",
      "Advertiser — Enterprise",
    ].includes(session?.role ?? "");
  const profileByName = useMemo(
    () =>
      new Map(
        state?.workspace.accessProfiles.map((profile) => [
          profile.name,
          profile.id,
        ]) ?? [],
      ),
    [state],
  );

  if (stateQuery.isLoading)
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-primary" />
      </div>
    );
  if (!state)
    return (
      <div className="rounded-xl border border-destructive/20 bg-destructive/10 p-5 text-[10px] text-destructive">
        Workspace state is unavailable.
      </div>
    );

  return (
    <div className="mx-auto max-w-[1220px] space-y-6">
      <header className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[.18em] text-muted-foreground">
            Organization / identity and authority
          </div>
          <h1 className="mt-2 text-[clamp(30px,4vw,48px)] font-extrabold tracking-[-.06em]">
            One identity. Explicit perspectives.
          </h1>
          <p className="mt-3 max-w-3xl text-[11px] leading-5 text-muted-foreground">
            Give a small-business owner several job perspectives without
            blending their dashboards or permissions. Every switch is server
            validated, session rotated, organization scoped, and auditable.
          </p>
        </div>
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3">
          <div className="flex items-center gap-2 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
            <ShieldCheck size={15} />
            {state.workspace.members.length} scoped members
          </div>
          <div className="mt-1 font-mono text-[7px] uppercase tracking-[.12em] text-emerald-700/70 dark:text-emerald-300/70">
            SERVER ENFORCED · AUDIT ON
          </div>
        </div>
      </header>

      <section className="grid gap-3 md:grid-cols-3">
        <Summary
          icon={KeyRound}
          label="Session boundary"
          value={state.workspace.securitySummary.session}
        />
        <Summary
          icon={LockKeyhole}
          label="Authorization"
          value={state.workspace.securitySummary.authorization}
        />
        <Summary
          icon={ShieldCheck}
          label="Mutation controls"
          value={state.workspace.securitySummary.mutation}
        />
      </section>

      <div className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1.5">
        {tabs.map((item) => (
          <button
            key={item}
            onClick={() => setTab(item)}
            className={cn(
              "shrink-0 rounded-lg px-4 py-2 text-[10px] font-bold",
              tab === item
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary",
            )}
          >
            {item}
          </button>
        ))}
      </div>

      {tab === "Members & profiles" && (
        <div className="grid gap-5 xl:grid-cols-[1.35fr_.65fr]">
          <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
            <Header
              eyebrow="44 / governed membership"
              title={`${state.workspace.members.length} members in this organization scope`}
            />
            {state.workspace.members.length ? (
              state.workspace.members.map((item) => {
                const selected =
                  selections[item.id] ??
                  profileByName.get(item.profile) ??
                  state.workspace.accessProfiles[0]?.id ??
                  "";
                return (
                  <div
                    key={item.id}
                    className="border-t border-border px-5 py-4 first:border-0"
                  >
                    <div className="grid gap-4 md:grid-cols-[1fr_.75fr_auto] md:items-center">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary font-mono text-[10px] font-bold text-primary">
                          {item.name
                            .split(" ")
                            .map((value) => value[0])
                            .join("")
                            .slice(0, 2)
                            .toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-[11px] font-bold">
                            {item.name}
                          </div>
                          <div className="mt-1 truncate text-[8px] text-muted-foreground">
                            {item.email} · {item.organization}
                          </div>
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold">
                          {item.profile}
                        </div>
                        <div className="mt-1 text-[8px] text-muted-foreground">
                          {item.roles.length} perspective
                          {item.roles.length === 1 ? "" : "s"} ·{" "}
                          {item.roles.join(" · ")}
                        </div>
                      </div>
                      <State value={item.status} />
                    </div>
                    {canManage && (
                      <div className="mt-3 flex flex-col gap-2 rounded-lg bg-secondary/35 p-3 sm:flex-row sm:items-center">
                        <select
                          aria-label={`Access profile for ${item.name}`}
                          value={selected}
                          onChange={(event) =>
                            setSelections((current) => ({
                              ...current,
                              [item.id]: event.target.value,
                            }))
                          }
                          className="field flex-1"
                        >
                          {state.workspace.accessProfiles.map((profile) => (
                            <option key={profile.id} value={profile.id}>
                              {profile.name} · {profile.risk}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() =>
                            accessMutation.mutate({
                              id: item.id,
                              profileId: selected,
                            })
                          }
                          disabled={
                            accessMutation.isPending ||
                            profileByName.get(item.profile) === selected
                          }
                          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[9px] font-bold text-primary-foreground disabled:opacity-40"
                        >
                          <UserCog size={13} />
                          Apply profile
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="p-10 text-center text-[10px] text-muted-foreground">
                No members are visible inside this organization boundary.
              </div>
            )}
          </section>
          <aside className="space-y-4">
            <section className="rounded-xl border border-card-border bg-card p-5 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/20 text-primary">
                  <MailPlus size={18} />
                </span>
                <div>
                  <div className="font-mono text-[8px] uppercase text-muted-foreground">
                    O-033 / invite
                  </div>
                  <div className="mt-1 text-[13px] font-extrabold">
                    Invite with a profile
                  </div>
                </div>
              </div>
              {!canManage && (
                <div className="mt-4 flex gap-2 rounded-lg border border-amber-600/20 bg-amber-500/10 p-3 text-[9px] text-amber-900 dark:text-amber-200">
                  <CircleAlert size={13} />
                  Workspace administrator authority required.
                </div>
              )}
              <div className="mt-5 space-y-4">
                <Field label="Email">
                  <input
                    type="email"
                    value={invite.email}
                    onChange={(event) =>
                      setInvite({ ...invite, email: event.target.value })
                    }
                    disabled={!canManage}
                    placeholder="name@company.com"
                    className="field"
                  />
                </Field>
                <Field label="Access profile">
                  <select
                    value={invite.profileId}
                    onChange={(event) =>
                      setInvite({ ...invite, profileId: event.target.value })
                    }
                    disabled={!canManage}
                    className="field"
                  >
                    {state.workspace.accessProfiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <button
                  onClick={() =>
                    inviteMutation.mutate({
                      email: invite.email,
                      role: "Campaign Manager",
                      profileId: invite.profileId,
                    })
                  }
                  disabled={
                    !canManage ||
                    !invite.email.includes("@") ||
                    inviteMutation.isPending
                  }
                  data-testid="button-invite-workspace-member"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[10px] font-bold text-primary-foreground disabled:opacity-40"
                >
                  {inviteMutation.isPending && (
                    <Loader2 size={13} className="animate-spin" />
                  )}
              Send invitation
                </button>
                {inviteMutation.isError && (
                  <div className="text-[9px] text-destructive">
                    {inviteMutation.error.message}
                  </div>
                )}
                {inviteMutation.isSuccess && (
                  <div className="flex gap-2 text-[9px] text-emerald-700 dark:text-emerald-300">
                    <Check size={13} />
                Invitation saved. Email delivery will start when your email
                service is connected.
                  </div>
                )}
              </div>
            </section>
            {accessMutation.isSuccess && (
              <section className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4">
                <div className="flex gap-2 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                  <BadgeCheck size={15} />
                  Access profile updated
                </div>
                <p className="mt-2 text-[9px] leading-4 text-emerald-800/70 dark:text-emerald-200/70">
                  {accessMutation.data.enforcement}
                </p>
                {accessMutation.data.warnings.map((warning) => (
                  <p
                    key={warning}
                    className="mt-2 flex gap-2 text-[9px] leading-4 text-amber-900 dark:text-amber-200"
                  >
                    <AlertTriangle size={13} className="shrink-0" />
                    {warning}
                  </p>
                ))}
              </section>
            )}
          </aside>
        </div>
      )}

      {tab === "Authority matrix" && (
        <div className="space-y-5">
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {state.workspace.accessProfiles.map((profile) => (
              <article
                key={profile.id}
                className="rounded-xl border border-card-border bg-card p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/15 text-primary">
                    <UserCog size={17} />
                  </span>
                  <State value={profile.risk} />
                </div>
                <h2 className="mt-4 text-[14px] font-extrabold">
                  {profile.name}
                </h2>
                <p className="mt-2 min-h-12 text-[9px] leading-4 text-muted-foreground">
                  {profile.description}
                </p>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {profile.roles.map((item) => (
                    <span
                      key={item}
                      className="rounded-md bg-secondary px-2 py-1 text-[8px] font-bold"
                    >
                      {item}
                    </span>
                  ))}
                </div>
                <div className="mt-4 border-t border-border pt-3">
                  {profile.safeguards.map((item) => (
                    <div
                      key={item}
                      className="mt-2 flex gap-2 text-[8px] leading-4 text-muted-foreground first:mt-0"
                    >
                      <Check
                        size={11}
                        className="mt-0.5 shrink-0 text-emerald-600"
                      />
                      {item}
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </section>
          <section className="overflow-hidden rounded-xl border border-card-border bg-card shadow-sm">
            <Header
              eyebrow="Effective authority by profile"
              title="Readable action matrix"
            />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-center">
                <thead className="bg-secondary/35 font-mono text-[7px] uppercase tracking-[.1em] text-muted-foreground">
                  <tr>
                    <th className="sticky left-0 z-10 bg-secondary px-5 py-3 text-left font-medium">
                      Action
                    </th>
                    {state.workspace.accessProfiles.map((item) => (
                      <th key={item.id} className="px-3 py-3 font-medium">
                        {item.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {authorityActions.map((item) => (
                    <tr key={item.action} className="border-t border-border">
                      <td className="sticky left-0 bg-card px-5 py-4 text-left text-[10px] font-bold">
                        {item.action}
                      </td>
                      {state.workspace.accessProfiles.map((profile) => (
                        <td key={profile.id} className="px-3 py-4">
                          {profileAllows(profile, item.roles) ? (
                            <Check
                              size={14}
                              className="mx-auto text-emerald-600"
                            />
                          ) : (
                            <span className="text-[10px] text-muted-foreground/25">
                              —
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <div className="flex gap-3 rounded-xl border border-amber-500/20 bg-amber-500/10 p-4 text-[9px] leading-4 text-amber-900 dark:text-amber-200">
            <AlertTriangle size={15} className="shrink-0" />
            <span>
              <b>Small-company exception:</b> combined authority is allowed when
              necessary, but finance release and spend approval should require
              step-up authentication, explicit confirmation, and a monthly owner
              review. Larger teams should split these responsibilities.
            </span>
          </div>
        </div>
      )}

      {tab === "Security controls" && (
        <div className="space-y-5">
          <section className="grid gap-4 md:grid-cols-2">
            {state.trust.security.map((control) => (
              <article
                key={control.id}
                className="rounded-xl border border-card-border bg-card p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="font-mono text-[8px] uppercase tracking-[.14em] text-primary">
                    {control.id}
                  </div>
                  <State value={control.state} />
                </div>
                <h2 className="mt-3 text-[13px] font-extrabold">
                  {control.control}
                </h2>
                <p className="mt-2 text-[9px] leading-4 text-muted-foreground">
                  {control.detail}
                </p>
              </article>
            ))}
          </section>
          <div className="flex gap-3 rounded-xl border border-primary/20 bg-accent/10 p-5 text-[9px] leading-5 text-muted-foreground">
            <LockKeyhole size={16} className="mt-0.5 shrink-0 text-primary" />
            <span>
              <b className="text-foreground">Production security gate:</b>{" "}
              {state.workspace.securitySummary.productionBoundary}. Local
              controls are verified implementation evidence, not a
              penetration-test or infrastructure certification.
            </span>
          </div>
        </div>
      )}

      {tab === "Integrations" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {state.workspace.integrations.map((item) => (
            <section
              key={item.id}
              className="rounded-xl border border-card-border bg-card p-5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary text-primary">
                  {item.category === "Security" ? (
                    <ShieldCheck size={18} />
                  ) : item.category === "Exchange" ? (
                    <Network size={18} />
                  ) : (
                    <Link2 size={18} />
                  )}
                </span>
                <State value={item.status} />
              </div>
              <div className="mt-4 font-mono text-[8px] uppercase text-muted-foreground">
                {item.category}
              </div>
              <h2 className="mt-1 text-[14px] font-extrabold">{item.name}</h2>
              <p className="mt-2 text-[9px] leading-4 text-muted-foreground">
                {item.detail}
              </p>
              <div className="mt-4 rounded-lg bg-secondary/45 p-3">
                <div className="font-mono text-[7px] uppercase text-muted-foreground">
                  Owner
                </div>
                <div className="mt-1 text-[9px] font-bold">{item.owner}</div>
              </div>
              <div className="mt-3 flex gap-2 text-[9px] leading-4 text-amber-800 dark:text-amber-200">
                <KeyRound size={13} className="mt-0.5 shrink-0" />
                {item.boundary}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function Summary({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof ShieldCheck;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-card-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2 font-mono text-[8px] uppercase tracking-[.12em] text-muted-foreground">
        <Icon size={13} className="text-primary" />
        {label}
      </div>
      <div className="mt-2 text-[10px] font-bold leading-4">{value}</div>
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
  const good = /active|enforced|standard|low|sandbox|declared|reference/i.test(
    value,
  );
  const warn =
    /invited|elevated|combined|roadmap|not commissioned|commissioning/i.test(
      value,
    );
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
