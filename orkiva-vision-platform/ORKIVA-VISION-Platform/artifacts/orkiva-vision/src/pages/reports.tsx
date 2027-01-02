import { useState, type ReactNode } from 'react';
import { Download, MapPin } from 'lucide-react';
import { governmentReport, type AreaRow, type GovernmentReport } from '@/lib/market-client';
import { AdviceLine } from '@/components/advice-line';
import { card, Loading, Page, Problem, quiet, Section, Segmented, Stat, useLoad } from '@/components/app-ui';
import { Detail, Details } from '@/components/detail-lines';
import { Fold } from '@/components/fold';
import { Empty, Row, Rows, SearchBox, Sheet, Tile } from '@/components/rows';
import { counted, screensCounted } from '@/lib/counted';
import { csvText } from '@/lib/csv';
import { THINGS } from '@/lib/kinds';
import { placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/** Reports for the government reviewer and the ORKIVA team: one figure for the chosen period, what stands behind it, then one row per area that opens its figures. */

const amount = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });
const whole = (value: number) => value.toLocaleString('en-US');

/** A zero is a faint dash, so the figures that say something stand out. Read aloud, it is still a zero. */
const Faint = () => <><span aria-hidden className="text-muted-foreground/50">–</span><span className="sr-only">0</span></>;

type Column = { id: string; name: string; of: (row: AreaRow) => number; shown?: (row: AreaRow) => ReactNode; tone?: string; always?: boolean };

const PERIODS = [7, 30, 90, 365];
const periodName = (days: number) => (days === 365 ? t('1 year') : counted(days, { one: '1 day', two: '2 days', few: '{n} days, 3 to 10', many: '{n} days' }));
/** The period looked at last time, kept on this device. */
const keptPeriod = () => { try { const days = Number(window.localStorage.getItem('orkiva-report-days')); return PERIODS.includes(days) ? days : 30; } catch { return 30; } };
const AREA = { icon: MapPin, color: '#1d4ed8' };

