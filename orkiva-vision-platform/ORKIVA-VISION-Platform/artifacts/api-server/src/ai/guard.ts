import { randomUUID } from "node:crypto";
import type { SessionClaims } from "../auth/session";
import { logger } from "../lib/logger";
import { recordStore, type StoredRecord } from "../marketplace/records";
import {
  auditEntry, checkInput, combineLayers, createRateLimiter, PRODUCT_PRESETS, resolvePolicy, sanitizeLayer, sanitizeSwitches,
  type AuditEntry, type CheckResult, type GuardrailLayer, type GuardrailPolicy, type PolicySources, type UserSwitches,
} from "./guardrails";

/**
 * Where Vision keeps its guardrail layers and how every AI path asks them.
 *
 *   layer 1  ORKIVA baseline      in code (guardrails.ts) plus ORKIVA_GUARDRAILS_BASELINE
 *   layer 2  product "vision"     one record, set by the ORKIVA Vision team; seeded from
 *                                 PRODUCT_PRESETS.vision when none is stored
 *   layer 3  company              one record per organisation, set by that organisation's admin
 *   layer 4  user                 one record per person: the four switches
 *
 * Layers are kept as marketplace records (kind "guardrail"), and blocked or
 * warned requests as "guardrail_log" records that never hold the text itself.
 */

export const GUARDRAIL_PRODUCT = "vision";
export const ORKIVA_ORGANIZATION = "org-orkiva";

/** Who is asking. Without one, only the ORKIVA and product layers apply. */
export type GuardContext = {
  /** The organisation the person is acting for (blocked requests are logged under it). */
  organizationId: string | null;
  /** Every organisation the person belongs to: each one's company layer applies, the strictest wins. */
  organizationIds: string[];
  userId: string | null;
};

export const SYSTEM_CONTEXT: GuardContext = Object.freeze({ organizationId: null, organizationIds: [], userId: null }) as GuardContext;

export function guardContextOf(session: Pick<SessionClaims, "sub" | "organizationId"> & { perspectives?: SessionClaims["perspectives"] } | null | undefined): GuardContext {
  if (!session) return SYSTEM_CONTEXT;
  const organizationIds = [...new Set([session.organizationId, ...(session.perspectives ?? []).map((item) => item.organizationId)].filter((id): id is string => typeof id === "string" && id.length > 0))];
  return { organizationId: session.organizationId || null, organizationIds, userId: session.sub || null };
}

export type LayerKind = "product" | "company" | "user";
export type StoredLayer = {
  layer: LayerKind;
  values: GuardrailLayer;
  switches?: UserSwitches;
  updatedBy: { id: string; name: string } | null;
  updatedAt: string;
};

export const layerRecordId = (layer: LayerKind, key: string): string => `${layer}:${key}`;

function seedProduct(): StoredLayer {
  return { layer: "product", values: sanitizeLayer(PRODUCT_PRESETS.vision), updatedBy: null, updatedAt: new Date(0).toISOString() };
}

/** The product layer, seeded from ORKIVA's Vision preset when none is stored yet. */
export async function productLayer(): Promise<StoredLayer> {
  const stored = await recordStore().get<StoredLayer>("guardrail", layerRecordId("product", GUARDRAIL_PRODUCT));
  if (stored) return { ...stored.data, values: sanitizeLayer(stored.data.values) };
  const seeded = seedProduct();
  const at = new Date().toISOString();
  await recordStore().create<StoredLayer>({ kind: "guardrail", id: layerRecordId("product", GUARDRAIL_PRODUCT), organizationId: ORKIVA_ORGANIZATION, status: "on", data: seeded, createdAt: at, updatedAt: at }).catch(() => false);
  return seeded;
}

export async function companyLayer(organizationId: string): Promise<StoredLayer | null> {
  const stored = await recordStore().get<StoredLayer>("guardrail", layerRecordId("company", organizationId));
  return stored ? { ...stored.data, values: sanitizeLayer(stored.data.values) } : null;
}

export async function userLayer(userId: string): Promise<StoredLayer | null> {
  const stored = await recordStore().get<StoredLayer>("guardrail", layerRecordId("user", userId));
  return stored ? { ...stored.data, values: sanitizeLayer(stored.data.values), switches: sanitizeSwitches(stored.data.switches) } : null;
}

export type ResolvedLayers = { product: GuardrailLayer; company: GuardrailLayer; user: GuardrailLayer; switches: UserSwitches };

export async function layersFor(context: GuardContext): Promise<ResolvedLayers> {
  const product = (await productLayer()).values;
  const companies = await Promise.all(context.organizationIds.map((id) => companyLayer(id)));
  const user = context.userId ? await userLayer(context.userId) : null;
  return {
    product,
    company: combineLayers(...companies.filter((item): item is StoredLayer => Boolean(item)).map((item) => item.values)),
    user: user?.values ?? {},
    switches: user?.switches ?? {},
  };
}

export type Resolved = { policy: Readonly<GuardrailPolicy>; sources: PolicySources };

// A few seconds of caching: an AI request reads up to three small records, and a save clears it.
const CACHE_MS = 15_000;
const cache = new Map<string, { at: number; value: Resolved }>();
const cacheKey = (context: GuardContext) => `${context.userId ?? "-"}|${[...context.organizationIds].sort().join(",")}`;

export function clearGuardrailCache(): void {
  cache.clear();
}

