import { useEffect, useId, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { listAccounts, listDeletionRequests, runDeletionRequest, setAccountSuspended, setOrganizationSuspended, type AccountRow, type AccountStatus, type DeletionRequestRow } from '@/lib/account-client';
import { fmtDate } from '@/lib/dates';
import { useWorkspace } from '@/lib/workspace-context';
import { button, danger, field, label, Loading, primary, Problem, quiet, Section, Segmented, useLoad } from '@/components/app-ui';
import { ConfirmStep } from '@/components/confirm-step';
import { roleName } from '@/components/portal-shell';
import { Detail, Details } from '@/components/detail-lines';
import { Empty, Row, Rows, SearchBox, Sheet, Tile } from '@/components/rows';
import { THINGS } from '@/lib/kinds';
import { useSettled } from '@/lib/use-settled';
import { siteLang, t, tf } from '@/lib/site-lang';

/**
 * People, for an ORKIVA Super Admin: every account, searchable, with its status. Suspending signs the
 * person out everywhere at once; they can't sign in again (password, link, code, Microsoft or UAE PASS)
 * until a Super Admin reactivates the account. A whole company can be suspended the same way. The server
 * checks the role on every request; this panel only shows for a Super Admin. Each person is one row, and opens
 * with their companies and what can be done.
 */
const STATUS_WORDS: Record<AccountStatus, string> = { active: 'Active', invited: 'Invited', suspended: 'Suspended' };
const STATUS_TONE: Record<AccountStatus, string> = {
  active: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  invited: 'bg-muted text-muted-foreground',
  suspended: 'bg-destructive/10 text-destructive',
};
type Company = AccountRow['organizations'][number];
type Action = { id: string; text: string; danger?: boolean; onPick: () => void; testId: string };
type Asking = { row: AccountRow; suspend: boolean; company?: Company };
/** The companies someone belongs to. Every account also has a place of its own in the app, which isn't one. */
const companiesOf = (row: AccountRow) => row.organizations.filter((o) => o.portal !== 'workspace-admin');
const companySuspended = (row: AccountRow, company: Company) => company.suspended ?? (companiesOf(row).length === 1 && row.organizationSuspended === true);

export function AccountsPanel({ round = 0 }: { /** Goes up when someone is invited, so they show in the list. */ round?: number }) {
  const { session } = useWorkspace();
  const allowed = session?.role === 'Super Admin';
  const [search, setSearch] = useState('');
  const q = useSettled(search);
  const [query, setQuery] = useState({ q: '', status: '' as AccountStatus | '', page: 1 });
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { setQuery((current) => (current.q === q ? current : { ...current, q, page: 1 })); }, [q]);
  const list = useLoad(() => (allowed ? listAccounts(query) : Promise.resolve(null)), [allowed, query.q, query.status, query.page, round]);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  // Off once the server says it can't suspend a company, so the action isn't offered again.
  const [companies, setCompanies] = useState(true);
  useEffect(() => { setAsking(null); }, [query]);
  if (!allowed) return null;

  const start = (next: Asking) => { setProblem(''); setMessage(''); setAsking(next); };
  const decide = async (reason: string) => {
    if (!asking) return;
    const { row, suspend, company } = asking;
    setBusy(true); setProblem(''); setMessage('');
    try {
      if (company) {
        if (!await setOrganizationSuspended(company.id, suspend, reason)) { setCompanies(false); setAsking(null); setProblem(t("A whole company can't be suspended here yet. Suspend each person instead.")); return; }
        setMessage(suspend ? tf('{name} is suspended. Everyone in it is signed out.', { name: company.name }) : tf('People at {name} can sign in again.', { name: company.name }));
      } else {
        await setAccountSuspended(row.id, suspend);
        setMessage(suspend ? tf('{name} is suspended and signed out everywhere.', { name: row.name }) : tf('{name} can sign in again.', { name: row.name }));
      }
      setAsking(null);
      await list.refresh();
    } catch (error) { setProblem(error instanceof Error ? error.message : t('That could not be completed.')); } finally { setBusy(false); }
  };
  const actionsFor = (row: AccountRow): Action[] => [
    row.status === 'suspended'
      ? { id: 'reactivate', text: t('Reactivate'), onPick: () => start({ row, suspend: false }), testId: `button-reactivate-${row.id}` }
      : { id: 'suspend', text: t('Suspend'), danger: true, onPick: () => start({ row, suspend: true }), testId: `button-suspend-${row.id}` },
    // ORKIVA's own companies and the admin's own are never offered.
    ...(companies ? companiesOf(row).filter((o) => o.id !== session?.organizationId && !o.id.startsWith('org-orkiva')) : []).map((company, _, all): Action => {
      const off = companySuspended(row, company);
      const text = all.length > 1 ? tf(off ? 'Reactivate all of {name}' : 'Suspend all of {name}', { name: company.name }) : off ? t('Reactivate the whole company') : t('Suspend the whole company');
      return { id: company.id, text, danger: !off, onPick: () => start({ row, suspend: !off, company }), testId: `button-company-${row.id}` };
    }),
  ];
  const data = list.data;
  const arabic = siteLang() === 'ar';

  const opened = openId ? data?.accounts.find((row) => row.id === openId) : undefined;
  const companyOff = (row: AccountRow) => { const at = companiesOf(row); return row.status !== 'suspended' && at.length > 0 && at.every((company) => companySuspended(row, company)); };
  const stateOf = (row: AccountRow) => <span className={`rounded-full px-2 py-0.5 text-[13px] font-medium ${companyOff(row) ? STATUS_TONE.suspended : STATUS_TONE[row.status]}`} data-testid={`account-status-${row.id}`}>{companyOff(row) ? t('Company suspended') : t(STATUS_WORDS[row.status])}</span>;
  const said = message && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[15px] font-medium text-emerald-800 dark:text-emerald-300">{message}</p>;

  return <section className="space-y-4" aria-label={t('People')} data-testid="accounts-panel">
    <SearchBox label={t('Name, email or company')} value={search} onChange={(next) => { setMessage(''); setSearch(next); }} found={data && query.q === search.trim() ? tf('Found: {n}', { n: data.total }) : t('Looking…')} testId="input-accounts-search" />
    <Segmented<AccountStatus | ''> name={t('Status')} value={query.status} options={[['', t('All')], ['active', t('Active')], ['invited', t('Invited')], ['suspended', t('Suspended')]] as const} onChange={(status) => { setMessage(''); setQuery((current) => ({ ...current, status, page: 1 })); }} testId="select-accounts-status" wide />
    <Problem text={t(list.error)} onRetry={list.refresh} />
    {!opened && <><Problem text={t(problem)} />{said}</>}
    {!data ? (list.error ? null : <Loading />) : data.accounts.length === 0 ? <Empty kind={THINGS.person} title={t('No accounts match.')} line={t('Try fewer letters, or another status.')} />
      : <Rows testId="accounts-list" label={t('People')}>{data.accounts.map((row) => <Row key={row.id} testId={`account-${row.id}`} opens="dialog" onClick={() => { setProblem(''); setMessage(''); setAsking(null); setOpenId(row.id); }} lead={<Tile kind={THINGS.person} />}
        title={<>{row.name}{row.id === session?.sub && <span className="font-normal text-muted-foreground"> ({t('You')})</span>}</>} line={companiesOf(row).map((o) => `${o.name} · ${roleName(o.role, arabic)}`).join(arabic ? '، ' : ', ') || row.organizations[0]?.name}
        end={row.status === 'active' && !companyOff(row) ? undefined : stateOf(row)} />)}</Rows>}
    {opened && <Sheet title={opened.name} onClose={() => { setOpenId(null); setAsking(null); }} testId="account-sheet">
      <Details>
        <Detail name={t('Email')}><bdi dir="ltr">{opened.email}</bdi></Detail>
        <Detail name={t('Status')}>{stateOf(opened)}</Detail>
        {(companiesOf(opened).length ? companiesOf(opened) : opened.organizations.slice(0, 1)).map((o) => <Detail key={o.id} name={t('Company')}>{o.name}<span className="block text-[15px] text-muted-foreground">{roleName(o.role, arabic)}</span></Detail>)}
        {opened.authenticatorApp && <Detail name={t('Sign-in')}>{t('Authenticator app')}</Detail>}
      </Details>
      <Problem text={t(problem)} />
      {said}
      {opened.id !== session?.sub && (asking?.row.id === opened.id ? <Decide key={`${asking.company?.id ?? 'person'}-${asking.suspend}`} asking={asking} busy={busy} onYes={decide} onNo={() => setAsking(null)} />
        : <div className="space-y-2">{actionsFor(opened).map((action) => <button key={action.id} type="button" className={`${action.danger ? danger : quiet} w-full`} onClick={action.onPick} data-testid={action.testId}>{action.text}</button>)}</div>)}
    </Sheet>}
    {data && data.pages > 1 && <nav className="flex items-center justify-between gap-2 text-[15px]" aria-label={t('Pages')}>
      <button type="button" className={quiet} disabled={query.page <= 1} onClick={() => setQuery((current) => ({ ...current, page: current.page - 1 }))}>{t('Previous')}</button>
      <span className="text-muted-foreground">{tf('Page {page} of {pages}', { page: data.page, pages: data.pages })}</span>
      <button type="button" className={quiet} disabled={query.page >= data.pages} onClick={() => setQuery((current) => ({ ...current, page: current.page + 1 }))}>{t('Next')}</button>
    </nav>}
  </section>;
}

