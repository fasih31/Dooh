import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { AlertTriangle, ArrowDownUp, ChevronLeft, ChevronRight, Download, Search, SlidersHorizontal } from 'lucide-react';
import {
  addCustomerNote, crmDashboard, customerProfile, downloadCustomersCsv, listCustomers, updateCustomer,
  type ActivityItem, type AttentionReason, type CustomerProfile, type CustomerRow, type CustomerType, type ListFilters,
} from '@/lib/crm-client';
import { aed, COUNTRIES, spaceOf, when } from '@/lib/market-client';
import { card, field, label, Loading, Page, primary, Problem, quiet, Stat, useLoad } from '@/components/app-ui';
import { useWorkspace } from '@/lib/workspace-context';
import { fmtDate } from '@/lib/dates';
import { currencyOfCountry } from '@/lib/countries';
import { t, tf } from '@/lib/site-lang';

/**
 * Customer management, in three pages for each list: a dashboard, the list
 * itself (search, filters, sorting, pages, CSV) and one page per customer
 * with tabs.
 *
 * - The ORKIVA team (/admin/customers): every company onboarded on ORKIVA.
 * - A screen owner (/customers): the brands and agencies that booked its
 *   screens.
 * - Brands and agencies have no customers on ORKIVA; their page says why.
 *
 * Which list is read is decided by the server from the session, so these
 * pages only draw what comes back. Commission deals and money are shown
 * read-only: they are changed where they always were.
 */

// English words, translated with t() where they are shown.
const TYPE_LABEL: Record<CustomerType, string> = { owner: 'Screen owner', brand: 'Brand', agency: 'Agency', government: 'Government' };
const STAGE_LABEL: Record<string, string> = { new: 'New', onboarding: 'Onboarding', active: 'Active', key: 'Key customer', at_risk: 'At risk', inactive: 'Inactive' };
const STATUS_LABEL: Record<string, string> = { active: 'Active', inactive: 'Inactive', pending: 'Not started yet', suspended: 'Suspended' };
const ATTENTION_LABEL: Record<AttentionReason, string> = {
  inactive: 'Quiet for a while', onboarding_stuck: 'Onboarding stuck for over two weeks', verification_waiting: 'Company check waiting',
  verification_refused: 'Company check refused', verification_expired: 'Company check expired', unpaid: 'Bill past its due date', support_open: 'Open support request',
};
const CHECK_LABEL: Record<string, string> = { missing: 'Not sent yet', waiting: 'Waiting for the team', verified: 'Verified', refused: 'Refused', expired: 'Expired' };
const STEP_LABEL: Record<string, string> = {
  account: 'Account created', company_check: 'Company check passed', screen: 'First screen added', permit: 'Permit accepted',
  listed: 'Screen listed for booking', first_booking: 'First booking', first_payment: 'First payment', countries: 'Countries set',
};
const ACTIVITY_LABEL: Record<ActivityItem['kind'], string> = {
  joined: 'Joined ORKIVA', booking: 'Booking', paid: 'Paid', ticket: 'Support request', check_sent: 'Sent company papers',
  check_decided: 'Company check decided', screen: 'Screen added', note: 'Note', stage: 'Stage changed', tags: 'Tags changed',
};
const BOOKING_LABEL: Record<string, string> = { held: 'Waiting', confirmed: 'Booked', cancelled: 'Cancelled', released: 'Released', expired: 'Expired' };
const TICKET_LABEL: Record<string, string> = { open: 'Still open', answered: 'Answered', closed: 'Closed' };
const PERMIT_LABEL: Record<string, string> = { accepted: 'Accepted', refused: 'Refused', pending: 'Waiting' };
const PAYMENT_LABEL: Record<string, string> = { paid: 'Paid', due: 'Due', overdue: 'Overdue', void: 'Cancelled' };
const SORT_LABEL: Record<string, string> = { name: 'Name', createdAt: 'Customer since', lastActivityAt: 'Last activity', bookings: 'Bookings', value: 'Booking value', stage: 'Stage', type: 'Type' };

