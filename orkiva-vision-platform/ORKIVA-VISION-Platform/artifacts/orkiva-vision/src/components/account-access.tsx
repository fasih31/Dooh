import { useEffect, useId, useState, type FormEvent } from 'react';
import { Search } from 'lucide-react';
import { listAccounts, listDeletionRequests, runDeletionRequest, setAccountSuspended, setOrganizationSuspended, type AccountRow, type AccountStatus, type DeletionRequestRow } from '@/lib/account-client';
import { fmtDate } from '@/lib/dates';
import { useWorkspace } from '@/lib/workspace-context';
import { button, field, label, Loading, primary, Problem, quiet, Section, useLoad } from '@/components/app-ui';
import { ConfirmStep } from '@/components/confirm-step';
import { roleName } from '@/components/portal-shell';
import { RowMenu, type RowMenuItem } from '@/components/row-menu';
import { siteLang, t, tf } from '@/lib/site-lang';

/**
 * People, for an ORKIVA Super Admin: every account, searchable, with its status. Suspending signs the
 * person out everywhere at once; they can't sign in again (password, link, code, Microsoft or UAE PASS)
 * until a Super Admin reactivates the account. A whole company can be suspended the same way. The server
 * checks the role on every request; this panel only shows for a Super Admin.
 */
const STATUS_WORDS: Record<AccountStatus, string> = { active: 'Active', invited: 'Invited', suspended: 'Suspended' };
const STATUS_TONE: Record<AccountStatus, string> = {
  active: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  invited: 'bg-muted text-muted-foreground',
  suspended: 'bg-destructive/10 text-destructive',
};
type Company = AccountRow['organizations'][number];
type Asking = { row: AccountRow; suspend: boolean; company?: Company };
/** The companies someone belongs to. Every account also has a place of its own in the app, which isn't one. */
const companiesOf = (row: AccountRow) => row.organizations.filter((o) => o.portal !== 'workspace-admin');
const companySuspended = (row: AccountRow, company: Company) => company.suspended ?? (companiesOf(row).length === 1 && row.organizationSuspended === true);

