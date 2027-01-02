import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'wouter';
import { Globe, Loader2, Mail } from 'lucide-react';
import {
  aiLabel, askSupport, contactRequestToTicket, helpArticles, listContactRequests, listTickets, openTicket, replyTicket, supportAgents, updateContactRequest, updateTicket, when,
  type ContactRequest, type HelpArticle, type Stored, type SupportAnswer, type Ticket, type TicketCategory, type TicketContext, type TicketPriority, type TicketStatus,
} from '@/lib/market-client';
import { card, field, label, Loading, Page, primary, Problem, quiet, Section, Segmented, useLoad } from '@/components/app-ui';
import { Detail, Details } from '@/components/detail-lines';
import { Fold } from '@/components/fold';
import { ChoiceGrid, ChosenRow, Empty, MainAction, mainButton, Row, Rows, SearchBox, Sheet, Tile } from '@/components/rows';
import { THINGS, type Kind } from '@/lib/kinds';
import { siteLang, t, tf } from '@/lib/site-lang';
import { sharedNavigation, spaceNavigation } from '@/components/space-nav';

/**
 * Help (everyone signed in) and the support inbox (the ORKIVA team). A person
 * asks, the help articles answer what they can, and anything else becomes a
 * ticket. The team moves tickets along and sees messages sent from the
 * website's contact form, whose senders it answers by email. A request is one row, the person's own words first, and
 * opens in a sheet with the conversation and the reply under it.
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
/** The same colours as words alone, for the end of a row. */
const STATUS_WORD_TONE: Record<TicketStatus, string> = {
  open: 'text-amber-700 dark:text-amber-300',
  in_progress: 'text-accent',
  answered: 'text-sky-700 dark:text-sky-300',
  resolved: 'text-emerald-700 dark:text-emerald-300',
  closed: 'text-muted-foreground',
};
const PRIORITY_NAMES: Record<TicketPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
const CATEGORY_NAMES: Record<TicketCategory, string> = {
  booking: 'Booking screens',
  approval: 'Ad approval',
  payment: 'Bills and payment',
  screens: 'Your screens and player',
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
  return <span className={`rounded-full px-2 py-0.5 text-[13px] font-semibold ${STATUS_TONE[status]}`} data-testid="ticket-status">{t((customer ? STATUS_NAMES_CUSTOMER : STATUS_NAMES)[status])}</span>;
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
  return <div className="text-[15px] text-muted-foreground">
    {page && <>{t('Asked from')} <Link href={page} className="-my-[14px] inline-block py-[14px] font-medium text-accent">{pageName(page)}</Link></>}
    {page && context.ref && ' · '}
    {context.ref && <>{t('About')} <span className="font-mono">{context.ref}</span></>}
  </div>;
}

/** The help chat the person had before asking for a person, when they sent it with the ticket. */
function ChatBefore({ ticket }: { ticket: Stored<Ticket> }) {
  const chat = ticket.data.chat ?? [];
  if (!chat.length) return null;
  return <Fold testId="ticket-chat" title={tf('Chat before this ticket ({n})', { n: chat.length })}>
    <ul className="space-y-1.5 text-[15px]">{chat.map((line, index) => <li key={index} className="whitespace-pre-wrap"><span className="font-semibold">{line.from === 'person' ? ticket.data.createdBy.name : t('Help assistant')}:</span> {line.text}</li>)}</ul>
  </Fold>;
}

function Messages({ ticket }: { ticket: Stored<Ticket> }) {
  return <div className="space-y-2">{ticket.data.messages.map((m, index) => (
    <div key={index} className={`rounded-xl p-3 ${m.from === 'team' ? 'ms-6 bg-accent/10' : 'me-6 bg-muted'}`}>
      <div className="text-[14px] font-medium text-muted-foreground">{m.from === 'team' ? `ORKIVA · ${m.name}` : m.name} · {when(m.at)}</div>
      <div className="mt-1 whitespace-pre-wrap text-[16px] leading-6 [overflow-wrap:anywhere]">{m.text}</div>
    </div>
  ))}</div>;
}

/** The last thing written in a request, at most two lines of it. */
const lastWords = (ticket: Stored<Ticket>) => ticket.data.messages[ticket.data.messages.length - 1]?.text ?? '';
const Words = ({ children }: { children: ReactNode }) => <span className="line-clamp-2">{children}</span>;

