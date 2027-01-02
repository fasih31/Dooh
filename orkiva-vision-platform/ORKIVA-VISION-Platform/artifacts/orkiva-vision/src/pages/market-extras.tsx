import { fromDubai } from '@/lib/booking-time';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  aed, availability, BULK_TEMPLATE, bulkScreens, closeDays, decideRefund, listRefunds, openDays, refundCheck, refundEstimate, refundReasonWords, requestRefund, saveBlob, screenCalendar, shortInvoiceId, swapsFor,
  type BulkResult, type BulkUpload as BulkFile, type FreeDay, type RefundCheck, type Swaps, type InvoiceRow, type RefundEstimate, type RefundReason, type RefundRequest, type ScreenCalendar, type Stored,
} from '@/lib/market-client';
import { card, field, label, Loading, primary, Problem, quiet, useLoad } from '@/pages/market';
import { ConfirmStep } from '@/components/confirm-step';
import { t, tf } from '@/lib/site-lang';
import { fmtDate } from '@/lib/dates';
import { placeName } from '@/lib/place-names';
import { csvCell } from '@/lib/csv';

const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : t('Something went wrong'));
/** A calendar date like 2027-01-20, shown as 20 Jan 2027. Dates here have no time, so they are read in UTC. */
const niceDate = (date: string) => fmtDate(`${date}T00:00:00Z`, { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB');
const monthTitle = (month: string) => fmtDate(`${month}-01T00:00:00Z`, { timeZone: 'UTC', month: 'long', year: 'numeric' }, 'en-GB');
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const at = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
};
/** Blank cells before the 1st, so weeks start on Monday. */
const leadingBlanks = (month: string) => (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function MonthHead({ month, onMove, minMonth, testId }: { month: string; onMove: (month: string) => void; minMonth?: string; testId: string }) {
  return <div className="flex items-center justify-between gap-2">
    <button type="button" className="grid h-10 w-10 place-items-center rounded-lg border border-border hover:bg-muted disabled:opacity-40" aria-label={t('Previous month')} disabled={Boolean(minMonth && month <= minMonth)} onClick={() => onMove(shiftMonth(month, -1))} data-testid={`${testId}-prev`}><ChevronLeft size={16} className="rtl:rotate-180" aria-hidden /></button>
    <b className="text-[15px]" aria-live="polite">{monthTitle(month)}</b>
    <button type="button" className="grid h-11 w-11 place-items-center rounded-lg border border-border hover:bg-muted" aria-label={t('Next month')} onClick={() => onMove(shiftMonth(month, 1))} data-testid={`${testId}-next`}><ChevronRight size={16} className="rtl:rotate-180" aria-hidden /></button>
  </div>;
}

function Weekdays() {
  return <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[12px] font-medium text-muted-foreground" aria-hidden>{WEEKDAYS.map((name) => <div key={name}>{t(name.slice(0, 2))}</div>)}</div>;
}

function Legend({ items }: { items: Array<[string, string]> }) {
  return <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">{items.map(([tone, words]) => <span key={words} className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${tone}`} aria-hidden />{t(words)}</span>)}</div>;
}

// ------------------------------------------------------------------ owners: many screens from one file

/** Owners: download the template, fill it in, check it, then add every screen in one go. */
export function BulkUpload({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [upload, setUpload] = useState<BulkFile | null>(null);
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<BulkResult | null>(null);
  const [busy, setBusy] = useState<'' | 'check' | 'add'>('');
  const [problem, setProblem] = useState('');

  const template = () => saveBlob(URL.createObjectURL(new Blob([BULK_TEMPLATE], { type: 'text/csv' })), 'orkiva-screens-template.csv');
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setResult(null); setProblem(''); setUpload(null);
    if (!file) return;
    const excel = /\.(xlsx|xlsm)$/i.test(file.name);
    if (/\.xls$/i.test(file.name)) { setProblem(t('This is an old Excel file. Save it as .xlsx or .csv and choose that.')); return; }
    if (!excel && !/\.(csv|tsv|txt)$/i.test(file.name)) { setProblem(t('Choose an Excel (.xlsx) or CSV file.')); return; }
    if (file.size > (excel ? 2_000_000 : 1_000_000)) { setProblem(tf('The file must be under {n} MB', { n: excel ? 2 : 1 })); return; }
    setFileName(file.name);
    if (!excel) { setUpload({ csv: await file.text() }); return; }
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    setUpload({ file: btoa(binary), fileName: file.name });
  };
  const run = async (dryRun: boolean) => {
    if (!upload) return;
    setBusy(dryRun ? 'check' : 'add'); setProblem('');
    try {
      const done = await bulkScreens(upload, dryRun);
      setResult(done);
      if (!dryRun && done.added.length) onAdded();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const keys = () => {
    if (!result) return;
    // The screen name is the owner's own text, so it is made safe for spreadsheets; the key stays exactly as issued.
    const lines = ['screen,player key', ...result.added.map((row) => `${csvCell(row.name)},${row.deviceKey}`)];
    saveBlob(URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv' })), 'orkiva-player-keys.csv');
  };
  const reset = () => { setUpload(null); setFileName(''); setResult(null); setProblem(''); };

  if (!open) return <button type="button" className={quiet} onClick={() => setOpen(true)} data-testid="bulk-open">{t('Add many screens from a file')}</button>;

  if (result?.added.length) return <div className={`${card} border-emerald-500/40`} data-testid="bulk-added">
    <b className="text-[15px]">{tf('{n} screens added', { n: result.added.length })}</b>
    <p className="mt-1 text-[14px] text-muted-foreground">{t("Download the player keys now. Each key is shown once, and each screen's player needs its own.")}</p>
    <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto text-[14px]">{result.added.map((row) => <li key={row.screenId} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-border py-1.5"><span className="font-medium">{placeName(row.name)}</span><code className="break-all text-[13px] text-muted-foreground">{row.deviceKey}</code></li>)}</ul>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={primary} onClick={keys} data-testid="bulk-keys">{t('Download keys')}</button>
      <button type="button" className={quiet} onClick={() => { reset(); setOpen(false); }}>{t('Done')}</button>
    </div>
  </div>;

  const failing = result?.rows.filter((row) => row.problems.length) ?? [];
  return <div className={card} data-testid="bulk-upload">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><b className="text-[15px]">{t('Add many screens from a file')}</b><p className="mt-1 text-[14px] text-muted-foreground">{t('Use the template or your own spreadsheet, one screen a row, up to 200. We read your column names and units, and check every row before adding any.')}</p></div>
      <button type="button" className="text-[14px] font-medium text-muted-foreground hover:text-foreground" onClick={() => { reset(); setOpen(false); }}>{t('Close')}</button>
    </div>
    <ol className="mt-4 space-y-3 text-[14px]">
      <li className="flex flex-wrap items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-semibold">1</span><button type="button" className={quiet} onClick={template} data-testid="bulk-template">{t('Download the template')}</button></li>
      <li className="flex flex-wrap items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-semibold">2</span>
        <label className={`${quiet} cursor-pointer focus-within:ring-2 focus-within:ring-primary/30`}><input type="file" accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={pick} data-testid="bulk-file" />{fileName ? t('Choose another file') : t('Choose your file')}</label>
        {fileName && <span className="min-w-0 break-all text-muted-foreground">{fileName}</span>}
      </li>
      <li className="flex flex-wrap items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-semibold">3</span><button type="button" className={primary} disabled={!upload || Boolean(busy)} onClick={() => run(true)} data-testid="bulk-check">{busy === 'check' ? t('Checking…') : t('Check file')}</button></li>
    </ol>
    <Problem text={problem} />
    {result && <div className="mt-4" data-testid="bulk-result">
      <p className={`text-[14px] font-medium ${result.ready ? 'text-emerald-600' : 'text-destructive'}`}>{result.ready ? tf('All {n} rows are ready.', { n: result.rows.length }) : tf('{failing} of {total} rows need fixing. Fix them in the file and choose it again.', { failing: failing.length, total: result.rows.length })}</p>
      {result.understood && <Understood understood={result.understood} />}
      {result.ignored && <p className="mt-1 text-[13px] text-muted-foreground">{result.ignored}</p>}
      <ul className="mt-2 max-h-80 overflow-y-auto text-[14px]">{result.rows.map((row) => <li key={row.row} className="border-t border-border py-2" data-testid={`bulk-row-${row.row}`}>
        <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-muted-foreground">{t('Row')} {row.row}</span><b className="min-w-0 break-words">{row.name ? placeName(row.name) : t('No name')}</b>{row.area && <span className="text-muted-foreground">· {placeName(row.area)}</span>}
          <span className={`ms-auto text-[13px] font-medium ${row.problems.length ? 'text-destructive' : 'text-emerald-600'}`}>{row.problems.length ? t('Needs fixing') : t('Ready')}</span></div>
        {row.problems.map((text) => <div key={text} className="mt-0.5 text-destructive">{text}</div>)}
        {row.warnings.map((text) => <div key={text} className="mt-0.5 text-amber-600">{text}</div>)}
        {row.read?.map((text) => <div key={text} className="mt-0.5 text-[13px] text-muted-foreground">{text}</div>)}
      </li>)}</ul>
      {result.ready && <button type="button" className={`${primary} mt-3`} disabled={Boolean(busy)} onClick={() => run(false)} data-testid="bulk-add">{busy === 'add' ? t('Adding…') : tf('Add {n} screens', { n: result.rows.length })}</button>}
    </div>}
  </div>;
}

/** What the file reader understood, so the owner can check the columns before anything is added. */
function Understood({ understood }: { understood: NonNullable<BulkResult['understood']> }) {
  return <details className="mt-2 rounded-lg border border-border px-3 py-2" open={understood.columns.some((c) => c.how === 'similar') || understood.skippedRows > 0} data-testid="bulk-understood">
    <summary className="cursor-pointer text-[14px] font-medium">{t('How we read your file')}</summary>
    <p className="mt-1 text-[13px] text-muted-foreground">{!understood.skippedRows ? tf('{format}, headers on row {row}.', { format: understood.readAs, row: understood.headerRow })
      : understood.skippedRows === 1 ? tf('{format}, headers on row {row}, 1 row above them skipped.', { format: understood.readAs, row: understood.headerRow })
      : tf('{format}, headers on row {row}, {n} rows above them skipped.', { format: understood.readAs, row: understood.headerRow, n: understood.skippedRows })}</p>
    <ul className="mt-2 grid grid-cols-1 gap-1 text-[13px] sm:grid-cols-2">{understood.columns.map((c) => <li key={c.column} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
      <span className="min-w-0 break-words font-medium">{c.column}</span><span className="inline-block text-muted-foreground rtl:rotate-180" aria-label={t('read as')}>→</span><span>{c.label}</span>
      {c.how === 'similar' && <span className="rounded bg-amber-500/15 px-1.5 text-[12px] text-amber-700 dark:text-amber-400">{t('check')}</span>}
    </li>)}</ul>
  </details>;
}

// ------------------------------------------------------------------ owners: closed days and how full each day is

/** Owners: a month view of one screen, with days to close for maintenance or a private event. */
export function ScreenCalendarPanel({ screenId, canClose }: { screenId: string; canClose: boolean }) {
  const [month, setMonth] = useState('');
  const data = useLoad<ScreenCalendar>(() => screenCalendar(screenId, month || undefined), [screenId, month]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const view = data.data;
  const shown = month || view?.month || '';

  const pickDay = (date: string) => {
    setMessage('');
    if (!from || (from && to) || date < from) { setFrom(date); setTo(''); } else setTo(date);
  };
  const close = async () => {
    setBusy('close'); setProblem(''); setMessage('');
    try {
      await closeDays(screenId, { from, to: to || from, note: note.trim() || undefined });
      setMessage(tf("Closed {dates}. Brands can't book those days.", { dates: to && to !== from ? `${niceDate(from)} – ${niceDate(to)}` : niceDate(from) }));
      setFrom(''); setTo(''); setNote('');
      await data.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const reopen = async (blockId: string) => {
    setBusy(blockId); setProblem(''); setMessage('');
    try { await openDays(screenId, blockId); setMessage(t('Those days are open for bookings again.')); await data.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const inRange = (date: string) => Boolean(from && (date === from || (to && date >= from && date <= to)));

  return <div className="mt-3" data-testid={`calendar-${screenId}`}>
    <Problem text={data.error} onRetry={data.refresh} />
    {!view ? (data.error ? null : <Loading />) : <>
      <MonthHead month={shown} minMonth={view.today.slice(0, 7)} onMove={setMonth} testId={`calendar-${screenId}`} />
      <Weekdays />
      <div className="mt-1 grid grid-cols-7 gap-0.5 sm:gap-1">
        {Array.from({ length: leadingBlanks(view.month) }, (_, i) => <div key={`b${i}`} />)}
        {view.days.map((day) => {
          const picked = inRange(day.date);
          const tone = day.closed ? 'bg-muted text-muted-foreground line-through' : day.full ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400' : day.booked ? 'bg-primary/10 text-primary' : 'bg-card';
          const words = `${niceDate(day.date)}: ${day.closed ? (day.closed.note ? tf('closed, {note}', { note: day.closed.note }) : t('closed')) : day.full ? t('full') : day.booked ? tf('{booked} of {slots} slots booked', { booked: day.booked, slots: view.slots }) : t('free')}`;
          return <button key={day.date} type="button" disabled={day.past || !canClose || Boolean(day.closed)} onClick={() => pickDay(day.date)} title={words} aria-label={words} aria-pressed={picked}
            data-tap="small" className={`flex min-h-[44px] flex-col sm:aspect-square items-center justify-center rounded-lg border text-[13px] tabular-nums transition disabled:cursor-default ${day.past ? 'opacity-40' : ''} ${picked ? 'border-foreground ring-2 ring-foreground/30' : 'border-border'} ${tone}`}
            data-testid={`calendar-day-${day.date}`}>
            <span className="font-medium">{Number(day.date.slice(8))}</span>
            {!day.closed && day.booked > 0 && <span className="text-[10px] leading-none">{day.booked}/{view.slots}</span>}
          </button>;
        })}
      </div>
      <Legend items={[['border border-border bg-card', 'Free'], ['bg-primary/20', 'Some slots booked'], ['bg-amber-500/30', 'Full'], ['bg-muted', 'Closed']]} />
      {canClose && <div className="mt-4 rounded-xl border border-border p-3">
        <b className="text-[14px]">{t('Close days')}</b>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{t("Tap the first and last day above, or pick them here. Days already booked can't be closed.")}</p>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="min-w-0"><span className={label}>{t('First day')}</span><input className={field} type="date" min={view.today} value={from} onChange={(e) => setFrom(e.target.value)} data-testid={`close-from-${screenId}`} /></label>
          <label className="min-w-0"><span className={label}>{t('Last day')}</span><input className={field} type="date" min={from || view.today} value={to} onChange={(e) => setTo(e.target.value)} data-testid={`close-to-${screenId}`} /></label>
          <label className="min-w-0"><span className={label}>{t('Why (only you and ORKIVA see this)')}</span><input className={field} maxLength={120} placeholder={t('e.g. Mall maintenance')} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`close-note-${screenId}`} /></label>
        </div>
        <button type="button" className={`${primary} mt-3`} disabled={!from || busy === 'close'} onClick={close} data-testid={`close-days-${screenId}`}>{busy === 'close' ? t('Closing…') : t('Close these days')}</button>
      </div>}
      <Problem text={problem} />
      {message && <p className="mt-2 text-[14px] text-emerald-600" role="status">{message}</p>}
      {view.blocks.length > 0 && <div className="mt-3">
        <b className="text-[14px]">{t('Closed days coming up')}</b>
        <ul className="mt-1 text-[14px]">{view.blocks.map((block) => <li key={block.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2" data-testid={`block-${block.id}`}>
          <span className="min-w-0">{block.from === block.to ? niceDate(block.from) : `${niceDate(block.from)} – ${niceDate(block.to)}`}{block.note && <span className="text-muted-foreground"> · {block.note}</span>}</span>
          {canClose && <button type="button" className={quiet} disabled={busy === block.id} onClick={() => reopen(block.id)}>{busy === block.id ? t('Opening…') : t('Open again')}</button>}
        </li>)}</ul>
      </div>}
    </>}
  </div>;
}

// ------------------------------------------------------------------ brands: which days are free

const freeTone: Record<FreeDay['state'], string> = {
  past: 'opacity-40',
  free: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  some: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  full: 'bg-destructive/10 text-destructive line-through',
};


/** A date range like 12 to 14 Jan 2027, in the brand's own time zone. */
const rangeWords = (fromIso: string, toIso: string) => {
  const a = new Date(fromIso);
  const b = new Date(new Date(toIso).getTime() - 60_000);
  const day = (d: Date, withMonth: boolean) => fmtDate(d, { day: 'numeric', ...(withMonth ? { month: 'short' } : {}) }, 'en-GB');
  return a.toDateString() === b.toDateString() ? day(a, true) : `${day(a, a.getMonth() !== b.getMonth())} – ${day(b, true)}`;
};

/**
 * Brands: when a picked screen is full or closed on the chosen dates, the
 * nearest dates that work for every screen, and similar free screens nearby.
 */
export function SwapSuggestions({ screens, from, to, dailyHours, problem, onDates, onSwap }: {
  screens: string[]; from: string; to: string; dailyHours?: { start: string; end: string }; problem: string;
  onDates: (fromIso: string, toIso: string) => void; onSwap: (oldId: string, newId: string) => void;
}) {
  const [found, setFound] = useState<Swaps | null>(null);
  const [loading, setLoading] = useState(false);
  const key = `${screens.join(',')}|${from}|${to}|${dailyHours?.start ?? ''}|${dailyHours?.end ?? ''}`;
  useEffect(() => {
    setFound(null);
    if (!problem || !screens.length || !from || !to) return;
    let live = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      swapsFor({ screens, validFrom: fromDubai(from).toISOString(), validTo: fromDubai(to).toISOString(), dailyHours })
        .then((next) => { if (live) setFound(next); })
        .catch(() => { if (live) setFound(null); })
        .finally(() => { if (live) setLoading(false); });
    }, 300);
    return () => { live = false; window.clearTimeout(timer); };
  }, [key, problem]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!problem) return null;
  if (loading && !found) return <p className="text-[14px] text-muted-foreground" data-testid="swaps-loading">{t('Looking for other dates and screens…')}</p>;
  if (!found || found.fits || (!found.dates.length && !found.swaps.some((swap) => swap.options.length))) return null;
  return <div className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-3 sm:p-4" data-testid="swaps">
    {found.dates.length > 0 && <div>
      <b className="text-[15px]">{t('These dates work for every screen')}</b>
      <div className="mt-2 flex flex-wrap gap-2">{found.dates.map((date) => <button key={date.validFrom} type="button" className="flex min-h-11 min-w-0 flex-col items-start rounded-lg border border-border bg-card px-3 py-2 text-start text-[14px] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onDates(date.validFrom, date.validTo)} data-testid={`swap-date-${date.shiftDays}`}>
        <span className="font-semibold">{rangeWords(date.validFrom, date.validTo)}</span>
        <span className="text-[13px] font-normal text-muted-foreground">{tf(date.shiftDays > 0 ? '{days} later · {amount} in all' : '{days} earlier · {amount} in all', { days: Math.abs(date.shiftDays) === 1 ? t('1 day') : tf('{n} days', { n: Math.abs(date.shiftDays) }), amount: aed(date.totalAed, date.currency) })}</span>
      </button>)}</div>
    </div>}
    {found.swaps.filter((swap) => swap.options.length).map((swap) => <div key={swap.screenId} data-testid={`swap-screen-${swap.screenId}`}>
      <b className="text-[15px]">{tf('Or keep your dates and swap {screen}', { screen: placeName(swap.screenName, swap.screenNameAr) })}</b>
      <p className="text-[13px] text-muted-foreground">{swap.code === 'SCREEN_CLOSED' ? t('It is closed on some of those days.') : swap.code === 'SCREEN_FULL' ? t('It is fully booked on some of those days.') : swap.problem}</p>
      <ul className="mt-2 space-y-2">{swap.options.map((option) => <li key={option.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2">
        <div className="min-w-0 flex-1 basis-56">
          <div className="break-words text-[14px] font-semibold">{placeName(option.name, option.nameAr)} <span className="font-normal text-muted-foreground">· {placeName(option.area, option.areaAr)}</span></div>
          <div className="text-[13px] text-muted-foreground">{option.reasons.join(' · ')}</div>
        </div>
        <button type="button" className={primary} onClick={() => onSwap(swap.screenId, option.id)} data-testid={`swap-use-${option.id}`}>{t('Swap')}</button>
      </li>)}</ul>
    </div>)}
    <p className="text-[12px] text-muted-foreground">{t('Worked out by ORKIVA from free days, distance, price and views. Nothing changes until you press one.')}</p>
  </div>;
}

/** Brands: for the screens they picked, which days in a month every screen can take the ad. */
export function FreeDaysCalendar({ screens, start }: { screens: string[]; /** The booking's first day (YYYY-MM-DD...), so the calendar opens on its month. */ start?: string }) {
  const startMonth = /^\d{4}-\d{2}/.test(start ?? '') && start!.slice(0, 7) > new Date().toISOString().slice(0, 7) ? start!.slice(0, 7) : '';
  const [month, setMonth] = useState(startMonth);
  // A new start date in another month moves the calendar to it.
  useEffect(() => { setMonth(startMonth); }, [startMonth]);
  const key = screens.join(',');
  const [data, setData] = useState<{ month: string; today: string; days: FreeDay[] } | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!screens.length) { setData(null); return undefined; }
    let live = true;
    setProblem('');
    availability(screens, month || undefined).then((found) => { if (live) setData(found); }).catch((error) => { if (live) setProblem(errorText(error)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, month]);
  const [shownDay, setShownDay] = useState<FreeDay | null>(null);
  const fullDays = useMemo(() => (data?.days ?? []).filter((d) => d.state === 'full' || d.state === 'some').length, [data]);
  if (!screens.length) return null;
  return <details className="mt-4 rounded-xl border border-border p-3" data-testid="free-days">
    <summary className="cursor-pointer text-[14px] font-medium">{t('See which days are free')}{data && fullDays > 0 ? ` · ${tf('{n} busy days in {month}', { n: fullDays, month: monthTitle(data.month) })}` : ''}</summary>
    <Problem text={problem} />
    {!data ? (problem ? null : <div className="mt-3"><Loading /></div>) : <div className="mt-3">
      <MonthHead month={month || data.month} minMonth={data.today.slice(0, 7)} onMove={(next) => { setMonth(next); setShownDay(null); }} testId="free-days" />
      <Weekdays />
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: leadingBlanks(data.month) }, (_, i) => <div key={`b${i}`} />)}
        {data.days.map((day) => {
          const words = `${niceDate(day.date)}: ${day.state === 'past' ? t('passed') : day.state === 'free' ? t('free on every screen') : day.state === 'full' ? t('no picked screen is free') : tf('not free on {screens}', { screens: day.notFree.join(', ') })}`;
          return <button key={day.date} type="button" disabled={day.state === 'past'} onClick={() => setShownDay(day)} title={words} aria-label={words}
            data-tap="small" className={`flex aspect-square min-h-[38px] items-center justify-center rounded-lg border border-border text-[13px] font-medium tabular-nums ${freeTone[day.state]} ${shownDay?.date === day.date ? 'ring-2 ring-foreground/30' : ''}`} data-testid={`free-day-${day.date}`}>
            {Number(day.date.slice(8))}
          </button>;
        })}
      </div>
      <Legend items={[['bg-emerald-500/30', 'Free on every screen'], ['bg-amber-500/30', 'Some screens taken'], ['bg-destructive/25', 'None free']]} />
      {shownDay && shownDay.state !== 'past' && <p className="mt-2 text-[14px]" role="status" data-testid="free-day-detail">{niceDate(shownDay.date)}: {shownDay.state === 'free' ? t('every screen you picked is free.') : tf('not free on {screens}.', { screens: shownDay.notFree.join(', ') })}</p>}
    </div>}
  </details>;
}

// ------------------------------------------------------------------ brands: ask for a refund on a paid bill

const stateWords: Record<string, string> = { open: 'The ORKIVA team is checking your request', approved: 'Refund approved', refused: 'Refund not approved' };

/** Brands: on a paid bill, ask to cancel the ad or say it didn't play as booked. */
export function RefundBox({ row, requests, onChanged }: { row: InvoiceRow; requests: Array<Stored<RefundRequest>>; onChanged: () => void }) {
  const mine = requests.filter((request) => request.data.invoiceId === row.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const open = mine.find((request) => request.status === 'open');
  const [shown, setShown] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => { if (open) setSent(false); }, [open]);
  const [reason, setReason] = useState<RefundReason>('cancel');
  const [note, setNote] = useState('');
  const [estimate, setEstimate] = useState<RefundEstimate | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!shown) return undefined;
    let live = true;
    refundEstimate(row.id).then((found) => { if (live) { setEstimate(found); if (found.finished) setReason('not_shown'); } }).catch((error) => { if (live) setProblem(errorText(error)); });
    return () => { live = false; };
  }, [shown, row.id]);
  const send = async () => {
    setBusy(true); setProblem('');
    try { await requestRefund(row.id, { reason, note: note.trim() || undefined }); setShown(false); setNote(''); setSent(true); onChanged(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const money = row.data.currency;
  const fullyCredited = (row.data.credits ?? []).reduce((sum, credit) => sum + credit.totalAed, 0) >= row.data.totalAed - 0.005;
  const nothingLeft = estimate !== null && estimate.remaining <= 0;

  return <div className="mt-3" data-testid={`refund-${row.id}`}>
    {mine.slice(0, 2).map((request) => <div key={request.id} className={`mb-2 rounded-xl p-3 text-[14px] ${request.status === 'refused' ? 'bg-destructive/5' : request.status === 'approved' ? 'bg-emerald-500/5' : 'bg-amber-500/5'}`} data-testid={`refund-request-${request.id}`}>
      <b>{t(stateWords[request.status] ?? request.status)}</b>
      <div className="text-muted-foreground">{t(refundReasonWords[request.data.reason])}{request.data.suggestedAed !== null && request.status === 'open' ? ` · ${tf('about {amount}', { amount: aed(request.data.suggestedAed, money) })}` : ''}{request.data.decision?.amountAed ? ` · ${tf('{amount} on credit note {number}', { amount: aed(request.data.decision.amountAed, money), number: request.data.decision.creditNoteNumber ?? '' })}` : ''}</div>
      {request.data.decision?.note && <div className="mt-1">{request.status === 'refused' ? `${t('Why:')} ` : ''}{request.data.decision.note}</div>}
    </div>)}
    {!open && !shown && !sent && !fullyCredited && <button type="button" className={quiet} onClick={() => setShown(true)} data-testid={`refund-open-${row.id}`}>{t('Ask for a refund')}</button>}
    {sent && !open && <p role="status" className="text-[14px] text-muted-foreground">{t('Your request was sent.')}</p>}
    {shown && <div className="rounded-xl border border-border p-3" data-testid={`refund-form-${row.id}`}>
      <b className="text-[14px]">{t('Ask for a refund')}</b>
      {!estimate ? (problem ? null : <div className="mt-2"><Loading /></div>) : nothingLeft ? <p className="mt-1 text-[14px] text-muted-foreground">{t('Everything on this bill has already been given back.')}</p> : <>
        <fieldset className="mt-2 space-y-1.5 text-[14px]">
          <legend className="sr-only">{t('Why')}</legend>
          {(['cancel', 'not_shown', 'other'] as RefundReason[]).map((value) => <label key={value} className={`flex items-start gap-2 rounded-lg border p-2.5 ${reason === value ? 'border-primary bg-primary/5' : 'border-border'} ${value === 'cancel' && estimate.finished ? 'opacity-50' : 'cursor-pointer'}`}>
            <input type="radio" name={`reason-${row.id}`} className="mt-1" checked={reason === value} disabled={value === 'cancel' && estimate.finished} onChange={() => setReason(value)} data-testid={`refund-reason-${value}`} />
            <span className="min-w-0"><span className="font-medium">{t(refundReasonWords[value])}</span>
              {value === 'cancel' && <span className="block text-muted-foreground">{estimate.finished ? t('The ad has finished.') : estimate.beforeStart ? tf("It hasn't started, so all {amount} comes back and the screens are freed.", { amount: aed(estimate.suggestedAed, money) }) : tf('It stops on every screen and {amount} comes back for the whole days left.', { amount: aed(estimate.suggestedAed, money) })}</span>}
              {value === 'not_shown' && <span className="block text-muted-foreground">{t('The team checks the play records, then decides what comes back.')}</span>}
            </span>
          </label>)}
        </fieldset>
        <label className="mt-2 block"><span className={label}>{reason === 'cancel' ? t('Anything to add (optional)') : t('What went wrong, with the screens and dates')}</span>
          <textarea className={`${field} min-h-[80px]`} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`refund-note-${row.id}`} /></label>
        <p className="mt-1 text-[13px] text-muted-foreground">{t('The ORKIVA team checks each request. An approved refund comes back on a credit note to the way you paid.')}</p>
      </>}
      <Problem text={problem} />
      <div className="mt-3 flex flex-wrap gap-2">
        {estimate && !nothingLeft && <button type="button" className={primary} disabled={busy || (reason !== 'cancel' && note.trim().length < 10)} onClick={send} data-testid={`refund-send-${row.id}`}>{busy ? t('Sending…') : t('Send request')}</button>}
        <button type="button" className={quiet} onClick={() => { setShown(false); setProblem(''); }}>{t('Cancel')}</button>
      </div>
    </div>}
  </div>;
}

/** Loads the brand's refund requests once for the whole Bills page. */
export function useRefunds() {
  return useLoad(() => listRefunds());
}

// ------------------------------------------------------------------ team: decide refund requests

function RefundDecision({ request, onDone }: { request: Stored<RefundRequest>; onDone: () => void }) {
  const [amount, setAmount] = useState(request.data.suggestedAed !== null ? String(request.data.suggestedAed) : '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const money = request.data.currency;
  const decide = async (decision: 'approve' | 'refuse') => {
    setBusy(decision); setProblem('');
    try {
      await decideRefund(request.id, decision === 'approve' ? { decision, amountAed: Number(amount), note: note.trim() || undefined } : { decision, note: note.trim() });
      onDone();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  return <li className="border-t border-border py-3 text-[14px]" data-testid={`refund-decide-${request.id}`}>
    <div className="flex flex-wrap items-baseline justify-between gap-2"><b className="min-w-0 break-words">{request.data.brandName} · {request.data.title}</b><span className="text-muted-foreground">{tf('Invoice {number}', { number: request.data.invoiceNumber || shortInvoiceId(request.data.invoiceId) })}</span></div>
    <div className="text-muted-foreground">{t(refundReasonWords[request.data.reason])}{request.data.reason === 'cancel' ? `, ${request.data.beforeStart ? t('before the ad starts') : t('while it runs')}` : ''} · {tf('asked by {name}', { name: request.data.requestedBy })}</div>
    {request.data.note && <p className="mt-1 break-words">“{request.data.note}”</p>}
    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[160px_1fr]">
      <label className="min-w-0"><span className={label}>{tf('Give back ({currency})', { currency: money })}</span><input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid={`refund-amount-${request.id}`} /></label>
      <label className="min-w-0"><span className={label}>{t('Note for the brand (needed to refuse)')}</span><input className={field} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`refund-decide-note-${request.id}`} /></label>
    </div>
    {request.data.suggestedAed !== null && <p className="mt-1 text-[13px] text-muted-foreground">{request.data.reason === 'pulled'
      ? tf("Suggested {amount} for the days that didn't play. The ad has already stopped, and those days are already out of the owners' earnings.", { amount: aed(request.data.suggestedAed, money) })
      : tf("Suggested {amount}. Approving a cancel also stops the ad and takes the refunded days out of the owners' earnings.", { amount: aed(request.data.suggestedAed, money) })}</p>}
    <PlayCheck requestId={request.id} open={request.data.reason !== 'cancel' && request.data.reason !== 'pulled'} onUse={(value) => setAmount(String(value))} />
    <Problem text={problem} />
    <div className="mt-2 flex flex-wrap gap-2">
      <ConfirmStep tone="main" label={tf('Approve {amount}', { amount: Number(amount) > 0 ? aed(Number(amount), money) : '' })} busy={Boolean(busy)} disabled={!(Number(amount) > 0)} testId={`refund-approve-${request.id}`}
        question={tf("Give {amount} back to {name}? A credit note is issued, and it can't be undone here.", { amount: aed(Number(amount) || 0, money), name: request.data.brandName })} yes={t('Yes, approve it')} onYes={() => decide('approve')} />
      <button type="button" className={quiet} disabled={Boolean(busy) || note.trim().length < 5} onClick={() => decide('refuse')} data-testid={`refund-refuse-${request.id}`}>{busy === 'refuse' ? t('Refusing…') : t('Refuse')}</button>
    </div>
  </li>;
}

/** Team: what the screens' play records say about a refund request, with a suggested amount to use. */
function PlayCheck({ requestId, open, onUse }: { requestId: string; open: boolean; onUse: (amount: number) => void }) {
  const [shown, setShown] = useState(open);
  const [check, setCheck] = useState<RefundCheck | null>(null);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (!shown || check) return;
    let live = true;
    refundCheck(requestId).then((found) => { if (live) setCheck(found); }).catch((error: unknown) => { if (live) setProblem(errorText(error)); });
    return () => { live = false; };
  }, [shown, check, requestId]);
  if (!shown) return <button type="button" className="mt-2 text-[14px] font-medium text-primary hover:underline" onClick={() => setShown(true)} data-testid={`refund-check-open-${requestId}`}>{t('Check play records')}</button>;
  return <div className="mt-2 rounded-lg border border-border bg-muted/40 px-3 py-2" data-testid={`refund-check-${requestId}`}>
    <b className="text-[14px]">{t('Play records')}</b>
    <Problem text={problem} />
    {!check ? (problem ? null : <Loading />) : <>
      <p className="mt-0.5 text-[14px]">{check.summary}</p>
      <ul className="mt-1 space-y-1 text-[13px]">{check.screens.map((row) => <li key={row.screenId} className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="min-w-0 break-words"><span className="font-medium">{placeName(row.screenName, row.screenNameAr)}</span> <span className="text-muted-foreground">{row.note}{row.darkDays.length ? ` ${tf('No plays on {days}.', { days: row.darkDays.map(niceDate).join(', ') })}` : ''}{row.shortDays.length ? ` ${tf('Short on {days}.', { days: row.shortDays.map(niceDate).join(', ') })}` : ''}</span></span>
        {row.suggestedAed > 0 && <span className="shrink-0 font-medium">{aed(row.suggestedAed, check.currency)}</span>}
      </li>)}</ul>
      {check.suggestedAed > 0
        ? <div className="mt-2 flex flex-wrap items-center gap-2"><span className="text-[14px]">{t('Suggested from play records:')} <b>{aed(check.suggestedAed, check.currency)}</b></span><button type="button" className={quiet} onClick={() => onUse(check.suggestedAed)} data-testid={`refund-check-use-${requestId}`}>{t('Use this amount')}</button></div>
        : null}
      <p className="mt-1 text-[12px] text-muted-foreground">{t('A day with no plays counts in full and a day under half the usual plays counts as half, with service fee and VAT, up to what is left on the bill. You decide the amount.')}</p>
    </>}
  </div>;
}

/** Team: refund requests waiting for a decision, and the last few decided. */
export function RefundRequestsPanel() {
  const data = useLoad(() => listRefunds());
  const open = (data.data ?? []).filter((row) => row.status === 'open');
  const decided = (data.data ?? []).filter((row) => row.status !== 'open').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  return <section className="space-y-3" data-testid="refund-requests">
    <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">{t('Refund requests')}{open.length ? ` (${open.length})` : ''}</h2>
    <Problem text={data.error} onRetry={data.refresh} />
    {!data.data ? (data.error ? null : <Loading />) : <div className={card}>
      {open.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No refund requests waiting.')}</p> : <ul>{open.map((request) => <RefundDecision key={request.id} request={request} onDone={() => void data.refresh()} />)}</ul>}
      {decided.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-[14px] font-medium">{t('Recently decided')}</summary>
        <ul className="mt-1 text-[14px]">{decided.map((row) => <li key={row.id} className="flex flex-wrap justify-between gap-2 border-t border-border py-2"><span className="min-w-0">{row.data.brandName} · {row.data.title}</span><span className={row.status === 'approved' ? 'text-emerald-600' : 'text-muted-foreground'}>{row.status === 'approved' ? tf('Approved {amount}', { amount: aed(row.data.decision?.amountAed ?? 0, row.data.currency) }) : t('Refused')}</span></li>)}</ul>
      </details>}
    </div>}
  </section>;
}
