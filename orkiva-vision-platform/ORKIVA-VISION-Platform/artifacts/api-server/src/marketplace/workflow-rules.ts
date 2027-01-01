import type { Country } from "./countries";
import { cachedApprovalMode, type ApprovalMode } from "./approval-authority";

/**
 * Workflows, the pure part: what a workflow is, the fixed catalogue each side
 * picks from, checking a workflow before it is saved, and checking its
 * conditions against the facts of one event. Nothing here reads or writes a
 * store, so all of it is tested without a database. The engine that fires
 * workflows from the real flow is in workflows.ts.
 *
 * A workflow is "when this happens, check this, then do this". Phase 1 has
 * sign-off steps and alerts. New actions (phase 2, such as booking the same
 * screens again each month) are added as new entries in ACTIONS and a new
 * case in the engine; the stored shape stays the same.
 *
 * Locked rules are not in the catalogue at all: no action can skip payment
 * before an ad plays, permits, the government reviewer's check, company checks or the
 * ad check. The engine also refuses to run anything it did not build itself.
 */

export type WorkflowSpace = "brands" | "owners" | "team";
export const WORKFLOW_SPACES: WorkflowSpace[] = ["brands", "owners", "team"];

export type TriggerId =
  | "ad_sent"
  | "ad_for_my_screens"
  | "ad_approved"
  | "ad_refused"
  | "booking_paid"
  | "booking_ending"
  | "plays_behind"
  | "company_check_sent";

export type ConditionKind =
  | "amount_over" | "amount_under" | "country_is" | "screen_is" | "area_is"
  | "brand_trusted" | "brand_new" | "ai_clear" | "topic_is" | "has_moment" | "starts_within" | "ends_within";

export type Currency = "AED" | "SAR" | "QAR";
export const CURRENCIES: Currency[] = ["AED", "SAR", "QAR"];

export type Condition =
  | { kind: "amount_over" | "amount_under"; amount: number; currency: Currency }
  | { kind: "country_is"; countries: Country[] }
  | { kind: "screen_is"; screens: string[] }
  | { kind: "area_is"; areas: string[] }
  | { kind: "brand_trusted" | "brand_new"; approved: number }
  | { kind: "ai_clear" }
  | { kind: "topic_is"; topics: string[] }
  | { kind: "has_moment" }
  | { kind: "starts_within" | "ends_within"; days: number };

/** Who signs off or hears about it: one named person, everyone with a role, any manager, or everyone. Always in the workflow's own company. */
export type Recipient =
  | { kind: "member"; memberId: string }
  | { kind: "role"; role: string }
  | { kind: "managers" }
  | { kind: "everyone" };

export type ActionKind = "require_approval" | "auto_approve" | "notify";
export type Action =
  | { kind: "require_approval"; steps: Recipient[] }
  | { kind: "auto_approve" }
  | { kind: "notify"; to: Recipient[]; email: boolean };

export type Workflow = {
  name: string;
  space: WorkflowSpace;
  enabled: boolean;
  trigger: TriggerId;
  conditions: Condition[];
  actions: Action[];
  createdBy: { id: string; name: string };
  updatedBy?: { id: string; name: string };
  version: number;
  /** The ready-made template it started from, if any. */
  template?: string;
};

export const LIMITS = { workflows: 20, conditions: 5, actions: 3, nameLength: 80, steps: 2, recipients: 5, runsKept: 500 } as const;

/** How long screens stay held while a sign-off waits. After that the ad is cancelled and the screens go back on sale. */
export const SIGNOFF_HOURS = 72;

// ------------------------------------------------------------------ the catalogue

type TriggerInfo = { spaces: WorkflowSpace[]; conditions: ConditionKind[]; actions: ActionKind[] };

