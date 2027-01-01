import { demoIdentities, type SessionClaims } from "../auth/session";
import { peopleOfOrganization } from "../auth/accounts";
import { countryOr } from "../marketplace/countries";
import { recordStore, type RecordKind } from "../marketplace/records";
import { managesCompany } from "../marketplace/spaces";
import { canSeeAllScreens, GovernanceError, listScreensFor, reviewScope } from "./service";
import { governanceStore, type ActionFilter, type GovernanceAction } from "./store";

/**
 * The Activity page's list, straight from the audit record, newest first. Three readers:
 * - the ORKIVA team (canSeeAllScreens): everything.
 * - a government office: screens, ads, approvals and emergency messages in its countries, and its own people.
 * - a company's owner or administrator: its own people, and what others did to its own screens, ads and money.
 * Everyone else is refused.
 */
export type ActivityEntry = {
  id: string;
  at: string;
  action: string;
  /** Who did it: the person for your own people and for the team and government, only the organization for a company's view of others. */
  who: string;
  /** What it was about, such as the ad's or the screen's name, when it has one. */
  about: string | null;
};
export type ActivityScope = "team" | "country" | "company";

const LIMIT = 200;
const OWN_KINDS: RecordKind[] = ["submission", "invoice", "payout", "refund_request", "credit_note", "company_check", "install", "support"];
/** What a company may read about when someone outside it acted on its records. Internal notes and team settings are not here. */
const SHOWN_TO_COMPANY = /^(submission|screen|listing|invoice|payout|refund|credit-note|company-check|install|pacing|approval|support)\./;
const HIDDEN_FROM_COMPANY = new Set(["support.updated", "approval.issued"]);

const peopleIds = async (organizationId: string) => [
  ...(await peopleOfOrganization(organizationId)).map((person) => person.id),
  ...demoIdentities.filter((person) => person.organizationId === organizationId).map((person) => person.sub),
];

async function officeFilter(session: SessionClaims): Promise<ActionFilter> {
  const store = governanceStore();
  const scope = await reviewScope(session);
  const countries = scope === "all" ? null : new Set(scope);
  const screens = new Set((await listScreensFor(session, false)).map((s) => s.id));
  const subjects = new Set<string>(screens);
  for (const approval of await store.listApprovals())
    if (approval.claims.screens.some((id) => screens.has(id))) subjects.add(approval.tid);
  for (const row of await recordStore().list<{ country?: unknown }>("submission", { limit: "all" }))
    if (!countries || countries.has(countryOr(row.data.country))) subjects.add(row.id);
  for (const row of await recordStore().list<{ claims?: { screens?: string[] } }>("alert", { limit: 500 }))
    if ((row.data.claims?.screens ?? []).some((id) => screens.has(id))) subjects.add(row.id);
  return { subjects: [...subjects], actorIds: await peopleIds(session.organizationId), actorOrganizationId: session.organizationId };
}

async function companyFilter(session: SessionClaims): Promise<ActionFilter> {
  const organizationId = session.organizationId;
  const subjects = new Set((await governanceStore().listScreens()).filter((s) => s.ownerOrganizationId === organizationId).map((s) => s.id));
  for (const kind of OWN_KINDS)
    for (const row of await recordStore().list<{ decision?: { tid?: string } }>(kind, { organizationId, limit: 2_000 })) {
      subjects.add(row.id);
      if (kind === "submission" && row.data.decision?.tid) subjects.add(row.data.decision.tid);
    }
  return { subjects: [...subjects], actorIds: await peopleIds(organizationId), actorOrganizationId: organizationId };
}

/** Earlier versions logged a sign-off for every ad sent, also when none was asked for. Those entries stay in the audit record but aren't shown as something that happened. */
const neverHappened = (a: GovernanceAction) => a.action === "workflow.signoff.started" && a.detail["gates"] === 0 && a.detail["waits"] !== true;

const nameOf = (actorName: string) => actorName.replace(/\s*\([^()]*\)\s*$/, "") || actorName;
const organizationOf = (actorName: string) => /\(([^()]*)\)\s*$/.exec(actorName)?.[1]?.trim() || "ORKIVA";

async function namesFor(actions: GovernanceAction[]): Promise<Map<string, string>> {
  const names = new Map((await governanceStore().listScreens()).map((s) => [s.id, s.name]));
  const wanted = [...new Set(actions.filter((a) => a.action.startsWith("submission.") || a.action.startsWith("approval.")).map((a) => a.subject))].filter((id) => !names.has(id));
  await Promise.all(wanted.map(async (id) => {
    const title = (await recordStore().get<{ title?: string }>("submission", id))?.data.title ?? (await governanceStore().getApproval(id))?.claims.title;
    if (title) names.set(id, title);
  }));
  return names;
}

export async function activityFor(session: SessionClaims): Promise<{ scope: ActivityScope; actions: ActivityEntry[] }> {
  const store = governanceStore();
  const scope: ActivityScope | null = canSeeAllScreens(session) ? "team" : session.role === "Regulator" ? "country" : managesCompany(session) ? "company" : null;
  if (!scope) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only your company's owner or administrator can see this record.");
  let actions: GovernanceAction[];
  let own = (_action: GovernanceAction) => true;
  if (scope === "team") actions = await store.listActions(LIMIT);
  else if (scope === "country") actions = await store.listActions(LIMIT, await officeFilter(session));
  else {
    const filter = await companyFilter(session);
    const people = new Set(filter.actorIds);
    // An entry that names its organization is judged by that alone: a person who moved here keeps what they did elsewhere private.
    own = (a) => (a.actorOrganizationId ? a.actorOrganizationId === session.organizationId : people.has(a.actorId));
    const mine = new Set(filter.subjects);
    actions = (await store.listActions(1_000, filter))
      .filter((a) => own(a) || (mine.has(a.subject) && SHOWN_TO_COMPANY.test(a.action) && !HIDDEN_FROM_COMPANY.has(a.action)))
      .slice(0, LIMIT);
  }
  actions = actions.filter((a) => !neverHappened(a));
  const names = await namesFor(actions);
  return {
    scope,
    actions: actions.map((a) => ({
      id: a.id, at: a.at, action: a.action,
      who: own(a) ? (scope === "company" ? nameOf(a.actorName) : a.actorName) : organizationOf(a.actorName),
      about: names.get(a.subject) ?? (typeof a.detail["name"] === "string" ? a.detail["name"] : typeof a.detail["title"] === "string" ? a.detail["title"] : null),
    })),
  };
}