const word = (map: Record<string, string>, key: string | null | undefined) => (key ? t(map[key] ?? key) : '—');
const day = (iso: string | null | undefined) => (iso ? fmtDate(iso, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB') : '—');
/** Booking value per currency; with none yet it is zero in the customer's own currency ("AED 0"), not a dash. */
const money = (value: Record<string, number>, currency = 'AED') => {
  const parts = Object.entries(value).filter(([, amount]) => amount > 0).map(([code, amount]) => aed(amount, code));
  return parts.length ? parts.join(' + ') : aed(0, currency);
};
const countryWord = (code: string) => (code === 'unknown' ? t('Not known') : t(COUNTRIES.find((c) => c.code === code)?.name ?? code));
const errorText = (problem: unknown) => (problem instanceof Error ? t(problem.message) : t('Something went wrong'));

/** Where this person's list lives: the team's under the admin, everyone else's on its own. */
function useBase(): { base: string; team: boolean } {
  const { session } = useWorkspace();
  const team = session ? spaceOf(session) === 'team' : false;
  return { base: team ? '/admin/customers' : '/customers', team };
}

function Pill({ tone = 'plain', children }: { tone?: 'good' | 'bad' | 'wait' | 'plain'; children: ReactNode }) {
  const color = tone === 'good' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : tone === 'bad' ? 'bg-destructive/10 text-destructive' : tone === 'wait' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' : 'bg-muted text-muted-foreground';
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-medium ${color}`}>{children}</span>;
}
const stageTone = (stage: string) => (stage === 'at_risk' ? 'bad' : stage === 'inactive' ? 'plain' : stage === 'onboarding' || stage === 'new' ? 'wait' : 'good');

/** Brands and agencies: there is no list, and the page says why instead of showing an empty one. */
function NoList({ kind }: { kind: 'brand' | 'agency' }) {
  return <Page testId="customers-none" title={t('Customers')}>
    <div className={card}>
      <p className="text-[15px]">{kind === 'agency'
        ? t('Agencies have no customer list yet. Bookings are made in the agency\'s own name, and ORKIVA does not record which brand client each booking was for.')
        : t('Brands have no customers on ORKIVA, so there is no customer list. Your bookings and bills are under Your ads and Bills.')}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Link href="/campaigns" className={quiet}>{t('Your ads')}</Link>
        <Link href="/billing" className={quiet}>{t('Bills')}</Link>
      </div>
    </div>
  </Page>;
}

// ------------------------------------------------------------------ dashboard

/** Counts by one thing (type, stage, status, country), each opening the list filtered to it. */
function Breakdown({ title, counts, words, filter, base, testId, note }: { title: string; counts: Record<string, number>; words: (key: string) => string; filter: string; base: string; testId: string; note?: string }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...rows.map(([, n]) => n));
  return <section className={card} data-testid={testId}>
    <h2 className="text-[15px] font-semibold">{title}</h2>
    {note && <p className="mt-1 text-[13px] text-muted-foreground">{note}</p>}
    {rows.length === 0 ? <p className="mt-2 text-[14px] text-muted-foreground">{t('Nothing yet.')}</p> : <ul className="mt-3 space-y-2">
      {rows.map(([key, n]) => <li key={key}>
        <Link href={`${base}/list?${filter}=${encodeURIComponent(key)}`} className="group block min-h-[44px] rounded-md px-1 py-1.5 hover:bg-muted/60">
          <div className="flex items-center justify-between gap-3 text-[14px]"><span className="min-w-0 break-words group-hover:underline">{words(key)}</span><b className="shrink-0 tabular-nums">{n}</b></div>
          <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary/70" style={{ width: `${Math.round((n / top) * 100)}%` }} /></div>
        </Link>
      </li>)}
    </ul>}
  </section>;
}

function ActivityList({ items, base, showName, first }: { items: ActivityItem[]; base: string; showName: boolean; /** Show this many, with the rest one press away. */ first?: number }) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return <p className="text-[14px] text-muted-foreground">{t('Nothing yet.')}</p>;
  const shown = first && !all ? items.slice(0, first) : items;
  return <><ol className="space-y-3">
    {shown.map((item, index) => <li key={`${item.at}-${item.kind}-${index}`} className="flex gap-3 text-[14px]">
      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary/60" aria-hidden />
      <div className="min-w-0">
        <div>
          <b>{t(ACTIVITY_LABEL[item.kind])}</b>
          {showName && <> · <Link href={`${base}/${encodeURIComponent(item.customerId)}`} className="text-primary hover:underline">{item.name}</Link></>}
          {item.status && <> · <span className="text-muted-foreground">{word(item.kind === 'ticket' ? TICKET_LABEL : item.kind === 'check_decided' ? CHECK_LABEL : BOOKING_LABEL, item.status)}</span></>}
        </div>
        {item.label && <div className="break-words text-muted-foreground">{item.kind === 'stage' ? (item.label === 'auto' ? t('Worked out from what they did') : word(STAGE_LABEL, item.label)) : item.label}</div>}
        <div className="text-[13px] text-muted-foreground">{when(item.at)}{item.by ? ` · ${item.by}` : ''}</div>
      </div>
    </li>)}
  </ol>
  {first && items.length > first && <button type="button" className={`${quiet} mt-3`} aria-expanded={all} onClick={() => setAll(!all)} data-testid="button-more-activity">{all ? t('Show fewer') : tf('Show all {n}', { n: items.length })}</button>}
  </>;
}

export function CustomersDashboardPage() {
  const { base, team } = useBase();
  const data = useLoad(() => crmDashboard());
  const [problem, setProblem] = useState('');
  if (data.data?.level === 'none') return <NoList kind={data.data.companyKind} />;
  const d = data.data;
  const exportAll = async () => { setProblem(''); try { await downloadCustomersCsv({}); } catch (error) { setProblem(errorText(error)); } };
  return <Page testId="customers-dashboard" title={team ? t('Customer dashboard') : t('Your customers')}
    intro={team ? t('Every company onboarded on ORKIVA: screen owners, brands, agencies and government offices.') : t('The brands and agencies that booked your screens.')}>
    <Problem text={data.error ? t(data.error) : problem} onRetry={data.error ? data.refresh : undefined} />
    {!d ? (data.error ? null : <Loading />) : <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4" data-testid="customers-totals">
        <Stat name={t('Customers')} value={d.totals.customers} />
        <Stat name={t('New this month')} value={d.totals.newThisMonth} tone={d.totals.newThisMonth ? 'good' : undefined} />
        <Stat name={t('Need attention')} value={d.totals.needingAttention} tone={d.totals.needingAttention ? 'warn' : undefined} />
        <Stat name={t('Bookings')} value={d.totals.bookings} hint={t('All time, any state')} />
        <Stat name={team ? t('Paid by brands') : t('Booked on your screens')} value={money(d.value)} />
        <Stat name={t('Bills past due')} value={d.totals.overdue} tone={d.totals.overdue ? 'bad' : undefined} />
        {team && <Stat name={t('Open support requests')} value={d.totals.openTickets} tone={d.totals.openTickets ? 'warn' : undefined} />}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href={`${base}/list`} className={primary} data-testid="link-customer-list">{team ? t('All companies') : t('All customers')}</Link>
        <Link href={`${base}/list?attention=any`} className={quiet}>{t('Only those needing attention')}</Link>
        <button type="button" className={quiet} onClick={() => void exportAll()} data-testid="button-customers-csv"><Download size={14} aria-hidden /> {t('Download CSV')}</button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {team && <Breakdown title={t('By type')} counts={d.byType} words={(k) => word(TYPE_LABEL, k)} filter="type" base={base} testId="customers-by-type" />}
        <Breakdown title={t('By stage')} counts={d.byStage} words={(k) => word(STAGE_LABEL, k)} filter="stage" base={base} testId="customers-by-stage" />
        <Breakdown title={t('By status')} counts={d.byStatus} words={(k) => word(STATUS_LABEL, k)} filter="status" base={base} testId="customers-by-status" />
        <Breakdown title={t('By country')} counts={d.byCountry} words={countryWord} filter="country" base={base} testId="customers-by-country"
          note={Object.values(d.byCountry).reduce((a, b) => a + b, 0) > d.totals.customers ? t('A company that works in two countries is counted in each.') : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card} data-testid="customers-attention">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold"><AlertTriangle size={15} className="text-amber-500" aria-hidden /> {t('Needing attention')}</h2>
          {d.attention.length === 0 ? <p className="mt-2 text-[14px] text-muted-foreground">{t('Nobody needs attention right now.')}</p> : <ul className="mt-3 divide-y divide-border">
            {d.attention.map((row) => <li key={row.id} className="py-2.5">
              <Link href={`${base}/${encodeURIComponent(row.id)}`} className="font-semibold text-primary hover:underline">{row.name}</Link>
              <span className="text-[13px] text-muted-foreground"> · {word(TYPE_LABEL, row.type)}</span>
              <div className="mt-1 flex flex-wrap gap-1.5">{row.reasons.map((reason) => <Pill key={reason} tone={reason === 'unpaid' || reason === 'verification_refused' ? 'bad' : 'wait'}>{t(ATTENTION_LABEL[reason])}</Pill>)}</div>
            </li>)}
          </ul>}
        </section>
        <section className={card} data-testid="customers-recent">
          <h2 className="mb-3 text-[15px] font-semibold">{t('Recent activity')}</h2>
          <ActivityList items={d.recent} base={base} showName first={5} />
        </section>
      </div>
    </>}
  </Page>;
}

// ------------------------------------------------------------------ list

const FILTER_KEYS = ['q', 'type', 'status', 'country', 'stage', 'tag', 'attention', 'sort', 'dir', 'page'] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

function readFilters(search: string): ListFilters {
  const params = new URLSearchParams(search);
  const out: Record<string, string | number> = {};
  for (const key of FILTER_KEYS) { const value = params.get(key); if (value) out[key] = key === 'page' ? Number(value) || 1 : value; }
  return out as ListFilters;
}

export function CustomersListPage() {
  const { base, team } = useBase();
  const search = useSearch();
  const [, navigate] = useLocation();
  const filters = useMemo(() => readFilters(search), [search]);
  const [q, setQ] = useState(filters.q ?? '');
  useEffect(() => setQ(filters.q ?? ''), [filters.q]);
  const { session } = useWorkspace();
  // Brands and agencies have no customer list, so nothing is asked of the server (it would only refuse).
  const noList = session ? spaceOf(session) === 'brands' : false;
  const data = useLoad(() => (noList ? Promise.resolve(null) : listCustomers({ ...filters, pageSize: 25 })), [search, noList]);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  // On a phone the six filters and the sort wait behind one button, so the list starts on the first screen.
  const [showFilters, setShowFilters] = useState(false);

  // Every filter is kept in the address, so a filtered list can be shared or opened again.
  const set = (changes: Partial<Record<FilterKey, string | number | undefined>>) => {
    const params = new URLSearchParams(search);
    for (const [key, value] of Object.entries(changes)) { if (value === undefined || value === '') params.delete(key); else params.set(key, String(value)); }
    if (!('page' in changes)) params.delete('page');
    const text = params.toString();
    navigate(`${base}/list${text ? `?${text}` : ''}`, { replace: true });
  };
  const exportCsv = async () => {
    setBusy(true); setProblem('');
    try { await downloadCustomersCsv(filters); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const submitSearch = (event: FormEvent) => { event.preventDefault(); set({ q: q.trim() }); };
  // Brands and agencies have no customer list: say why, as the dashboard does, rather than show an error.
  if (noList) return <NoList kind={session?.portal === 'agency' ? 'agency' : 'brand'} />;
  if (data.error && /no customer list/i.test(data.error)) return <NoList kind={/Agencies/.test(data.error) ? 'agency' : 'brand'} />;

  const notFoundForBrands = data.error && /no customer list/i.test(data.error);
  if (notFoundForBrands) return <NoList kind={/Agencies/.test(data.error) ? 'agency' : 'brand'} />;
  const list = data.data;
  const facets = list?.facets;
  const select = (key: FilterKey, name: string, options: Array<[string, string]>) => <label className="block min-w-0">
    <span className={label}>{name}</span>
    <select className={field} value={(filters as Record<string, unknown>)[key] as string ?? ''} onChange={(e) => set({ [key]: e.target.value })} data-testid={`filter-${key}`}>
      <option value="">{t('All')}</option>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>
  </label>;
  const anyFilter = FILTER_KEYS.some((key) => key !== 'sort' && key !== 'dir' && key !== 'page' && (filters as Record<string, unknown>)[key]);
  const filtersOn = (['type', 'status', 'country', 'stage', 'tag', 'attention'] as const).filter((key) => (filters as Record<string, unknown>)[key]).length;

  return <Page testId="customers-list" title={team ? t('All companies') : t('Your customers')}
    intro={team ? t('Search and filter every onboarded company. Open one to see its people, deals, bookings and notes.') : t('Search and filter the brands that booked your screens. Open one to see its bookings and your notes.')}>
    <Problem text={data.error ? t(data.error) : problem} onRetry={data.error ? data.refresh : undefined} />
    <section className={`${card} space-y-4`} aria-label={t('Filters')}>
      <form className="flex gap-2" onSubmit={submitSearch} role="search">
        <label className="sr-only" htmlFor="customer-search">{t('Search by name, ID or tag')}</label>
        <div className="relative min-w-0 flex-1">
          <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input id="customer-search" className={`${field} ps-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search by name, ID or tag')} data-testid="input-customer-search" />
        </div>
        <button className={primary}>{t('Search')}</button>
      </form>
      <div className="flex flex-wrap items-center gap-2 md:hidden">
        <button type="button" className={quiet} aria-expanded={showFilters} aria-controls="customer-filters" onClick={() => setShowFilters(!showFilters)} data-testid="button-show-filters">
          <SlidersHorizontal size={14} aria-hidden /> {filtersOn ? tf('Filters and sort ({n} on)', { n: filtersOn }) : t('Filters and sort')}
        </button>
        {anyFilter && <button type="button" className={quiet} onClick={() => navigate(`${base}/list`, { replace: true })}>{t('Clear filters')}</button>}
      </div>
      <div id="customer-filters" className={`${showFilters ? 'grid' : 'hidden'} gap-3 sm:grid-cols-2 md:grid lg:grid-cols-3`}>
        {select('type', t('Type'), (facets?.types ?? []).map((k) => [k, word(TYPE_LABEL, k)]))}
        {select('status', t('Status'), (facets?.statuses ?? []).map((k) => [k, word(STATUS_LABEL, k)]))}
        {select('country', t('Country'), [...COUNTRIES.map((c) => [c.code, t(c.name)] as [string, string]), ['unknown', t('Not known')]])}
        {select('stage', t('Stage'), (facets?.stages ?? []).map((k) => [k, word(STAGE_LABEL, k)]))}
        {select('tag', t('Tag'), (facets?.tags ?? []).map((k) => [k, k]))}
        {select('attention', t('Needs attention'), [['any', t('Any reason')], ...Object.entries(ATTENTION_LABEL).filter(([k]) => team || k === 'inactive' || k === 'unpaid').map(([k, v]) => [k, t(v)] as [string, string])])}
      </div>
      <div className={`${showFilters ? 'flex' : 'hidden'} flex-wrap items-end gap-2 md:flex`}>
        <label className="block"><span className={label}>{t('Sort by')}</span>
          <select className={field} value={filters.sort ?? 'name'} onChange={(e) => set({ sort: e.target.value })} data-testid="filter-sort">
            {Object.entries(SORT_LABEL).filter(([k]) => team || k !== 'type').map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
          </select>
        </label>
        <button type="button" className={quiet} onClick={() => set({ dir: filters.dir === 'desc' ? undefined : 'desc' })} data-testid="button-sort-direction">
          <ArrowDownUp size={14} aria-hidden /> {filters.dir === 'desc' ? t('Highest or latest first') : t('Lowest or earliest first')}
        </button>
        {anyFilter && <button type="button" className={`${quiet} max-md:hidden`} onClick={() => navigate(`${base}/list`, { replace: true })}>{t('Clear filters')}</button>}
        <button type="button" className={`${quiet} ms-auto`} disabled={busy} onClick={() => void exportCsv()} data-testid="button-customers-csv">
          <Download size={14} aria-hidden /> {busy ? t('Preparing…') : t('Download CSV')}
        </button>
      </div>
    </section>

    {!list ? (data.error ? null : <Loading />) : <>
      <p className="text-[14px] text-muted-foreground" role="status">{tf('{n} found', { n: list.total })}</p>
      {list.rows.length === 0 ? <div className={card}>{anyFilter ? t('No customers match these filters.') : team ? t('No companies yet.') : t('No brand has booked your screens yet.')}</div>
        : <div className={`${card} overflow-x-auto p-0 max-md:px-4`}>
          <table className="stack-table stack-until-lg w-full min-w-[760px] text-[14px]" data-testid="customers-table">
            <thead><tr className="text-start text-muted-foreground">
              <th className="p-3 text-start font-medium">{t('Name')}</th>
              <th className="p-3 text-start font-medium">{t('Stage')}</th>
              <th className="p-3 text-start font-medium">{t('Country')}</th>
              <th className="p-3 text-end font-medium">{t('Bookings')}</th>
              <th className="p-3 text-end font-medium">{valueLabel(team)}</th>
              <th className="p-3 text-start font-medium">{t('Last activity')}</th>
              <th className="p-3 text-start font-medium">{t('Tags')}</th>
            </tr></thead>
            <tbody>{list.rows.map((row) => <CustomerLine key={row.id} row={row} base={base} team={team} />)}</tbody>
          </table>
        </div>}
      {list.pages > 1 && <nav className="flex items-center justify-between gap-2" aria-label={t('Pages')}>
        <button type="button" className={quiet} disabled={list.page <= 1} onClick={() => set({ page: list.page - 1 })}><ChevronLeft size={14} className="rtl:rotate-180" aria-hidden /> {t('Previous')}</button>
        <span className="text-[14px] text-muted-foreground">{tf('Page {page} of {pages}', { page: list.page, pages: list.pages })}</span>
        <button type="button" className={quiet} disabled={list.page >= list.pages} onClick={() => set({ page: list.page + 1 })}>{t('Next')} <ChevronRight size={14} className="rtl:rotate-180" aria-hidden /></button>
      </nav>}
    </>}
  </Page>;
}

/** What the money column adds up: paid invoices for the team, confirmed bookings on a screen owner's screens. */
const valueLabel = (team: boolean) => (team ? t('Paid so far') : t('Confirmed value'));

function CustomerLine({ row, base, team }: { row: CustomerRow; base: string; team: boolean }) {
  return <tr className="border-t border-border align-top" data-testid={`customer-row-${row.id}`}>
    <td className="p-3"><span className="block">
      <Link href={`${base}/${encodeURIComponent(row.id)}`} className="inline-flex min-h-[44px] items-center font-semibold text-primary hover:underline md:min-h-0">{row.name}</Link>
      <span className="block text-[13px] text-muted-foreground">{word(TYPE_LABEL, row.type)} · {word(STATUS_LABEL, row.status)}</span>
      {row.attention.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{row.attention.map((reason) => <Pill key={reason} tone={reason === 'unpaid' ? 'bad' : 'wait'}>{t(ATTENTION_LABEL[reason])}</Pill>)}</span>}
    </span></td>
    <td data-label={t('Stage')} className="p-3"><Pill tone={stageTone(row.stage)}>{word(STAGE_LABEL, row.stage)}</Pill></td>
    <td data-label={t('Country')} className="p-3">{row.countries.length ? row.countries.map(countryWord).join(', ') : t('None yet')}</td>
    <td data-label={t('Bookings')} className="p-3 text-end tabular-nums">{row.bookings}</td>
    <td data-label={valueLabel(team)} className="whitespace-nowrap p-3 text-end tabular-nums">{money(row.value, currencyOfCountry(row.countries[0]))}</td>
    <td data-label={t('Last activity')} className="whitespace-nowrap p-3">{day(row.lastActivityAt)}</td>
    <td data-label={t('Tags')} data-empty={row.tags.length ? undefined : 'true'} className="p-3">{row.tags.length ? <div className="flex flex-wrap gap-1">{row.tags.map((tag) => <Pill key={tag}>{tag}</Pill>)}</div> : '—'}</td>
  </tr>;
}

// ------------------------------------------------------------------ one customer

type Tab = 'overview' | 'contacts' | 'deals' | 'bookings' | 'support' | 'screens' | 'notes';

export function CustomerProfilePage({ id }: { id: string }) {
  const { base, team } = useBase();
  const data = useLoad(() => customerProfile(id), [id]);
  const [tab, setTab] = useState<Tab>('overview');
  const p = data.data;
  if (data.error && /no customer list/i.test(data.error)) return <NoList kind={/Agencies/.test(data.error) ? 'agency' : 'brand'} />;
  const tabs: Array<[Tab, string, number | null]> = p ? [
    ['overview', t('Overview'), null],
    ...(p.contacts ? [['contacts', t('People'), p.contacts.length] as [Tab, string, number]] : []),
    ...(p.deals ? [['deals', t('Deal and fees'), null] as [Tab, string, null]] : []),
    ['bookings', t('Bookings'), p.bookings.length],
    ...(p.support ? [['support', t('Support'), p.support.length] as [Tab, string, number]] : []),
    ...(p.screens && p.screens.length ? [['screens', t('Screens'), p.screens.length] as [Tab, string, number]] : []),
    ['notes', t('Activity and notes'), p.notes.length],
  ] : [];
  const back = <Link href={`${base}/list`} className="inline-flex items-center gap-1 text-[14px] font-medium text-primary hover:underline"><ChevronLeft size={14} className="rtl:rotate-180" aria-hidden /> {team ? t('All companies') : t('Your customers')}</Link>;

  return <Page testId="customer-profile" title={p?.customer.name ?? t('Customer')}
    intro={p ? `${word(TYPE_LABEL, p.customer.type)} · ${word(STATUS_LABEL, p.customer.status)} · ${tf('customer since {date}', { date: day(p.customer.createdAt) })}` : undefined}>
    {back}
    <Problem text={data.error ? t(data.error) : ''} onRetry={data.error ? data.refresh : undefined} />
    {!p ? (data.error ? null : <Loading />) : <>
      <div role="tablist" aria-label={t('Customer sections')} className="-mx-1 flex flex-wrap gap-1 border-b border-border px-1">
        {tabs.map(([key, name, count]) => <button key={key} type="button" role="tab" aria-selected={tab === key} id={`tab-${key}`} aria-controls={`panel-${key}`}
          onClick={() => setTab(key)} data-testid={`tab-${key}`}
          className={`-mb-px min-h-[44px] shrink-0 border-b-2 px-3 py-2.5 text-[14px] font-medium transition ${tab === key ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
          {name}{count !== null ? <span className="ms-1.5 rounded-full bg-muted px-1.5 text-[12px] tabular-nums">{count}</span> : null}
        </button>)}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="space-y-6">
        {tab === 'overview' && <Overview profile={p} onChanged={data.refresh} />}
        {tab === 'contacts' && p.contacts && <People people={p.contacts} />}
        {tab === 'deals' && p.deals && <Deal deal={p.deals} />}
        {tab === 'bookings' && <Bookings profile={p} />}
        {tab === 'support' && p.support && <SupportRequests rows={p.support} />}
        {tab === 'screens' && p.screens && <Screens rows={p.screens} />}
        {tab === 'notes' && <Notes profile={p} customerId={id} base={base} onChanged={data.refresh} />}
      </div>
    </>}
  </Page>;
}

function Overview({ profile, onChanged }: { profile: CustomerProfile; onChanged: () => Promise<unknown> }) {
  const c = profile.customer;
  const team = profile.level === 'team';
  return <>
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      <Stat name={t('Current bookings')} value={c.currentBookings ?? c.bookings} hint={t('Running now or coming up')} />
      <Stat name={team && (c.type === 'brand' || c.type === 'agency') ? t('Paid') : team ? t('Screen time sold') : t('Booked on your screens')} value={money(c.value, currencyOfCountry(c.countries[0]))} />
      <Stat name={t('Bills past due')} value={c.overdue} tone={c.overdue ? 'bad' : undefined} />
      <Stat name={t('Last activity')} value={day(c.lastActivityAt)} />
      {team && c.people !== null && <Stat name={t('People with an account')} value={c.people} />}
      {(team || c.screens > 0) && <Stat name={team ? t('Screens') : t('Your screens booked')} value={c.screens} />}
      {team && <Stat name={t('Open support requests')} value={c.openTickets} tone={c.openTickets ? 'warn' : undefined} />}
      {team && c.check && <Stat name={t('Company check')} value={word(CHECK_LABEL, c.check)} tone={c.check === 'verified' ? 'good' : c.check === 'refused' || c.check === 'expired' ? 'bad' : 'warn'} />}
    </div>
    {c.attention.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className="text-[14px] text-muted-foreground">{t('Needs attention')}:</span>{c.attention.map((reason) => <Pill key={reason} tone={reason === 'unpaid' ? 'bad' : 'wait'}>{t(ATTENTION_LABEL[reason])}</Pill>)}</div>}
    <div className="grid gap-4 lg:grid-cols-2">
      <StageAndTags profile={profile} onChanged={onChanged} />
      {profile.onboarding && <section className={card} data-testid="customer-onboarding">
        <h2 className="text-[15px] font-semibold">{t('Onboarding')}</h2>
        <ul className="mt-3 space-y-2 text-[14px]">{profile.onboarding.map((step) => <li key={step.id} className="flex items-start justify-between gap-3">
          <span className={step.done ? '' : 'text-muted-foreground'}>{step.done ? '✓' : '○'} {t(STEP_LABEL[step.id] ?? step.id)}</span>
          {step.at && <span className="shrink-0 text-[13px] text-muted-foreground">{day(step.at)}</span>}
        </li>)}</ul>
      </section>}
    </div>
    <p className="text-[13px] text-muted-foreground">{tf('Countries: {list}', { list: c.countries.length ? c.countries.map(countryWord).join(', ') : t('Not known') })}</p>
  </>;
}

/** Stage and tags: kept for this list only. Managers (and the ORKIVA team) change them; everyone else sees them. */
function StageAndTags({ profile, onChanged }: { profile: CustomerProfile; onChanged: () => Promise<unknown> }) {
  const c = profile.customer;
  const [stage, setStage] = useState(c.stageSet ? c.stage : '');
  const [tags, setTags] = useState(c.tags.join(', '));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => { setStage(c.stageSet ? c.stage : ''); setTags(c.tags.join(', ')); }, [c.stage, c.stageSet, c.tags]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem(''); setSaved('');
    try {
      await updateCustomer(c.id, { stage: stage || null, tags: tags.split(',').map((tag) => tag.trim()).filter(Boolean) });
      await onChanged();
      setSaved(t('Saved.'));
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  if (!profile.canEdit.profile) return <section className={card} data-testid="customer-stage">
    <h2 className="text-[15px] font-semibold">{t('Stage and tags')}</h2>
    <div className="mt-3 flex flex-wrap gap-1.5"><Pill tone={stageTone(c.stage)}>{word(STAGE_LABEL, c.stage)}</Pill>{c.tags.map((tag) => <Pill key={tag}>{tag}</Pill>)}</div>
    <p className="mt-3 text-[13px] text-muted-foreground">{t('Only managers in your company can change the stage or tags.')}</p>
  </section>;
  return <form className={`${card} space-y-3`} onSubmit={save} data-testid="customer-stage">
    <h2 className="text-[15px] font-semibold">{t('Stage and tags')}</h2>
    <label className="block"><span className={label}>{t('Stage')}</span>
      <select className={field} value={stage} onChange={(e) => setStage(e.target.value)} data-testid="select-customer-stage">
        <option value="">{c.stageSet ? t('Worked out from what they did') : tf('Worked out from what they did ({stage})', { stage: word(STAGE_LABEL, c.stage) })}</option>
        {profile.stages.map((s) => <option key={s} value={s}>{word(STAGE_LABEL, s)}</option>)}
      </select>
    </label>
    <label className="block"><span className={label}>{t('Tags, separated by commas')}</span>
      <input className={field} value={tags} onChange={(e) => setTags(e.target.value)} maxLength={400} placeholder={t('e.g. Ramadan, VIP')} data-testid="input-customer-tags" />
    </label>
    <Problem text={problem} />
    {saved && <p className="text-[14px] text-emerald-600" role="status">{saved}</p>}
    <button className={primary} disabled={busy} data-testid="button-save-customer">{busy ? t('Saving…') : t('Save')}</button>
  </form>;
}

function People({ people }: { people: NonNullable<CustomerProfile['contacts']> }) {
  if (people.length === 0) return <div className={card}>{t('Nobody from this company has an account yet.')}</div>;
  return <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[520px] text-[14px]" data-testid="customer-people">
    <thead><tr className="text-muted-foreground"><th className="p-3 text-start font-medium">{t('Name')}</th><th className="p-3 text-start font-medium">{t('Email')}</th><th className="p-3 text-start font-medium">{t('Roles')}</th></tr></thead>
    <tbody>{people.map((person) => <tr key={person.email} className="border-t border-border"><td className="p-3 font-semibold">{person.name}</td><td data-label={t('Email')} className="break-all p-3"><span dir="ltr">{person.email}</span></td><td data-label={t('Roles')} className="p-3">{person.roles.map((role) => t(role)).join(', ')}</td></tr>)}</tbody>
  </table></div>;
}

/** Read-only: the rate is set on the Commission page, as before. */
function Deal({ deal }: { deal: NonNullable<CustomerProfile['deals']> }) {
  return <section className={card} data-testid="customer-deal">
    <div className="grid grid-cols-2 gap-4">
      <Stat name={deal.kind === 'owner' ? t('Standard owner commission') : t('Standard brand fee')} value={`${deal.standardPercent}%`} />
      <Stat name={t('This company\'s own rate')} value={deal.ownPercent === null ? t('None, standard rate') : `${deal.ownPercent}%`} tone={deal.ownPercent === null ? undefined : 'good'} />
    </div>
    {deal.note && <p className="mt-3 text-[14px]">{deal.note}</p>}
    {deal.setBy && <p className="mt-1 text-[13px] text-muted-foreground">{tf('Set by {name}, {when}', { name: deal.setBy, when: when(deal.setAt) })}</p>}
    <Link href="/admin/commission" className={`${quiet} mt-4`}>{t('Change on the Commission page')}</Link>
  </section>;
}

function Bookings({ profile }: { profile: CustomerProfile }) {
  if (profile.bookings.length === 0) return <div className={card}>{t('No bookings yet.')}</div>;
  return <>
    {profile.level === 'company' && <p className="text-[13px] text-muted-foreground">{t('Only the part of each booking on your own screens is shown.')}</p>}
    <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[640px] text-[14px]" data-testid="customer-bookings">
      <thead><tr className="text-muted-foreground"><th className="p-3 text-start font-medium">{t('Booking')}</th><th className="p-3 text-start font-medium">{t('Dates')}</th><th className="p-3 text-end font-medium">{t('Screens')}</th><th className="p-3 text-end font-medium">{t('Amount')}</th><th className="p-3 text-start font-medium">{t('Status')}</th></tr></thead>
      <tbody>{profile.bookings.map((b) => <tr key={b.id} className="border-t border-border">
        <td className="p-3"><span className="block"><b>{b.title}</b><span className="block text-[13px] text-muted-foreground">{tf('Made {date}', { date: day(b.createdAt) })}</span></span></td>
        <td data-label={t('Dates')} className="whitespace-nowrap p-3">{day(b.from)} – {day(b.to)}</td>
        <td data-label={t('Screens')} className="p-3 text-end tabular-nums">{b.screens}</td>
        <td data-label={t('Amount')} className="whitespace-nowrap p-3 text-end tabular-nums">{aed(b.amount, b.currency)}</td>
        <td data-label={t('Status')} className="p-3"><div className="flex flex-wrap gap-1"><Pill tone={b.status === 'confirmed' ? 'good' : b.status === 'held' ? 'wait' : 'plain'}>{word(BOOKING_LABEL, b.status)}</Pill>{b.payment && <Pill tone={b.payment === 'paid' ? 'good' : b.payment === 'overdue' ? 'bad' : 'wait'}>{word(PAYMENT_LABEL, b.payment)}</Pill>}</div></td>
      </tr>)}</tbody>
    </table></div>
  </>;
}

function SupportRequests({ rows }: { rows: NonNullable<CustomerProfile['support']> }) {
  return <>
    {rows.length === 0 ? <div className={card}>{t('No support requests.')}</div> : <ul className={`${card} divide-y divide-border p-0`} data-testid="customer-support">
      {rows.map((row) => <li key={row.id} className="flex flex-wrap items-start justify-between gap-2 p-4 text-[14px]">
        <div><b>{row.subject}</b><div className="text-[13px] text-muted-foreground">{tf('Opened {date}', { date: day(row.createdAt) })} · {tf('Updated {date}', { date: day(row.updatedAt) })}</div></div>
        <Pill tone={row.status === 'open' ? 'wait' : 'plain'}>{word(TICKET_LABEL, row.status)}</Pill>
      </li>)}
    </ul>}
    <Link href="/support-inbox" className={quiet}>{t('Open the support inbox')}</Link>
  </>;
}

function Screens({ rows }: { rows: NonNullable<CustomerProfile['screens']> }) {
  return <div className={`${card} overflow-x-auto p-0 max-md:px-4`}><table className="stack-table stack-until-lg w-full min-w-[520px] text-[14px]" data-testid="customer-screens">
    <thead><tr className="text-muted-foreground"><th className="p-3 text-start font-medium">{t('Screen')}</th><th className="p-3 text-start font-medium">{t('Area')}</th><th className="p-3 text-start font-medium">{t('Country')}</th><th className="p-3 text-start font-medium">{t('Permit')}</th></tr></thead>
    <tbody>{rows.map((s) => <tr key={s.id} className="border-t border-border"><td className="p-3 font-semibold">{s.name}</td><td data-label={t('Area')} className="p-3">{s.area}</td><td data-label={t('Country')} className="p-3">{countryWord(s.country)}</td>
      <td data-label={t('Permit')} className="p-3"><Pill tone={s.permit === 'accepted' ? 'good' : s.permit === 'refused' ? 'bad' : 'wait'}>{word(PERMIT_LABEL, s.permit)}</Pill></td></tr>)}</tbody>
  </table></div>;
}

function Notes({ profile, customerId, base, onChanged }: { profile: CustomerProfile; customerId: string; base: string; onChanged: () => Promise<unknown> }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setProblem('');
    try { await addCustomerNote(customerId, text); setText(''); await onChanged(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  return <div className="grid gap-4 lg:grid-cols-2">
    <section className="space-y-3">
      {profile.canEdit.notes && <form className={`${card} space-y-3`} onSubmit={add}>
        <label className="block"><span className={label}>{t('Add a note')}</span>
          <textarea className={`${field} min-h-[96px]`} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} data-testid="input-customer-note"
            placeholder={profile.level === 'team' ? t('e.g. Called about their company check, they send it this week') : t('e.g. Wants the same screens every Ramadan')} />
        </label>
        <p className="text-[13px] text-muted-foreground">{profile.level === 'team' ? t('Notes are seen only by the ORKIVA team.') : t('Notes are seen only by people in your company, never by the customer.')}</p>
        <Problem text={problem} />
        <button className={primary} disabled={busy || text.trim().length < 2} data-testid="button-add-note">{busy ? t('Saving…') : t('Add note')}</button>
      </form>}
      <h2 className="text-[15px] font-semibold">{t('Notes')}</h2>
      {profile.notes.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No notes yet.')}</p> : <ul className="space-y-3" data-testid="customer-notes">
        {profile.notes.map((note) => <li key={note.id} className={card}>
          <p className="whitespace-pre-wrap break-words text-[14px]">{note.body}</p>
          <div className="mt-2 text-[13px] text-muted-foreground">{note.by} · {when(note.at)}</div>
        </li>)}
      </ul>}
    </section>
    <section className={card} data-testid="customer-activity">
      <h2 className="mb-3 text-[15px] font-semibold">{t('Activity')}</h2>
      <ActivityList items={profile.activity} base={base} showName={false} />
    </section>
  </div>;
}
