import { randomBytes } from "node:crypto";
import { databaseConfigured, getPool } from "@workspace/db";
import type { SessionClaims } from "../auth/session";
import { peopleOfOrganization } from "../auth/accounts";
import { clean, GovernanceError, logAction } from "../governance/service";
import { notifyTicketCustomerMessage, notifyTicketStatus } from "./notify";
import { recordStore, type StoredRecord } from "./records";
import { spaceOf } from "./spaces";
import type { Ticket } from "./assistant";

/**
 * The support desk behind Help and the support inbox: where a ticket stands,
 * how urgent it is, who on the ORKIVA team has it, and the messages people
 * send from the website's contact form. Only the ORKIVA team moves a ticket
 * along; the person who asked can close it, or reopen it once it's done.
 */

/** "answered" means the team replied and waits on the customer. */
export const TICKET_STATUSES = ["open", "in_progress", "answered", "resolved", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const TICKET_CATEGORIES = ["booking", "approval", "payment", "screens", "payout", "account", "other"] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export type TicketContext = { page?: string; ref?: string };
export type TicketChange = { at: string; by: string; from: "team" | "customer"; field: "status" | "priority" | "assignee"; to: string };

const isTeam = (session: SessionClaims) => spaceOf(session) === "team";
const oneOf = <T extends string>(list: readonly T[], value: unknown): T | undefined => (typeof value === "string" && (list as readonly string[]).includes(value) ? (value as T) : undefined);

/** A page on this website and a record id, as a Get help link passes them. Anything else is dropped. */
export function cleanContext(value: unknown): TicketContext | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const page = clean(raw.page, 120);
  const ref = clean(raw.ref, 60);
  const context: TicketContext = {};
  if (/^\/(?!\/)[\w\-/]*$/u.test(page)) context.page = page;
  if (/^[\w.-]{1,60}$/u.test(ref)) context.ref = ref;
  return context.page || context.ref ? context : undefined;
}

/** One line of the help chat that came before a ticket: what the person asked, and what the assistant answered. */
export type TicketChatLine = { from: "person" | "assistant"; text: string };

export const MAX_CHAT_LINES = 20;
const MAX_CHAT_LINE = 1000;
const MAX_CHAT_TOTAL = 8000;

/**
 * The help chat a person sends with "Talk to a person". Only plain lines from
 * the person or the assistant are kept, newest last, within a size limit, so
 * the team sees what was already tried. Anything else is dropped.
 */
export function cleanChat(value: unknown): TicketChatLine[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const lines: TicketChatLine[] = [];
  for (const item of value.slice(-MAX_CHAT_LINES)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const from = raw.from === "person" || raw.from === "assistant" ? raw.from : null;
    const text = clean(raw.text, MAX_CHAT_LINE);
    if (from && text) lines.push({ from, text });
  }
  let total = 0;
  const kept: TicketChatLine[] = [];
  for (let index = lines.length - 1; index >= 0; index--) {
    total += lines[index]!.text.length;
    if (total > MAX_CHAT_TOTAL) break;
    kept.unshift(lines[index]!);
  }
  return kept.length ? kept : undefined;
}

/** The extra fields a new ticket may carry. A customer can't set its priority. */
export function ticketExtras(session: SessionClaims, input: Record<string, unknown>): Pick<Ticket, "category" | "priority" | "context" | "chat"> {
  const category = oneOf(TICKET_CATEGORIES, input.category);
  const priority = isTeam(session) ? oneOf(TICKET_PRIORITIES, input.priority) : undefined;
  const context = cleanContext(input.context);
  const chat = cleanChat(input.chat);
  return { ...(category ? { category } : {}), priority: priority ?? "normal", ...(context ? { context } : {}), ...(chat ? { chat } : {}) };
}

export async function getTicket(session: SessionClaims, id: string): Promise<StoredRecord<Ticket>> {
  const found = await recordStore().get<Ticket>("support", clean(id, 40));
  if (!found || (!isTeam(session) && found.organizationId !== session.organizationId)) throw new GovernanceError(404, "TICKET_NOT_FOUND", "That ticket was not found");
  return found;
}

export type TicketFilter = { q?: string; priority?: string; assignee?: string; category?: string };

/** Search and filters on top of the status filter. "me" and "none" pick the team member's own tickets and unassigned ones. */
export function filterTickets(session: SessionClaims, tickets: Array<StoredRecord<Ticket>>, filter: TicketFilter = {}): Array<StoredRecord<Ticket>> {
  const q = clean(filter.q, 100).toLowerCase();
  const priority = oneOf(TICKET_PRIORITIES, filter.priority);
  const category = oneOf(TICKET_CATEGORIES, filter.category);
  const team = isTeam(session);
  return tickets.filter((ticket) => {
    if (priority && (ticket.data.priority ?? "normal") !== priority) return false;
    if (category && ticket.data.category !== category) return false;
    if (team && filter.assignee === "me" && ticket.data.assignee?.id !== session.sub) return false;
    if (team && filter.assignee === "none" && ticket.data.assignee) return false;
    if (!q) return true;
    const haystack = [ticket.id, ticket.data.subject, ticket.data.organizationName, ticket.data.createdBy.name, ticket.data.guest?.email ?? "", ticket.data.context?.ref ?? "", ...ticket.data.messages.map((m) => m.text), ...(ticket.data.chat ?? []).map((line) => line.text)]
      .join("\n").toLowerCase();
    return haystack.includes(q);
  });
}

