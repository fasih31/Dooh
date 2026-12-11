import { randomUUID } from "node:crypto";
import { getPool } from "@workspace/db";
import type { SessionClaims } from "../auth/session";

export type PlannerBrief = {
  objective: string;
  market: string;
  budget: number;
  audience: string;
  flight: string;
};

export type WorkspacePreferences = {
  workspaceName: string;
  primaryMarket: string;
  requireVerifiedEvidence: boolean;
  confidence: "conservative" | "balanced" | "exploratory";
  notifications: {
    campaignHealth: boolean;
    evidenceBundles: boolean;
    weeklyDigest: boolean;
  };
};

export async function savePlanDraft(session: SessionClaims, brief: PlannerBrief) {
  const id = `ai-plan-${randomUUID()}`;
  const result = await getPool().query(
    `insert into ai_plans(id,organization_id,created_by,status,brief)
     values($1,$2,$3,'draft',$4::jsonb)
     returning id,status,brief,plan,"created_at" as "createdAt","updated_at" as "updatedAt"`,
    [id, session.organizationId, session.sub, JSON.stringify(brief)],
  );
  await recordAudit(session, "ai_plan.draft_saved", id, { status: "draft" });
  return result.rows[0];
}

export async function saveGeneratedPlan(
  session: SessionClaims,
  brief: PlannerBrief,
  plan: Record<string, unknown>,
) {
  const id = String(plan.requestId || `ai-plan-${randomUUID()}`);
  await getPool().query(
    `insert into ai_plans(id,organization_id,created_by,status,brief,plan)
     values($1,$2,$3,'generated',$4::jsonb,$5::jsonb)
     on conflict(id) do update set status='generated',brief=excluded.brief,plan=excluded.plan,updated_at=now()`,
    [id, session.organizationId, session.sub, JSON.stringify(brief), JSON.stringify(plan)],
  );
  await recordAudit(session, "ai_plan.generated", id, { status: "generated" });
  return id;
}

export type ApprovePlanResult =
  | { ok: true; plan: Record<string, unknown> }
  | { ok: false; reason: "not_found" | "option_required" | "option_not_found" };

/**
 * Approves a generated plan. When the stored output holds several options
 * (the AI planner returns alternatives), the buyer must name the one they
 * authorise, and that option is saved with the approval.
 */
export async function approvePlan(session: SessionClaims, id: string, optionId?: string): Promise<ApprovePlanResult> {
  const current = await getPool().query<{ plan: Record<string, unknown> | null }>(
    `select plan from ai_plans where id=$1 and organization_id=$2 and status='generated'`,
    [id, session.organizationId],
  );
  if (!current.rows[0]) return { ok: false, reason: "not_found" };
  const options = Array.isArray(current.rows[0].plan?.plans) ? (current.rows[0].plan!.plans as Array<Record<string, unknown>>) : null;
  let chosen: Record<string, unknown> | null = null;
  if (options && options.length) {
    if (!optionId) return { ok: false, reason: "option_required" };
    chosen = options.find((option) => option.id === optionId) ?? null;
    if (!chosen) return { ok: false, reason: "option_not_found" };
  }
  const selection = chosen ? { chosenOptionId: optionId, chosenOption: chosen } : {};
  const result = await getPool().query(
    `update ai_plans set status='approved',approved_by=$1,approved_at=now(),updated_at=now(),
       plan = coalesce(plan,'{}'::jsonb) || $4::jsonb
     where id=$2 and organization_id=$3 and status='generated'
     returning id,status,brief,plan,"approved_at" as "approvedAt","updated_at" as "updatedAt"`,
    [session.sub, id, session.organizationId, JSON.stringify(selection)],
  );
  if (!result.rows[0]) return { ok: false, reason: "not_found" };
  await recordAudit(session, "ai_plan.approved_for_build", id, { status: "approved", ...(chosen ? { chosenOptionId: optionId } : {}) });
  return { ok: true, plan: result.rows[0] };
}

export async function listPlans(session: SessionClaims) {
  const result = await getPool().query(
    `select id,status,brief,plan,approved_at as "approvedAt",created_at as "createdAt",updated_at as "updatedAt"
     from ai_plans where organization_id=$1 order by updated_at desc limit 50`,
    [session.organizationId],
  );
  return result.rows;
}

export async function getPreferences(session: SessionClaims): Promise<WorkspacePreferences | null> {
  const result = await getPool().query<{ preferences: WorkspacePreferences }>(
    `select preferences from user_preferences where identity_id=$1 and organization_id=$2`,
    [session.sub, session.organizationId],
  );
  return result.rows[0]?.preferences ?? null;
}

export async function savePreferences(session: SessionClaims, preferences: WorkspacePreferences) {
  const result = await getPool().query<{ preferences: WorkspacePreferences; updatedAt: Date }>(
    `insert into user_preferences(identity_id,organization_id,preferences)
     values($1,$2,$3::jsonb)
     on conflict(identity_id,organization_id) do update set preferences=excluded.preferences,updated_at=now()
     returning preferences,updated_at as "updatedAt"`,
    [session.sub, session.organizationId, JSON.stringify(preferences)],
  );
  await recordAudit(session, "workspace.preferences_updated", session.sub, {
    confidence: preferences.confidence,
    requireVerifiedEvidence: preferences.requireVerifiedEvidence,
  });
  return result.rows[0];
}

async function recordAudit(
  session: SessionClaims,
  action: string,
  resourceId: string,
  metadata: Record<string, unknown>,
) {
  await getPool().query(
    `insert into audit_events(id,organization_id,actor_identity_id,action,resource_type,resource_id,outcome,metadata)
     values($1,$2,$3,$4,$5,$6,'success',$7::jsonb)`,
    [randomUUID(), session.organizationId, session.sub, action, action.startsWith("ai_plan") ? "ai_plan" : "preferences", resourceId, JSON.stringify(metadata)],
  );
}
