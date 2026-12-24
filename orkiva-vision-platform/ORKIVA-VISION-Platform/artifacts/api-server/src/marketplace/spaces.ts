import { effectiveRoleOf, type SessionClaims } from "../auth/session";

/**
 * The four kinds of people the marketplace serves. Every signed-in person
 * belongs to exactly one space, which decides their menu, the Ask ORKIVA
 * shortcuts and the help articles they see.
 */
export type Space = "brands" | "owners" | "government" | "team";

/** Brands and agencies, including their designers, approvers and finance staff. */
export const BRAND_ROLES = ["Campaign Manager", "Creative / Designer", "Client Approver", "Compliance Reviewer", "Publisher Finance", "Organization Owner"] as const;

export function spaceOf(session: Pick<SessionClaims, "role" | "organizationId">): Space {
  const effective = effectiveRoleOf(session.role);
  if (effective === "Regulator") return "government";
  if (session.organizationId.startsWith("org-orkiva")) return "team";
  if (effective === "Publisher Operations" || session.role === "Publisher Finance User") return "owners";
  return "brands";
}

export function inSpace(session: Pick<SessionClaims, "role" | "organizationId">, ...spaces: Space[]): boolean {
  return spaces.includes(spaceOf(session));
}

/**
 * An ORKIVA platform administrator (the Super Admin on the live site). Settings that decide who reviews,
 * which controls are on or who gets an API key belong to them, not to every member of the ORKIVA team:
 * support agents and finance administrators are refused.
 */
export function isOrkivaAdministrator(session: Pick<SessionClaims, "role" | "organizationId">): boolean {
  return session.organizationId === "org-orkiva" && ["Super Admin", "ORKIVA Platform Administrator", "ORKIVA Admin", "Internal ORKIVA Admin"].includes(session.role);
}

/** Only platform administrators or explicitly assigned finance administrators may confirm money movement. */
export function canConfirmFinancial(session: Pick<SessionClaims, "role" | "organizationId">): boolean {
  return session.organizationId === "org-orkiva" && ["Super Admin", "ORKIVA Finance Admin", "ORKIVA Platform Administrator", "ORKIVA Admin", "Internal ORKIVA Admin"].includes(session.role);
}
