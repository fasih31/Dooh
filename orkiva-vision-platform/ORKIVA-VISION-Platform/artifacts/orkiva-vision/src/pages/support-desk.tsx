import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { BookOpen, Inbox, Loader2, Mail, Search } from 'lucide-react';
import {
  aiLabel, askSupport, contactRequestToTicket, helpArticles, listContactRequests, listTickets, openTicket, replyTicket, supportAgents, updateContactRequest, updateTicket, when,
  type ContactRequest, type HelpArticle, type Stored, type SupportAnswer, type Ticket, type TicketCategory, type TicketContext, type TicketPriority, type TicketStatus,
} from '@/lib/market-client';
import { Loading, Page, Problem, card, field, label, primary, quiet, useLoad } from '@/components/app-ui';
import { siteLang, t, tf } from '@/lib/site-lang';
import { sharedNavigation, spaceNavigation } from '@/components/space-nav';

/**
 * Help (everyone signed in) and the support inbox (the ORKIVA team). A person
 * asks, the help articles answer what they can, and anything else becomes a
 * ticket. The team moves tickets along and sees messages sent from the
 * website's contact form, whose senders it answers by email.
 */

const STATUS_NAMES: Record<TicketStatus, string> = {
  open: 'Open, waiting for us',
  in_progress: 'In progress',
  answered: 'Waiting on customer',
  resolved: 'Resolved',
  closed: 'Closed',
};
/** The same statuses as the person who asked sees them. */
const STATUS_NAMES_CUSTOMER: Record<TicketStatus, string> = {
  open: 'Waiting for ORKIVA',
  in_progress: 'ORKIVA is working on it',
  answered: 'Waiting for your reply',
  resolved: 'Resolved',
  closed: 'Closed',
};
const STATUS_TONE: Record<TicketStatus, string> = {
  open: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
  in_progress: 'bg-primary/10 text-primary',
  answered: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
  resolved: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  closed: 'bg-muted text-muted-foreground',
};
const PRIORITY_NAMES: Record<TicketPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
const CATEGORY_NAMES: Record<TicketCategory, string> = {
  booking: 'Booking screens',
  approval: 'Ad approval',
  payment: 'Bills and payment',
  screens: 'My screens and player',
  payout: 'Earnings and payouts',
  account: 'Account and sign-in',
  other: 'Something else',
};
const STATUSES = Object.keys(STATUS_NAMES) as TicketStatus[];
const PRIORITIES = Object.keys(PRIORITY_NAMES) as TicketPriority[];
const CATEGORIES = Object.keys(CATEGORY_NAMES) as TicketCategory[];

const statusOf = (ticket: Stored<Ticket>): TicketStatus => (STATUSES.includes(ticket.status as TicketStatus) ? ticket.status as TicketStatus : 'open');
const errorText = (problem: unknown, fallback: string) => t(problem instanceof Error ? problem.message : fallback);
/** Only pages on this website are linked. */
const ownPage = (page?: string) => (page && /^\/(?!\/)[\w\-/]*$/.test(page) ? page : null);

function StatusBadge({ status, customer }: { status: TicketStatus; customer?: boolean }) {
  return <span className={`rounded-full px-2 py-0.5 text-[12px] font-semibold ${STATUS_TONE[status]}`} data-testid="ticket-status">{t((customer ? STATUS_NAMES_CUSTOMER : STATUS_NAMES)[status])}</span>;
}