/** The effective policy for one request: ORKIVA, product, every company the person belongs to, and the person. */
export async function policyFor(context: GuardContext = SYSTEM_CONTEXT): Promise<Resolved> {
  const key = cacheKey(context);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const layers = await layersFor(context);
  const value = resolvePolicy({ product: layers.product, company: layers.company, user: layers.user, userSwitches: layers.switches });
  if (cache.size > 5_000) cache.clear();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/**
 * The policy from the layers above `layer`, which a save of that layer may not loosen.
 * product: ORKIVA only. company: ORKIVA and product. user: ORKIVA, product and every company.
 */
export async function parentPolicy(layer: LayerKind, context: GuardContext): Promise<Resolved> {
  if (layer === "product") return resolvePolicy({});
  const product = (await productLayer()).values;
  if (layer === "company") return resolvePolicy({ product });
  const layers = await layersFor({ ...context, userId: null });
  return resolvePolicy({ product, company: layers.company });
}

export async function saveLayer(layer: LayerKind, key: string, organizationId: string, data: Omit<StoredLayer, "layer" | "updatedAt">): Promise<StoredLayer> {
  const at = new Date().toISOString();
  const id = layerRecordId(layer, key);
  const existing = await recordStore().get<StoredLayer>("guardrail", id);
  const stored: StoredLayer = { layer, values: sanitizeLayer(data.values), ...(layer === "user" ? { switches: sanitizeSwitches(data.switches) } : {}), updatedBy: data.updatedBy, updatedAt: at };
  await recordStore().put<StoredLayer>({ kind: "guardrail", id, organizationId: existing?.organizationId ?? organizationId, status: "on", data: stored, createdAt: existing?.createdAt ?? at, updatedAt: at });
  clearGuardrailCache();
  return stored;
}

// ---------------------------------------------------------------- rate limit and log

const limiter = createRateLimiter();

/** One model call's worth of the person's (or, with no person, the feature's) allowance. */
export function takeAllowance(context: GuardContext, feature: string, policy: Pick<GuardrailPolicy, "perMinute" | "perDay">): boolean {
  return limiter.take(context.userId ? `user:${context.userId}` : `feature:${feature}`, policy).allowed;
}

export type GuardLogEntry = AuditEntry & { id: string };

/** Store a blocked or warned request when the policy says to. Never stores the text; never throws. */
export async function logGuardrail(context: GuardContext, feature: string, direction: "input" | "output", result: Pick<CheckResult, "action" | "code" | "findings">, policy: Pick<GuardrailPolicy, "logBlocked">): Promise<void> {
  if (!policy.logBlocked || (result.action !== "block" && result.action !== "warn")) return;
  const entry = auditEntry({ product: GUARDRAIL_PRODUCT, companyId: context.organizationId, userId: context.userId, direction, result, feature });
  logger.info({ event: "ai.guardrail", feature, direction, action: entry.action, code: entry.code, organizationId: context.organizationId }, "AI guardrail matched");
  try {
    const id = `grl-${randomUUID()}`;
    await recordStore().put<GuardLogEntry>({ kind: "guardrail_log", id, organizationId: context.organizationId ?? ORKIVA_ORGANIZATION, status: entry.action, data: { ...entry, id }, createdAt: entry.at, updatedAt: entry.at });
  } catch (error) {
    logger.warn({ event: "ai.guardrail.log_failed", reason: error instanceof Error ? error.message : "unknown" }, "Could not store a guardrail log entry");
  }
}

/** Newest first. Without an organisation, every entry (for the ORKIVA team). */
export async function listGuardrailLog(organizationId: string | null, limit = 200): Promise<GuardLogEntry[]> {
  const rows: Array<StoredRecord<GuardLogEntry>> = await recordStore().list<GuardLogEntry>("guardrail_log", { ...(organizationId ? { organizationId } : {}), limit: Math.min(Math.max(1, limit), 500) });
  return rows.map((row) => ({ ...row.data, id: row.id }));
}

// ---------------------------------------------------------------- what people type

export type GuardInputResult =
  | { ok: true; policy: Readonly<GuardrailPolicy>; context: GuardContext; results: Record<string, CheckResult> }
  | { ok: false; status: 422; code: "GUARDRAIL_BLOCKED"; reason: string | null; message: string; policy: Readonly<GuardrailPolicy>; context: GuardContext };

/**
 * Check what a person typed (or a document's text) before any AI feature uses it,
 * whether or not an outside model is configured. A block stops the feature; the
 * caller shows `message`. Redaction happens in the gateway, just before a model call,
 * so the existing checks after this one see the person's own words.
 */
export async function guardInput(context: GuardContext, feature: string, fields: Record<string, string>): Promise<GuardInputResult> {
  const { policy } = await policyFor(context);
  const results: Record<string, CheckResult> = {};
  for (const [field, value] of Object.entries(fields)) {
    if (!value || !value.trim()) continue;
    const result = checkInput(value, policy);
    if (result.action === "block") {
      await logGuardrail(context, feature, "input", result, policy);
      return { ok: false, status: 422, code: "GUARDRAIL_BLOCKED", reason: result.code, message: result.message ?? "", policy, context };
    }
    if (result.action === "warn") await logGuardrail(context, feature, "input", result, policy);
    results[field] = result;
  }
  return { ok: true, policy, context, results };
}