export function AccountsPanel({ round = 0 }: { /** Goes up when someone is invited, so they show in the list. */ round?: number }) {
  const { session } = useWorkspace();
  const allowed = session?.role === 'Super Admin';
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ q: '', status: '' as AccountStatus | '', page: 1 });
  const list = useLoad(() => (allowed ? listAccounts(query) : Promise.resolve(null)), [allowed, query.q, query.status, query.page, round]);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  // Off once the server says it can't suspend a company, so the action isn't offered again.
  const [companies, setCompanies] = useState(true);
  useEffect(() => { setAsking(null); }, [query]);
  if (!allowed) return null;

  const find = (event: FormEvent) => { event.preventDefault(); setMessage(''); setQuery((current) => ({ ...current, q: search, page: 1 })); };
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
  const menuFor = (row: AccountRow): RowMenuItem[] => [
    row.status === 'suspended'
      ? { id: 'reactivate', text: t('Reactivate'), onPick: () => start({ row, suspend: false }), testId: `button-reactivate-${row.id}` }
      : { id: 'suspend', text: t('Suspend'), danger: true, onPick: () => start({ row, suspend: true }), testId: `button-suspend-${row.id}` },
    // ORKIVA's own companies and the admin's own are never offered.
    ...(companies ? companiesOf(row).filter((o) => o.id !== session?.organizationId && !o.id.startsWith('org-orkiva')) : []).map((company, _, all): RowMenuItem => {
      const off = companySuspended(row, company);
      const text = all.length > 1 ? tf(off ? 'Reactivate all of {name}' : 'Suspend all of {name}', { name: company.name }) : off ? t('Reactivate the whole company') : t('Suspend the whole company');
      return { id: company.id, text, danger: !off, onPick: () => start({ row, suspend: !off, company }), testId: `button-company-${row.id}` };
    }),
  ];
  const data = list.data;
  const arabic = siteLang() === 'ar';

  return <section className="space-y-3" aria-label={t('People')} data-testid="accounts-panel">
    <form className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_180px_auto]" role="search" onSubmit={find}>
      <div className="relative min-w-0">
        <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input className={`${field} ps-9`} type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('Search')} placeholder={t('Name, email or company')} data-testid="input-accounts-search" />
      </div>
      <select className={field} aria-label={t('Status')} value={query.status} data-testid="select-accounts-status" onChange={(e) => { setMessage(''); setQuery((current) => ({ ...current, status: e.target.value as AccountStatus | '', page: 1 })); }}>
        <option value="">{t('Any status')}</option>
        <option value="active">{t('Active')}</option>
        <option value="invited">{t('Invited')}</option>
        <option value="suspended">{t('Suspended')}</option>
      </select>
      <button className={quiet} type="submit">{t('Search')}</button>
    </form>
    <Problem text={t(list.error)} onRetry={list.refresh} />
    <Problem text={t(problem)} />
    {message && <p role="status" className="text-[14px] text-emerald-600 dark:text-emerald-400">{message}</p>}
    {!data ? (list.error ? null : <Loading />) : data.accounts.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No accounts match.')}</p>
      : <ul className="divide-y divide-border rounded-xl border border-card-border bg-card" data-testid="accounts-list">{data.accounts.map((row) => {
        const own = row.id === session?.sub;
        const open = asking?.row.id === row.id ? asking : null;
        const at = companiesOf(row);
        const companyOff = row.status !== 'suspended' && at.length > 0 && at.every((company) => companySuspended(row, company));
        return <li key={row.id} className="px-4 py-3 text-[14px] sm:px-5" data-testid={`account-${row.id}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <b className="break-words font-semibold">{row.name}</b>
                <span className={`rounded-full px-2 py-0.5 text-[12px] font-medium ${companyOff ? STATUS_TONE.suspended : STATUS_TONE[row.status]}`} data-testid={`account-status-${row.id}`}>{companyOff ? t('Company suspended') : t(STATUS_WORDS[row.status])}</span>
                {own && <span className="text-[13px] text-muted-foreground">{t('You')}</span>}
              </div>
              <div dir="ltr" className="break-all text-[13px] text-muted-foreground rtl:text-end">{row.email}</div>
              <div className="break-words text-[13px] text-muted-foreground">
                {at.map((o) => `${o.name} · ${roleName(o.role, arabic)}`).join(arabic ? '، ' : ', ') || row.organizations[0]?.name}{row.authenticatorApp ? ` · ${t('Authenticator app')}` : ''}
              </div>
            </div>
            {!own && <RowMenu label={tf('Actions for {name}', { name: row.name })} items={menuFor(row)} testId={`account-menu-${row.id}`} />}
          </div>
          {open && <Decide key={`${open.company?.id ?? 'person'}-${open.suspend}`} asking={open} busy={busy} onYes={decide} onNo={() => { setAsking(null); document.querySelector<HTMLElement>(`[data-testid="account-menu-${CSS.escape(row.id)}"]`)?.focus(); }} />}
        </li>;
      })}</ul>}
    {data && data.pages > 1 && <nav className="flex items-center justify-between gap-2 text-[14px]" aria-label={t('Pages')}>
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
  return <form role="alertdialog" aria-labelledby={uid} className={`mt-3 space-y-3 rounded-lg p-4 ${suspend ? 'bg-destructive/10' : 'bg-muted/50'}`} data-testid="account-confirm" onSubmit={(event) => { event.preventDefault(); void onYes(reason.trim()); }}>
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
    {message && <p role="status" className="text-[14px] text-emerald-600 dark:text-emerald-400">{message}</p>}
    {!requests ? (list.error ? null : <Loading />) : requests.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No deletion requests.')}</p>
      : <ul className="divide-y divide-border rounded-xl border border-card-border bg-card" data-testid="deletion-requests-list">
        {requests.map((row) => <li key={row.accountId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[14px] sm:px-5">
          <div className="min-w-0">
            <div dir="ltr" className="break-all font-medium rtl:text-end">{row.accountId}</div>
            <div className="text-[13px] text-muted-foreground">
              {tf('Asked on {date}', { date: fmtDate(row.requestedAt) })} · {row.completedAt ? tf('Deleted on {date}', { date: fmtDate(row.completedAt) }) : tf('Runs on {date}', { date: fmtDate(row.dueAt) })} · {t(REQUEST_WORDS[row.status])}
            </div>
          </div>
          {!row.completedAt && row.accountId !== session?.sub && <ConfirmStep tone="danger" label={t('Run now')} busy={busy} question={t("Delete this account and its personal data now? It can't be undone. Invoices and approval records stay under a reference number.")} yes={t('Delete now')} onYes={() => run(row.accountId)} testId={`deletion-run-${row.accountId}`} />}
        </li>)}
      </ul>}
  </Section>;
}
