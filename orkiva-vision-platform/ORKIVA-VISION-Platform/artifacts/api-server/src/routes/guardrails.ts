import { Router, type IRouter, type Request, type Response } from "express";
import { effectiveRoleOf, requireSession, type SessionClaims } from "../auth/session";
import { logger } from "../lib/logger";
import { logAction } from "../governance/service";
import {
  CATEGORIES, findLoosening, LEVELS, PII_TYPES, POLICY_SHAPE, resolvePolicy, sanitizeLayer, sanitizeSwitches, USER_SWITCHES, userSwitchesToLayer,
  type GuardrailPolicy, type LayerName, type PolicySources,
} from "../ai/guardrails";
import {
  companyLayer, GUARDRAIL_PRODUCT, guardContextOf, layerRecordId, listGuardrailLog, parentPolicy, policyFor, productLayer, saveLayer, userLayer,
  type LayerKind, type StoredLayer,
} from "../ai/guard";

/**
 * Safety and guardrails: who may set which layer.
 *
 *   GET/PUT /ai/guardrails/product   the ORKIVA Vision team (platform and AI admins in ORKIVA)
 *   GET/PUT /ai/guardrails/company   an organisation's own admin, for the organisation they act for
 *   GET/PUT /ai/guardrails/me        anyone signed in: their four switches
 *   GET     /ai/guardrails/log       blocked and warned requests, never their text;
 *                                    the ORKIVA team sees all, an organisation admin their own
 *
 * A save may only tighten what the layers above already set: anything looser is
 * refused with 422 GUARDRAIL_LOOSENING and the list of settings, never silently ignored.
 * Every save goes to the audit trail and the security record.
 */

const router: IRouter = Router();

const PRODUCT_ADMIN_ROLES = ["ORKIVA Admin", "AI Administrator"];
const MANAGER_PROFILES = new Set(["Owner", "Administrator"]);

const isOrkiva = (session: Pick<SessionClaims, "organizationId">) => session.organizationId.startsWith("org-orkiva");

/** Layer 2: ORKIVA's own Vision team, platform or AI administrators. */
export function isProductAdmin(session: Pick<SessionClaims, "organizationId" | "role">): boolean {
  return isOrkiva(session) && PRODUCT_ADMIN_ROLES.includes(effectiveRoleOf(session.role));
}

/** Layer 3: the admin of the (non-ORKIVA) organisation the person is acting for. */
export function isCompanyAdmin(session: Pick<SessionClaims, "organizationId" | "role" | "profile">): boolean {
  if (isOrkiva(session)) return false;
  return MANAGER_PROFILES.has(session.profile) || session.role === "Organization Owner";
}

const WHO: Record<LayerName, string> = {
  orkiva: "Set by ORKIVA, can't be switched off",
  product: "Set by the ORKIVA Vision team",
  company: "Set by your organisation's admin",
  user: "Set by you",
};

/** The fields an admin screen shows, with how each one tightens. */
const FIELDS = { shape: POLICY_SHAPE, levels: LEVELS, categories: CATEGORIES, pii: PII_TYPES };

const switchDefinitions = () => USER_SWITCHES.map(({ id, label }) => ({ id, label }));

function view(layer: LayerKind, stored: StoredLayer | null, parent: { policy: Readonly<GuardrailPolicy>; sources: PolicySources }, effective: { policy: Readonly<GuardrailPolicy>; sources: PolicySources }) {
  return {
    layer,
    product: GUARDRAIL_PRODUCT,
    values: stored?.values ?? {},
    ...(layer === "user" ? { switches: stored?.switches ?? {} } : {}),
    parent: parent.policy,
    parentSources: parent.sources,
    effective: effective.policy,
    sources: effective.sources,
    who: WHO,
    updatedBy: stored?.updatedBy ?? null,
    updatedAt: stored?.updatedBy ? stored.updatedAt : null,
    fields: FIELDS,
  };
}

function refuseLoosening(res: Response, session: SessionClaims, layer: LayerKind, loosened: string[], sources: PolicySources) {
  const setBy = Object.fromEntries(loosened.map((key) => [key, sources[key] ?? "orkiva"]));
  const who = [...new Set(Object.values(setBy))].map((name) => (name === "orkiva" ? "by ORKIVA" : name === "product" ? "by the ORKIVA Vision team" : "by your organisation's admin"));
  logger.warn({ event: "security.guardrails.refused", actorId: session.sub, organizationId: session.organizationId, kind: layer, count: loosened.length, reason: "loosening" }, "Guardrail save refused: looser than the layer above");
  return res.status(422).json({
    error: "GUARDRAIL_LOOSENING",
    code: "GUARDRAIL_LOOSENING",
    loosened,
    setBy,
    message: `This setting is stricter above you: set ${who.join(" and ")}. You can only make it stricter here.`,
  });
}

async function recordSave(session: SessionClaims, layer: LayerKind, id: string, values: Record<string, unknown>) {
  const keys = Object.keys(values).filter((key) => key !== "categories" && key !== "pii");
  const nested = [...Object.keys((values["categories"] as Record<string, unknown> | undefined) ?? {}).map((key) => `categories.${key}`), ...Object.keys((values["pii"] as Record<string, unknown> | undefined) ?? {}).map((key) => `pii.${key}`)];
  logger.info({ event: "security.guardrails.saved", actorId: session.sub, organizationId: session.organizationId, kind: layer, target: id, count: keys.length + nested.length }, "Guardrail layer saved");
  await logAction(session, "guardrails.saved", `guardrail:${id}`, { layer, product: GUARDRAIL_PRODUCT, settings: [...keys, ...nested] });
}

