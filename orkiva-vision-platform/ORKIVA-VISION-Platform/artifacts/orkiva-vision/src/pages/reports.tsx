import { useState, type ReactNode } from 'react';
import { Download } from 'lucide-react';
import { governmentReport, type AreaRow, type GovernmentReport } from '@/lib/market-client';
import { AdviceLine } from '@/components/advice-line';
import { card, Loading, Page, Problem, quiet, Section, Segmented, Stat, useLoad } from '@/components/app-ui';
import { counted } from '@/lib/counted';
import { csvText } from '@/lib/csv';
import { placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/** Reports for the government reviewer and the ORKIVA team: the figures first, then one bar and one row per area. */

const amount = (value: number) => value.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });
const whole = (value: number) => value.toLocaleString('en-US');

/** A zero is a faint dash, so the figures that say something stand out. Read aloud, it is still a zero. */
const Faint = () => <><span aria-hidden className="text-muted-foreground/50">–</span><span className="sr-only">0</span></>;

type Column = { id: string; name: string; of: (row: AreaRow) => number; shown?: (row: AreaRow) => ReactNode; tone?: string; always?: boolean };

/** The areas with the most first, each with a bar against the largest. */
function AreaBars({ rows, of }: { rows: AreaRow[]; of: (row: AreaRow) => number }) {
  const sorted = rows.filter((row) => of(row) > 0).sort((a, b) => of(b) - of(a)).slice(0, 10);
  const most = Math.max(...sorted.map(of), 1);
  return <ul className={`${card} space-y-3`} data-testid="area-bars">{sorted.map((row) => <li key={row.area} className="text-[14px]">
    <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 [overflow-wrap:anywhere]">{placeName(row.area)}</span><span className="shrink-0 font-medium tabular-nums">{whole(of(row))}</span></div>
    <div className="mt-1 h-2 rounded-full bg-muted" aria-hidden><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(2, (of(row) / most) * 100)}%` }} /></div>
  </li>)}</ul>;
}

export function AreaReportsPage() {
  const [days, setDays] = useState(30);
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
  return <Page testId="area-reports" title={t('Reports')} actions={<Segmented<number> name={t('Period')} value={days} options={[7, 30, 90, 365].map((d) => [d, d === 365 ? t('1 year') : tf('{n} days', { n: d })] as const)} onChange={setDays} testId="report-period" />}>
    <Problem text={report.error} onRetry={report.refresh} />
    {!report.data || !totals ? (report.error ? null : <Loading />) : <>
      <AdviceLine written={report.data} />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat name={t('Screens')} value={tf('{online} of {total} online', { online: totals.online, total: totals.screens })} />
        <Stat name={t('Permits needing action')} value={permits || <Faint />} tone={totals.permitsExpired + totals.permitsMissing ? 'bad' : totals.permitsExpiringSoon ? 'warn' : undefined} />
        <Stat name={t('Ads approved')} value={totals.approvalsIssued || <Faint />} hint={totals.approvalsPulled ? tf('Taken off: {n}', { n: totals.approvalsPulled }) : undefined} />
        <Stat name={t('Plays without approval')} value={totals.violations || <Faint />} tone={totals.violations ? 'bad' : undefined} />
      </div>
      {totals.plays > 0 ? <Section title={t('Plays by area')}><AreaBars rows={areas} of={(r) => r.plays} /></Section>
        : totals.approvalsIssued > 0 ? <Section title={t('Ads approved by area')}><AreaBars rows={areas} of={(r) => r.approvalsIssued} /></Section> : null}
      {(report.data.revenue ?? []).filter((r) => r.bookingsPaid > 0 || r.dueAed > 0).map((r) => <Section key={r.country} testId={`government-revenue-${r.country}`} title={tf('Revenue to government, {country}', { country: t(r.countryName) })}
        hint={t("Your share comes out of ORKIVA's fees, so brands and owners pay nothing extra for it.")}
        action={<span className="text-[13px] text-muted-foreground">{counted(r.bookingsPaid, { one: '1 paid booking', two: '2 paid bookings', few: '{n} paid bookings, 3 to 10', many: '{n} paid bookings' })}</span>}>
        <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 lg:grid-cols-4">
          <Stat name={t('Government share')} value={`${r.currency} ${amount(r.governmentAed)}`} hint={tf('{pct}% of platform fees', { pct: r.governmentPercent })} />
          <Stat name={t('VAT on these bookings')} value={`${r.currency} ${amount(r.vatAed)}`} />
          <Stat name={t('Paid for screen time')} value={`${r.currency} ${amount(r.screenTimeAed)}`} hint={r.dueAed ? tf('Still owed: {amount}', { amount: `${r.currency} ${amount(r.dueAed)}` }) : undefined} />
          <Stat name={t('To building owners')} value={`${r.currency} ${amount(r.toOwnersAed)}`} hint={tf('Owners keep {pct}% of each booking', { pct: r.ownersKeepPercent })} />
        </div>
      </Section>)}
      {report.data.fees && report.data.fees.totalAed > 0 && <p className="text-[14px]"><span className="text-muted-foreground">{t('Approval fees in this period:')}</span> <b>AED {amount(report.data.fees.totalAed)}</b> <span className="text-muted-foreground">{tf('(AED {n} per approval)', { n: report.data.fees.perApprovalAed })}</span></p>}
      <Section title={t('By area')} action={<button type="button" className={quiet} onClick={download} data-testid="button-report-csv"><Download size={14} aria-hidden /> {t('Download CSV')}</button>}>
        {areas.length === 0 ? <div className={card}><p className="text-[14px] text-muted-foreground">{t('No screens registered yet.')}</p></div> : <div className={`${card} overflow-x-auto`} data-testid="area-table">
          <table className="stack-table w-full text-start text-[14px] [&_td]:pe-4 [&_th]:pe-4 [&_th]:text-start">
            <thead className="text-[13px] text-muted-foreground"><tr><th scope="col" className="pb-2 font-medium">{t('Area')}</th>{shown.map((c) => <th key={c.id} scope="col" className="pb-2 font-medium">{c.name}</th>)}</tr></thead>
            <tbody className="divide-y divide-border">{areas.map((row) => <tr key={row.area}><td className="py-2 font-medium">{placeName(row.area)}</td>
              {shown.map((c) => { const n = c.of(row); return <td key={c.id} data-label={c.name} data-empty={n ? undefined : 'true'} className={`py-2 tabular-nums ${n ? c.tone ?? '' : ''}`}>{n ? c.shown?.(row) ?? whole(n) : <Faint />}</td>; })}</tr>)}</tbody>
          </table>
        </div>}
      </Section>
    </>}
  </Page>;
}