/** Each trigger is fired from one real place in the flow; see workflows.ts. */
export const TRIGGERS: Record<TriggerId, TriggerInfo> = {
  // Brands: as the ad is sent, before anyone outside the company sees it.
  // Team: as the ad leaves the brand, before the regulator sees it.
  ad_sent: { spaces: ["brands", "team"], conditions: ["amount_over", "amount_under", "country_is", "area_is", "brand_trusted", "brand_new", "ai_clear", "topic_is", "has_moment", "starts_within"], actions: ["require_approval", "notify"] },
  // Owners: an ad booked on their screens goes into the regulator's review.
  ad_for_my_screens: { spaces: ["owners"], conditions: ["amount_over", "amount_under", "country_is", "screen_is", "area_is", "brand_trusted", "brand_new", "ai_clear", "topic_is", "has_moment", "starts_within"], actions: ["auto_approve", "notify"] },
  ad_approved: { spaces: ["brands", "owners"], conditions: ["amount_over", "amount_under", "country_is", "screen_is", "area_is"], actions: ["notify"] },
  ad_refused: { spaces: ["brands", "owners"], conditions: ["country_is", "screen_is", "area_is"], actions: ["notify"] },
  booking_paid: { spaces: ["brands", "owners"], conditions: ["amount_over", "amount_under", "country_is", "screen_is", "area_is"], actions: ["notify"] },
  booking_ending: { spaces: ["brands"], conditions: ["ends_within", "amount_over", "amount_under", "country_is"], actions: ["notify"] },
  plays_behind: { spaces: ["brands"], conditions: ["amount_over", "amount_under", "country_is"], actions: ["notify"] },
  company_check_sent: { spaces: ["team"], conditions: ["country_is"], actions: ["notify"] },
};

/** Conditions some sides can't use: a brand's own screens, or trust "with us" for a brand's own rules. */
const SPACE_CONDITIONS: Record<WorkflowSpace, ConditionKind[]> = {
  brands: ["amount_over", "amount_under", "country_is", "area_is", "ai_clear", "topic_is", "has_moment", "starts_within", "ends_within"],
  owners: ["amount_over", "amount_under", "country_is", "screen_is", "area_is", "brand_trusted", "brand_new", "ai_clear", "topic_is", "has_moment", "starts_within"],
  team: ["amount_over", "amount_under", "country_is", "brand_trusted", "brand_new", "ai_clear", "topic_is", "starts_within"],
};

export const ACTIONS: Record<ActionKind, { spaces: WorkflowSpace[]; phase: 1 }> = {
  require_approval: { spaces: ["brands", "team"], phase: 1 },
  auto_approve: { spaces: ["owners"], phase: 1 },
  notify: { spaces: ["brands", "owners", "team"], phase: 1 },
};

export const BOOKING_ENDING_DAYS = 3;

export function catalogueFor(space: WorkflowSpace) {
  const triggers = (Object.entries(TRIGGERS) as Array<[TriggerId, TriggerInfo]>)
    .filter(([, info]) => info.spaces.includes(space))
    .map(([id, info]) => ({
      id,
      conditions: info.conditions.filter((kind) => SPACE_CONDITIONS[space].includes(kind)),
      actions: info.actions.filter((kind) => ACTIONS[kind].spaces.includes(space)),
    }));
  return { space, triggers, currencies: CURRENCIES, limits: LIMITS, signoffHours: SIGNOFF_HOURS, locked: lockedRuleNames() };
}

/**
 * The steps no workflow can change, enforced by the flow itself. The page
 * shows them as locked rows. Company checks follow the ORKIVA team's switches.
 */
export const LOCKED_RULES = ["regulator_review", "payment_before_run", "valid_permits", "ad_check", "company_checks_brands", "company_checks_owners", "own_company_only"] as const;
export type LockedRule = (typeof LOCKED_RULES)[number];

/** The locked review step's name: the government reviewer's check, or ORKIVA Verification while government review is switched off. */
export function lockedRuleNames(mode: ApprovalMode = cachedApprovalMode()): Partial<Record<LockedRule, string>> {
  return { regulator_review: mode === "orkiva" ? "ORKIVA Verification" : "The government reviewer's check" };
}