const bodyValues = (req: Request): unknown => (req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>)["values"] : undefined);

// ---------------------------------------------------------------- product (layer 2)

router.get("/ai/guardrails/product", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (!isProductAdmin(session)) return res.status(403).json({ error: "Only the ORKIVA Vision team can change the product's guardrails", code: "ROLE_FORBIDDEN" });
  try {
    const stored = await productLayer();
    return res.json(view("product", stored, resolvePolicy({}), resolvePolicy({ product: stored.values })));
  } catch (error) { return next(error); }
});

router.put("/ai/guardrails/product", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (!isProductAdmin(session)) return res.status(403).json({ error: "Only the ORKIVA Vision team can change the product's guardrails", code: "ROLE_FORBIDDEN" });
  try {
    const parent = await parentPolicy("product", guardContextOf(session));
    const loosened = findLoosening(parent.policy, bodyValues(req));
    if (loosened.length) return refuseLoosening(res, session, "product", loosened, parent.sources);
    const values = sanitizeLayer(bodyValues(req));
    const stored = await saveLayer("product", GUARDRAIL_PRODUCT, "org-orkiva", { values, updatedBy: { id: session.sub, name: session.name } });
    await recordSave(session, "product", layerRecordId("product", GUARDRAIL_PRODUCT), values);
    return res.json(view("product", stored, parent, resolvePolicy({ product: stored.values })));
  } catch (error) { return next(error); }
});

// ---------------------------------------------------------------- company (layer 3)

router.get("/ai/guardrails/company", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (!isCompanyAdmin(session)) return res.status(403).json({ error: "Only your organisation's admin can change its guardrails", code: "ROLE_FORBIDDEN" });
  try {
    const parent = await parentPolicy("company", guardContextOf(session));
    const stored = await companyLayer(session.organizationId);
    const product = (await productLayer()).values;
    return res.json({ ...view("company", stored, parent, resolvePolicy({ product, company: stored?.values ?? {} })), organizationId: session.organizationId, organizationName: session.organizationName });
  } catch (error) { return next(error); }
});

router.put("/ai/guardrails/company", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (!isCompanyAdmin(session)) return res.status(403).json({ error: "Only your organisation's admin can change its guardrails", code: "ROLE_FORBIDDEN" });
  try {
    const parent = await parentPolicy("company", guardContextOf(session));
    const loosened = findLoosening(parent.policy, bodyValues(req));
    if (loosened.length) return refuseLoosening(res, session, "company", loosened, parent.sources);
    const values = sanitizeLayer(bodyValues(req));
    const stored = await saveLayer("company", session.organizationId, session.organizationId, { values, updatedBy: { id: session.sub, name: session.name } });
    await recordSave(session, "company", layerRecordId("company", session.organizationId), values);
    const product = (await productLayer()).values;
    return res.json({ ...view("company", stored, parent, resolvePolicy({ product, company: stored.values })), organizationId: session.organizationId, organizationName: session.organizationName });
  } catch (error) { return next(error); }
});

// ---------------------------------------------------------------- me (layer 4)

function access(session: SessionClaims) {
  const product = isProductAdmin(session);
  const company = isCompanyAdmin(session);
  return { product, company, log: product || company };
}

router.get("/ai/guardrails/me", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    const context = guardContextOf(session);
    const parent = await parentPolicy("user", context);
    const stored = await userLayer(session.sub);
    return res.json({ ...view("user", stored, parent, await policyFor(context)), switchDefinitions: switchDefinitions(), access: access(session) });
  } catch (error) { return next(error); }
});

router.put("/ai/guardrails/me", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    const context = guardContextOf(session);
    const raw = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
    const switches = sanitizeSwitches(raw["switches"]);
    const values = sanitizeLayer(raw["values"]);
    const parent = await parentPolicy("user", context);
    // Switches only ever tighten; anything else a person sends must not loosen the layers above either.
    const loosened = [...findLoosening(parent.policy, values), ...findLoosening(parent.policy, userSwitchesToLayer(switches))];
    if (loosened.length) return refuseLoosening(res, session, "user", [...new Set(loosened)], parent.sources);
    const stored = await saveLayer("user", session.sub, session.organizationId, { values, switches, updatedBy: { id: session.sub, name: session.name } });
    await recordSave(session, "user", layerRecordId("user", session.sub), { ...values, ...Object.fromEntries(Object.entries(switches).map(([key]) => [`switch.${key}`, true])) });
    return res.json({ ...view("user", stored, parent, await policyFor(context)), switchDefinitions: switchDefinitions(), access: access(session) });
  } catch (error) { return next(error); }
});

// ---------------------------------------------------------------- blocked requests

router.get("/ai/guardrails/log", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  const product = isProductAdmin(session);
  if (!product && !isCompanyAdmin(session)) return res.status(403).json({ error: "Only the ORKIVA Vision team and organisation admins can see blocked requests", code: "ROLE_FORBIDDEN" });
  try {
    const limit = Number(req.query["limit"]) || 100;
    const entries = await listGuardrailLog(product ? null : session.organizationId, limit);
    // What kind of thing was found, never the text. Person ids are only shown to the ORKIVA team.
    return res.json({ entries: entries.map((entry) => ({ id: entry.id, at: entry.at, feature: entry.feature, direction: entry.direction, action: entry.action, code: entry.code, categories: [...new Set(entry.findings.map((item) => item.category ?? item.type))], ...(product ? { organizationId: entry.companyId } : {}) })) });
  } catch (error) { return next(error); }
});

export default router;