/** The reply under a conversation, always in reach at the bottom of its sheet. */
function ReplyBox({ name, send, value, onChange, busy, onSend, error, children }: { name: string; send: string; value: string; onChange: (value: string) => void; busy: boolean; onSend: () => void; error: string; children?: ReactNode }) {
  const id = useId();
  return <div className="space-y-2">
    <Problem text={error} />
    <label htmlFor={id} className="sr-only">{name}</label>
    <textarea id={id} rows={2} className={field} value={value} onChange={(e) => onChange(e.target.value)} placeholder={name} maxLength={2000} />
    <div className="flex flex-wrap gap-2"><button type="button" className={`${primary} flex-1`} disabled={busy || !value.trim()} onClick={onSend}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{send}</button>{children}</div>
  </div>;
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

function CustomerRow({ ticket, onOpen }: { ticket: Stored<Ticket>; onOpen: () => void }) {
  const status = statusOf(ticket);
  return <Row testId={`ticket-${ticket.id}`} opens="dialog" onClick={onOpen} lead={<Tile kind={THINGS.help} />} title={ticket.data.subject} line={<><span className={`block font-medium ${STATUS_WORD_TONE[status]}`}>{t(STATUS_NAMES_CUSTOMER[status])}</span><Words>{lastWords(ticket)}</Words></>} />;
}

function CustomerTicket({ ticket, onChange, onClose }: { ticket: Stored<Ticket>; onChange: () => Promise<unknown>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = statusOf(ticket);
  const finished = status === 'resolved' || status === 'closed';
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await work(); setText(''); await onChange(); } catch (problem) { setError(errorText(problem, 'That did not work. Try again.')); } finally { setBusy(false); }
  };
  const reopen = <button type="button" className={quiet} disabled={busy} onClick={() => void run(() => updateTicket(ticket.id, { status: 'open' }))}>{t('Reopen')}</button>;
  return <Sheet title={ticket.data.subject} onClose={onClose} testId="ticket-sheet" footer={status === 'closed' ? <div className="space-y-2"><Problem text={error} />{reopen}</div>
    : <ReplyBox name={t('Write a reply')} send={t('Reply')} value={text} onChange={setText} busy={busy} error={error} onSend={() => void run(() => replyTicket(ticket.id, text))}>
      {status === 'resolved' && reopen}
      <button type="button" className={quiet} disabled={busy} onClick={() => void run(() => updateTicket(ticket.id, { status: 'closed' }))}>{t(finished ? 'Close' : 'Close, I have what I need')}</button>
    </ReplyBox>}>
    <div className="space-y-2">
      <StatusBadge status={status} customer />
      <p className="text-[14px] text-muted-foreground">{t('Ticket')} <span className="font-mono">{ticket.id}</span>{ticket.data.category ? ` · ${t(CATEGORY_NAMES[ticket.data.category])}` : ''}</p>
      <ContextLine context={ticket.data.context} />
    </div>
    <Messages ticket={ticket} />
    <ChatBefore ticket={ticket} />
  </Sheet>;
}

