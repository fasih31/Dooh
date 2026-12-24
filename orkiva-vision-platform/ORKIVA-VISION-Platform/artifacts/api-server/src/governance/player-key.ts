import { randomBytes } from "node:crypto";
import { effectiveRoleOf, type SessionClaims } from "../auth/session";
import { AccountError, confirmSensitiveAction, peopleOfOrganization } from "../auth/accounts";
import { queueEmails } from "../email/mailer";
import { emails } from "../email/templates";
import { logger } from "../lib/logger";
import { notifyScreens } from "./events";
import { governanceStore } from "./store";
import { GovernanceError, clean, logAction } from "./service";
import { sha256Hex } from "./token";

/**
 * A new player key for one screen, for an owner who lost the first one. Only the new secret's hash is
 * kept (as when the screen was registered), the old key stops working at once, and the new key is
 * answered this once. Who may: the screen owner's company owner and administrators, and the ORKIVA
 * administrators. The password is asked again first, as for other security changes.
 */

export const PLAYER_KEY_ACTION = "screen.player_key_replaced";
/** New keys per screen in an hour. */
export const PLAYER_KEYS_PER_HOUR = 3;
/** Tries (right or wrong password) per person in 15 minutes, so the password can't be guessed here. */
const TRIES_PER_WINDOW = 10;
const TRY_WINDOW_MS = 15 * 60_000;
const tries = new Map<string, { count: number; startedAt: number }>();

function tooManyTries(sub: string): boolean {
  const now = Date.now();
  if (tries.size > 10_000) for (const [k, v] of tries) if (now - v.startedAt > TRY_WINDOW_MS) tries.delete(k);
  const found = tries.get(sub);
  if (!found || now - found.startedAt > TRY_WINDOW_MS) { tries.set(sub, { count: 1, startedAt: now }); return false; }
  found.count += 1;
  return found.count > TRIES_PER_WINDOW;
}

export function resetPlayerKeyTriesForTests(): void {
  tries.clear();
}

const OWNER_ADMIN_ROLES = new Set(["Publisher Administrator", "Publisher / Media Owner", "Organization Owner"]);

/** ORKIVA's own administrators (Super Admin and the platform administrators). */
function isOrkivaAdmin(session: SessionClaims): boolean {
  return session.organizationId === "org-orkiva" && effectiveRoleOf(session.role) === "ORKIVA Admin";
}

/** A screen owner's company owner or administrator, as opposed to an operations user. */
function isOwnerAdmin(session: SessionClaims): boolean {
  if (OWNER_ADMIN_ROLES.has(session.role)) return true;
  return effectiveRoleOf(session.role) === "Publisher Operations" && (session.profile === "Owner" || session.profile === "Administrator");
}

const isScreenOwnerRole = (session: SessionClaims) => effectiveRoleOf(session.role) === "Publisher Operations" || session.role === "Organization Owner";

export async function replacePlayerKey(session: SessionClaims, screenIdInput: string, input: Record<string, unknown>) {
  const orkiva = isOrkivaAdmin(session);
  if (!orkiva && !isScreenOwnerRole(session))
    throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the screen owner's administrators or the ORKIVA team can get a new player key");
  const store = governanceStore();
  const screen = await store.getScreen(clean(screenIdInput, 20));
  if (!screen || (!orkiva && screen.ownerOrganizationId !== session.organizationId))
    throw new GovernanceError(404, "SCREEN_NOT_FOUND", "That screen is not one of yours");
  if (!orkiva && !isOwnerAdmin(session))
    throw new GovernanceError(403, "OWNER_ADMIN_ONLY", "Only your company's owner or administrators can get a new player key");
  if (tooManyTries(session.sub))
    throw new GovernanceError(429, "RATE_LIMITED", "Too many tries. Try again in 15 minutes.");
  const since = new Date(Date.now() - 3_600_000).toISOString();
  if ((await store.countActions({ action: PLAYER_KEY_ACTION, subject: screen.id, since })) >= PLAYER_KEYS_PER_HOUR)
    throw new GovernanceError(429, "RATE_LIMITED", "This screen already got 3 new player keys in the last hour. Try again later.");
  try {
    await confirmSensitiveAction(session, input.password);
  } catch (error) {
    if (error instanceof AccountError) throw new GovernanceError(error.status, error.code, error.message);
    throw error;
  }

  const secret = randomBytes(32).toString("base64url");
  await store.setDeviceSecret(screen.id, sha256Hex(secret));
  const replacedAt = new Date().toISOString();
  // A live connection opened with the old key ends now; the player's next request with it gets 401.
  notifyScreens([screen.id], { type: "key-replaced", at: replacedAt });
  // The audit record says who, when and which screen. Never the key.
  await logAction(session, PLAYER_KEY_ACTION, screen.id, { name: screen.name, ownerOrganizationId: screen.ownerOrganizationId, byOrkiva: orkiva });
  logger.info({ event: "security.player_key.replaced", actorId: session.sub, screenId: screen.id }, "New player key issued");
  await notifyOwnerAdmins(screen.ownerOrganizationId, screen.name, `${session.name} (${session.organizationName})`, replacedAt, screen.country);
  return { screenId: screen.id, deviceKey: `${screen.id}.${secret}`, replacedAt };
}

/** The owner's company owner and administrators hear about it. A failed email never undoes the new key. */
async function notifyOwnerAdmins(organizationId: string, screenName: string, by: string, at: string, country: string) {
  try {
    const people = (await peopleOfOrganization(organizationId)).filter((person) => person.manager);
    await queueEmails(people.map((person) => emails.playerKeyReplaced(person.email, screenName, by, at, country)));
  } catch (error) {
    logger.error({ err: error, event: "email.notify_failed" }, "The new player key email could not be prepared");
  }
}
