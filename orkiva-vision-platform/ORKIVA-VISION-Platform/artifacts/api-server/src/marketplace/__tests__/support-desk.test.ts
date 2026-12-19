import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { GovernanceError } from "../../governance/service";
import { clearMemoryOutboxForTests, memoryOutboxForTests, useTestTransport } from "../../email/mailer";
import { setRecordStoreForTests } from "../records";
import { listTickets, openTicket, replyTicket } from "../assistant";
import { cleanChat, cleanContext, contactRequestToTicket, getTicket, listContactRequests, MAX_CHAT_LINES, supportAgents, updateContactRequest, updateTicket } from "../support-desk";

process.env["ORKIVA_AI_DISABLED"] = "true";
useTestTransport(async () => undefined);

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo.example", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const brand = session({ sub: "usr-mara", name: "Mara", email: "mara@brand.example", role: "Campaign Manager", portal: "advertiser", organizationId: "org-brand", organizationName: "Desert Cafe" });
const colleague = session({ sub: "usr-sami", name: "Sami", email: "sami@brand.example", role: "Campaign Manager", portal: "advertiser", organizationId: "org-brand", organizationName: "Desert Cafe" });
const otherBrand = session({ sub: "usr-oz", name: "Oz", email: "oz@other.example", role: "Campaign Manager", portal: "advertiser", organizationId: "org-other", organizationName: "Other Brand" });
const owner = session({ sub: "usr-omar", name: "Omar", email: "omar@screens.example", role: "Publisher Operations User", portal: "publisher", organizationId: "org-screens", organizationName: "Gulf Screens" });
const team = session({ sub: "usr-ava", name: "Ava", email: "ava@orkiva.example", role: "Super Admin", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });

const mailsTo = (to: string) => memoryOutboxForTests().filter((mail) => mail.to === to);

beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  clearMemoryOutboxForTests();
  process.env["ORKIVA_ADMIN_EMAIL"] = "support@orkiva.example";
});

test("a new ticket keeps its context and tells the team", async () => {
  const ticket = await openTicket(brand, {
    subject: "Payment failed", message: "My card was refused on the bill.", category: "payment", priority: "urgent",
    context: { page: "/billing", ref: "INV-2026-0001" },
  });
  assert.equal(ticket.status, "open");
  assert.equal(ticket.data.category, "payment");
  assert.equal(ticket.data.priority, "normal", "a customer can't set the priority");
  assert.deepEqual(ticket.data.context, { page: "/billing", ref: "INV-2026-0001" });
  assert.equal(ticket.data.createdBy.email, "mara@brand.example");
  const alert = mailsTo("support@orkiva.example");
  assert.equal(alert.length, 1);
  assert.match(alert[0]!.subject, /New support ticket: Payment failed/);
  assert.match(alert[0]!.text, /INV-2026-0001/);
});

test("context from a Get help link keeps only a page on this site and a record id", () => {
  assert.deepEqual(cleanContext({ page: "/send-ad", ref: "sub-123" }), { page: "/send-ad", ref: "sub-123" });
  assert.equal(cleanContext({ page: "https://evil.example/x", ref: "<script>" }), undefined);
  assert.equal(cleanContext({ page: "//evil.example" }), undefined);
  assert.equal(cleanContext("nope"), undefined);
});

test("a brand sees only its own company's tickets, the team sees all", async () => {
  const mine = await openTicket(brand, { subject: "Invoice", message: "Where is my invoice?" });
  await openTicket(otherBrand, { subject: "Other", message: "Something else entirely" });
  assert.deepEqual((await listTickets(brand)).map((t) => t.id), [mine.id]);
  assert.equal((await listTickets(colleague)).length, 1, "colleagues in the same company see it");
  assert.equal((await listTickets(team)).length, 2);
  await assert.rejects(getTicket(otherBrand, mine.id), (error: GovernanceError) => error.status === 404);
  await assert.rejects(updateTicket(otherBrand, mine.id, { status: "closed" }), (error: GovernanceError) => error.status === 404);
  assert.equal((await getTicket(brand, mine.id)).id, mine.id);
});

