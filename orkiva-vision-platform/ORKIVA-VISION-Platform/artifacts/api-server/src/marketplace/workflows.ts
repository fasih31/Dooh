import { randomBytes } from "node:crypto";
import { effectiveRoleOf, type SessionClaims } from "../auth/session";
import { peopleOfOrganization } from "../auth/accounts";
import { clean, GovernanceError, logAction } from "../governance/service";
import { governanceStore } from "../governance/store";
import { logger } from "../lib/logger";
import { queueEmails, type OutgoingEmail } from "../email/mailer";
import { emails } from "../email/templates";
import { recordStore, withLock, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";
import { cachedApprovalMode } from "./approval-authority";
import { COUNTRIES, countryOr, type Country } from "./countries";
import { TOPICS, type AdCheck, type AdCheckFinding } from "./brand-safety";
import { checkSettings } from "./company-checks";
import { notifyAdReceived, notifyAdWaiting, notifyDecision } from "./notify";
import { cancelBooking, releaseBooking } from "./commerce";
import { pacingFor } from "./pacing";
import * as rules from "./workflow-rules";
import type { Submission } from "./submissions";
import type { Booking, BookingLine, Invoice } from "./commerce";
import type { CompanyCheck } from "./company-checks";

/**
 * Workflows, the engine: stored workflows, the run log, sign-off steps, and
 * the places in the real flow that fire them. The pure rules (catalogue,
 * checking input, checking conditions) are in workflow-rules.ts.
 *
 * Where each side's sign-off sits, and why:
 * - Brands: as the ad is sent, before anyone outside the brand sees it. The
 *   ad is in "signoff", its screens are held (for at most SIGNOFF_HOURS),
 *   owners don't see the booking and the regulator doesn't see the ad.
 * - ORKIVA team: once the ad leaves the brand and before the regulator
 *   reviews it. An approval issues the invoice and payment still comes
 *   before the ad plays, so the team's check can't be after approval.
 * - Screen owners have no acceptance step in the flow, so their workflows are
 *   alerts plus one rule on their own decision only: their own screen rules
 *   can let a trusted brand through. The regulator still reviews every ad.
 *
 * Alerts and the run log never stop the flow: if one fails, the run says so
 * and the ad goes on. A sign-off is the exception: if it can't be set up or
 * checked, the ad waits and says why.
 */

export type { WorkflowSpace, TriggerId } from "./workflow-rules";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const nowIso = () => new Date().toISOString();
const newId = (prefix: string) => `${prefix}-${randomBytes(6).toString("hex")}`;

// ------------------------------------------------------------------ types kept on records

export type GateState = "queued" | "waiting" | "approved" | "declined" | "expired" | "cancelled";
export type SignoffGate = {
  id: string;
  side: "brands" | "team";
  /** The brand's own workflow name. A team check shows no names to the brand. */
  workflowName?: string;
  state: GateState;
  steps?: Array<{ label: string; by?: string; at?: string }>;
  note?: string;
  /** Why the step is stuck, when nobody can sign it or it couldn't be checked. */
  problem?: "no_one" | "check_failed";
};
export type Signoff = {
  state: "waiting" | "cleared" | "declined" | "expired" | "cancelled";
  /** The screens are held until then. With no sign-off by then the ad is cancelled and the screens released. */
  expiresAt: string;
  gates: SignoffGate[];
  /** The ORKIVA team's workflows were checked once the ad left the brand. */
  teamChecked: boolean;
  endedAt?: string;
  endedNote?: string;
  /** Set when a sign-off couldn't be set up: the ad waits rather than skipping it. */
  problem?: "setup_failed";
};

type StepDecision = { step: number; by: { id: string; name: string }; at: string; decision: "approve" | "decline"; note: string };
export type SignoffStep = {
  submissionId: string; title: string; brandName: string; brandOrganizationId: string; side: "brands" | "team";
  workflowId: string; workflowName: string; runId: string;
  steps: rules.Recipient[]; current: number; decisions: StepDecision[];
  amount: number; currency: string; screens: number; validFrom: string; validTo: string;
  submittedBy: { id: string; name: string }; expiresAt: string;
  problem?: SignoffGate["problem"];
};

type RunAction = { kind: rules.ActionKind; outcome: "done" | "waiting" | "skipped" | "failed"; to?: string[]; toIds?: string[]; emails?: number; reason?: string };
export type RunOutcome = "skipped" | "done" | "waiting" | "approved" | "declined" | "expired" | "cancelled" | "error";
export type WorkflowRun = {
  workflowId: string; workflowName: string; trigger: rules.TriggerId; at: string;
  item: { kind: "ad" | "bill" | "company"; id: string; title: string; brand?: string };
  conditions: rules.ConditionResult[];
  actions: RunAction[];
  outcome: RunOutcome;
  error?: string;
  signedOff?: Array<{ name: string; at: string; decision: "approve" | "decline"; note?: string }>;
  stepId?: string;
};

// ------------------------------------------------------------------ test hooks

type Faults = { conditions?: boolean; notify?: boolean; steps?: boolean; list?: boolean };
let faults: Faults = {};
/** Tests make parts of the engine fail on purpose, to check the flow goes on (or waits, for sign-offs). */
export function setWorkflowFaultsForTests(next: Faults) { faults = next; }

type PersonWithEmail = rules.Person & { email: string };
let peopleLookup: ((organizationId: string) => Promise<PersonWithEmail[]>) | null = null;
/** Tests give the people of each company without an accounts database. */
export function setPeopleLookupForTests(lookup: typeof peopleLookup) { peopleLookup = lookup; }

async function peopleOf(organizationId: string, session?: SessionClaims): Promise<PersonWithEmail[]> {
  let people: PersonWithEmail[] = [];
  try {
    people = peopleLookup ? await peopleLookup(organizationId) : await peopleOfOrganization(organizationId);
  } catch (error) {
    logger.warn({ event: "workflow.people_failed", err: error }, "Could not read a company's people for a workflow");
  }
  // The person asking is always one of their own company's people, even before their account is fully stored.
  if (session && session.organizationId === organizationId && !people.some((p) => p.id === session.sub))
    people = [...people, { id: session.sub, name: session.name, email: session.email, roles: [session.role], manager: isManager(session) }];
  return people;
}

// ------------------------------------------------------------------ who may do what

function workflowSpace(session: SessionClaims): rules.WorkflowSpace {
  const space = spaceOf(session);
  if (space === "government") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Workflows are for brands, screen owners and the ORKIVA team");
  return space;
}

/** Managers create and change workflows: company owners and administrators, and ORKIVA administrators. */
export function isManager(session: SessionClaims): boolean {
  return session.profile === "Owner" || session.profile === "Administrator" || session.role === "Organization Owner" || effectiveRoleOf(session.role) === "ORKIVA Admin";
}

function requireManager(session: SessionClaims) {
  if (!isManager(session)) throw new GovernanceError(403, "WORKFLOW_MANAGERS_ONLY", "Only managers in your company can create or change workflows");
}

const inputError = (error: unknown): never => {
  if (error instanceof rules.WorkflowInputError) throw new GovernanceError(422, error.code, error.message);
  throw error;
};

async function contextFor(session: SessionClaims, space: rules.WorkflowSpace): Promise<rules.CheckContext & { people: PersonWithEmail[] }> {
  const people = await peopleOf(session.organizationId, session);
  const ownScreens = space === "owners" ? await ownScreensOf(session.organizationId) : undefined;
  return { space, people, ownScreens: ownScreens?.map((s) => s.id), topics: TOPICS.map((t) => t.id), countries: Object.keys(COUNTRIES) as Country[] };
}

async function ownScreensOf(organizationId: string) {
  return (await governanceStore().listScreens())
    .filter((screen) => screen.ownerOrganizationId === organizationId)
    .map((screen) => ({ id: screen.id, name: screen.name, area: screen.area }));
}

// ------------------------------------------------------------------ workflows: read and change

const ownWorkflow = async (session: SessionClaims, id: string) => {
  const found = await recordStore().get<rules.Workflow>("workflow", clean(id, 40));
  // Another company's workflow is never found, so its existence isn't revealed.
  if (!found || found.organizationId !== session.organizationId) throw new GovernanceError(404, "WORKFLOW_NOT_FOUND", "That workflow was not found");
  return found;
};

async function listOwn(organizationId: string) {
  return recordStore().list<rules.Workflow>("workflow", { organizationId, limit: 100 });
}

const publicWorkflow = (row: StoredRecord<rules.Workflow>) => ({
  id: row.id, organizationId: row.organizationId, space: row.data.space, name: row.data.name, enabled: row.status === "on",
  trigger: row.data.trigger, conditions: row.data.conditions, actions: row.data.actions, createdBy: row.data.createdBy,
  updatedBy: row.data.updatedBy, updatedAt: row.updatedAt, createdAt: row.createdAt, version: row.data.version, template: row.data.template,
});

/** Everything the Workflows page needs, for the person's own company only. */
export async function workflowsView(session: SessionClaims) {
  const space = workflowSpace(session);
  const ctx = await contextFor(session, space);
  const rows = await listOwn(session.organizationId);
  const settings = await checkSettings();
  const checksOff = process.env["ORKIVA_COMPANY_CHECKS"]?.toLowerCase() === "off";
  const locked = rules.LOCKED_RULES.map((id) => ({
    id,
    on: id === "company_checks_brands" ? !checksOff && settings.brandsBeforeAd : id === "company_checks_owners" ? !checksOff && settings.ownersBeforePayout : true,
  }));
  return {
    space,
    canEdit: isManager(session),
    workflows: rows.map(publicWorkflow),
    locked,
    catalogue: rules.catalogueFor(space),
    people: ctx.people.map((p) => ({ id: p.id, name: p.name, roles: p.roles.map((role) => ({ role, label: rules.roleName(role) })), manager: p.manager })),
    ownScreens: space === "owners" ? await ownScreensOf(session.organizationId) : [],
    topics: TOPICS.map((t) => ({ id: t.id, label: t.label })),
    countries: Object.keys(COUNTRIES),
    templates: rules.templatesFor(space),
  };
}

export async function workflowTemplates(session: SessionClaims) {
  return rules.templatesFor(workflowSpace(session));
}

export async function createWorkflow(session: SessionClaims, input: Record<string, unknown>) {
  const space = workflowSpace(session);
  requireManager(session);
  return withLock(`workflows:${session.organizationId}`, async () => {
    const existing = await listOwn(session.organizationId);
    if (existing.length >= rules.LIMITS.workflows) throw new GovernanceError(422, "WORKFLOWS_TOO_MANY", "A company can have at most 20 workflows. Delete one first.");
    const ctx = await contextFor(session, space);
    let source: Record<string, unknown> = input;
    let template: string | undefined;
    if (typeof input.template === "string") {
      const found = rules.templatesFor(space).find((t) => t.id === clean(input.template, 60));
      if (!found) throw new GovernanceError(404, "TEMPLATE_NOT_FOUND", "That template was not found");
      // A template is added switched off, so a person checks it before it changes anything.
      source = { name: found.name, trigger: found.trigger, conditions: found.conditions, actions: found.actions, enabled: false };
      template = found.id;
    }
    let read: rules.WorkflowInput;
    try { read = rules.readWorkflow(source, ctx); } catch (error) { return inputError(error); }
    const at = nowIso();
    const record: StoredRecord<rules.Workflow> = {
      kind: "workflow", id: newId("wf"), organizationId: session.organizationId, status: read.enabled ? "on" : "off", createdAt: at, updatedAt: at,
      data: { ...read, space, createdBy: { id: session.sub, name: session.name }, version: 1, ...(template ? { template } : {}) },
    };
    await recordStore().put(record);
    await logAction(session, "workflow.created", record.id, { trigger: read.trigger, enabled: read.enabled, template: template ?? null });
    return publicWorkflow(record);
  });
}

export async function updateWorkflow(session: SessionClaims, id: string, input: Record<string, unknown>) {
  const space = workflowSpace(session);
  requireManager(session);
  return withLock(`workflows:${session.organizationId}`, async () => {
    const found = await ownWorkflow(session, id);
    if (typeof input.version === "number" && input.version !== found.data.version)
      throw new GovernanceError(409, "WORKFLOW_CHANGED", "Someone changed this workflow while you were editing. Open it again to see the latest.");
    const ctx = await contextFor(session, space);
    let read: rules.WorkflowInput;
    try { read = rules.readWorkflow({ ...input, enabled: input.enabled ?? found.status === "on" }, ctx); } catch (error) { return inputError(error); }
    const at = nowIso();
    const updated: StoredRecord<rules.Workflow> = {
      ...found, status: read.enabled ? "on" : "off", updatedAt: at,
      data: { ...found.data, ...read, space, updatedBy: { id: session.sub, name: session.name }, version: found.data.version + 1 },
    };
    await recordStore().put(updated);
    await logAction(session, "workflow.updated", found.id, { trigger: read.trigger, enabled: read.enabled, version: updated.data.version });
    return publicWorkflow(updated);
  });
}

export async function setWorkflowEnabled(session: SessionClaims, id: string, enabled: boolean) {
  const space = workflowSpace(session);
  requireManager(session);
  return withLock(`workflows:${session.organizationId}`, async () => {
    const found = await ownWorkflow(session, id);
    if (enabled) {
      // People leave and roles change: a workflow is checked again before it is switched on.
      const ctx = await contextFor(session, space);
      try { rules.readWorkflow({ ...found.data, enabled: true }, ctx); } catch (error) { return inputError(error); }
    }
    const updated: StoredRecord<rules.Workflow> = { ...found, status: enabled ? "on" : "off", updatedAt: nowIso(), data: { ...found.data, enabled, updatedBy: { id: session.sub, name: session.name }, version: found.data.version + 1 } };
    await recordStore().put(updated);
    await logAction(session, enabled ? "workflow.enabled" : "workflow.disabled", found.id, {});
    return publicWorkflow(updated);
  });
}

export async function deleteWorkflow(session: SessionClaims, id: string) {
  workflowSpace(session);
  requireManager(session);
  return withLock(`workflows:${session.organizationId}`, async () => {
    const found = await ownWorkflow(session, id);
    const store = recordStore();
    if (store.remove) await store.remove("workflow", found.id);
    else await store.put({ ...found, status: "deleted", updatedAt: nowIso() });
    await logAction(session, "workflow.deleted", found.id, { name: found.data.name });
    // Sign-offs already waiting stay: they finish or run out as usual.
    return { deleted: found.id };
  });
}

// ------------------------------------------------------------------ the run log

export async function workflowRuns(session: SessionClaims) {
  workflowSpace(session);
  const rows = await recordStore().list<WorkflowRun>("workflow_run", { organizationId: session.organizationId, limit: rules.LIMITS.runsKept });
  const runs = rows.map((row) => ({
    id: row.id, ...row.data, outcome: row.status as RunOutcome,
    forMe: row.data.actions.some((a) => a.kind === "notify" && a.toIds?.includes(session.sub)),
    actions: row.data.actions.map(({ toIds: _ids, ...rest }) => rest),
  }));
  return { runs, notices: runs.filter((run) => run.forMe).slice(0, 50) };
}

let runsSinceTrim = 0;
async function saveRun(organizationId: string, data: WorkflowRun): Promise<string> {
  const id = newId("wfr");
  const at = nowIso();
  await recordStore().put<WorkflowRun>({ kind: "workflow_run", id, organizationId, status: data.outcome, createdAt: at, updatedAt: at, data });
  if (++runsSinceTrim >= 20) { runsSinceTrim = 0; await trimRuns(organizationId); }
  return id;
}

/** Each company keeps its last 500 runs. */
export async function trimRuns(organizationId: string) {
  const store = recordStore();
  if (!store.remove) return 0;
  const rows = await store.list<WorkflowRun>("workflow_run", { organizationId, limit: 2_000 });
  const old = rows.slice(rules.LIMITS.runsKept);
  for (const row of old) await store.remove("workflow_run", row.id);
  return old.length;
}

async function updateRun(id: string | undefined, change: (run: StoredRecord<WorkflowRun>) => StoredRecord<WorkflowRun>) {
  if (!id) return;
  try {
    const found = await recordStore().get<WorkflowRun>("workflow_run", id);
    if (found) await recordStore().put(change(found));
  } catch (error) {
    logger.warn({ event: "workflow.run_update_failed", err: error }, "A workflow run could not be updated");
  }
}

// ------------------------------------------------------------------ facts about an event

const topicsOf = (text: string) => TOPICS.filter((topic) => new RegExp(topic.pattern.source, topic.pattern.flags.replace("g", "")).test(text)).map((topic) => topic.id);

async function approvedWithUs(brandOrganizationId: string, ownerOrganizationId?: string) {
  const bookings = await recordStore().list<Booking>("booking", { organizationId: brandOrganizationId, statuses: ["confirmed"], limit: "all" });
  return bookings.filter((row) => !ownerOrganizationId || row.data.lines.some((line) => line.ownerOrganizationId === ownerOrganizationId)).length;
}

type AdLike = Pick<Submission, "title" | "copy" | "validFrom" | "validTo" | "country" | "moment" | "liveLine"> & { check?: Pick<Submission["check"], "verdict" | "imageText"> };

async function adFacts(brandOrganizationId: string, ad: AdLike, lines: BookingLine[], currency: string, totalAed: number | undefined, owner?: string): Promise<rules.Facts> {
  const mine = owner ? lines.filter((line) => line.ownerOrganizationId === owner) : lines;
  const words = [ad.title, ad.copy, ad.liveLine?.template ?? "", ad.check?.imageText ?? ""].filter(Boolean).join(" \n ");
  return {
    // Brands and the team look at the whole booking with fees and VAT; an owner looks at its own screens' share.
    amount: owner ? Math.round(mine.reduce((sum, line) => sum + line.amountAed, 0) * 100) / 100 : totalAed,
    currency,
    country: countryOr(ad.country),
    screens: mine.map((line) => ({ id: line.screenId, area: line.area })),
    approvedWithUs: await approvedWithUs(brandOrganizationId, owner),
    aiVerdict: ad.check?.verdict,
    topics: topicsOf(words),
    moment: Boolean(ad.moment),
    startsAt: ad.validFrom,
    endsAt: ad.validTo,
  };
}

function check(workflow: rules.Workflow, facts: rules.Facts) {
  if (faults.conditions) throw new Error("conditions fault for tests");
  return rules.checkConditions(workflow.conditions, facts);
}

// ------------------------------------------------------------------ alerts

/** Who reviews ads now, for the notes people get. */
const reviewer = () => (cachedApprovalMode() === "orkiva" ? "ORKIVA Verification" : "the government reviewer");

const HEADLINES: Record<rules.TriggerId, (item: WorkflowRun["item"], extra: string) => string> = {
  ad_sent: (item) => `"${item.title}"${item.brand ? ` from ${item.brand}` : ""} was sent for approval.`,
  ad_for_my_screens: (item) => `"${item.title}"${item.brand ? ` from ${item.brand}` : ""} is booked on your screens and is now with ${reviewer()}.`,
  ad_approved: (item) => `"${item.title}" was approved by ${reviewer()}.`,
  ad_refused: (item) => `"${item.title}" was refused by ${reviewer()}.`,
  booking_paid: (item) => `"${item.title}" was paid.`,
  booking_ending: (item, extra) => `"${item.title}" ends on ${extra}.`,
  plays_behind: (item) => `"${item.title}" is getting fewer views than booked.`,
  company_check_sent: (item) => `${item.title} sent its trade licence or registration to check.`,
};

async function notify(organizationId: string, workflow: rules.Workflow, action: Extract<rules.Action, { kind: "notify" }>, item: WorkflowRun["item"], extra: string): Promise<RunAction> {
  try {
    if (faults.notify) throw new Error("notify fault for tests");
    // Only the workflow's own company: the people list is read for that company alone.
    const people = await peopleOf(organizationId);
    const chosen = new Map<string, PersonWithEmail>();
    for (const recipient of action.to) for (const person of rules.peopleFor(recipient, people)) chosen.set(person.id, person);
    const list = [...chosen.values()];
    let sent = 0;
    if (action.email && list.length) {
      const headline = HEADLINES[workflow.trigger](item, extra);
      const rows: Array<[string, string]> = item.brand ? [["Brand", item.brand]] : [];
      const out: OutgoingEmail[] = list.filter((p) => p.email).map((p) => emails.workflowNotice(p.email, workflow.name, headline, rows));
      await queueEmails(out);
      sent = out.length;
    }
    return { kind: "notify", outcome: list.length ? "done" : "skipped", to: list.map((p) => p.name), toIds: list.map((p) => p.id), emails: sent, ...(list.length ? {} : { reason: "no_one" }) };
  } catch (error) {
    logger.warn({ event: "workflow.notify_failed", err: error }, "A workflow alert could not be sent");
    return { kind: "notify", outcome: "failed", reason: "notify_failed" };
  }
}

async function activeWorkflows(organizationId: string, trigger: rules.TriggerId) {
  if (faults.list) throw new Error("list fault for tests");
  return (await recordStore().list<rules.Workflow>("workflow", { organizationId, statuses: ["on"], limit: 100 }))
    .filter((row) => row.data.trigger === trigger);
}

/**
 * Runs the alert-only workflows of one company for one event. Never throws:
 * a failure is written to the run log and the flow goes on.
 */
async function fireAlerts(organizationId: string, trigger: rules.TriggerId, item: WorkflowRun["item"], facts: () => Promise<rules.Facts>, extra = "", only?: (wf: StoredRecord<rules.Workflow>) => boolean) {
  try {
    const workflows = (await activeWorkflows(organizationId, trigger)).filter((wf) => !wf.data.actions.some((a) => a.kind === "require_approval" || a.kind === "auto_approve")).filter((wf) => !only || only(wf));
    if (!workflows.length) return;
    const known = await facts();
    for (const wf of workflows) {
      const run: WorkflowRun = { workflowId: wf.id, workflowName: wf.data.name, trigger, at: nowIso(), item, conditions: [], actions: [], outcome: "skipped" };
      try {
        const result = check(wf.data, known);
        run.conditions = result.results;
        if (result.matched) {
          for (const action of wf.data.actions) if (action.kind === "notify") run.actions.push(await notify(organizationId, wf.data, action, item, extra));
          run.outcome = run.actions.some((a) => a.outcome === "failed") ? "error" : "done";
          if (run.outcome === "error") run.error = "notify_failed";
        }
      } catch (error) {
        run.outcome = "error";
        run.error = "check_failed";
        logger.warn({ event: "workflow.run_failed", err: error }, "A workflow could not run");
      }
      await saveRun(organizationId, run);
    }
  } catch (error) {
    logger.warn({ event: "workflow.fire_failed", err: error, trigger }, "Workflows could not be fired");
  }
}

// ------------------------------------------------------------------ owners: their own decision only

/**
 * Owners' workflows that let a trusted brand past the owner's OWN screen rules
 * (topics and brands they don't accept). Protections near schools and kids
 * areas are never lifted, nothing else is skipped, and the regulator still
 * reviews the ad. `verdict` is the ORKIVA ad check's verdict: only "clear" counts.
 */
export async function ownerWaivers(brandOrganizationId: string, ad: AdLike, lines: BookingLine[], currency: string, adCheck: AdCheck): Promise<NonNullable<Submission["ownerWaivers"]>> {
  const out: NonNullable<Submission["ownerWaivers"]> = [];
  try {
    if (!adCheck.blockedScreens.length || ad.check?.verdict !== "clear") return out;
    const blockedIds = new Set(adCheck.blockedScreens.map((s) => s.id));
    const kidsBlocked = new Set(adCheck.findings.filter((f) => f.id.startsWith("kids-")).flatMap((f) => f.screens.map((s) => s.id)));
    const owners = [...new Set(lines.filter((line) => blockedIds.has(line.screenId)).map((line) => line.ownerOrganizationId))];
    for (const owner of owners) {
      const workflows = (await activeWorkflows(owner, "ad_for_my_screens")).filter((wf) => wf.data.actions.some((a) => a.kind === "auto_approve"));
      if (!workflows.length) continue;
      const facts = await adFacts(brandOrganizationId, ad, lines, currency, undefined, owner);
      // Each screen is checked on its own, so a screen the workflow names can never let another screen through.
      for (const line of lines) {
        if (line.ownerOrganizationId !== owner || !blockedIds.has(line.screenId) || kidsBlocked.has(line.screenId)) continue;
        if (out.some((w) => w.screenId === line.screenId)) continue;
        const lineFacts = { ...facts, screens: facts.screens?.filter((screen) => screen.id === line.screenId) };
        for (const wf of workflows) {
          let matched = false;
          try { matched = check(wf.data, lineFacts).matched; } catch { matched = false; }
          if (!matched) continue;
          out.push({ screenId: line.screenId, ownerOrganizationId: owner, workflowId: wf.id });
          break;
        }
      }
    }
  } catch (error) {
    // An owner's auto rule failing only means its own screen rules apply as usual.
    logger.warn({ event: "workflow.owner_auto_failed", err: error }, "An owner's workflow could not be checked");
    return [];
  }
  return out;
}

/** The ad check with the owners' waived screens let through, and a note saying the owner allowed it. */
export function applyWaivers(check: AdCheck, waivers: NonNullable<Submission["ownerWaivers"]>): AdCheck {
  if (!waivers.length) return check;
  const waived = new Set(waivers.map((w) => w.screenId));
  const kidsBlocked = new Set(check.findings.filter((f) => f.id.startsWith("kids-")).flatMap((f) => f.screens.map((s) => s.id)));
  const freed = (id: string) => waived.has(id) && !kidsBlocked.has(id);
  const allowed = check.blockedScreens.filter((s) => freed(s.id));
  const findings: AdCheckFinding[] = check.findings
    .map((f) => (f.id.startsWith("owner-topic-") || f.id.startsWith("owner-words-") ? { ...f, screens: f.screens.filter((s) => !freed(s.id)) } : f))
    .filter((f) => f.screens.length > 0);
  if (allowed.length) findings.push({
    id: "owner-allowed", level: "tip", from: "owner", title: "Allowed by the screen owner",
    detail: "The screen owner's own rules would keep this ad off, but the owner accepts trusted brands. It is still reviewed like any ad.",
    screens: allowed.map((s) => ({ id: s.id, name: s.name })),
  });
  return { ...check, blockedScreens: check.blockedScreens.filter((s) => !freed(s.id)), findings };
}

// ------------------------------------------------------------------ sign-offs: setting them up

type Draft = StoredRecord<Submission>;

/** Before the screens are held: will this ad wait for a sign-off? A workflow store that can't be read stops the send (it fails closed). */
export async function willWaitForSignoff(brandOrganizationId: string, ad: AdLike, lines: BookingLine[], currency: string, totalAed: number): Promise<boolean> {
  let brand: Array<StoredRecord<rules.Workflow>>;
  let team: Array<StoredRecord<rules.Workflow>>;
  try {
    brand = (await activeWorkflows(brandOrganizationId, "ad_sent")).filter(hasSignoff);
    team = (await teamWorkflows("ad_sent")).filter(hasSignoff);
  } catch (error) {
    logger.error({ event: "workflow.read_failed", err: error }, "Workflows could not be read before sending an ad");
    throw new GovernanceError(503, "WORKFLOWS_UNREADABLE", "Your company's sign-off steps couldn't be checked, so the ad wasn't sent. Nothing was charged. Try again in a minute.");
  }
  if (!brand.length && !team.length) return false;
  const facts = await adFacts(brandOrganizationId, ad, lines, currency, totalAed);
  for (const wf of [...brand, ...team]) {
    try { if (check(wf.data, facts).matched) return true; } catch { return true; }
  }
  return false;
}

const hasSignoff = (wf: StoredRecord<rules.Workflow>) => wf.data.actions.some((a) => a.kind === "require_approval");

async function teamWorkflows(trigger: rules.TriggerId) {
  if (faults.list) throw new Error("list fault for tests");
  // Only ORKIVA's own companies are read, before the limit, so other companies' workflows can never push a team gate out.
  return (await recordStore().list<rules.Workflow>("workflow", { organizationPrefix: "org-orkiva", statuses: ["on"], limit: "all" }))
    .filter((row) => row.data.space === "team" && row.data.trigger === trigger);
}

/** The step labels the page shows, in plain words, with no ids. */
async function stepLabels(organizationId: string, steps: rules.Recipient[]) {
  const people = await peopleOf(organizationId);
  return steps.map((step) => {
    if (step.kind === "managers") return "A manager";
    if (step.kind === "role") return rules.roleName(step.role);
    if (step.kind === "member") return people.find((p) => p.id === step.memberId)?.name ?? "A colleague";
    return "Anyone in the company";
  });
}

/** Who may sign the current step: in the company, named by the step, not the person who sent it, not the person who signed the step before. */
async function signersFor(step: StoredRecord<SignoffStep>) {
  const recipient = step.data.steps[step.data.current];
  if (!recipient) return [];
  const people = await peopleOf(step.organizationId);
  const signedBefore = new Set(step.data.decisions.map((d) => d.by.id));
  return rules.peopleFor(recipient, people).filter((p) => p.id !== step.data.submittedBy.id && !signedBefore.has(p.id));
}

async function makeGate(draft: Draft, side: "brands" | "team", organizationId: string, wf: StoredRecord<rules.Workflow>, runId: string, problem?: SignoffGate["problem"]): Promise<{ gate: SignoffGate; step: StoredRecord<SignoffStep> }> {
  const action = wf.data.actions.find((a) => a.kind === "require_approval") as Extract<rules.Action, { kind: "require_approval" }>;
  const at = nowIso();
  const step: StoredRecord<SignoffStep> = {
    kind: "workflow_step", id: newId("wfs"), organizationId, status: "queued", createdAt: at, updatedAt: at,
    data: {
      submissionId: draft.id, title: draft.data.title, brandName: draft.data.submittedBy.organization, brandOrganizationId: draft.organizationId, side,
      workflowId: wf.id, workflowName: wf.data.name, runId, steps: action.steps, current: 0, decisions: [],
      amount: draft.data.price?.totalAed ?? 0, currency: draft.data.price?.currency ?? "AED", screens: draft.data.screens.length,
      validFrom: draft.data.validFrom, validTo: draft.data.validTo,
      submittedBy: { id: draft.data.submittedBy.id, name: draft.data.submittedBy.name }, expiresAt: draft.data.signoff!.expiresAt,
      ...(problem ? { problem } : {}),
    },
  };
  const labels = side === "brands" ? await stepLabels(organizationId, action.steps) : [];
  const gate: SignoffGate = side === "brands"
    ? { id: step.id, side, workflowName: wf.data.name, state: "queued", steps: labels.map((label) => ({ label })), ...(problem ? { problem } : {}) }
    : { id: step.id, side, state: "queued" };
  return { gate, step };
}

/**
 * Sets up a sign-off for an ad being sent, inside submitAd, before the ad is
 * stored. Changes the draft: status "signoff" with its gates, or "waiting"
 * when nothing needs signing. Alert-only workflows of the brand run too.
 */
export async function startSignoff(session: SessionClaims, draft: Draft, lines: BookingLine[]): Promise<void> {
  const validTo = Date.parse(draft.data.validTo);
  const expiresAt = new Date(Math.min(Date.now() + rules.SIGNOFF_HOURS * HOUR, validTo)).toISOString();
  draft.data.signoff = { state: "waiting", expiresAt, gates: [], teamChecked: false };
  const item = itemOf(draft);
  const currency = draft.data.price?.currency ?? "AED";
  const total = draft.data.price?.totalAed ?? 0;
  const facts = await adFacts(draft.organizationId, draft.data, lines, currency, total);

  // The brand's own workflows: sign-offs and alerts.
  let brandWorkflows: Array<StoredRecord<rules.Workflow>> = [];
  try { brandWorkflows = await activeWorkflows(draft.organizationId, "ad_sent"); }
  catch { throw new GovernanceError(503, "WORKFLOWS_UNREADABLE", "Your company's sign-off steps couldn't be checked, so the ad wasn't sent. Nothing was charged. Try again in a minute."); }
  const steps: Array<StoredRecord<SignoffStep>> = [];
  for (const wf of brandWorkflows) {
    const run: WorkflowRun = { workflowId: wf.id, workflowName: wf.data.name, trigger: "ad_sent", at: nowIso(), item, conditions: [], actions: [], outcome: "skipped" };
    let matched = false;
    let problem: SignoffGate["problem"] | undefined;
    try {
      const result = check(wf.data, facts);
      run.conditions = result.results;
      matched = result.matched;
    } catch {
      // A sign-off whose conditions can't be checked still applies: the ad waits rather than skipping it.
      matched = hasSignoff(wf);
      problem = "check_failed";
      run.error = "check_failed";
    }
    if (matched) {
      for (const action of wf.data.actions) {
        if (action.kind === "notify") run.actions.push(await notify(draft.organizationId, wf.data, action, item, ""));
        if (action.kind === "require_approval") run.actions.push({ kind: "require_approval", outcome: "waiting" });
      }
      run.outcome = hasSignoff(wf) ? "waiting" : run.actions.some((a) => a.outcome === "failed") ? "error" : "done";
    } else if (problem) run.outcome = "error";
    const runId = await saveRunSafely(draft.organizationId, run);
    if (matched && hasSignoff(wf)) {
      const made = await makeGate(draft, "brands", draft.organizationId, wf, runId, problem);
      draft.data.signoff.gates.push(made.gate);
      steps.push(made.step);
      await updateRun(runId, (r) => ({ ...r, data: { ...r.data, stepId: made.step.id } }));
    }
  }
  if (!steps.length) await teamStage(draft, facts, steps);
  await openNext(draft, steps);
  // A sign-off that couldn't be set up keeps the ad waiting too: it fails closed.
  draft.status = draft.data.signoff.gates.length || draft.data.signoff.problem ? "signoff" : "waiting";
  if (draft.status === "waiting") { draft.data.signoff = undefined; draft.data.reviewFrom = nowIso(); }
  // On record only when the ad really waits for a sign-off.
  if (draft.status === "signoff") await logAction(session, "workflow.signoff.started", draft.id, { gates: steps.length, waits: true });
}

async function saveRunSafely(organizationId: string, run: WorkflowRun) {
  try { return await saveRun(organizationId, run); }
  catch (error) { logger.warn({ event: "workflow.run_save_failed", err: error }, "A workflow run could not be saved"); return ""; }
}

/** The ORKIVA team's workflows, once the ad leaves the brand: its sign-offs, and alerts. */
async function teamStage(draft: Draft, facts: rules.Facts, steps: Array<StoredRecord<SignoffStep>>) {
  draft.data.signoff!.teamChecked = true;
  let team: Array<StoredRecord<rules.Workflow>>;
  try { team = await teamWorkflows("ad_sent"); }
  catch {
    // Can't read the team's sign-offs: the ad waits for the team rather than skipping it.
    draft.data.signoff!.problem = "setup_failed";
    return;
  }
  const item = itemOf(draft);
  for (const wf of team) {
    const run: WorkflowRun = { workflowId: wf.id, workflowName: wf.data.name, trigger: "ad_sent", at: nowIso(), item, conditions: [], actions: [], outcome: "skipped" };
    let matched = false;
    let problem: SignoffGate["problem"] | undefined;
    try { const result = check(wf.data, facts); run.conditions = result.results; matched = result.matched; }
    catch { matched = hasSignoff(wf); problem = "check_failed"; run.error = "check_failed"; }
    if (matched) {
      for (const action of wf.data.actions) {
        if (action.kind === "notify") run.actions.push(await notify(wf.organizationId, wf.data, action, item, ""));
        if (action.kind === "require_approval") run.actions.push({ kind: "require_approval", outcome: "waiting" });
      }
      run.outcome = hasSignoff(wf) ? "waiting" : run.actions.some((a) => a.outcome === "failed") ? "error" : "done";
    } else if (problem) run.outcome = "error";
    const runId = await saveRunSafely(wf.organizationId, run);
    if (matched && hasSignoff(wf)) {
      const made = await makeGate(draft, "team", wf.organizationId, wf, runId, problem);
      draft.data.signoff!.gates.push(made.gate);
      steps.push(made.step);
      await updateRun(runId, (r) => ({ ...r, data: { ...r.data, stepId: made.step.id } }));
    }
  }
}

/** Stores new steps and opens the first gate still queued. A step that can't be stored keeps the ad waiting. */
async function openNext(draft: Draft, steps: Array<StoredRecord<SignoffStep>>) {
  const signoff = draft.data.signoff!;
  try {
    if (faults.steps) throw new Error("steps fault for tests");
    for (const step of steps) await recordStore().put(step);
  } catch (error) {
    logger.error({ event: "workflow.steps_failed", err: error }, "Sign-off steps could not be stored");
    signoff.problem = "setup_failed";
    return;
  }
  const next = signoff.gates.find((g) => g.state === "queued");
  if (!next || signoff.gates.some((g) => g.state === "waiting")) return;
  next.state = "waiting";
  const step = steps.find((s) => s.id === next.id) ?? await recordStore().get<SignoffStep>("workflow_step", next.id);
  if (!step) return;
  const opened: StoredRecord<SignoffStep> = { ...step, status: "waiting", updatedAt: nowIso() };
  if (!(await signersFor(opened)).length) { opened.data.problem = "no_one"; next.problem = "no_one"; }
  await recordStore().put(opened);
  await tellSigners(opened);
}

async function tellSigners(step: StoredRecord<SignoffStep>) {
  try {
    const signers = await signersFor(step);
    const amount = `${step.data.amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${step.data.currency}`;
    await queueEmails(signers.filter((p) => p.email).map((p) => emails.signoffWaiting(p.email, step.data.title, step.data.workflowName, amount, step.data.expiresAt)));
  } catch (error) {
    logger.warn({ event: "workflow.signoff_email_failed", err: error }, "Sign-off emails could not be sent");
  }
}

const itemOf = (sub: Draft): WorkflowRun["item"] => ({ kind: "ad", id: sub.id, title: sub.data.title, brand: sub.data.submittedBy.organization });

// ------------------------------------------------------------------ sign-offs: deciding

export async function mySignoffs(session: SessionClaims) {
  workflowSpace(session);
  const rows = await recordStore().list<SignoffStep>("workflow_step", { organizationId: session.organizationId, statuses: ["waiting"], limit: 300 });
  const out = [];
  for (const row of rows) {
    const signers = await signersFor(row);
    const canSign = signers.some((p) => p.id === session.sub);
    const reason = canSign ? null : row.data.submittedBy.id === session.sub ? "sent_it" : row.data.decisions.some((d) => d.by.id === session.sub) ? "signed_before" : "not_named";
    const labels = await stepLabels(row.organizationId, row.data.steps);
    out.push({
      id: row.id, submissionId: row.data.submissionId, title: row.data.title, side: row.data.side,
      // The team sees which brand; a brand's own people know their own brand.
      brandName: row.data.brandName, workflowName: row.data.workflowName,
      amount: row.data.amount, currency: row.data.currency, screens: row.data.screens, validFrom: row.data.validFrom, validTo: row.data.validTo,
      submittedBy: row.data.side === "brands" ? row.data.submittedBy.name : row.data.brandName,
      expiresAt: row.data.expiresAt, step: row.data.current + 1, stepCount: row.data.steps.length, stepLabel: labels[row.data.current] ?? "",
      decisions: row.data.decisions.map((d) => ({ step: d.step + 1, name: d.by.name, at: d.at, decision: d.decision, note: d.note })),
      canSign, reason, problem: row.data.problem ?? null,
    });
  }
  return { mine: out.filter((r) => r.canSign), others: out.filter((r) => !r.canSign) };
}

export async function decideSignoff(session: SessionClaims, stepId: string, input: Record<string, unknown>) {
  workflowSpace(session);
  const id = clean(stepId, 40);
  const step = await recordStore().get<SignoffStep>("workflow_step", id);
  if (!step || step.organizationId !== session.organizationId) throw new GovernanceError(404, "SIGNOFF_NOT_FOUND", "That sign-off was not found");
  return withLock(`submission:${step.data.submissionId}`, () => decideNow(session, id, input));
}

async function decideNow(session: SessionClaims, stepId: string, input: Record<string, unknown>) {
  const records = recordStore();
  const step = await records.get<SignoffStep>("workflow_step", stepId);
  if (!step || step.organizationId !== session.organizationId) throw new GovernanceError(404, "SIGNOFF_NOT_FOUND", "That sign-off was not found");
  if (step.status !== "waiting") throw new GovernanceError(409, "SIGNOFF_DONE", "This sign-off is already finished");
  const decision = input.decision === "approve" ? "approve" : input.decision === "decline" ? "decline" : null;
  if (!decision) throw new GovernanceError(422, "DECISION_INVALID", "Choose approve or decline");
  const note = clean(input.note, 400);
  if (/[<>]/.test(note)) throw new GovernanceError(422, "NOTE_INVALID", "The note can't contain < or >");
  if (decision === "decline" && note.length < 5) throw new GovernanceError(422, "SIGNOFF_NOTE_REQUIRED", "Say why you decline, so the sender knows what to change");
  const submission = await records.get<Submission>("submission", step.data.submissionId);
  if (!submission || submission.status !== "signoff") {
    await records.put({ ...step, status: "cancelled", updatedAt: nowIso() });
    throw new GovernanceError(409, "SIGNOFF_DONE", "This sign-off is already finished");
  }
  if (Date.parse(step.data.expiresAt) <= Date.now()) {
    await endSignoff(submission, "expired", "", null);
    throw new GovernanceError(409, "SIGNOFF_EXPIRED", "This sign-off ran out of time, so the ad was cancelled and its screens released");
  }
  if (step.data.submittedBy.id === session.sub) throw new GovernanceError(403, "SIGNOFF_OWN_AD", "You sent this ad, so someone else in your company signs it off");
  if (step.data.decisions.some((d) => d.by.id === session.sub)) throw new GovernanceError(403, "SIGNOFF_TWICE", "You signed the step before, so the next step needs someone else");
  if (!(await signersFor(step)).some((p) => p.id === session.sub)) throw new GovernanceError(403, "SIGNOFF_NOT_YOURS", "This step is for someone else in your company");

  const at = nowIso();
  const made: StepDecision = { step: step.data.current, by: { id: session.sub, name: session.name }, at, decision, note };
  const updated: StoredRecord<SignoffStep> = { ...step, updatedAt: at, data: { ...step.data, decisions: [...step.data.decisions, made] } };
  const signoff = submission.data.signoff!;
  const gate = signoff.gates.find((g) => g.id === step.id);
  if (gate?.steps?.[step.data.current]) gate.steps[step.data.current] = { ...gate.steps[step.data.current]!, by: session.name, at };
  await logAction(session, `workflow.signoff.${decision}`, step.id, { submissionId: submission.id, step: step.data.current + 1, note: note || null });
  await updateRun(step.data.runId, (r) => ({ ...r, updatedAt: at, data: { ...r.data, signedOff: [...(r.data.signedOff ?? []), { name: session.name, at, decision, ...(note ? { note } : {}) }] } }));

  if (decision === "decline") {
    updated.status = "declined";
    await records.put(updated);
    if (gate) { gate.state = "declined"; gate.note = note; }
    await endSignoff(submission, "declined", note, step);
    return { step: { id: updated.id, status: updated.status }, submission: { id: submission.id, status: "cancelled" } };
  }
  if (step.data.current + 1 < step.data.steps.length) {
    // The next step in order: someone else signs it.
    updated.data.current += 1;
    updated.data.problem = undefined;
    if (!(await signersFor(updated)).length) updated.data.problem = "no_one";
    if (gate) gate.problem = updated.data.problem;
    await records.put(updated);
    await records.put({ ...submission, updatedAt: at });
    await tellSigners(updated);
    return { step: { id: updated.id, status: updated.status }, submission: { id: submission.id, status: submission.status } };
  }
  updated.status = "approved";
  await records.put(updated);
  if (gate) { gate.state = "approved"; gate.problem = undefined; }
  await updateRun(step.data.runId, (r) => ({ ...r, status: "approved", data: { ...r.data, outcome: "approved" } }));
  const after = await advance(submission);
  return { step: { id: updated.id, status: updated.status }, submission: { id: after.id, status: after.status } };
}

/** A gate was signed: open the next one, check the team's workflows once the brand is done, or send the ad to the regulator. */
async function advance(submission: StoredRecord<Submission>): Promise<StoredRecord<Submission>> {
  const signoff = submission.data.signoff!;
  const steps: Array<StoredRecord<SignoffStep>> = [];
  if (!signoff.gates.some((g) => g.state === "queued" || g.state === "waiting") && !signoff.teamChecked) {
    const booking = submission.data.bookingId ? await recordStore().get<Booking>("booking", submission.data.bookingId) : null;
    const facts = await adFacts(submission.organizationId, submission.data, booking?.data.lines ?? [], submission.data.price?.currency ?? "AED", submission.data.price?.totalAed ?? 0);
    await teamStage(submission, facts, steps);
  }
  await openNext(submission, steps);
  const open = signoff.gates.some((g) => g.state === "queued" || g.state === "waiting") || signoff.problem === "setup_failed";
  const at = nowIso();
  if (open) {
    const kept = { ...submission, updatedAt: at };
    await recordStore().put(kept);
    await setBookingSignoff(submission.data.bookingId, true);
    return kept;
  }
  // Every sign-off is done: now, and only now, the regulator and the owners see it.
  const released: StoredRecord<Submission> = { ...submission, status: "waiting", updatedAt: at, data: { ...submission.data, reviewFrom: at, signoff: { ...signoff, state: "cleared", endedAt: at } } };
  await recordStore().put(released);
  await setBookingSignoff(submission.data.bookingId, false);
  await enteredReview(released);
  return released;
}

/** Ends a sign-off without sending the ad on: the ad is cancelled, the held screens released, nothing charged. */
async function endSignoff(submission: StoredRecord<Submission>, how: "declined" | "expired" | "cancelled", note: string, by: StoredRecord<SignoffStep> | null) {
  const records = recordStore();
  const at = nowIso();
  const signoff = submission.data.signoff ?? { state: "waiting", expiresAt: at, gates: [], teamChecked: false };
  for (const gate of signoff.gates) {
    if (gate.state !== "queued" && gate.state !== "waiting") continue;
    if (by && gate.id === by.id) continue;
    gate.state = how === "declined" ? "cancelled" : how;
    const step = await records.get<SignoffStep>("workflow_step", gate.id);
    if (step && (step.status === "queued" || step.status === "waiting")) {
      await records.put({ ...step, status: gate.state, updatedAt: at });
      await updateRun(step.data.runId, (r) => ({ ...r, status: gate.state, data: { ...r.data, outcome: gate.state as RunOutcome } }));
    }
  }
  if (by) await updateRun(by.data.runId, (r) => ({ ...r, status: "declined", data: { ...r.data, outcome: "declined" } }));
  if (how === "cancelled") return; // The brand cancelled it themselves: cancelSubmission stores the ad and releases the screens.
  await cancelBooking(submission.data.bookingId);
  const ended: StoredRecord<Submission> = {
    ...submission, status: "cancelled", updatedAt: at,
    data: { ...submission.data, signoff: { ...signoff, state: how, endedAt: at, ...(note ? { endedNote: note } : {}) }, cancelled: { by: by ? "workflow" : "system", name: how === "expired" ? "Sign-off ran out of time" : "Not signed off", at } },
  };
  await records.put(ended);
  try {
    const to = submission.data.submittedBy.id ? (await peopleOf(submission.organizationId)).find((p) => p.id === submission.data.submittedBy.id)?.email : null;
    if (to) await queueEmails([emails.signoffEnded(to, submission.data.title, how, note, by?.data.side === "team")]);
  } catch (error) {
    logger.warn({ event: "workflow.signoff_end_email_failed", err: error }, "The sign-off end email could not be sent");
  }
}

/** The brand cancelled an ad that was waiting for sign-off: its steps close too. */
export async function closeSignoff(submission: StoredRecord<Submission>) {
  if (!submission.data.signoff) return;
  try { await endSignoff(submission, "cancelled", "", null); }
  catch (error) { logger.warn({ event: "workflow.signoff_close_failed", err: error }, "Sign-off steps could not be closed"); }
}

async function setBookingSignoff(bookingId: string | undefined, inSignoff: boolean) {
  if (!bookingId) return;
  const found = await recordStore().get<Booking>("booking", bookingId);
  if (!found || Boolean(found.data.inSignoff) === inSignoff) return;
  await recordStore().put({ ...found, updatedAt: nowIso(), data: { ...found.data, inSignoff: inSignoff || undefined } });
}
export { setBookingSignoff };

// ------------------------------------------------------------------ the flow fires these

/** The ad is now with the regulator: the usual emails, and the owners' workflows for their screens. */
export async function enteredReview(submission: StoredRecord<Submission>) {
  const booking = submission.data.bookingId ? await recordStore().get<Booking>("booking", submission.data.bookingId) : null;
  const lines = booking?.data.lines ?? [];
  await notifyAdWaiting(submission);
  await notifyAdReceived(submission, lines);
  await fireOwners(submission, lines, "ad_for_my_screens");
}

async function fireOwners(submission: StoredRecord<Submission>, lines: BookingLine[], trigger: rules.TriggerId, item = itemOf(submission)) {
  for (const owner of new Set(lines.map((line) => line.ownerOrganizationId))) {
    try {
      const workflows = await activeWorkflows(owner, trigger);
      if (!workflows.length) continue;
      const facts = await adFacts(submission.organizationId, submission.data, lines, submission.data.price?.currency ?? "AED", undefined, owner);
      for (const wf of workflows) {
        const run: WorkflowRun = { workflowId: wf.id, workflowName: wf.data.name, trigger, at: nowIso(), item, conditions: [], actions: [], outcome: "skipped" };
        try {
          const result = check(wf.data, facts);
          run.conditions = result.results;
          if (result.matched) {
            for (const action of wf.data.actions) {
              if (action.kind === "auto_approve") {
                const used = (submission.data.ownerWaivers ?? []).some((w) => w.workflowId === wf.id);
                run.actions.push({ kind: "auto_approve", outcome: used ? "done" : "skipped", reason: used ? "rules_waived" : "nothing_to_waive" });
              }
              if (action.kind === "notify") run.actions.push(await notify(owner, wf.data, action, item, ""));
            }
            run.outcome = run.actions.some((a) => a.outcome === "failed") ? "error" : "done";
          }
        } catch {
          run.outcome = "error";
          run.error = "check_failed";
        }
        await saveRunSafely(owner, run);
      }
    } catch (error) {
      logger.warn({ event: "workflow.owner_fire_failed", err: error }, "An owner's workflows could not run");
    }
  }
}

/** The regulator decided: the brand's and the owners' alerts. */
export async function fireDecision(submission: StoredRecord<Submission>) {
  try {
    const booking = submission.data.bookingId ? await recordStore().get<Booking>("booking", submission.data.bookingId) : null;
    const lines = booking?.data.lines ?? [];
    const trigger: rules.TriggerId = submission.status === "approved" ? "ad_approved" : "ad_refused";
    const item = itemOf(submission);
    await fireAlerts(submission.organizationId, trigger, { ...item, brand: undefined }, () => adFacts(submission.organizationId, submission.data, lines, submission.data.price?.currency ?? "AED", submission.data.price?.totalAed));
    await fireOwners(submission, lines, trigger);
  } catch (error) {
    logger.warn({ event: "workflow.decision_fire_failed", err: error }, "Workflows for a decision could not run");
  }
}

/** A bill was paid: the brand's and the owners' alerts. */
export async function firePaid(invoice: StoredRecord<Invoice>) {
  try {
    const item: WorkflowRun["item"] = { kind: "bill", id: invoice.id, title: invoice.data.title, brand: invoice.data.brandName };
    const currency = invoice.data.currency ?? "AED";
    const base: rules.Facts = { currency, country: countryOr(invoice.data.country), startsAt: invoice.data.from, endsAt: invoice.data.to };
    await fireAlerts(invoice.organizationId, "booking_paid", { ...item, brand: undefined }, async () => ({ ...base, amount: invoice.data.totalAed, screens: invoice.data.lines.map((l) => ({ id: l.screenId, area: l.area })) }));
    for (const owner of new Set(invoice.data.lines.map((line) => line.ownerOrganizationId))) {
      const mine = invoice.data.lines.filter((line) => line.ownerOrganizationId === owner);
      await fireAlerts(owner, "booking_paid", item, async () => ({ ...base, amount: Math.round(mine.reduce((s, l) => s + l.amountAed, 0) * 100) / 100, screens: mine.map((l) => ({ id: l.screenId, area: l.area })) }));
    }
  } catch (error) {
    logger.warn({ event: "workflow.paid_fire_failed", err: error }, "Workflows for a payment could not run");
  }
}

/** A company sent its papers: the ORKIVA team's alerts. */
export async function fireCompanyCheck(check: StoredRecord<CompanyCheck>) {
  try {
    const teams = new Set((await teamWorkflows("company_check_sent")).map((wf) => wf.organizationId));
    for (const team of teams)
      await fireAlerts(team, "company_check_sent", { kind: "company", id: check.organizationId, title: check.data.organizationName }, async () => ({ country: countryOr(check.data.country) }));
  } catch (error) {
    logger.warn({ event: "workflow.check_fire_failed", err: error }, "Workflows for a company check could not run");
  }
}

// ------------------------------------------------------------------ the sweep: time runs out, bookings end, plays fall behind

const SYSTEM: SessionClaims = {
  sub: "system-workflows", email: "workflows@orkiva.invalid", name: "Workflows", initials: "WF", role: "Campaign Manager", portal: "advertiser",
  organizationId: "", organizationName: "", homePath: "/", activePerspectiveId: "system", profile: "Operator", perspectives: [], sessionId: "system", authTime: 0, issuedAt: 0, exp: 0,
};

async function firedBefore(organizationId: string, key: string): Promise<boolean> {
  // One marker per alert: written only if it isn't there, so two servers sweeping at once send it once,
  // and none is ever pushed out by newer ones.
  const at = nowIso();
  const fresh = await recordStore().create({ kind: "setting", id: `workflow-fired:${organizationId}:${key}`.slice(0, 200), organizationId, status: "active", createdAt: at, updatedAt: at, data: { key } });
  if (!fresh) return true;
  // Alerts sent before markers were kept one by one.
  const legacy = await recordStore().get<{ keys: string[] }>("setting", `workflow-fired:${organizationId}`);
  return Boolean(legacy?.data.keys?.includes(key));
}

/** The note an ad gets when the regulator didn't decide it in time. */
export const NOT_REVIEWED_NOTE = "Not reviewed before its start date";
export const CHANGES_NOT_SENT_NOTE = "The changes asked for weren't sent before its start date";
/** An ad that starts straight away still gets a working day in the queue before it runs out. */
const REVIEW_GRACE = 24 * HOUR;

/**
 * When a waiting ad stops holding its screens: its start date, but never less than a working day
 * after it reached the regulator, and never later than its end date.
 */
export function reviewDeadline(submission: StoredRecord<Submission>): number {
  const start = Date.parse(submission.data.validFrom);
  const reached = Date.parse(submission.data.reviewFrom ?? submission.createdAt) + REVIEW_GRACE;
  const end = Date.parse(submission.data.validTo);
  const deadline = Math.max(Number.isNaN(start) ? 0 : start, Number.isNaN(reached) ? 0 : reached);
  return Number.isNaN(end) ? deadline : Math.min(deadline, end);
}

/** Runs every hour: sign-offs that ran out, ads not reviewed in time, bookings about to end, ads falling behind, and the run log trimmed. */
export async function runWorkflowSweep(at = new Date()) {
  const result = { expired: 0, unreviewed: 0, ending: 0, behind: 0 };
  const records = recordStore();
  // Held screens never stay held quietly: past its time the ad is cancelled, the screens released and the sender told.
  for (const row of await records.list<Submission>("submission", { statuses: ["signoff"], limit: "all" })) {
    if (Date.parse(row.data.signoff?.expiresAt ?? row.createdAt) > at.getTime()) continue;
    await withLock(`submission:${row.id}`, async () => {
      const submission = await records.get<Submission>("submission", row.id);
      if (submission?.status === "signoff") { await endSignoff(submission, "expired", "", null); result.expired += 1; }
    }).catch((error) => logger.warn({ event: "workflow.expire_failed", err: error }, "A sign-off could not be ended"));
  }
  // Steps left behind by an ad that ended another way.
  for (const step of await records.list<SignoffStep>("workflow_step", { statuses: ["waiting", "queued"], limit: "all" })) {
    if (Date.parse(step.data.expiresAt) > at.getTime()) continue;
    await records.put({ ...step, status: "expired", updatedAt: nowIso() });
  }
  if (result.expired) await logAction(SYSTEM, "workflow.signoff.expired", "sweep", { count: result.expired }).catch(() => undefined);

  // An ad the regulator hasn't decided by its start date doesn't hold its screens forever: it is refused
  // with a plain reason, its screens go back on sale and the brand is told, as with any refusal.
  // An ad whose reviewer asked for changes ends the same way if the changes weren't sent by then.
  for (const row of await records.list<Submission>("submission", { statuses: ["waiting", "changes"], limit: "all" })) {
    if (reviewDeadline(row) > at.getTime()) continue;
    await withLock(`submission:${row.id}`, async () => {
      const submission = await records.get<Submission>("submission", row.id);
      if ((submission?.status !== "waiting" && submission?.status !== "changes") || reviewDeadline(submission) > at.getTime()) return;
      const changesDue = submission.status === "changes";
      await releaseBooking(submission.data.bookingId);
      const when = nowIso();
      const { changesAsked: _asked, ...kept } = submission.data;
      const updated: StoredRecord<Submission> = {
        ...submission, status: "refused", updatedAt: when,
        data: { ...kept, decision: { by: SYSTEM.sub, name: "ORKIVA", at: when, note: changesDue ? CHANGES_NOT_SENT_NOTE : NOT_REVIEWED_NOTE } },
      };
      await records.put(updated);
      result.unreviewed += 1;
      await logAction(SYSTEM, "submission.refused", submission.id, { automatic: true, reason: changesDue ? "changes_not_sent_before_start" : "not_reviewed_before_start", validFrom: submission.data.validFrom }).catch(() => undefined);
      await notifyDecision(updated, null, []);
      await fireDecision(updated);
    }).catch((error) => logger.warn({ event: "workflow.unreviewed_failed", err: error }, "An ad not reviewed in time could not be ended"));
  }

  const workflows = await records.list<rules.Workflow>("workflow", { statuses: ["on"], limit: "all" });
  const ending = workflows.filter((wf) => wf.data.trigger === "booking_ending");
  const behind = workflows.filter((wf) => wf.data.trigger === "plays_behind");
  if (ending.length || behind.length) {
    const paid = await records.list<Invoice>("invoice", { statuses: ["paid"], limit: "all" });
    for (const wf of ending) {
      const days = rules.endingDays(wf.data);
      for (const invoice of paid.filter((row) => row.organizationId === wf.organizationId)) {
        const left = Date.parse(invoice.data.to) - at.getTime();
        if (left <= 0 || left > days * DAY) continue;
        if (await firedBefore(wf.organizationId, `${wf.id}:${invoice.id}`)) continue;
        const end = invoice.data.to.slice(0, 10);
        await fireAlerts(wf.organizationId, "booking_ending", { kind: "bill", id: invoice.id, title: invoice.data.title }, async () => ({
          amount: invoice.data.totalAed, currency: invoice.data.currency ?? "AED", country: countryOr(invoice.data.country), endsAt: invoice.data.to, startsAt: invoice.data.from,
        }), end, (row) => row.id === wf.id);
        result.ending += 1;
      }
    }
    for (const wf of behind) {
      for (const invoice of paid.filter((row) => row.organizationId === wf.organizationId && row.data.submissionId)) {
        if (at.getTime() < Date.parse(invoice.data.from) || at.getTime() >= Date.parse(invoice.data.to)) continue;
        let pace: Awaited<ReturnType<typeof pacingFor>>;
        try { pace = await pacingFor(null, invoice.data.submissionId!, at); } catch { continue; }
        if (!("status" in pace) || (pace.status !== "behind" && pace.status !== "weak")) continue;
        if (await firedBefore(wf.organizationId, `${wf.id}:${invoice.id}`)) continue;
        await fireAlerts(wf.organizationId, "plays_behind", { kind: "ad", id: invoice.data.submissionId!, title: invoice.data.title }, async () => ({
          amount: invoice.data.totalAed, currency: invoice.data.currency ?? "AED", country: countryOr(invoice.data.country),
        }), "", (row) => row.id === wf.id);
        result.behind += 1;
      }
    }
  }
  for (const organizationId of new Set(workflows.map((wf) => wf.organizationId))) await trimRuns(organizationId).catch(() => 0);
  return result;
}

/** For the brand's own ad pages: the sign-off as the brand may see it. The team's check shows no names. */
export function signoffForBrand(signoff: Signoff | undefined): Signoff | undefined {
  if (!signoff) return undefined;
  return { ...signoff, gates: signoff.gates.map((g) => (g.side === "team" ? { id: g.id, side: g.side, state: g.state, ...(g.note ? { note: g.note } : {}) } : g)) };
}

/** For the ORKIVA team: only that a sign-off is going on and its own team checks, not the brand's people or workflow names. */
export function signoffForTeam(signoff: Signoff | undefined): Signoff | undefined {
  if (!signoff) return undefined;
  return { ...signoff, gates: signoff.gates.filter((g) => g.side === "team") };
}
