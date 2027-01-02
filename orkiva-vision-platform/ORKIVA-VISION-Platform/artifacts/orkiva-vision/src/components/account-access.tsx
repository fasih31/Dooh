import { useEffect, useState, type FormEvent } from 'react';
import { ShieldCheck } from 'lucide-react';
import { listAccounts, listDeletionRequests, runDeletionRequest, setAccountSuspended, type AccountRow, type AccountStatus, type DeletionRequestRow } from '@/lib/account-client';
import { fmtDate } from '@/lib/dates';
import { useWorkspace } from '@/lib/workspace-context';
import { card, field, label, Loading, primary, Problem, quiet, danger, useLoad } from '@/components/app-ui';
import { t, tf } from '@/lib/site-lang';

/**
 * People and access, for an ORKIVA Super Admin: every account, searchable, with
 * its status, and a Suspend or Reactivate action. Suspending signs the person out
 * everywhere at once; they can't sign in again (password, link, code, Microsoft or
 * UAE PASS) until a Super Admin reactivates the account. The server checks the
 * role on every request; this panel only shows for a Super Admin.
 */
const STATUS_WORDS: Record<AccountStatus, string> = { active: 'Active', invited: 'Invited', suspended: 'Suspended' };
const STATUS_TONE: Record<AccountStatus, string> = {
  active: 'border-emerald-600/25 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400',
  invited: 'border-border bg-muted text-muted-foreground',
  suspended: 'border-destructive/30 bg-destructive/10 text-destructive',
};