test("only the team changes status, priority and assignee", async () => {
  const ticket = await openTicket(brand, { subject: "Ad refused", message: "Why was my ad refused?" });
  await assert.rejects(updateTicket(brand, ticket.id, { status: "in_progress" }), (error: GovernanceError) => error.code === "TICKET_TEAM_ONLY");
  await assert.rejects(updateTicket(brand, ticket.id, { status: "resolved" }), (error: GovernanceError) => error.code === "TICKET_TEAM_ONLY");
  await assert.rejects(updateTicket(brand, ticket.id, { priority: "urgent" }), (error: GovernanceError) => error.code === "TICKET_TEAM_ONLY");
  await assert.rejects(updateTicket(owner, ticket.id, { assignee: "me" }), (error: GovernanceError) => error.status === 404, "another company can't even see it");
  await assert.rejects(updateTicket(team, ticket.id, { status: "done" }), (error: GovernanceError) => error.code === "TICKET_STATUS");
  await assert.rejects(updateTicket(team, ticket.id, { priority: "asap" }), (error: GovernanceError) => error.code === "TICKET_PRIORITY");
  await assert.rejects(updateTicket(team, ticket.id, { assignee: "usr-nobody" }), (error: GovernanceError) => error.code === "TICKET_ASSIGNEE");

  clearMemoryOutboxForTests();
  const working = await updateTicket(team, ticket.id, { status: "in_progress", priority: "high", assignee: "me" });
  assert.equal(working.status, "in_progress");
  assert.equal(working.data.priority, "high");
  assert.deepEqual(working.data.assignee, { id: "usr-ava", name: "Ava" });
  assert.deepEqual(working.data.history?.map((change) => change.field), ["status", "priority", "assignee"]);
  const update = mailsTo("mara@brand.example");
  assert.equal(update.length, 1, "the person who asked hears the status changed");
  assert.match(update[0]!.text, /working on your support request/);

  assert.deepEqual((await listTickets(team, ["in_progress"], { assignee: "me" })).map((t) => t.id), [ticket.id]);
  assert.equal((await listTickets(team, undefined, { assignee: "none" })).length, 0);
  assert.equal((await listTickets(team, undefined, { priority: "high", q: "refused" })).length, 1);
  assert.equal((await listTickets(team, undefined, { q: "nothing like this" })).length, 0);

  const unassigned = await updateTicket(team, ticket.id, { assignee: "none" });
  assert.equal(unassigned.data.assignee, null);
  assert.deepEqual(await supportAgents(team), [{ id: "usr-ava", name: "Ava" }]);
  await assert.rejects(supportAgents(brand), (error: GovernanceError) => error.status === 403);
});

test("the person who asked can close a ticket, and reopen it once it's done", async () => {
  const ticket = await openTicket(brand, { subject: "Screen offline", message: "The Marina screen shows nothing." });
  await assert.rejects(updateTicket(brand, ticket.id, { status: "open" }), (error: GovernanceError) => error.code === "TICKET_STILL_OPEN");
  await updateTicket(team, ticket.id, { status: "resolved" });
  assert.match(mailsTo("mara@brand.example").at(-1)!.text, /resolved/);
  clearMemoryOutboxForTests();
  const reopened = await updateTicket(colleague, ticket.id, { status: "open" });
  assert.equal(reopened.status, "open");
  assert.match(mailsTo("support@orkiva.example")[0]!.subject, /Ticket reopened/);
  const closed = await updateTicket(brand, ticket.id, { status: "closed" });
  assert.equal(closed.status, "closed");
});

test("replies email the other side: the team hears from customers, customers hear from the team", async () => {
  const ticket = await openTicket(brand, { subject: "Payout", message: "When is my payout?" });
  clearMemoryOutboxForTests();
  const answered = await replyTicket(team, ticket.id, { message: "It goes out on Thursday." });
  assert.equal(answered.status, "answered");
  assert.equal(mailsTo("mara@brand.example").length, 1);
  assert.equal(mailsTo("support@orkiva.example").length, 0, "the team isn't emailed about its own reply");
  await updateTicket(team, ticket.id, { assignee: "me" });
  const back = await replyTicket(brand, ticket.id, { message: "Thanks, and the invoice?" });
  assert.equal(back.status, "open");
  const team_mail = mailsTo("support@orkiva.example");
  assert.equal(team_mail.length, 1);
  assert.match(team_mail[0]!.subject, /New reply: Payout/);
});

test("without SMTP or a support address nothing fails", async () => {
  delete process.env["ORKIVA_ADMIN_EMAIL"];
  const ticket = await openTicket(brand, { subject: "Hello", message: "Just checking in" });
  assert.equal(memoryOutboxForTests().length, 0);
  await replyTicket(brand, ticket.id, { message: "Another note" });
  assert.equal(memoryOutboxForTests().length, 0);
});

test("website messages are for the team only", async () => {
  await assert.rejects(listContactRequests(brand), (error: GovernanceError) => error.status === 403);
  await assert.rejects(listContactRequests(owner), (error: GovernanceError) => error.status === 403);
  await assert.rejects(updateContactRequest(brand, "00000000-0000-0000-0000-000000000000", { status: "handled" }), (error: GovernanceError) => error.status === 403);
  await assert.rejects(contactRequestToTicket(brand, "00000000-0000-0000-0000-000000000000"), (error: GovernanceError) => error.status === 403);
  assert.deepEqual(await listContactRequests(team), { available: false, requests: [] }, "kept only when a database is set up");
  await assert.rejects(updateContactRequest(team, "not-a-uuid", { status: "handled" }), (error: GovernanceError) => error.status === 404);
});