/** The menu name of a page in the app ("Book screens"), or its address when it has none. */
function pageName(path: string) {
  const bare = path.split(/[?#]/)[0];
  for (const items of [...Object.values(spaceNavigation), sharedNavigation]) {
    const item = items.find((entry) => entry.href === bare);
    if (item) return siteLang() === 'ar' ? item.labelAr : item.label;
  }
  return path;
}

function ContextLine({ context }: { context?: TicketContext }) {
  if (!context?.page && !context?.ref) return null;
  const page = ownPage(context.page);
  return <div className="text-[12px] text-muted-foreground">
    {page && <>{t('Asked from')} <Link href={page} className="-my-[14px] inline-block py-[14px] font-medium text-primary">{pageName(page)}</Link></>}
    {page && context.ref && ' · '}
    {context.ref && <>{t('About')} <span className="font-mono">{context.ref}</span></>}
  </div>;
}

/** The help chat the person had before asking for a person, when they sent it with the ticket. */
function ChatBefore({ ticket }: { ticket: Stored<Ticket> }) {
  const chat = ticket.data.chat ?? [];
  if (!chat.length) return null;
  return <details className="mt-2 rounded-lg border border-border px-3 py-2 text-[13px]" data-testid="ticket-chat">
    <summary className="cursor-pointer py-3 font-semibold text-muted-foreground sm:py-0">{tf('Chat before this ticket ({n})', { n: chat.length })}</summary>
    <ul className="mt-2 space-y-1.5">{chat.map((line, index) => <li key={index} className="whitespace-pre-wrap"><span className="font-semibold">{line.from === 'person' ? ticket.data.createdBy.name : t('Help assistant')}:</span> {line.text}</li>)}</ul>
  </details>;
}

function Messages({ ticket }: { ticket: Stored<Ticket> }) {
  return <div className="mt-3 space-y-2">{ticket.data.messages.map((m, index) => (
    <div key={index} className={`rounded-lg p-2.5 ${m.from === 'team' ? 'bg-primary/8' : 'bg-muted'}`}>
      <div className="text-[12px] font-semibold text-muted-foreground">{m.from === 'team' ? `ORKIVA · ${m.name}` : m.name} · {when(m.at)}</div>
      <div className="mt-1 whitespace-pre-wrap">{m.text}</div>
    </div>
  ))}</div>;
}

// ------------------------------------------------------------------ everyone: Help

/** What a Get help link passed in the address: /help?topic=payment&ref=INV-1&from=/billing */
function prefillFromAddress(): { category?: TicketCategory; context?: TicketContext; subject: string } {
  if (typeof window === 'undefined') return { subject: '' };
  const query = new URLSearchParams(window.location.search);
  const topic = query.get('topic') ?? '';
  const category = CATEGORIES.includes(topic as TicketCategory) ? topic as TicketCategory : undefined;
  const ref = (query.get('ref') ?? '').slice(0, 60);
  const page = ownPage((query.get('from') ?? '').slice(0, 120)) ?? undefined;
  const context: TicketContext = {};
  if (page) context.page = page;
  if (/^[\w.-]{1,60}$/.test(ref)) context.ref = ref;
  return { category, context: context.page || context.ref ? context : undefined, subject: (query.get('subject') ?? '').slice(0, 120) };
}

function CustomerTicket({ ticket, onChange }: { ticket: Stored<Ticket>; onChange: () => Promise<unknown> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = statusOf(ticket);
  const finished = status === 'resolved' || status === 'closed';
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await work(); setText(''); await onChange(); } catch (problem) { setError(errorText(problem, 'That did not work. Try again.')); } finally { setBusy(false); }
  };
  return <div className="rounded-lg border border-border p-3 text-[14px]" data-testid={`ticket-${ticket.id}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <b>{ticket.data.subject}</b>
      <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground"><StatusBadge status={status} customer /> {when(ticket.updatedAt)}</span>
    </div>
    <div className="mt-1 text-[12px] text-muted-foreground">{t('Ticket')} <span className="font-mono">{ticket.id}</span>{ticket.data.category ? ` · ${t(CATEGORY_NAMES[ticket.data.category])}` : ''}</div>
    <ContextLine context={ticket.data.context} />
    <ChatBefore ticket={ticket} />
    <Messages ticket={ticket} />
    <Problem text={error} />
    {status === 'closed'
      ? <div className="mt-2"><button className={quiet} disabled={busy} onClick={() => void run(() => updateTicket(ticket.id, { status: 'open' }))}>{t('Reopen')}</button></div>
      : <div className="mt-2 flex flex-wrap gap-2">
        <input aria-label={t('Write a reply')} className={`${field} basis-full sm:flex-1 sm:basis-0`} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Write a reply')} maxLength={2000} />
        <button className={primary} disabled={busy || !text.trim()} onClick={() => void run(() => replyTicket(ticket.id, text))}>{t('Reply')}</button>
        {status === 'resolved' && <button className={quiet} disabled={busy} onClick={() => void run(() => updateTicket(ticket.id, { status: 'open' }))}>{t('Reopen')}</button>}
        <button className={quiet} disabled={busy} onClick={() => void run(() => updateTicket(ticket.id, { status: 'closed' }))}>{t(finished ? 'Close' : 'Close, I have what I need')}</button>
      </div>}
  </div>;
}

export function HelpPage() {
  const prefill = useMemo(prefillFromAddress, []);
  const articles = useLoad<HelpArticle[]>(() => helpArticles().then((r) => r.articles));
  const tickets = useLoad(() => listTickets().then((r) => r.tickets));
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<SupportAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const [ticket, setTicket] = useState({ subject: prefill.subject, message: '', category: prefill.category ?? ('' as TicketCategory | '') });
  const [context, setContext] = useState<TicketContext | undefined>(prefill.context);
  const ticketBox = useRef<HTMLElement | null>(null);
  // Opened from a Get help link: go straight to the ticket form.
  useEffect(() => {
    if (prefill.category || prefill.context) ticketBox.current?.scrollIntoView({ block: 'start' });
  }, [prefill]);
  const ask = async () => {
    setBusy(true); setError('');
    try {
      const next = await askSupport(question);
      setAnswer(next);
      if (!next.answered) setTicket((current) => ({ ...current, subject: current.subject || question.slice(0, 120), message: current.message || question }));
    } catch (problem) { setError(errorText(problem, 'Support could not answer')); } finally { setBusy(false); }
  };
  const open = async (event: FormEvent) => {
    event.preventDefault();
    // One press, one ticket: a second press while the first is on its way does nothing.
    if (sendingNow.current) return;
    sendingNow.current = true;
    setSending(true); setError(''); setSent('');
    try {
      const made = await openTicket(ticket.subject, ticket.message, { ...(ticket.category ? { category: ticket.category } : {}), ...(context ? { context } : {}) });
      setTicket({ subject: '', message: '', category: '' });
      setContext(undefined);
      setSent(made.id);
      await tickets.refresh();
    } catch (problem) { setError(errorText(problem, 'The ticket could not be sent')); }
    finally { sendingNow.current = false; setSending(false); }
  };
  const mine = tickets.data ?? [];
  const active = mine.filter((row) => statusOf(row) !== 'closed');
  const closed = mine.filter((row) => statusOf(row) === 'closed');
  // Open requests come first, above the questions, so a reply is the first thing seen; with none, the empty note sits at the end.
  const requests = (
    <section className={`${card} space-y-3`} data-testid="my-tickets">
        <div className="text-[17px] font-semibold tracking-[-.02em]">{t('Your support requests')}</div>
        <Problem text={tickets.error} onRetry={tickets.refresh} />
        {!tickets.data ? (tickets.error ? null : <Loading />) : mine.length === 0 ? <p className="text-[13px] text-muted-foreground">{t('No requests yet.')}</p> : <>
          <p className="text-[13px] text-muted-foreground">{t('Everyone in your company can see and answer these.')}</p>
          <div className="space-y-2">{active.map((row) => <CustomerTicket key={row.id} ticket={row} onChange={tickets.refresh} />)}</div>
          {closed.length > 0 && <details><summary className="cursor-pointer py-3 text-[14px] font-semibold text-muted-foreground sm:py-0 sm:text-[13px]">{tf('Closed ({count})', { count: closed.length })}</summary><div className="mt-2 space-y-2">{closed.map((row) => <CustomerTicket key={row.id} ticket={row} onChange={tickets.refresh} />)}</div></details>}
        </>}
      </section>
  );
  return <Page testId="help" title={t('Help')} intro={t("Ask in English or Arabic. A person replies if the answer isn't here.")}>
    <section className={`${card} space-y-3`}>
      <form className="flex flex-col gap-2 min-[480px]:flex-row" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <input aria-label={t('e.g. How long does approval take?')} className={field} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('e.g. How long does approval take?')} maxLength={600} data-testid="input-support-question" />
        <button className={primary} disabled={busy || question.trim().length < 2}>{busy ? <Loader2 size={14} className="animate-spin" /> : t('Ask')}</button>
      </form>
      {answer && <div className="rounded-lg bg-muted p-3 text-[14px] leading-6">{t(answer.answer)}<div className="mt-2 text-[12px] text-muted-foreground">{t(aiLabel(answer.ai))}</div></div>}
      <p className="text-[14px] leading-6 text-muted-foreground"><BookOpen size={14} aria-hidden className="me-1.5 inline-block align-[-2px]" />{t('Step-by-step guides for every role are in')} <Link href="/guides" className="font-semibold text-primary underline-offset-2 hover:underline">{t('Guides')}</Link>.</p>
    </section>
    {mine.length > 0 && requests}
    <div className="grid gap-5 lg:grid-cols-2">
      <section ref={ticketBox} id="send-ticket" className={`${card} space-y-3`}>
        <div className="text-[17px] font-semibold tracking-[-.02em]">{t('Send a ticket to the team')}</div>
        <p className="text-[13px] text-muted-foreground">{t('A person from the ORKIVA team replies here, and you get an email when they do.')}</p>
        <form className="space-y-3" onSubmit={(e) => void open(e)}>
          <div>
            <label className={label} htmlFor="ticket-category">{t('What is it about?')}</label>
            <select id="ticket-category" className={field} value={ticket.category} onChange={(e) => setTicket({ ...ticket, category: e.target.value as TicketCategory | '' })} data-testid="select-ticket-category">
              <option value="">{t('Pick one')}</option>
              {CATEGORIES.map((value) => <option key={value} value={value}>{t(CATEGORY_NAMES[value])}</option>)}
            </select>
          </div>
          {context && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2"><ContextLine context={context} /><button type="button" className="text-[12px] font-semibold text-primary" onClick={() => setContext(undefined)}>{t('Remove')}</button></div>}
          <input aria-label={t('Subject')} className={field} value={ticket.subject} onChange={(e) => setTicket({ ...ticket, subject: e.target.value })} placeholder={t('Subject')} maxLength={120} data-testid="input-ticket-subject" />
          <textarea aria-label={t('What do you need?')} className={field} rows={4} value={ticket.message} onChange={(e) => setTicket({ ...ticket, message: e.target.value })} placeholder={t('What do you need?')} maxLength={2000} data-testid="input-ticket-message" />
          <button className={primary} disabled={sending || !ticket.subject.trim() || ticket.message.trim().length < 5} data-testid="button-send-ticket">{sending ? t('Sending…') : t('Send ticket')}</button>
        </form>
        <Problem text={error} />
        {sent && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2 text-[13px]">{tf('Sent. Your ticket number is {id}.', { id: sent })}</p>}
      </section>
      <section className={card}>
        <div className="text-[17px] font-semibold tracking-[-.02em]">{t('Common questions')}</div>
        <div className="mt-2 divide-y divide-border">{(articles.data ?? []).map((a) => <details key={a.id} className="py-1 text-[14px]"><summary className="cursor-pointer py-3 font-semibold">{t(a.question)}</summary><p className="mt-1.5 leading-5 text-muted-foreground">{t(a.answer)}</p></details>)}</div>
      </section>
    </div>
    {mine.length === 0 && requests}
  </Page>;
}

// ------------------------------------------------------------------ team: support inbox

const STATUS_FILTERS: Array<[string, string]> = [
  ['open,in_progress', 'Waiting for us'],
  ['answered', 'Waiting on customer'],
  ['resolved', 'Resolved'],
  ['closed', 'Closed'],
  ['', 'All'],
];

function TeamTicket({ ticket, agents, onChange }: { ticket: Stored<Ticket>; agents: Array<{ id: string; name: string }>; onChange: () => Promise<unknown> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = statusOf(ticket);
  const guest = ticket.data.guest;
  const run = async (work: () => Promise<unknown>, clear = false) => {
    setBusy(true); setError('');
    try { await work(); if (clear) setText(''); await onChange(); } catch (problem) { setError(errorText(problem, 'That did not work. Try again.')); } finally { setBusy(false); }
  };
  const people = ticket.data.assignee && !agents.some((agent) => agent.id === ticket.data.assignee!.id) ? [...agents, ticket.data.assignee] : agents;
  return <div className="rounded-lg border border-border p-3 text-[14px]" data-testid={`inbox-ticket-${ticket.id}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <b>{ticket.data.subject}</b>
      <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
        {ticket.data.priority && ticket.data.priority !== 'normal' && <span className={`rounded-full px-2 py-0.5 font-semibold ${ticket.data.priority === 'urgent' || ticket.data.priority === 'high' ? 'bg-destructive/10 text-destructive' : 'bg-muted'}`}>{t(PRIORITY_NAMES[ticket.data.priority])}</span>}
        <StatusBadge status={status} /> {when(ticket.updatedAt)}
      </span>
    </div>
    <div className="mt-1 text-[12px] text-muted-foreground">
      <span className="font-mono">{ticket.id}</span> · {ticket.data.organizationName || t('No company given')} · {ticket.data.createdBy.name}
      {ticket.data.category ? ` · ${t(CATEGORY_NAMES[ticket.data.category])}` : ''} · {tf('Opened {date}', { date: when(ticket.createdAt) })}
    </div>
    <ContextLine context={ticket.data.context} />
    {guest && <p className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-amber-500/10 px-3 py-2 text-[13px]"><Mail size={14} aria-hidden /> {t('From the website contact form. This person has no account and sees nothing here: reply to them by email from your own mailbox.')} <a className="font-semibold text-primary" href={`mailto:${guest.email}`}>{guest.email}</a></p>}
    <div className="mt-3 grid gap-2 sm:grid-cols-3">
      <label className="text-[12px] font-medium text-muted-foreground">{t('Status')}
        <select className={field} value={status} disabled={busy} onChange={(e) => void run(() => updateTicket(ticket.id, { status: e.target.value as TicketStatus }))} data-testid="select-ticket-status">
          {STATUSES.map((value) => <option key={value} value={value}>{t(STATUS_NAMES[value])}</option>)}
        </select>
      </label>
      <label className="text-[12px] font-medium text-muted-foreground">{t('Priority')}
        <select className={field} value={ticket.data.priority ?? 'normal'} disabled={busy} onChange={(e) => void run(() => updateTicket(ticket.id, { priority: e.target.value as TicketPriority }))} data-testid="select-ticket-priority">
          {PRIORITIES.map((value) => <option key={value} value={value}>{t(PRIORITY_NAMES[value])}</option>)}
        </select>
      </label>
      <label className="text-[12px] font-medium text-muted-foreground">{t('Who has it')}
        <select className={field} value={ticket.data.assignee?.id ?? 'none'} disabled={busy} onChange={(e) => void run(() => updateTicket(ticket.id, { assignee: e.target.value }))} data-testid="select-ticket-assignee">
          <option value="none">{t('Nobody yet')}</option>
          {people.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </select>
      </label>
    </div>
    <ChatBefore ticket={ticket} />
    <Messages ticket={ticket} />
    {(ticket.data.history?.length ?? 0) > 0 && <details className="mt-2 text-[12px] text-muted-foreground">
      <summary className="cursor-pointer">{t('Changes')}</summary>
      <ul className="mt-1 space-y-0.5">{ticket.data.history!.map((change, index) => <li key={index}>{when(change.at)} · {change.by}: {t(change.field === 'status' ? 'Status' : change.field === 'priority' ? 'Priority' : 'Who has it')} → {change.field === 'status' ? t(STATUS_NAMES[change.to as TicketStatus] ?? change.to) : change.field === 'priority' ? t(PRIORITY_NAMES[change.to as TicketPriority] ?? change.to) : change.to === 'nobody' ? t('Nobody yet') : change.to}</li>)}</ul>
    </details>}
    <Problem text={error} />
    <div className="mt-2 flex flex-wrap gap-2">
      <input aria-label={guest ? t('Write a note for the team') : t('Write a reply')} className={`${field} basis-full sm:flex-1 sm:basis-0`} value={text} onChange={(e) => setText(e.target.value)} placeholder={guest ? t('Write a note for the team') : t('Write a reply')} maxLength={2000} />
      <button className={primary} disabled={busy || !text.trim()} onClick={() => void run(() => replyTicket(ticket.id, text), true)}>{guest ? t('Add note') : t('Reply')}</button>
      {status !== 'resolved' && status !== 'closed' && <button className={quiet} disabled={busy} onClick={() => void run(() => updateTicket(ticket.id, { status: 'resolved' }))}>{t('Mark resolved')}</button>}
    </div>
    {!guest && <p className="mt-1.5 text-[12px] text-muted-foreground">{t('A reply is emailed to the person who asked, and the ticket then waits on them.')}</p>}
  </div>;
}

function TicketsTab() {
  const [status, setStatus] = useState('open,in_progress');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [priority, setPriority] = useState('');
  const [assignee, setAssignee] = useState('');
  const [category, setCategory] = useState('');
  const tickets = useLoad(() => listTickets(status, { q, priority, assignee, category }).then((r) => r.tickets), [status, q, priority, assignee, category]);
  const agents = useLoad(() => supportAgents().then((r) => r.agents).catch(() => []));
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">{STATUS_FILTERS.map(([value, name]) => <button key={value || 'all'} className={status === value ? primary : quiet} onClick={() => setStatus(value)}>{t(name)}</button>)}</div>
    <div className="grid gap-2 md:grid-cols-[1fr_auto_auto_auto]">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }} role="search">
        <input aria-label={t('Search tickets')} className={field} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('Search by words, company, person or ticket number')} maxLength={100} data-testid="input-ticket-search" />
        <button className={quiet} aria-label={t('Search')}><Search size={15} /></button>
      </form>
      <select aria-label={t('Priority')} className={field} value={priority} onChange={(e) => setPriority(e.target.value)}>
        <option value="">{t('Any priority')}</option>
        {PRIORITIES.map((value) => <option key={value} value={value}>{t(PRIORITY_NAMES[value])}</option>)}
      </select>
      <select aria-label={t('Who has it')} className={field} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
        <option value="">{t('Anyone')}</option>
        <option value="me">{t('Mine')}</option>
        <option value="none">{t('Nobody yet')}</option>
      </select>
      <select aria-label={t('What is it about?')} className={field} value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">{t('Any topic')}</option>
        {CATEGORIES.map((value) => <option key={value} value={value}>{t(CATEGORY_NAMES[value])}</option>)}
      </select>
    </div>
    <Problem text={tickets.error} onRetry={tickets.refresh} />
    {!tickets.data ? (tickets.error ? null : <Loading />) : tickets.data.length === 0 ? <div className={card}><p className="text-[13px] text-muted-foreground">{t('Nothing here.')}</p></div>
      : <div className="space-y-3">{tickets.data.map((row) => <TeamTicket key={row.id} ticket={row} agents={agents.data ?? []} onChange={tickets.refresh} />)}</div>}
  </div>;
}

function ContactCard({ request, onChange, onTicket }: { request: ContactRequest; onChange: () => Promise<unknown>; onTicket: () => void }) {
  const [note, setNote] = useState(request.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await work(); await onChange(); } catch (problem) { setError(errorText(problem, 'That did not work. Try again.')); } finally { setBusy(false); }
  };
  const handled = request.status === 'handled';
  return <div className="rounded-lg border border-border p-3 text-[14px]" data-testid={`contact-request-${request.id}`}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <b>{request.organization || request.name}</b>
      <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
        <span className={`rounded-full px-2 py-0.5 font-semibold ${handled ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'}`}>{t(handled ? 'Handled' : 'New')}</span>
        {request.source === 'government-briefing' ? t('Government briefing request') : request.source === 'book-demo' ? t('Demo request') : t('Contact form')} · {when(request.createdAt)}
      </span>
    </div>
    <div className="mt-1 text-[13px] text-muted-foreground">
      {request.name} · <a className="font-semibold text-primary" href={`mailto:${request.email}`}>{request.email}</a>
      {request.role ? ` · ${request.role}` : ''}{request.market ? ` · ${request.market}` : ''}
    </div>
    <p className="mt-2 whitespace-pre-wrap rounded-lg bg-muted p-2.5">{request.message}</p>
    {handled && request.handledBy && <p className="mt-1 text-[12px] text-muted-foreground">{tf('Handled by {name}, {date}', { name: request.handledBy, date: when(request.handledAt) })}</p>}
    <div className="mt-2 flex flex-wrap gap-2">
      <input aria-label={t('Note for the team')} className={`${field} basis-full sm:flex-1 sm:basis-0`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Note for the team, e.g. Replied by email on Monday')} maxLength={1000} />
      <button className={quiet} disabled={busy || note === (request.note ?? '')} onClick={() => void run(() => updateContactRequest(request.id, { note }))}>{t('Save note')}</button>
    </div>
    <Problem text={error} />
    <div className="mt-2 flex flex-wrap gap-2">
      <button className={handled ? quiet : primary} disabled={busy} onClick={() => void run(() => updateContactRequest(request.id, { status: handled ? 'new' : 'handled', note }))}>{t(handled ? 'Mark as new' : 'Mark handled')}</button>
      {request.ticketId
        ? <button className={quiet} onClick={onTicket}>{tf('In the inbox as {id}', { id: request.ticketId })}</button>
        : <button className={quiet} disabled={busy} onClick={() => void run(async () => { await contactRequestToTicket(request.id); onTicket(); })}>{t('Track it in the support inbox')}</button>}
    </div>
  </div>;
}

function ContactTab({ onTicket }: { onTicket: () => void }) {
  const [status, setStatus] = useState('new');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const requests = useLoad(() => listContactRequests(status, q), [status, q]);
  return <div className="space-y-4">
    <p className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2.5 text-[14px]"><Mail size={16} className="mt-0.5 shrink-0" aria-hidden /> {t("Messages sent from the website's Contact and Book a demo forms. These people don't have an account, so nothing you do here reaches them: reply by email from your own mailbox, then mark the message handled.")}</p>
    <div className="flex flex-wrap items-center gap-2">
      {[['new', 'New'], ['handled', 'Handled'], ['', 'All']].map(([value, name]) => <button key={value || 'all'} className={status === value ? primary : quiet} onClick={() => setStatus(value!)}>{t(name!)}</button>)}
      <form className="flex min-w-[240px] flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }} role="search">
        <input aria-label={t('Search messages')} className={field} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('Search by name, email, company or words')} maxLength={100} />
        <button className={quiet} aria-label={t('Search')}><Search size={15} /></button>
      </form>
    </div>
    <Problem text={requests.error} onRetry={requests.refresh} />
    {!requests.data ? (requests.error ? null : <Loading />)
      : !requests.data.available ? <div className={card}><p className="text-[13px] text-muted-foreground">{t("Website messages are kept only when the site has a database. On this one they're emailed to the ORKIVA address instead.")}</p></div>
      : requests.data.requests.length === 0 ? <div className={card}><p className="text-[13px] text-muted-foreground">{t('Nothing here.')}</p></div>
      : <div className="space-y-3">{requests.data.requests.map((row) => <ContactCard key={row.id} request={row} onChange={requests.refresh} onTicket={onTicket} />)}</div>}
  </div>;
}

export function SupportInboxPage() {
  const [tab, setTab] = useState<'tickets' | 'website'>('tickets');
  return <Page testId="support-inbox" title={t('Support inbox')} intro={t('Tickets from people using ORKIVA, and messages sent from the website.')}>
    <div className="flex flex-wrap gap-2 border-b border-border pb-3" role="tablist">
      <button role="tab" aria-selected={tab === 'tickets'} className={tab === 'tickets' ? primary : quiet} onClick={() => setTab('tickets')}><Inbox size={15} aria-hidden /> {t('Tickets')}</button>
      <button role="tab" aria-selected={tab === 'website'} className={tab === 'website' ? primary : quiet} onClick={() => setTab('website')} data-testid="tab-website-messages"><Mail size={15} aria-hidden /> {t('Website messages')}</button>
    </div>
    {tab === 'tickets' ? <TicketsTab /> : <ContactTab onTicket={() => setTab('tickets')} />}
  </Page>;
}