/** People on the ORKIVA team a ticket can be given to: the person's own team, and always the person. */
export async function supportAgents(session: SessionClaims): Promise<Array<{ id: string; name: string }>> {
  if (!isTeam(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only the ORKIVA team can see this");
  const people = await peopleOfOrganization(session.organizationId).catch(() => []);
  const agents = people.map((person) => ({ id: person.id, name: person.name }));
  if (!agents.some((agent) => agent.id === session.sub)) agents.unshift({ id: session.sub, name: session.name });
  return agents;
}

/**
 * Changes a ticket's status, priority or who has it. The team can change all
 * three. The person who asked can only close their ticket, or reopen it once
 * it's resolved or closed.
 */
export async function updateTicket(session: SessionClaims, id: string, input: Record<string, unknown>): Promise<StoredRecord<Ticket>> {
  const found = await getTicket(session, id);
  const team = isTeam(session);
  const status = input.status === undefined ? undefined : oneOf(TICKET_STATUSES, input.status);
  if (input.status !== undefined && !status) throw new GovernanceError(422, "TICKET_STATUS", "That isn't a ticket status");
  const priority = input.priority === undefined ? undefined : oneOf(TICKET_PRIORITIES, input.priority);
  if (input.priority !== undefined && !priority) throw new GovernanceError(422, "TICKET_PRIORITY", "Pick low, normal, high or urgent");
  if (!team) {
    if (input.priority !== undefined || input.assignee !== undefined) throw new GovernanceError(403, "TICKET_TEAM_ONLY", "Only the ORKIVA team can change that");
    if (!status) throw new GovernanceError(422, "TICKET_STATUS", "Say what to change");
    if (status === "open") {
      if (found.status !== "resolved" && found.status !== "closed") throw new GovernanceError(422, "TICKET_STILL_OPEN", "This request is still open");
    } else if (status !== "closed") {
      throw new GovernanceError(403, "TICKET_TEAM_ONLY", "Only the ORKIVA team can change that");
    }
  }

  let assignee: Ticket["assignee"] | undefined;
  if (team && input.assignee !== undefined) {
    const wanted = clean(input.assignee, 80);
    if (!wanted || wanted === "none") assignee = null;
    else if (wanted === "me" || wanted === session.sub) assignee = { id: session.sub, name: session.name };
    else {
      const person = (await supportAgents(session)).find((agent) => agent.id === wanted);
      if (!person) throw new GovernanceError(422, "TICKET_ASSIGNEE", "Pick someone on the ORKIVA team");
      assignee = person;
    }
  }

  const at = new Date().toISOString();
  const from = team ? "team" as const : "customer" as const;
  const changes: TicketChange[] = [];
  if (status && status !== found.status) changes.push({ at, by: session.name, from, field: "status", to: status });
  if (priority && priority !== (found.data.priority ?? "normal")) changes.push({ at, by: session.name, from, field: "priority", to: priority });
  if (assignee !== undefined && (assignee?.id ?? null) !== (found.data.assignee?.id ?? null)) changes.push({ at, by: session.name, from, field: "assignee", to: assignee?.name ?? "nobody" });
  if (!changes.length) return found;

  const updated: StoredRecord<Ticket> = {
    ...found,
    status: status ?? found.status,
    updatedAt: at,
    data: {
      ...found.data,
      ...(priority ? { priority } : {}),
      ...(assignee !== undefined ? { assignee } : {}),
      history: [...(found.data.history ?? []), ...changes].slice(-100),
    },
  };
  await recordStore().put(updated);
  await logAction(session, "support.updated", found.id, Object.fromEntries(changes.map((change) => [change.field, change.to])));
  if (status && status !== found.status) {
    if (team) await notifyTicketStatus(updated, status);
    else if (status === "open") await notifyTicketCustomerMessage(updated, "", true);
  }
  return updated;
}

// ------------------------------------------------------------------ the website's contact form

export type ContactRequest = {
  id: string; name: string; email: string; organization: string; role: string | null; market: string | null; message: string;
  status: string; source: string; createdAt: string; handledAt: string | null; handledBy: string | null; note: string | null; ticketId: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : value == null ? null : String(value));

function contactFromRow(row: Record<string, unknown>): ContactRequest {
  return {
    id: String(row.id), name: String(row.name ?? ""), email: String(row.email ?? ""), organization: String(row.organization ?? ""),
    role: row.role == null ? null : String(row.role), market: row.market == null ? null : String(row.market), message: String(row.message ?? ""),
    status: String(row.status ?? "new"), source: String(row.source ?? "public-site"), createdAt: iso(row.created_at) ?? "",
    handledAt: iso(row.handled_at), handledBy: row.handled_by == null ? null : String(row.handled_by),
    note: row.note == null ? null : String(row.note), ticketId: row.ticket_id == null ? null : String(row.ticket_id),
  };
}

function teamOnly(session: SessionClaims) {
  if (!isTeam(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Messages from the website are for the ORKIVA team");
}

/** Messages sent from the website's Contact and Book a demo forms. They're kept only when a database is set up. */
export async function listContactRequests(session: SessionClaims, filter: { status?: unknown; q?: unknown } = {}): Promise<{ available: boolean; requests: ContactRequest[] }> {
  teamOnly(session);
  if (!databaseConfigured()) return { available: false, requests: [] };
  const params: unknown[] = [];
  const where: string[] = [];
  const status = filter.status === "new" || filter.status === "handled" ? filter.status : undefined;
  if (status) { params.push(status); where.push(`status = $${params.length}`); }
  const q = clean(filter.q, 100);
  if (q) {
    params.push(`%${q.replace(/[\\%_]/gu, (c) => `\\${c}`)}%`);
    where.push(`(name ilike $${params.length} or email ilike $${params.length} or organization ilike $${params.length} or message ilike $${params.length})`);
  }
  const result = await getPool().query(`select * from contact_requests ${where.length ? `where ${where.join(" and ")}` : ""} order by created_at desc limit 200`, params);
  return { available: true, requests: result.rows.map(contactFromRow) };
}

async function contactRequest(id: string): Promise<ContactRequest> {
  const wanted = clean(id, 40);
  if (!databaseConfigured() || !UUID.test(wanted)) throw new GovernanceError(404, "CONTACT_NOT_FOUND", "That message was not found");
  const result = await getPool().query(`select * from contact_requests where id = $1::uuid`, [wanted]);
  if (!result.rows[0]) throw new GovernanceError(404, "CONTACT_NOT_FOUND", "That message was not found");
  return contactFromRow(result.rows[0]);
}

/** Marks a website message handled (or new again), with a short note for the rest of the team. */
export async function updateContactRequest(session: SessionClaims, id: string, input: Record<string, unknown>): Promise<ContactRequest> {
  teamOnly(session);
  const found = await contactRequest(id);
  const status = input.status === "handled" || input.status === "new" ? input.status : found.status;
  const note = input.note === undefined ? found.note : clean(input.note, 1000) || null;
  const handled = status === "handled";
  const result = await getPool().query(
    `update contact_requests set status = $2, note = $3, handled_at = $4, handled_by = $5 where id = $1::uuid returning *`,
    [found.id, status, note, handled ? (found.handledAt ?? new Date().toISOString()) : null, handled ? (found.handledBy ?? session.name) : null],
  );
  await logAction(session, "contact.updated", found.id, { status });
  return contactFromRow(result.rows[0]);
}

/**
 * Puts a website message in the support inbox, so the team can track it with
 * the rest. The person has no account, so nothing in the ticket reaches them:
 * the team replies to their email address from its own mailbox.
 */
export async function contactRequestToTicket(session: SessionClaims, id: string): Promise<StoredRecord<Ticket>> {
  teamOnly(session);
  const found = await contactRequest(id);
  if (found.ticketId) {
    const existing = await recordStore().get<Ticket>("support", found.ticketId);
    if (existing) return existing;
  }
  const at = new Date().toISOString();
  const ticket: StoredRecord<Ticket> = {
    kind: "support", id: `tkt-${randomBytes(5).toString("hex")}`, organizationId: "website-contact", status: "open", createdAt: at, updatedAt: at,
    data: {
      subject: clean(`Website message from ${found.organization || found.name}`, 120),
      space: "brands",
      organizationName: found.organization,
      createdBy: { id: `contact:${found.id}`, name: found.name },
      messages: [{ from: "customer", name: found.name, at: found.createdAt || at, text: clean(found.message, 4000) }],
      priority: "normal",
      category: "other",
      context: { page: "/contact" },
      guest: { name: found.name, email: found.email, organization: found.organization, contactRequestId: found.id },
      history: [{ at, by: session.name, from: "team", field: "status", to: "open" }],
    },
  };
  await recordStore().put(ticket);
  await getPool().query(
    `update contact_requests set ticket_id = $2, status = 'handled', handled_at = coalesce(handled_at, now()), handled_by = coalesce(handled_by, $3) where id = $1::uuid`,
    [found.id, ticket.id, session.name],
  );
  await logAction(session, "contact.ticket_opened", found.id, { ticketId: ticket.id });
  return ticket;
}
