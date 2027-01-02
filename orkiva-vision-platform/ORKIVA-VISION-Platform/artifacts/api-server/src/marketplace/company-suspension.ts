import { listOrganizations, signOutOrganization } from "../auth/accounts";
import { saveSuspension, suspensionOf, type Suspension } from "../auth/organizations";
import type { SessionClaims } from "../auth/session";
import { notifyScreens } from "../governance/events";
import { clean, GovernanceError, logAction } from "../governance/service";
import { governanceStore } from "../governance/store";
import { logger } from "../lib/logger";
import { afterSave } from "./after-save";
import type { Partner } from "./partners";
import { publicListChanged } from "./public-list";
import { recordStore, withLock } from "./records";
import { spaceOf } from "./spaces";

/**
 * Suspending a whole company, for an ORKIVA Super Admin. From that moment:
 * - its people are signed out and can't sign in or be invited;
 * - its screens get an empty playlist and can't be booked or found, and paid ads on them stop with a refund request
 *   for the days left (the hourly sweep in ad-ends.ts, after an hour, so a mistake put right changes nothing);
 * - its partner keys are refused, and no payout is sent to it.
 * Nothing is deleted. Lifting the suspension opens all of it again, except ads that were already stopped.
 */
async function nameOf(organizationId: string): Promise<string | null> {
  const known = (await listOrganizations()).find((org) => org.id === organizationId);
  if (known) return known.name;
  const screen = (await governanceStore().listScreens()).find((row) => row.ownerOrganizationId === organizationId);
  if (screen) return screen.ownerOrganizationName;
  return (await recordStore().list<Partner>("partner", { organizationId, limit: 1 }))[0]?.data.name ?? null;
}

export async function setOrganizationSuspended(session: SessionClaims, input: Record<string, unknown>): Promise<{ organizationId: string; name: string; suspended: boolean; reason: string | null; at: string | null }> {
  if (spaceOf(session) !== "team" || session.role !== "Super Admin") throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only an ORKIVA Super Admin can suspend a company or lift it.");
  const organizationId = clean(input.organizationId, 120);
  if (typeof input.suspended !== "boolean") throw new GovernanceError(422, "INVALID_REQUEST", "Say whether to suspend the company or lift the suspension");
  const suspended = input.suspended;
  const reason = clean(input.reason, 300);
  if (suspended && reason.length < 5) throw new GovernanceError(422, "REASON_REQUIRED", "Say why the company is suspended. It goes on record.");
  if (organizationId.startsWith("org-orkiva")) throw new GovernanceError(409, "OWN_COMPANY", "ORKIVA itself can't be suspended.");
  const name = organizationId ? await nameOf(organizationId) : null;
  if (!name) throw new GovernanceError(404, "ORGANIZATION_NOT_FOUND", "That company was not found");
  return withLock(`organization:${organizationId}`, async () => {
    const before = await suspensionOf(organizationId);
    const at = new Date().toISOString();
    if (suspended === Boolean(before)) return { organizationId, name, suspended, reason: before?.reason ?? null, at: before?.at ?? null };
    const row: Suspension = suspended ? { organizationId, name, reason, by: session.name, at } : { ...before!, liftedAt: at, liftedBy: session.name };
    await saveSuspension(row, suspended);
    publicListChanged();
    const people = suspended ? await signOutOrganization(organizationId) : 0;
    logger.info({ event: suspended ? "account.organization_suspended" : "account.organization_reactivated", actorId: session.sub, organizationId, target: organizationId, count: people }, suspended ? "Company suspended and its people signed out" : "Company suspension lifted");
    await afterSave("company suspension log", () => logAction(session, suspended ? "organization.suspended" : "organization.reactivated", organizationId, { name, reason: reason || null, people }));
    const screens = (await governanceStore().listScreens()).filter((screen) => screen.ownerOrganizationId === organizationId).map((screen) => screen.id);
    if (screens.length) notifyScreens(screens, { type: "manifest", at });
    return { organizationId, name, suspended, reason: suspended ? reason : null, at: suspended ? at : null };
  });
}