export function AccountsPanel() {
  const { session } = useWorkspace();
  const allowed = session?.role === 'Super Admin';
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState({ q: '', status: '' as AccountStatus | '', page: 1 });
  const list = useLoad(() => (allowed ? listAccounts(query) : Promise.resolve(null)), [allowed, query.q, query.status, query.page]);
  const [asking, setAsking] = useState<{ row: AccountRow; suspend: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => { setAsking(null); }, [query]);
  if (!allowed) return null;

  const find = (event: FormEvent) => { event.preventDefault(); setMessage(''); setQuery((current) => ({ ...current, q: search, page: 1 })); };
  const decide = async () => {
    if (!asking) return;
    setBusy(true); setProblem(''); setMessage('');
    try {
      await setAccountSuspended(asking.row.id, asking.suspend);
      setMessage(asking.suspend
        ? tf('{name} is suspended and signed out everywhere.', { name: asking.row.name })
        : tf('{name} can sign in again.', { name: asking.row.name }));
      setAsking(null);
      await list.refresh();
    } catch (error) { setProblem(error instanceof Error ? error.message : t('That could not be completed.')); } finally { setBusy(false); }
  };
  const data = list.data;

  return <section className={card} data-testid="accounts-panel">
    <div className="flex items-center gap-2"><ShieldCheck size={16} className="text-muted-foreground" /><b className="text-[14px]">{t('People and access')}</b></div>
    <p className="mt-1 text-[14px] text-muted-foreground">{t('Every account on ORKIVA. Suspend one to sign the person out everywhere and stop them signing in.')}</p>
    <form className="mt-3 grid gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end" onSubmit={find}>
      <label><span className={label}>{t('Search')}</span>
        <input className={field} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Name, email or company')} data-testid="input-accounts-search" /></label>
      <label><span className={label}>{t('Status')}</span>
        <select className={field} value={query.status} data-testid="select-accounts-status" onChange={(e) => { setMessage(''); setQuery((current) => ({ ...current, status: e.target.value as AccountStatus | '', page: 1 })); }}>
          <option value="">{t('Any status')}</option>
          <option value="active">{t('Active')}</option>
          <option value="invited">{t('Invited')}</option>
          <option value="suspended">{t('Suspended')}</option>
        </select></label>
      <button className={quiet} type="submit">{t('Search')}</button>
    </form>
    <div className="mt-3 space-y-2">
      <Problem text={t(list.error)} onRetry={list.refresh} />
      <Problem text={t(problem)} />
      {message && <p role="status" className="text-[14px] text-emerald-600">{message}</p>}
    </div>
    {!data ? (list.error ? null : <div className="mt-3"><Loading /></div>) : data.accounts.length === 0 ? (
      <p className="mt-3 text-[14px] text-muted-foreground">{t('No accounts match.')}</p>
    ) : (
      <ul className="mt-3 divide-y divide-border" data-testid="accounts-list">
        {data.accounts.map((row) => {
          const own = row.id === session?.sub;
          const open = asking?.row.id === row.id;
          return <li key={row.id} className="py-3" data-testid={`account-${row.id}`}>
            {/* Name on the start side, the action on the end side of every row, so the buttons line up down the list. */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-[14px]">{row.name}</b>
                  <span className={`rounded-full border px-2 py-0.5 text-[12px] font-medium ${STATUS_TONE[row.status]}`} data-testid={`account-status-${row.id}`}>{t(STATUS_WORDS[row.status])}</span>
                  {row.authenticatorApp && <span className="rounded-full border border-border px-2 py-0.5 text-[12px] text-muted-foreground">{t('Authenticator app')}</span>}
                  {own && <span className="text-[12px] text-muted-foreground">{t('You')}</span>}
                </div>
                <div dir="ltr" className="break-all text-start text-[13px] text-muted-foreground">{row.email}</div>
                {row.organizations.length > 0 && <div className="mt-0.5 text-[13px] text-muted-foreground">
                  {row.organizations.filter((o) => o.portal !== 'workspace-admin').map((o) => `${o.name} · ${t(o.role)}`).join(', ') || row.organizations[0]!.name}
                </div>}
              </div>
              {!own && !open && (row.status === 'suspended'
                ? <button type="button" className={`${quiet} shrink-0`} data-testid={`button-reactivate-${row.id}`} onClick={() => { setProblem(''); setMessage(''); setAsking({ row, suspend: false }); }}>{t('Reactivate')}</button>
                : <button type="button" className={`${danger} shrink-0`} data-testid={`button-suspend-${row.id}`} onClick={() => { setProblem(''); setMessage(''); setAsking({ row, suspend: true }); }}>{t('Suspend')}</button>)}
            </div>
            {open && <div className="mt-3 rounded-lg border border-border bg-muted/40 p-3 text-[14px]" role="alertdialog" aria-label={asking.suspend ? t('Suspend this account?') : t('Reactivate this account?')} data-testid="account-confirm">
              <p>{asking.suspend
                ? tf('Suspend {name}? They will be signed out everywhere at once and can\'t sign in until you reactivate the account.', { name: row.name })
                : tf('Reactivate {name}? They can sign in again straight away.', { name: row.name })}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" disabled={busy} data-testid="button-account-confirm"
                  className={asking.suspend ? 'inline-flex min-h-[44px] items-center justify-center rounded-lg bg-destructive sm:min-h-[38px] px-4 py-2 text-[14px] font-medium text-destructive-foreground disabled:opacity-50' : primary}
                  onClick={() => void decide()}>
                  {busy ? t('Saving…') : asking.suspend ? t('Suspend and sign out') : t('Reactivate')}
                </button>
                <button type="button" className={quiet} onClick={() => setAsking(null)}>{t('Cancel')}</button>
              </div>
            </div>}
          </li>;
        })}
      </ul>
    )}
    {data && data.pages > 1 && <div className="mt-3 flex items-center justify-between gap-2 text-[14px]">
      <button type="button" className={quiet} disabled={query.page <= 1} onClick={() => setQuery((current) => ({ ...current, page: current.page - 1 }))}>{t('Previous')}</button>
      <span className="text-muted-foreground">{tf('Page {page} of {pages}', { page: data.page, pages: data.pages })}</span>
      <button type="button" className={quiet} disabled={query.page >= data.pages} onClick={() => setQuery((current) => ({ ...current, page: current.page + 1 }))}>{t('Next')}</button>
    </div>}
  </section>;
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
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  if (!allowed) return null;
  const run = async (accountId: string) => {
    setBusy(true); setProblem(''); setMessage('');
    try {
      await runDeletionRequest(accountId);
      setMessage(t('The account and its personal data were deleted. The person has been emailed.'));
      setAsking(null);
      await list.refresh();
    } catch (error) { setProblem(error instanceof Error ? error.message : t('That could not be completed.')); } finally { setBusy(false); }
  };
  const requests = list.data?.requests;
  return <section className={card} data-testid="deletion-requests-panel">
    <b className="text-[14px]">{t('Deletion requests')}</b>
    <p className="mt-1 text-[14px] text-muted-foreground">{t('Each request runs by itself on its due date. Invoices and approval records are kept under a reference number instead of the person\'s name and email.')}</p>
    <div className="mt-3 space-y-2">
      <Problem text={t(list.error)} onRetry={list.refresh} />
      <Problem text={t(problem)} />
      {message && <p role="status" className="text-[14px] text-emerald-600">{message}</p>}
    </div>
    {!requests ? (list.error ? null : <div className="mt-3"><Loading /></div>) : requests.length === 0 ? (
      <p className="mt-3 text-[14px] text-muted-foreground">{t('No deletion requests.')}</p>
    ) : (
      <ul className="mt-3 divide-y divide-border" data-testid="deletion-requests-list">
        {requests.map((row) => <li key={row.accountId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-[14px]">
          <div className="min-w-0">
            <div dir="ltr" className="break-all text-start font-medium">{row.accountId}</div>
            <div className="text-[13px] text-muted-foreground">
              {tf('Asked on {date}', { date: fmtDate(row.requestedAt) })} · {row.completedAt ? tf('Deleted on {date}', { date: fmtDate(row.completedAt) }) : tf('Runs on {date}', { date: fmtDate(row.dueAt) })} · {t(REQUEST_WORDS[row.status])}
            </div>
          </div>
          {!row.completedAt && row.accountId !== session?.sub && (asking === row.accountId
            ? <span className="flex gap-2">
                <button type="button" disabled={busy} className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-destructive px-4 py-2 text-[14px] font-medium text-destructive-foreground disabled:opacity-50 sm:min-h-[38px]" onClick={() => void run(row.accountId)}>{busy ? t('Deleting…') : t('Delete now')}</button>
                <button type="button" className={quiet} onClick={() => setAsking(null)}>{t('Cancel')}</button>
              </span>
            : <button type="button" className={danger} onClick={() => { setProblem(''); setMessage(''); setAsking(row.accountId); }}>{t('Run now')}</button>)}
        </li>)}
      </ul>
    )}
  </section>;
}