export function HelpPage() {
  const prefill = useMemo(prefillFromAddress, []);
  const articles = useLoad<HelpArticle[]>(() => helpArticles().then((r) => r.articles));
  const tickets = useLoad(() => listTickets().then((r) => r.tickets));
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<SupportAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [askError, setAskError] = useState('');
  const [allQuestions, setAllQuestions] = useState(false);
  const [sent, setSent] = useState('');
  const [sending, setSending] = useState(false);
  const sendingNow = useRef(false);
  const [ticket, setTicket] = useState({ subject: prefill.subject, message: '', category: prefill.category ?? ('' as TicketCategory | '') });
  const [context, setContext] = useState<TicketContext | undefined>(prefill.context);
  // Opened from a Get help link: the form is open at once. What is typed stays here when the sheet is closed.
  const [writing, setWriting] = useState(Boolean(prefill.category || prefill.context));
  const [openId, setOpenId] = useState<string | null>(null);
  const ask = async () => {
    setBusy(true); setAskError('');
    try {
      const next = await askSupport(question);
      setAnswer(next);
      if (!next.answered) setTicket((current) => ({ ...current, subject: current.subject || question.slice(0, 120), message: current.message || question }));
    } catch (problem) { setAskError(errorText(problem, 'Support could not answer')); } finally { setBusy(false); }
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
      setSent(made.id); setWriting(false);
      window.scrollTo({ top: 0 });
      await tickets.refresh();
    } catch (problem) { setError(errorText(problem, 'The ticket could not be sent')); }
    finally { sendingNow.current = false; setSending(false); }
  };
  const mine = tickets.data ?? [];
  const active = mine.filter((row) => statusOf(row) !== 'closed');
  const closed = mine.filter((row) => statusOf(row) === 'closed');
  const questions = articles.data ?? [];
  const opened = openId ? mine.find((row) => row.id === openId) : undefined;
  return <Page testId="help" title={t('Help')} actions={<Link href="/guides" className="inline-flex min-h-[44px] items-center text-[15px] font-semibold text-accent">{t('Step-by-step guides')}</Link>}>
    <div className="space-y-3">
      {sent && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[16px] font-medium text-emerald-800 dark:text-emerald-300">{tf('Sent. Your ticket number is {id}.', { id: sent })} {t('A person replies here and by email.')}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <label className={label} htmlFor="help-question">{t('Ask in English or Arabic')}</label>
        <div className="flex gap-2">
          <input id="help-question" className={`${field} min-h-[50px] !rounded-xl !text-[16px]`} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('e.g. How long does approval take?')} maxLength={600} data-testid="input-support-question" />
          <button className={`${primary} min-h-[50px] shrink-0 !rounded-xl px-5`} disabled={busy || question.trim().length < 2}>{busy ? <Loader2 size={16} className="animate-spin" aria-label={t('One moment…')} /> : t('Ask')}</button>
        </div>
      </form>
      {answer && <div role="status" className="rounded-xl bg-muted/50 p-4 text-[16px] leading-6">{t(answer.answer)}<div className="mt-1 text-[14px] text-muted-foreground">{t(aiLabel(answer.ai))}</div>{!answer.answered && <button type="button" className={`${quiet} mt-3`} aria-haspopup="dialog" onClick={() => { setError(''); setWriting(true); }}>{t('Write to us')}</button>}</div>}
      <Problem text={askError} />
    </div>
    {/* Open requests come before the questions, so a reply is seen first. With none, nothing stands here. */}
    <Problem text={tickets.error} onRetry={tickets.refresh} />
    {mine.length > 0 && <Section title={t('Your support requests')} hint={t('Everyone in your company can see and answer these.')} testId="my-tickets">
      {active.length > 0 && <Rows label={t('Your support requests')}>{active.map((row) => <CustomerRow key={row.id} ticket={row} onOpen={() => setOpenId(row.id)} />)}</Rows>}
      {closed.length > 0 && <Fold title={tf('Closed ({count})', { count: closed.length })}><Rows>{closed.map((row) => <CustomerRow key={row.id} ticket={row} onOpen={() => setOpenId(row.id)} />)}</Rows></Fold>}
    </Section>}
    <Section title={t('Common questions')} testId="help-questions">
      <Problem text={articles.error} onRetry={articles.refresh} />
      {!articles.data ? (articles.error ? null : <Loading />) : <div className={`${card} divide-y divide-border !py-1`}>
        {(allQuestions ? questions : questions.slice(0, 6)).map((a) => <Fold key={a.id} title={<span className="block py-2 text-[16px] leading-6">{t(a.question)}</span>}><p className="text-[16px] leading-6 text-muted-foreground">{t(a.answer)}</p></Fold>)}
        {questions.length > 6 && !allQuestions && <button type="button" className="flex min-h-[48px] w-full items-center text-[15px] font-semibold text-accent" onClick={() => setAllQuestions(true)} data-testid="button-all-questions">{t('Show all')}</button>}
      </div>}
    </Section>
    <MainAction><button type="button" className={mainButton} aria-haspopup="dialog" onClick={() => { setError(''); setWriting(true); }} data-testid="button-write-to-us">{t('Write to us')}</button></MainAction>
    {writing && <Sheet title={t('Write to us')} onClose={() => setWriting(false)} testId="send-ticket">
      <form className="space-y-4" onSubmit={(e) => void open(e)}>
        <p className="text-[16px] text-muted-foreground">{t('A person replies here and by email.')}</p>
        <div>
          <label className={label} htmlFor="ticket-category">{t('What is it about?')}</label>
          <select id="ticket-category" className={field} value={ticket.category} onChange={(e) => setTicket({ ...ticket, category: e.target.value as TicketCategory | '' })} data-testid="select-ticket-category">
            <option value="">{t('Pick one')}</option>
            {CATEGORIES.map((value) => <option key={value} value={value}>{t(CATEGORY_NAMES[value])}</option>)}
          </select>
        </div>
        {context && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3"><ContextLine context={context} /><button type="button" className="min-h-[44px] text-[15px] font-semibold text-accent" onClick={() => setContext(undefined)}>{t('Remove')}</button></div>}
        <div><label className={label} htmlFor="ticket-subject">{t('Subject')}</label>
          <input id="ticket-subject" className={field} value={ticket.subject} onChange={(e) => setTicket({ ...ticket, subject: e.target.value })} maxLength={120} data-testid="input-ticket-subject" /></div>
        <div><label className={label} htmlFor="ticket-message">{t('What do you need?')}</label>
          <textarea id="ticket-message" className={field} rows={4} value={ticket.message} onChange={(e) => setTicket({ ...ticket, message: e.target.value })} maxLength={2000} data-testid="input-ticket-message" /></div>
        <Problem text={error} />
        <button className={`${mainButton} sm:w-full`} disabled={sending || !ticket.subject.trim() || ticket.message.trim().length < 5} data-testid="button-send-ticket">{sending ? t('Sending…') : t('Send')}</button>
      </form>
    </Sheet>}
    {opened && <CustomerTicket key={opened.id} ticket={opened} onChange={tickets.refresh} onClose={() => setOpenId(null)} />}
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

/** What is typed in a search, once the person stops typing for a moment: each search asks the server. */
function useSettled(value: string) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const timer = window.setTimeout(() => setSettled(value.trim()), 350); return () => window.clearTimeout(timer); }, [value]);
  return settled;
}