export function lockedStepMessage(mode: ApprovalMode = cachedApprovalMode()): string {
  return mode === "orkiva"
    ? "Payment before the ad runs, permits, ORKIVA Verification, company checks and the ad check are locked. A workflow can't skip them."
    : "Payment before the ad runs, permits, the government reviewer's check, company checks and the ad check are locked. A workflow can't skip them.";
}

/** Words that would mean skipping a locked step. A workflow that asks for one is refused, never quietly changed. */
const LOCKED_WORDS = /\b(skip|bypass|override|waive)_?(payment|pay|permit|permits|regulator|review|company|check|ai|content)|\b(approve_ad|approve_for_regulator|mark_paid|issue_approval)\b/i;

// ------------------------------------------------------------------ checking a workflow

export class WorkflowInputError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
const fail = (code: string, message: string): never => { throw new WorkflowInputError(code, message); };

export type Person = { id: string; name: string; roles: string[]; manager: boolean };
export type CheckContext = {
  space: WorkflowSpace;
  /** People in the workflow's own company. Steps and alerts can only name them. */
  people: Person[];
  /** For owners: their own screens, the only ones a condition can name. */
  ownScreens?: string[];
  topics: string[];
  countries: Country[];
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max + 1) : "");
const has = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === "string" && (list as readonly string[]).includes(value);

export function readName(value: unknown): string {
  const name = text(value, LIMITS.nameLength);
  if (name.length < 3) fail("NAME_REQUIRED", "Give the workflow a name of at least 3 letters");
  if (name.length > LIMITS.nameLength) fail("NAME_TOO_LONG", "Keep the name to 80 letters or fewer");
  if (/[<>]/.test(name)) fail("NAME_INVALID", "The name can't contain < or >");
  return name;
}

function whole(value: unknown, min: number, max: number, code: string, message: string): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < min || n > max) fail(code, message);
  return Math.round(n);
}

function readList<T extends string>(value: unknown, allowed: readonly T[] | null, max: number, code: string, message: string, maxLength = 60): T[] {
  if (!Array.isArray(value)) fail(code, message);
  const items = [...new Set((value as unknown[]).map((item) => text(item, maxLength)).filter(Boolean))];
  if (!items.length || items.length > max || items.some((item) => /[<>]/.test(item) || item.length > maxLength || (allowed && !has(allowed, item)))) fail(code, message);
  return items as T[];
}

export function readCondition(raw: unknown, ctx: CheckContext, trigger: TriggerId): Condition {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = input.kind;
  const allowed = TRIGGERS[trigger].conditions.filter((k) => SPACE_CONDITIONS[ctx.space].includes(k));
  if (!has(allowed, kind)) fail("CONDITION_INVALID", "Pick each condition from the list for this trigger");
  switch (kind as ConditionKind) {
    case "amount_over": case "amount_under": {
      const currency = has(CURRENCIES, input.currency) ? input.currency : fail("CURRENCY_INVALID", "Pick AED, SAR or QAR");
      return { kind: kind as "amount_over", amount: whole(input.amount, 1, 100_000_000, "AMOUNT_INVALID", "Give an amount from 1 to 100,000,000"), currency };
    }
    case "country_is": return { kind: "country_is", countries: readList(input.countries, ctx.countries, 3, "COUNTRY_INVALID", "Pick countries from the list") };
    case "screen_is": {
      const screens = readList(input.screens, ctx.ownScreens ?? [], 50, "SCREEN_INVALID", "Pick screens that are yours", 20);
      return { kind: "screen_is", screens };
    }
    case "area_is": return { kind: "area_is", areas: readList(input.areas, null, 20, "AREA_INVALID", "Give at most 20 areas, without < or >") };
    case "brand_trusted": case "brand_new":
      return { kind: kind as "brand_trusted", approved: whole(input.approved, 1, 100, "COUNT_INVALID", "Give a number of approved ads from 1 to 100") };
    case "ai_clear": return { kind: "ai_clear" };
    case "has_moment": return { kind: "has_moment" };
    case "topic_is": return { kind: "topic_is", topics: readList(input.topics, ctx.topics, 12, "TOPIC_INVALID", "Pick topics from the list", 30) };
    case "starts_within": return { kind: "starts_within", days: whole(input.days, 0, 60, "DAYS_INVALID", "Give a number of days from 0 to 60") };
    case "ends_within": return { kind: "ends_within", days: whole(input.days, 1, 30, "DAYS_INVALID", "Give a number of days from 1 to 30") };
  }
  return fail("CONDITION_INVALID", "Pick each condition from the list for this trigger");
}