/** The question before someone, or a whole company, loses or gets back their sign-in. A company needs a reason for the record. */
function Decide({ asking, busy, onYes, onNo }: { asking: Asking; busy: boolean; onYes: (reason: string) => Promise<void>; onNo: () => void }) {
  const uid = useId();
  const [reason, setReason] = useState('');
  const { row, suspend, company } = asking;
  const question = company
    ? (suspend ? tf("Suspend {name}? Everyone in it is signed out at once and can't sign in until you reactivate it.", { name: company.name }) : tf('Reactivate {name}? Its people can sign in again straight away.', { name: company.name }))
    : (suspend ? tf('Suspend {name}? They will be signed out everywhere at once and can\'t sign in until you reactivate the account.', { name: row.name }) : tf('Reactivate {name}? They can sign in again straight away.', { name: row.name }));
  return <form role="alertdialog" aria-labelledby={uid} className={`space-y-3 rounded-xl p-4 text-[16px] leading-6 ${suspend ? 'bg-destructive/10' : 'bg-muted/50'}`} data-testid="account-confirm" onSubmit={(event) => { event.preventDefault(); void onYes(reason.trim()); }}>
    <p id={uid}>{question}</p>
    {company && <label className="block"><span className={label}>{suspend ? t('Reason') : t('Reason (optional)')}</span><input autoFocus className={field} required={suspend} minLength={suspend ? 5 : undefined} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} data-testid="input-suspend-reason" /></label>}
    <div className="flex flex-wrap gap-2">
      <button autoFocus={!company} disabled={busy || (Boolean(company) && suspend && reason.trim().length < 5)} data-testid="button-account-confirm" className={suspend ? `${button} bg-destructive text-destructive-foreground` : primary}>{busy ? t('Saving…') : suspend ? t('Suspend and sign out') : t('Reactivate')}</button>
      <button type="button" className={quiet} disabled={busy} onClick={onNo}>{t('Cancel')}</button>
    </div>
  </form>;
}