/** One request open: what was said, then who has it and how urgent it is, with the reply in reach at the bottom. */
function TeamTicket({ ticket, agents, onChange, onClose }: { ticket: Stored<Ticket>; agents: Array<{ id: string; name: string }>; /** Says what was done, since the request may leave the list with it. */ onChange: (said: string) => Promise<unknown>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = statusOf(ticket);
  const guest = ticket.data.guest;
  const run = async (work: () => Promise<unknown>, said: string, clear = false) => {
    setBusy(true); setError('');
    try { await work(); if (clear) setText(''); await onChange(said); } catch (problem) { setError(errorText(problem, 'That did not work. Try again.')); } finally { setBusy(false); }
  };
  const people = ticket.data.assignee && !agents.some((agent) => agent.id === ticket.data.assignee!.id) ? [...agents, ticket.data.assignee] : agents;
  return <Sheet title={ticket.data.subject} onClose={onClose} testId="inbox-ticket-sheet" footer={<ReplyBox name={guest ? t('Write a note for the team') : t('Write a reply')} send={guest ? t('Add note') : t('Reply')} value={text} onChange={setText} busy={busy} error={error} onSend={() => void run(() => replyTicket(ticket.id, text), guest ? t('Note added.') : t('Reply sent.'), true)}>
    {status !== 'resolved' && status !== 'closed' && <button type="button" className={quiet} disabled={busy} onClick={() => void run(() => updateTicket(ticket.id, { status: 'resolved' }), t('Marked resolved.'))}>{t('Mark resolved')}</button>}
  </ReplyBox>}>
    <div className="space-y-1">
      <p className="text-[16px] font-medium">{ticket.data.createdBy.name}</p>
      <p className="text-[15px] text-muted-foreground">{ticket.data.organizationName || t('No company given')}</p>
      <ContextLine context={ticket.data.context} />
    </div>
    {guest && <p className="rounded-lg bg-amber-500/10 px-3 py-2.5 text-[15px] leading-6"><Mail size={16} aria-hidden className="me-1.5 inline" />{t('From the website contact form. This person has no account and sees nothing here: reply to them by email from your own mailbox.')} <a className="font-semibold text-accent [overflow-wrap:anywhere]" href={`mailto:${guest.email}`}>{guest.email}</a></p>}
    <Messages ticket={ticket} />
    {!guest && <p className="text-[14px] text-muted-foreground">{t('A reply is emailed to the person who asked, and the ticket then waits on them.')}</p>}
    <ChatBefore ticket={ticket} />
    <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
      <label className={label}>{t('Status')}
        <select className={`${field} mt-1.5`} value={status} disabled={busy} onChange={(e) => void run(() => updateTicket(ticket.id, { status: e.target.value as TicketStatus }), t('Saved.'))} data-testid="select-ticket-status">
          {STATUSES.map((value) => <option key={value} value={value}>{t(STATUS_NAMES[value])}</option>)}
        </select>
      </label>
      <label className={label}>{t('Priority')}
        <select className={`${field} mt-1.5`} value={ticket.data.priority ?? 'normal'} disabled={busy} onChange={(e) => void run(() => updateTicket(ticket.id, { priority: e.target.value as TicketPriority }), t('Saved.'))} data-testid="select-ticket-priority">
          {PRIORITIES.map((value) => <option key={value} value={value}>{t(PRIORITY_NAMES[value])}</option>)}
        </select>
      </label>
      <label className={label}>{t('Who has it')}
        <select className={`${field} mt-1.5`} value={ticket.data.assignee?.id ?? 'none'} disabled={busy} onChange={(e) => void run(() => updateTicket(ticket.id, { assignee: e.target.value }), t('Saved.'))} data-testid="select-ticket-assignee">
          <option value="none">{t('Nobody yet')}</option>
          {people.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </select>
      </label>
    </div>
    <p className="text-[14px] text-muted-foreground"><span className="font-mono">{ticket.id}</span>{ticket.data.category ? ` · ${t(CATEGORY_NAMES[ticket.data.category])}` : ''} · {tf('Opened {date}', { date: when(ticket.createdAt) })}</p>
    {(ticket.data.history?.length ?? 0) > 0 && <Fold title={t('Changes')}>
      <ul className="space-y-1 text-[14px] text-muted-foreground">{ticket.data.history!.map((change, index) => <li key={index}>{when(change.at)} · {change.by}: {t(change.field === 'status' ? 'Status' : change.field === 'priority' ? 'Priority' : 'Who has it')}: {change.field === 'status' ? t(STATUS_NAMES[change.to as TicketStatus] ?? change.to) : change.field === 'priority' ? t(PRIORITY_NAMES[change.to as TicketPriority] ?? change.to) : change.to === 'nobody' ? t('Nobody yet') : change.to}</li>)}</ul>
    </Fold>}
  </Sheet>;
}

/** What was just done, above the list. */
const Said = ({ text }: { text: string }) => text ? <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[15px] font-medium text-emerald-800 dark:text-emerald-300">{text}</p> : null;

function TicketsTab() {
  const [status, setStatus] = useState('open,in_progress');
  const [typed, setTyped] = useState('');
  const q = useSettled(typed);
  const [priority, setPriority] = useState('');
  const [assignee, setAssignee] = useState('');
  const [category, setCategory] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const tickets = useLoad(() => listTickets(status, { q, priority, assignee, category }).then((r) => r.tickets), [status, q, priority, assignee, category]);
  const agents = useLoad(() => supportAgents().then((r) => r.agents).catch(() => []));
  const rows = tickets.data ?? [];
  const opened = openId ? rows.find((row) => row.id === openId) : undefined;
  const WHO: Array<{ id: string; text: string }> = [{ id: '', text: t('Anyone') }, { id: 'me', text: t('Mine') }, { id: 'none', text: t('Nobody yet') }];
  const more = [assignee && WHO.find((who) => who.id === assignee)?.text, priority && t(PRIORITY_NAMES[priority as TicketPriority]), category && t(CATEGORY_NAMES[category as TicketCategory])].filter(Boolean).join(' · ');
  return <div className="space-y-4">
    <SearchBox label={t('Words, company, person or ticket number')} value={typed} onChange={setTyped} found={tickets.data && q === typed.trim() ? tf('Tickets found: {n}', { n: rows.length }) : t('Looking…')} testId="input-ticket-search" />
    <ChosenRow kind={THINGS.help} title={t(STATUS_FILTERS.find(([value]) => value === status)![1])} line={more || (tickets.data && !typed ? tf('Tickets: {n}', { n: rows.length }) : undefined)} onChange={() => setChoosing(true)} testId="ticket-filters" />
    <Said text={said} />
    <Problem text={tickets.error} onRetry={tickets.refresh} />
    {!tickets.data ? (tickets.error ? null : <Loading />) : rows.length === 0 ? <Empty kind={THINGS.help} title={q || more ? t('No tickets match') : t('No tickets here')} line={q ? t('Try fewer words.') : undefined}>{(more || status) && <button type="button" className={quiet} onClick={() => { setStatus(''); setPriority(''); setAssignee(''); setCategory(''); }}>{t('Show all tickets')}</button>}</Empty>
      : <Rows label={t('Tickets')}>{rows.map((row) => {
        const urgent = row.data.priority === 'urgent' || row.data.priority === 'high';
        return <Row key={row.id} testId={`inbox-ticket-${row.id}`} opens="dialog" onClick={() => { setSaid(''); setOpenId(row.id); }} lead={<Tile kind={row.data.guest ? WEBSITE : THINGS.help} />} title={row.data.subject}
          line={<><Words>{lastWords(row)}</Words><span className="mt-0.5 block">{[row.data.organizationName || row.data.createdBy.name, when(row.updatedAt), row.data.assignee?.name].filter(Boolean).join(' · ')}</span></>}
          end={urgent ? <span className="font-semibold text-destructive">{t(PRIORITY_NAMES[row.data.priority!])}</span> : status === '' ? <span className={STATUS_WORD_TONE[statusOf(row)]}>{t(STATUS_NAMES[statusOf(row)])}</span> : undefined} />;
      })}</Rows>}
    {choosing && <Sheet title={t('Which tickets')} onClose={() => setChoosing(false)} testId="ticket-filter-sheet" footer={<button type="button" className={`${mainButton} sm:w-full`} onClick={() => setChoosing(false)}>{tickets.data ? tf('Show {n}', { n: rows.length }) : t('Show')}</button>}>
      <ChoiceGrid name={t('Status')} options={STATUS_FILTERS.map(([id, text]) => ({ id, text: t(text) }))} chosen={status} onPick={setStatus} />
      <ChoiceGrid name={t('Who has it')} options={WHO} chosen={assignee} onPick={setAssignee} />
      <ChoiceGrid name={t('Priority')} options={[{ id: '', text: t('Any priority') }, ...PRIORITIES.map((id) => ({ id: id as string, text: t(PRIORITY_NAMES[id]) }))]} chosen={priority} onPick={setPriority} />
      <ChoiceGrid name={t('What is it about?')} options={[{ id: '', text: t('Any topic') }, ...CATEGORIES.map((id) => ({ id: id as string, text: t(CATEGORY_NAMES[id]) }))]} chosen={category} onPick={setCategory} />
    </Sheet>}
    {opened && <TeamTicket key={opened.id} ticket={opened} agents={agents.data ?? []} onChange={(text) => { setSaid(text); return tickets.refresh(); }} onClose={() => setOpenId(null)} />}
  </div>;
}

const WEBSITE: Kind = { icon: Globe, color: '#1d4ed8' };

/** One message from the website: what they wrote and how to reach them, then the note and marking it handled. */
function ContactSheet({ request, onChange, onTicket, onClose }: { request: ContactRequest; onChange: (said: string) => Promise<unknown>; onTicket: () => void; onClose: () => void }) {
  const uid = useId();
  const [note, setNote] = useState(request.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => Promise<unknown>, said: string) => {
    setBusy(true); setError('');
    try { await work(); await onChange(said); } catch (problem) { setError(errorText(problem, 'That did not work. Try again.')); } finally { setBusy(false); }
  };
  const handled = request.status === 'handled';
  return <Sheet title={request.organization || request.name} onClose={onClose} testId="contact-sheet" footer={<div className="space-y-2">
    <Problem text={error} />
    <button type="button" className={`${handled ? quiet : primary} w-full`} disabled={busy} onClick={() => void run(() => updateContactRequest(request.id, { status: handled ? 'new' : 'handled', note }), handled ? t('Marked as new.') : t('Marked handled.'))}>{t(handled ? 'Mark as new' : 'Mark handled')}</button>
  </div>}>
    <p className="whitespace-pre-wrap rounded-xl bg-muted p-3 text-[16px] leading-6 [overflow-wrap:anywhere]">{request.message}</p>
    <Details>
      <Detail name={t('From')}>{request.name}{request.role ? <span className="block text-[15px] text-muted-foreground">{request.role}</span> : null}</Detail>
      <Detail name={t('Email')}><a className="font-semibold text-accent" href={`mailto:${request.email}`}><bdi dir="ltr">{request.email}</bdi></a></Detail>
      {request.market && <Detail name={t('Country')}>{request.market}</Detail>}
      <Detail name={t('Sent')}>{when(request.createdAt)}<span className="block text-[15px] text-muted-foreground">{request.source === 'government-briefing' ? t('Government briefing request') : request.source === 'book-demo' ? t('Demo request') : t('Contact form')}</span></Detail>
      {handled && request.handledBy && <Detail name={t('Status')}>{tf('Handled by {name}, {date}', { name: request.handledBy, date: when(request.handledAt) })}</Detail>}
    </Details>
    <p className="text-[15px] leading-6 text-muted-foreground">{t('This person has no account. Reply from your own mailbox, then mark it handled.')}</p>
    <div className="space-y-2">
      <label className={label} htmlFor={`${uid}-note`}>{t('Note for the team')}</label>
      <input id={`${uid}-note`} className={field} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. Replied by email on Monday')} maxLength={1000} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={quiet} disabled={busy || note === (request.note ?? '')} onClick={() => void run(() => updateContactRequest(request.id, { note }), t('Saved.'))}>{t('Save note')}</button>
        {request.ticketId
          ? <button type="button" className={quiet} onClick={onTicket}>{tf('In the inbox as {id}', { id: request.ticketId })}</button>
          : <button type="button" className={quiet} disabled={busy} onClick={() => void run(async () => { await contactRequestToTicket(request.id); onTicket(); }, '')}>{t('Track it in the support inbox')}</button>}
      </div>
    </div>
  </Sheet>;
}

function ContactTab({ onTicket }: { onTicket: () => void }) {
  const [status, setStatus] = useState('new');
  const [typed, setTyped] = useState('');
  const q = useSettled(typed);
  const [openId, setOpenId] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const requests = useLoad(() => listContactRequests(status, q), [status, q]);
  const rows = requests.data?.requests ?? [];
  const opened = openId ? rows.find((row) => row.id === openId) : undefined;
  return <div className="space-y-4">
    <SearchBox label={t('Name, email, company or words')} value={typed} onChange={setTyped} found={requests.data && q === typed.trim() ? tf('Messages found: {n}', { n: rows.length }) : t('Looking…')} testId="input-contact-search" />
    <Segmented<string> name={t('Status')} value={status} options={[['new', t('New')], ['handled', t('Handled')], ['', t('All')]] as const} onChange={setStatus} wide />
    <Said text={said} />
    <Problem text={requests.error} onRetry={requests.refresh} />
    {!requests.data ? (requests.error ? null : <Loading />)
      : !requests.data.available ? <Empty kind={WEBSITE} title={t('Messages go to the ORKIVA mailbox')} line={t("Website messages are kept only when the site has a database. On this one they're emailed to the ORKIVA address instead.")} />
      : rows.length === 0 ? <Empty kind={WEBSITE} title={q ? t('No messages match') : t('No messages here')} line={q ? t('Try fewer words.') : undefined} />
      : <Rows label={t('Website messages')}>{rows.map((row) => <Row key={row.id} testId={`contact-request-${row.id}`} opens="dialog" onClick={() => { setSaid(''); setOpenId(row.id); }} lead={<Tile kind={WEBSITE} />} title={row.organization || row.name}
        line={<><Words>{row.message}</Words><span className="mt-0.5 block">{when(row.createdAt)}</span></>} end={status === '' ? <span className={row.status === 'handled' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>{t(row.status === 'handled' ? 'Handled' : 'New')}</span> : undefined} />)}</Rows>}
    {opened && <ContactSheet key={opened.id} request={opened} onChange={(text) => { setSaid(text); return requests.refresh(); }} onTicket={onTicket} onClose={() => setOpenId(null)} />}
  </div>;
}

export function SupportInboxPage() {
  const [tab, setTab] = useState<'tickets' | 'website'>('tickets');
  return <Page testId="support-inbox" title={t('Support inbox')}>
    <div className="space-y-4">
      <Segmented<'tickets' | 'website'> name={t('Show')} value={tab} options={[['tickets', t('Tickets')], ['website', t('Website messages')]] as const} onChange={setTab} testId="inbox-tab" wide />
      {tab === 'tickets' ? <TicketsTab /> : <ContactTab onTicket={() => setTab('tickets')} />}
    </div>
  </Page>;
}