export function readRecipient(raw: unknown, ctx: CheckContext): Recipient {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (input.kind === "managers") return { kind: "managers" };
  if (input.kind === "everyone") return { kind: "everyone" };
  if (input.kind === "member") {
    const memberId = text(input.memberId, 80);
    // Only someone in the workflow's own company: another company's people are never reachable.
    if (!ctx.people.some((person) => person.id === memberId)) fail("PERSON_NOT_IN_COMPANY", "Pick people from your own company");
    return { kind: "member", memberId };
  }
  if (input.kind === "role") {
    const role = text(input.role, 80);
    if (!ctx.people.some((person) => person.roles.includes(role))) fail("ROLE_NOT_IN_COMPANY", "Pick a role that someone in your company has");
    return { kind: "role", role };
  }
  return fail("RECIPIENT_INVALID", "Pick a person, a role, any manager or everyone");
}

export function readAction(raw: unknown, ctx: CheckContext, trigger: TriggerId): Action {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kind = input.kind;
  if (typeof kind === "string" && LOCKED_WORDS.test(kind)) fail("LOCKED_STEP", lockedStepMessage());
  const allowed = TRIGGERS[trigger].actions.filter((k) => ACTIONS[k].spaces.includes(ctx.space));
  if (!has(allowed, kind)) fail("ACTION_INVALID", "Pick each step from the list for this trigger");
  if (kind === "require_approval") {
    if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > LIMITS.steps) fail("STEPS_INVALID", "A sign-off has one or two steps");
    const steps = (input.steps as unknown[]).map((step) => {
      const recipient = readRecipient(step, ctx);
      if (recipient.kind === "everyone") fail("STEPS_INVALID", "A sign-off goes to a person, a role or any manager");
      return recipient;
    });
    if (steps.length === 2 && steps[0]!.kind === "member" && steps[1]!.kind === "member" && steps[0]!.memberId === steps[1]!.memberId)
      fail("STEPS_SAME_PERSON", "The two steps need two different people");
    return { kind: "require_approval", steps };
  }
  if (kind === "auto_approve") return { kind: "auto_approve" };
  if (!Array.isArray(input.to) || input.to.length < 1 || input.to.length > LIMITS.recipients) fail("RECIPIENTS_INVALID", "Tell one to five people or roles");
  return { kind: "notify", to: (input.to as unknown[]).map((to) => readRecipient(to, ctx)), email: input.email !== false };
}

export type WorkflowInput = Pick<Workflow, "name" | "trigger" | "conditions" | "actions" | "enabled">;

