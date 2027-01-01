import { effectiveRoleOf, type SessionClaims } from "../auth/session";

/**
 * The four kinds of people the marketplace serves. Every signed-in person
 * belongs to exactly one space, which decides their menu, the Ask ORKIVA
 * shortcuts and the help articles they see.
 */
export type Space = "brands" | "owners" | "government" | "team";

/** Brands and agencies, including their designers, approvers and finance staff. */
export const BRAND_ROLES = ["Campaign Manager", "Creative / Designer", "Client Approver", "Compliance Reviewer", "Publisher Finance", "Organization Owner"] as const;

type Who = Pick<SessionClaims, "role" | "organizationId"> & { perspectives?: SessionClaims["perspectives"] };
const isScreenOwner = (role: string) => effectiveRoleOf(role) === "Publisher Operations" || role === "Publisher Finance User";

export function spaceOf(session: Who): Space {
  const effective = effectiveRoleOf(session.role);
  if (effective === "Regulator") return "government";
  if (session.organizationId.startsWith("org-orkiva")) return "team";
  if (isScreenOwner(session.role)) return "owners";
  // A company owner's administration role says nothing about the company's type, so their other role there decides.
  if (session.role === "Organization Owner" && session.perspectives?.some((p) => p.organizationId === session.organizationId && isScreenOwner(p.role))) return "owners";
  return "brands";
}

export function inSpace(session: Who, ...spaces: Space[]): boolean {
  return spaces.includes(spaceOf(session));
}

/** The owner of the company this person is signed in to, whichever of their roles there is in use. */
export function isCompanyOwner(session: Who): boolean {
  return session.role === "Organization Owner" || Boolean(session.perspectives?.some((p) => p.organizationId === session.organizationId && p.role === "Organization Owner"));
}

/** Runs a brand, agency or screen owner company: its owner or an administrator there. Never ORKIVA staff or a government office. */
export function managesCompany(session: Who & Pick<SessionClaims, "profile">): boolean {
  return inSpace(session, "brands", "owners") && (isCompanyOwner(session) || session.profile === "Owner" || session.profile === "Administrator");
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