export function AreaReportsPage() {
  const [days, setDays] = useState(keptPeriod);
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  const [openArea, setOpenArea] = useState<string | null>(null);
  const choose = (next: number) => { setDays(next); try { window.localStorage.setItem('orkiva-report-days', String(next)); } catch { /* Private window: it starts at 30 days next time. */ } };
  const report = useLoad<GovernmentReport>(() => governmentReport(days), [days], { clear: true });
  const download = () => {
    if (!report.data) return;
    const rows = [['Area', 'Screens', 'Online', 'Permits valid', 'Ending in 30 days', 'Expired', 'Missing', 'Approved', 'Pulled', 'Plays', 'Plays without approval', 'Play hours', 'Emergency messages'],
      ...report.data.areas.map((r) => [r.area, r.screens, r.online, r.permits.valid, r.permits.expiringSoon, r.permits.expired, r.permits.missing, r.approvalsIssued, r.approvalsPulled, r.plays, r.violations, r.playHours, r.alerts])];
    const csv = csvText(rows);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    link.download = `orkiva-report-${days}-days.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const totals = report.data?.totals;
  const areas = report.data?.areas ?? [];
  const columns: Column[] = [
    { id: 'online', name: t('Screens online'), of: (r) => r.screens, shown: (r) => tf('{online} of {total}', { online: r.online, total: r.screens }), always: true },
    { id: 'valid', name: t('Permits OK'), of: (r) => r.permits.valid },
    { id: 'ending', name: t('Ending soon'), of: (r) => r.permits.expiringSoon, tone: 'text-amber-700 dark:text-amber-400' },
    { id: 'missing', name: t('No permit'), of: (r) => r.permits.expired + r.permits.missing, tone: 'text-destructive' },
    { id: 'approved', name: t('Approved'), of: (r) => r.approvalsIssued },
    { id: 'pulled', name: t('Taken off'), of: (r) => r.approvalsPulled },
    { id: 'plays', name: t('Plays'), of: (r) => r.plays },
    { id: 'violations', name: t('Without approval'), of: (r) => r.violations, tone: 'font-semibold text-destructive' },
    { id: 'hours', name: t('Hours played'), of: (r) => r.playHours },
    { id: 'alerts', name: t('Alerts'), of: (r) => r.alerts },
  ];
  // A column with nothing in any area says nothing, so it is left out. The download keeps them all.
  const shown = columns.filter((column) => column.always || areas.some((row) => column.of(row) > 0));
  const permits = totals ? totals.permitsExpired + totals.permitsMissing + totals.permitsExpiringSoon : 0;
  // What the page leads with, and how the areas are put in order: plays, or approvals where nothing has played yet.
  const lead = totals && totals.plays === 0 && totals.approvalsIssued > 0 ? 'approved' : 'plays';
  const of = (row: AreaRow) => (lead === 'plays' ? row.plays : row.approvalsIssued);
  const sorted = [...areas].sort((a, b) => of(b) - of(a) || b.screens - a.screens);
  const most = Math.max(...areas.map(of), 1);
  const typed = find.trim().toLowerCase();
  const found = typed ? sorted.filter((row) => `${row.area} ${placeName(row.area)}`.toLowerCase().includes(typed)) : sorted;
  const area = openArea === null ? undefined : areas.find((row) => row.area === openArea);
  return <Page testId="area-reports" title={t('Reports')}>
    <Segmented<number> name={t('Period')} value={days} options={PERIODS.map((d) => [d, periodName(d)] as const)} onChange={choose} testId="report-period" wide />
    <Problem text={report.error} onRetry={report.refresh} />
    {!report.data || !totals ? (report.error ? null : <Loading />) : <>
      <section className="space-y-4">
        <div data-testid="report-lead">
          <h2 className="text-[16px] text-muted-foreground">{lead === 'plays' ? t('Ads played') : t('Ads approved')}</h2>
          <p className="mt-1 text-[44px] font-semibold leading-none tracking-[-.035em] tabular-nums">{whole(lead === 'plays' ? totals.plays : totals.approvalsIssued)}</p>
          {totals.plays > 0 && <p className={`mt-2 text-[16px] ${totals.violations ? 'font-medium text-destructive' : 'text-muted-foreground'}`} data-testid="report-violations">{totals.violations ? tf('Plays without an approval: {n}', { n: whole(totals.violations) }) : t('Every one had an approval.')}</p>}
        </div>
        <AdviceLine written={report.data} />
        <Rows label={t('In this period')}>
          <Row lead={<Tile kind={THINGS.screen} />} title={t('Screens online')} end={<span className="text-[16px] font-semibold tabular-nums">{tf('{online} of {total}', { online: totals.online, total: totals.screens })}</span>} />
          <Row lead={<Tile kind={THINGS.permit} />} title={t('Permits needing action')} line={permits ? [totals.permitsExpired + totals.permitsMissing ? tf('Expired or missing: {n}', { n: totals.permitsExpired + totals.permitsMissing }) : '', totals.permitsExpiringSoon ? tf('Ending in 30 days: {n}', { n: totals.permitsExpiringSoon }) : ''].filter(Boolean).join(' · ') : undefined}
            end={<span className={`text-[16px] font-semibold tabular-nums ${totals.permitsExpired + totals.permitsMissing ? 'text-destructive' : totals.permitsExpiringSoon ? 'text-amber-700 dark:text-amber-400' : ''}`}>{permits || <Faint />}</span>} />
          {lead === 'plays' && <Row lead={<Tile kind={THINGS.ad} />} title={t('Ads approved')} line={totals.approvalsPulled ? tf('Taken off: {n}', { n: totals.approvalsPulled }) : undefined} end={<span className="text-[16px] font-semibold tabular-nums">{totals.approvalsIssued || <Faint />}</span>} />}
        </Rows>
      </section>
      {(report.data.revenue ?? []).filter((r) => r.bookingsPaid > 0 || r.dueAed > 0).map((r) => <Section key={r.country} testId={`government-revenue-${r.country}`} title={tf('Revenue to government, {country}', { country: t(r.countryName) })}
        hint={t("Your share comes out of ORKIVA's fees, so brands and owners pay nothing extra for it.")}
        action={<span className="text-[14px] text-muted-foreground">{counted(r.bookingsPaid, { one: '1 paid booking', two: '2 paid bookings', few: '{n} paid bookings, 3 to 10', many: '{n} paid bookings' })}</span>}>
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <Stat name={t('Government share')} value={`${r.currency} ${amount(r.governmentAed)}`} hint={tf('{pct}% of platform fees', { pct: r.governmentPercent })} />
          <Stat name={t('VAT on these bookings')} value={`${r.currency} ${amount(r.vatAed)}`} />
          <Stat name={t('Paid for screen time')} value={`${r.currency} ${amount(r.screenTimeAed)}`} hint={r.dueAed ? tf('Still owed: {amount}', { amount: `${r.currency} ${amount(r.dueAed)}` }) : undefined} />
          <Stat name={t('To building owners')} value={`${r.currency} ${amount(r.toOwnersAed)}`} hint={tf('Owners keep {pct}% of each booking', { pct: r.ownersKeepPercent })} />
        </div>
      </Section>)}
      {report.data.fees && report.data.fees.totalAed > 0 && <p className="text-[16px]"><span className="text-muted-foreground">{t('Approval fees in this period:')}</span> <b>AED {amount(report.data.fees.totalAed)}</b> <span className="text-muted-foreground">{tf('(AED {n} per approval)', { n: report.data.fees.perApprovalAed })}</span></p>}
      <Section title={t('By area')} action={areas.length > 0 && <button type="button" className={quiet} onClick={download} data-testid="button-report-csv"><Download size={16} aria-hidden /> {t('Download CSV')}</button>}>
        {areas.length === 0 ? <Empty kind={THINGS.screen} title={t('No screens yet')} line={t('Figures show here once screens are added.')} /> : <>
          {areas.length > 20 && <SearchBox label={t('Find an area')} value={find} onChange={setFind} found={tf('Areas found: {n}', { n: found.length })} testId="report-search" />}
          {found.length === 0 ? <p className="text-[16px] text-muted-foreground">{t('Try fewer letters.')}</p> : <Rows testId="area-bars" label={t('By area')}>{(all || typed ? found : found.slice(0, 10)).map((row) => <Row key={row.area} opens="dialog" onClick={() => setOpenArea(row.area)} lead={<Tile kind={AREA} />} title={placeName(row.area)}
            line={<>{screensCounted(row.screens)}{row.violations > 0 && <span className="text-destructive"> · {tf('Without approval: {n}', { n: row.violations })}</span>}
              {of(row) > 0 && <span aria-hidden className="mt-1.5 block h-1.5 rounded-full bg-muted"><span className="block h-1.5 rounded-full bg-accent" style={{ width: `${Math.max(2, (of(row) / most) * 100)}%` }} /></span>}</>}
            end={<><span className="text-[16px] font-semibold tabular-nums">{of(row) ? whole(of(row)) : <Faint />}</span><span className="text-[13px] text-muted-foreground">{lead === 'plays' ? t('Plays') : t('Approved')}</span></>} />)}</Rows>}
          {!all && !typed && found.length > 10 && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setAll(true)}>{tf('Show all {n} areas', { n: found.length })}</button>}
          {/* For comparing areas side by side: only where the whole table fits. */}
          <Fold className={`${card} hidden !py-1 lg:block`} title={t('All figures in one table')}><div className="overflow-x-auto" data-testid="area-table">
            <table className="w-full text-start text-[15px] [&_td]:pe-4 [&_th]:pe-4 [&_th]:text-start">
              <thead className="text-[14px] text-muted-foreground"><tr><th scope="col" className="pb-2 font-medium">{t('Area')}</th>{shown.map((c) => <th key={c.id} scope="col" className="pb-2 font-medium">{c.name}</th>)}</tr></thead>
              <tbody className="divide-y divide-border">{areas.map((row) => <tr key={row.area}><td className="py-2 font-medium">{placeName(row.area)}</td>
                {shown.map((c) => { const n = c.of(row); return <td key={c.id} className={`py-2 tabular-nums ${n ? c.tone ?? '' : ''}`}>{n ? c.shown?.(row) ?? whole(n) : <Faint />}</td>; })}</tr>)}</tbody>
            </table>
          </div></Fold>
        </>}
      </Section>
      {area && <Sheet title={placeName(area.area)} onClose={() => setOpenArea(null)} testId="area-sheet">
        <Details>{columns.map((c) => { const n = c.of(area); return <Detail key={c.id} name={c.name}><span className={`font-medium tabular-nums ${n ? c.tone ?? '' : 'text-muted-foreground'}`}>{n ? c.shown?.(area) ?? whole(n) : 0}</span></Detail>; })}</Details>
      </Sheet>}
    </>}
  </Page>;
}