test("Talk to a person: a ticket from the help chat carries the chat, and the team is told", async () => {
  const chat = [
    { from: "person", text: "How do I pay by bank transfer?" },
    { from: "assistant", text: "Put the bill number in the transfer reference." },
    { from: "person", text: "I did, but the bill\nstill says due" },
    { from: "assistant", text: "I couldn't find that in our guides." },
  ];
  const ticket = await openTicket(brand, {
    subject: "Bank transfer not showing", message: "Sent from the help chat. I did, but the bill still says due",
    category: "payment", context: { page: "/billing" }, chat,
  });
  assert.equal(ticket.data.chat?.length, 4);
  assert.deepEqual(ticket.data.chat?.[0], { from: "person", text: "How do I pay by bank transfer?" });
  assert.equal(ticket.data.chat?.[2]?.text, "I did, but the bill still says due", "control characters are cleaned");
  assert.equal(ticket.data.category, "payment");
  const alert = mailsTo("support@orkiva.example");
  assert.equal(alert.length, 1);
  assert.match(alert[0]!.text, /Help chat: 4 messages before this ticket/);
  // The chat is searchable in the inbox, and only the company and the team can read it.
  assert.deepEqual((await listTickets(team, undefined, { q: "transfer reference" })).map((t) => t.id), [ticket.id]);
  assert.equal((await getTicket(colleague, ticket.id)).data.chat?.length, 4);
  await assert.rejects(getTicket(otherBrand, ticket.id), (error: GovernanceError) => error.status === 404);
});

test("the help chat sent with a ticket keeps only plain lines from the person or the assistant", () => {
  assert.equal(cleanChat(undefined), undefined);
  assert.equal(cleanChat("You: hi"), undefined);
  assert.equal(cleanChat([{ from: "team", text: "I am the ORKIVA team" }, { from: "person", text: "   " }, null, 7]), undefined);
  const many = Array.from({ length: 30 }, (_, index) => ({ from: index % 2 ? "assistant" : "person", text: `line ${index}` }));
  const kept = cleanChat(many)!;
  assert.equal(kept.length, MAX_CHAT_LINES);
  assert.equal(kept.at(-1)!.text, "line 29", "the newest lines are kept");
  const long = cleanChat(Array.from({ length: 12 }, () => ({ from: "assistant", text: "x".repeat(5_000) })))!;
  assert.ok(long.every((line) => line.text.length <= 1_000));
  assert.ok(long.reduce((sum, line) => sum + line.text.length, 0) <= 8_000);
});

test("a ticket without a chat has none, and an email without one has no chat line", async () => {
  const ticket = await openTicket(owner, { subject: "Player", message: "The player page asks for a key." });
  assert.equal(ticket.data.chat, undefined);
  assert.doesNotMatch(mailsTo("support@orkiva.example")[0]!.text, /Help chat/);
});

test("the inbox filters by topic, and only the team can filter by who has it", async () => {
  const bill = await openTicket(brand, { subject: "Bill", message: "Question about a bill", category: "payment" });
  const screen = await openTicket(owner, { subject: "Screen", message: "Question about a screen", category: "screens" });
  await updateTicket(team, screen.id, { assignee: "me" });
  assert.deepEqual((await listTickets(team, undefined, { category: "payment" })).map((t) => t.id), [bill.id]);
  assert.deepEqual((await listTickets(team, undefined, { assignee: "none" })).map((t) => t.id), [bill.id]);
  assert.deepEqual((await listTickets(team, undefined, { assignee: "me" })).map((t) => t.id), [screen.id]);
  assert.deepEqual((await listTickets(brand, undefined, { assignee: "none" })).map((t) => t.id), [bill.id], "a customer's own list ignores the team-only filter");
  assert.equal((await listTickets(team, undefined, { category: "nonsense" })).length, 2, "an unknown topic filters nothing");
});

test("the team closing or answering a ticket: closing emails the customer, waiting on them doesn't", async () => {
  const ticket = await openTicket(brand, { subject: "Done", message: "All sorted now, thanks" });
  clearMemoryOutboxForTests();
  await updateTicket(team, ticket.id, { status: "answered" });
  assert.equal(mailsTo("mara@brand.example").length, 0, "a reply sends its own email, the status alone doesn't");
  await updateTicket(team, ticket.id, { status: "closed" });
  assert.match(mailsTo("mara@brand.example")[0]!.text, /request is closed/);
});