/** Checks everything a person sends and builds a clean workflow from it. Unknown fields are dropped, locked steps refused. */
export function readWorkflow(raw: unknown, ctx: CheckContext): WorkflowInput {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  for (const key of Object.keys(input)) if (LOCKED_WORDS.test(key) || LOCKED_WORDS.test(String(input[key] ?? "").slice(0, 60)))
    fail("LOCKED_STEP", lockedStepMessage());
  const name = readName(input.name);
  const trigger = input.trigger;
  if (!has(Object.keys(TRIGGERS) as TriggerId[], trigger) || !TRIGGERS[trigger].spaces.includes(ctx.space)) fail("TRIGGER_INVALID", "Pick when it runs from the list");
  const conditionsIn = input.conditions === undefined ? [] : input.conditions;
  if (!Array.isArray(conditionsIn) || conditionsIn.length > LIMITS.conditions) fail("CONDITIONS_TOO_MANY", "Use at most 5 conditions");
  const conditions = (conditionsIn as unknown[]).map((condition) => readCondition(condition, ctx, trigger as TriggerId));
  if (new Set(conditions.map((c) => c.kind)).size !== conditions.length) fail("CONDITION_TWICE", "Use each condition once");
  if (!Array.isArray(input.actions) || input.actions.length < 1) fail("ACTIONS_REQUIRED", "Add at least one step to take");
  if ((input.actions as unknown[]).length > LIMITS.actions) fail("ACTIONS_TOO_MANY", "Use at most 3 steps");
  const actions = (input.actions as unknown[]).map((action) => readAction(action, ctx, trigger as TriggerId));
  if (actions.filter((a) => a.kind === "require_approval").length > 1 || actions.filter((a) => a.kind === "auto_approve").length > 1)
    fail("ACTION_TWICE", "Use each kind of step once");
  if (actions.some((a) => a.kind === "auto_approve") && actions.some((a) => a.kind === "require_approval"))
    fail("ACTION_INVALID", "Pick each step from the list for this trigger");
  return { name, trigger: trigger as TriggerId, conditions, actions, enabled: input.enabled === true };
}

// ------------------------------------------------------------------ checking conditions against an event

/** What is known about one event. A missing fact means the condition can't be checked for this trigger. */
export type Facts = {
  amount?: number;
  currency?: string;
  country?: string;
  screens?: Array<{ id: string; area: string }>;
  approvedWithUs?: number;
  aiVerdict?: string;
  topics?: string[];
  moment?: boolean;
  startsAt?: string;
  endsAt?: string;
};

/** The three Gulf currencies are pegged to the US dollar, so amounts compare at the fixed rates. */
const PER_DOLLAR: Record<Currency, number> = { AED: 3.6725, SAR: 3.75, QAR: 3.64 };
export function convert(amount: number, from: string, to: Currency): number | null {
  if (!has(CURRENCIES, from)) return null;
  return from === to ? amount : (amount / PER_DOLLAR[from]) * PER_DOLLAR[to];
}

export type ConditionResult = { kind: ConditionKind; matched: boolean; unknown?: boolean };
const DAY = 86_400_000;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function checkCondition(condition: Condition, facts: Facts, now = new Date()): ConditionResult {
  const unknown = (): ConditionResult => ({ kind: condition.kind, matched: false, unknown: true });
  const result = (matched: boolean): ConditionResult => ({ kind: condition.kind, matched });
  switch (condition.kind) {
    case "amount_over": case "amount_under": {
      if (facts.amount === undefined || !facts.currency) return unknown();
      const limit = convert(condition.amount, condition.currency, facts.currency as Currency);
      if (limit === null || !has(CURRENCIES, facts.currency)) return unknown();
      return result(condition.kind === "amount_over" ? facts.amount > limit : facts.amount < limit);
    }
    case "country_is": return facts.country ? result(condition.countries.includes(facts.country as Country)) : unknown();
    case "screen_is": return facts.screens ? result(facts.screens.some((s) => condition.screens.includes(s.id))) : unknown();
    case "area_is": return facts.screens ? result(facts.screens.some((s) => condition.areas.some((area) => same(area, s.area)))) : unknown();
    case "brand_trusted": return facts.approvedWithUs === undefined ? unknown() : result(facts.approvedWithUs >= condition.approved);
    case "brand_new": return facts.approvedWithUs === undefined ? unknown() : result(facts.approvedWithUs < condition.approved);
    case "ai_clear": return facts.aiVerdict ? result(facts.aiVerdict === "clear") : unknown();
    case "topic_is": return facts.topics ? result(facts.topics.some((topic) => condition.topics.includes(topic))) : unknown();
    case "has_moment": return facts.moment === undefined ? unknown() : result(facts.moment);
    case "starts_within": return facts.startsAt ? result(Date.parse(facts.startsAt) - now.getTime() <= condition.days * DAY) : unknown();
    case "ends_within": {
      if (!facts.endsAt) return unknown();
      const left = Date.parse(facts.endsAt) - now.getTime();
      return result(left > 0 && left <= condition.days * DAY);
    }
  }
}