/**
 * Deletion requests, for an ORKIVA Super Admin. Each request runs by itself on its due date (within
 * the 30 days the Privacy Notice promises); Run now carries it out straight away. Only account numbers
 * and dates are shown.
 */
const REQUEST_WORDS: Record<DeletionRequestRow['status'], string> = { waiting: 'Waiting', approved: 'Approved', completed: 'Completed' };

export function DeletionRequestsPanel() {
  const { session } = useWorkspace();
  const allowed = session?.role === 'Super Admin';
  const list = useLoad(() => (allowed ? listDeletionRequests() : Promise.resolve(null)), [allowed]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  if (!allowed) return null;
  const run = async (accountId: string) => {
    setBusy(true); setProblem(''); setMessage('');
    try {
      await runDeletionRequest(accountId);
      setMessage(t('The account and its personal data were deleted. The person has been emailed.'));
      await list.refresh();
    } catch (error) { setProblem(error instanceof Error ? error.message : t('That could not be completed.')); } finally { setBusy(false); }
  };
  const requests = list.data?.requests;
  return <Section title={t('Deletion requests')} hint={requests?.length ? t('Each one runs by itself on its due date.') : undefined} testId="deletion-requests-panel">
    <Problem text={t(list.error)} onRetry={list.refresh} />
    <Problem text={t(problem)} />
    {message && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2.5 text-[15px] font-medium text-emerald-800 dark:text-emerald-300">{message}</p>}
    {!requests ? (list.error ? null : <Loading />) : requests.length === 0 ? <p className="text-[16px] text-muted-foreground">{t('No deletion requests.')}</p>
      : <Rows testId="deletion-requests-list" label={t('Deletion requests')}>{requests.map((row) => <Row key={row.accountId} lead={<Tile kind={{ icon: Trash2, color: row.completedAt ? '#475569' : '#b91c1c' }} />} title={<bdi dir="ltr" className="break-all">{row.accountId}</bdi>}
        line={`${tf('Asked on {date}', { date: fmtDate(row.requestedAt) })} · ${row.completedAt ? tf('Deleted on {date}', { date: fmtDate(row.completedAt) }) : tf('Runs on {date}', { date: fmtDate(row.dueAt) })} · ${t(REQUEST_WORDS[row.status])}`}
        below={!row.completedAt && row.accountId !== session?.sub && <ConfirmStep tone="danger" label={t('Run now')} busy={busy} question={t("Delete this account and its personal data now? It can't be undone. Invoices and approval records stay under a reference number.")} yes={t('Delete now')} onYes={() => run(row.accountId)} testId={`deletion-run-${row.accountId}`} />} />)}</Rows>}
  </Section>;
}