/** Every condition must hold. A condition that can't be checked does not hold. */
export function checkConditions(conditions: Condition[], facts: Facts, now = new Date()) {
  const results = conditions.map((condition) => checkCondition(condition, facts, now));
  return { results, matched: results.every((r) => r.matched) };
}

/** The days an alert for a booking ending looks ahead: its own condition, else three days. */
export const endingDays = (workflow: Pick<Workflow, "conditions">) =>
  (workflow.conditions.find((c) => c.kind === "ends_within") as { days: number } | undefined)?.days ?? BOOKING_ENDING_DAYS;

// ------------------------------------------------------------------ who

/** The people a recipient means, inside the company's own people only. */
export function peopleFor<P extends Person>(recipient: Recipient, people: P[]): P[] {
  switch (recipient.kind) {
    case "member": return people.filter((p) => p.id === recipient.memberId);
    case "role": return people.filter((p) => p.roles.includes(recipient.role));
    case "managers": return people.filter((p) => p.manager);
    case "everyone": return people;
  }
}

/** Plain names for the roles people hold, without dashes. Unknown roles keep their own words. */
const ROLE_NAMES: Record<string, string> = {
  "Organization Owner": "Company owner",
  "Super Admin": "ORKIVA administrator",
  "ORKIVA Platform Administrator": "ORKIVA administrator",
  "Internal ORKIVA Admin": "ORKIVA administrator",
  "ORKIVA Compliance Admin": "ORKIVA compliance",
  "Compliance Reviewer": "Compliance reviewer",
  "ORKIVA Finance Admin": "ORKIVA finance",
  "Publisher Finance User": "Finance",
  "Finance / Billing User": "Finance",
  "Publisher Finance": "Finance",
  "Publisher Administrator": "Screen manager",
  "Publisher Operations User": "Screen operations",
  "Publisher Operations": "Screen operations",
  "Publisher / Media Owner": "Screen owner",
  "Venue Owner / Partner": "Venue partner",
  "Advertiser — Brand": "Marketing",
  "Advertiser — Individual / SMB": "Marketing",
  "Advertiser — Enterprise": "Marketing",
  "Campaign Manager": "Campaign manager",
  "Agency Administrator": "Agency manager",
  "Agency Manager": "Agency manager",
  "Agency User": "Agency staff",
  "Creative / Designer": "Designer",
  "Client Approver": "Approver",
};
export const roleName = (role: string) => ROLE_NAMES[role] ?? role.replace(/\s*[—–-]\s*/g, ", ").replace(/\s*\/\s*/g, " or ");

// ------------------------------------------------------------------ ready-made templates

export type Template = { id: string; space: WorkflowSpace; name: string; description: string; trigger: TriggerId; conditions: Condition[]; actions: Action[] };

const MANAGERS: Recipient = { kind: "managers" };
const EVERYONE: Recipient = { kind: "everyone" };

/** Three to five per side, in plain words. Added switched off, so nothing changes until a person checks it and switches it on. */
export const TEMPLATES: Template[] = [
  { id: "brand-manager-over-20k", space: "brands", name: "A manager signs off on ads over AED 20,000", description: "Ads over the amount wait for a manager in your company before they go to the government reviewer.",
    trigger: "ad_sent", conditions: [{ kind: "amount_over", amount: 20_000, currency: "AED" }], actions: [{ kind: "require_approval", steps: [MANAGERS] }] },
  { id: "brand-two-steps-over-100k", space: "brands", name: "Two sign-offs for campaigns over AED 100,000", description: "Two different managers sign off, one after the other, before a big campaign is sent on.",
    trigger: "ad_sent", conditions: [{ kind: "amount_over", amount: 100_000, currency: "AED" }], actions: [{ kind: "require_approval", steps: [MANAGERS, MANAGERS] }] },
  { id: "brand-refused-alert", space: "brands", name: "Tell the team when an ad is refused", description: "Everyone in your company hears when the government reviewer refuses an ad, with an email.",
    trigger: "ad_refused", conditions: [], actions: [{ kind: "notify", to: [EVERYONE], email: true }] },
  { id: "brand-ending-alert", space: "brands", name: "Remind managers 3 days before a booking ends", description: "A note to managers so they can book again in time.",
    trigger: "booking_ending", conditions: [{ kind: "ends_within", days: 3 }], actions: [{ kind: "notify", to: [MANAGERS], email: true }] },
  { id: "brand-behind-alert", space: "brands", name: "Tell managers when plays fall behind", description: "A note when a running ad gets fewer views than booked.",
    trigger: "plays_behind", conditions: [], actions: [{ kind: "notify", to: [MANAGERS], email: true }] },

  { id: "owner-trusted-auto", space: "owners", name: "Accept trusted brands on our side", description: "Brands with 3 approved ads on your screens get past your own screen rules once the ad check is clear. The government reviewer still reviews every ad.",
    trigger: "ad_for_my_screens", conditions: [{ kind: "brand_trusted", approved: 3 }, { kind: "ai_clear" }], actions: [{ kind: "auto_approve" }, { kind: "notify", to: [MANAGERS], email: false }] },
  { id: "owner-big-booking", space: "owners", name: "Big bookings go to a manager", description: "A manager hears about bookings over AED 25,000 on your screens.",
    trigger: "ad_for_my_screens", conditions: [{ kind: "amount_over", amount: 25_000, currency: "AED" }], actions: [{ kind: "notify", to: [MANAGERS], email: true }] },
  { id: "owner-paid-alert", space: "owners", name: "Tell us when a booking is paid", description: "Everyone in your company hears when a booking on your screens is paid.",
    trigger: "booking_paid", conditions: [], actions: [{ kind: "notify", to: [EVERYONE], email: true }] },
  { id: "owner-refused-alert", space: "owners", name: "Tell managers when an ad is refused", description: "A note when the government reviewer refuses an ad booked on your screens.",
    trigger: "ad_refused", conditions: [], actions: [{ kind: "notify", to: [MANAGERS], email: false }] },

  { id: "team-second-approver", space: "team", name: "Second approver for bookings over AED 50,000", description: "A second person on the ORKIVA team signs off before a big booking goes to the government reviewer. Saudi and Qatari bookings compare at the same value.",
    trigger: "ad_sent", conditions: [{ kind: "amount_over", amount: 50_000, currency: "AED" }], actions: [{ kind: "require_approval", steps: [MANAGERS] }] },
  { id: "team-new-brands", space: "team", name: "Look at first ads from new brands", description: "A note to the team when a brand with no approved ads sends one.",
    trigger: "ad_sent", conditions: [{ kind: "brand_new", approved: 1 }], actions: [{ kind: "notify", to: [MANAGERS], email: false }] },
  { id: "team-company-check", space: "team", name: "Tell us when a company sends its licence", description: "Managers hear when a trade licence or registration is waiting to be checked.",
    trigger: "company_check_sent", conditions: [], actions: [{ kind: "notify", to: [MANAGERS], email: false }] },
];

export const templatesFor = (space: WorkflowSpace) => TEMPLATES.filter((template) => template.space === space);
