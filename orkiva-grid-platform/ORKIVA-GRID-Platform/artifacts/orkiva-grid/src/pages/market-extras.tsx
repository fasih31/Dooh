import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  aed, availability, BULK_TEMPLATE, bulkScreens, closeDays, decideRefund, listRefunds, openDays, refundEstimate, refundReasonWords, requestRefund, saveBlob, screenCalendar,
  type BulkResult, type FreeDay, type InvoiceRow, type RefundEstimate, type RefundReason, type RefundRequest, type ScreenCalendar, type Stored,
} from '@/lib/market-client';
import { card, field, label, Loading, primary, Problem, quiet, useLoad } from '@/pages/market';

const errorText = (problem: unknown) => (problem instanceof Error ? problem.message : 'Something went wrong');
/** A calendar date like 2027-01-20, shown as 20 Jan 2027. Dates here have no time, so they are read in UTC. */
const niceDate = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const monthTitle = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', month: 'long', year: 'numeric' });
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
    <button type="button" className="grid h-10 w-10 place-items-center rounded-lg border border-border hover:bg-muted disabled:opacity-40" aria-label="Previous month" disabled={Boolean(minMonth && month <= minMonth)} onClick={() => onMove(shiftMonth(month, -1))} data-testid={`${testId}-prev`}><ChevronLeft size={16} aria-hidden /></button>
    <b className="text-[15px]" aria-live="polite">{monthTitle(month)}</b>
    <button type="button" className="grid h-10 w-10 place-items-center rounded-lg border border-border hover:bg-muted" aria-label="Next month" onClick={() => onMove(shiftMonth(month, 1))} data-testid={`${testId}-next`}><ChevronRight size={16} aria-hidden /></button>
  </div>;
}

function Weekdays() {
  return <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[12px] font-medium text-muted-foreground" aria-hidden>{WEEKDAYS.map((name) => <div key={name}>{name.slice(0, 2)}</div>)}</div>;
}

function Legend({ items }: { items: Array<[string, string]> }) {
  return <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground">{items.map(([tone, words]) => <span key={words} className="flex items-center gap-1.5"><span className={`h-3 w-3 rounded ${tone}`} aria-hidden />{words}</span>)}</div>;
}

// ------------------------------------------------------------------ owners: many screens from one file

/** Owners: download the template, fill it in, check it, then add every screen in one go. */
export function BulkUpload({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [result, setResult] = useState<BulkResult | null>(null);
  const [busy, setBusy] = useState<'' | 'check' | 'add'>('');
  const [problem, setProblem] = useState('');

  const template = () => saveBlob(URL.createObjectURL(new Blob([BULK_TEMPLATE], { type: 'text/csv' })), 'orkiva-screens-template.csv');
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setResult(null); setProblem('');
    if (!file) return;
    if (file.size > 1_000_000) { setProblem('The file must be under 1 MB'); return; }
    if (!/\.(csv|txt)$/i.test(file.name)) { setProblem('Choose a CSV file. In Excel or Google Sheets, save or download it as CSV.'); return; }
    setFileName(file.name);
    setCsv(await file.text());
  };
  const run = async (dryRun: boolean) => {
    setBusy(dryRun ? 'check' : 'add'); setProblem('');
    try {
      const done = await bulkScreens(csv, dryRun);
      setResult(done);
      if (!dryRun && done.added.length) onAdded();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const keys = () => {
    if (!result) return;
    const lines = ['screen,player key', ...result.added.map((row) => `"${row.name.replace(/"/g, '""')}",${row.deviceKey}`)];
    saveBlob(URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv' })), 'orkiva-player-keys.csv');
  };
  const reset = () => { setCsv(''); setFileName(''); setResult(null); setProblem(''); };

  if (!open) return <button type="button" className={quiet} onClick={() => setOpen(true)} data-testid="bulk-open">Add many screens from a file</button>;

  if (result?.added.length) return <div className={`${card} border-emerald-500/40`} data-testid="bulk-added">
    <b className="text-[15px]">{result.added.length} screens added</b>
    <p className="mt-1 text-[14px] text-muted-foreground">Download the player keys now. Each key is shown once, and each screen's player needs its own.</p>
    <ul className="mt-3 max-h-64 space-y-1 overflow-y-auto text-[14px]">{result.added.map((row) => <li key={row.screenId} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-border py-1.5"><span className="font-medium">{row.name}</span><code className="break-all text-[13px] text-muted-foreground">{row.deviceKey}</code></li>)}</ul>
    <div className="mt-3 flex flex-wrap gap-2">
      <button type="button" className={primary} onClick={keys} data-testid="bulk-keys">Download keys</button>
      <button type="button" className={quiet} onClick={() => { reset(); setOpen(false); }}>Done</button>
    </div>
  </div>;

  const failing = result?.rows.filter((row) => row.problems.length) ?? [];
  return <div className={card} data-testid="bulk-upload">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><b className="text-[15px]">Add many screens from a file</b><p className="mt-1 text-[14px] text-muted-foreground">Fill in the template, one screen a row, up to 200. We check every row before adding any.</p></div>
      <button type="button" className="text-[14px] font-medium text-muted-foreground hover:text-foreground" onClick={() => { reset(); setOpen(false); }}>Close</button>
    </div>
    <ol className="mt-4 space-y-3 text-[14px]">
      <li className="flex flex-wrap items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-semibold">1</span><button type="button" className={quiet} onClick={template} data-testid="bulk-template">Download the template</button></li>
      <li className="flex flex-wrap items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-semibold">2</span>
        <label className={`${quiet} cursor-pointer focus-within:ring-2 focus-within:ring-primary/30`}><input type="file" accept=".csv,text/csv" className="sr-only" onChange={pick} data-testid="bulk-file" />{fileName ? 'Choose another file' : 'Choose your CSV'}</label>
        {fileName && <span className="min-w-0 break-all text-muted-foreground">{fileName}</span>}
      </li>
      <li className="flex flex-wrap items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-muted text-[12px] font-semibold">3</span><button type="button" className={primary} disabled={!csv || Boolean(busy)} onClick={() => run(true)} data-testid="bulk-check">{busy === 'check' ? 'Checking…' : 'Check file'}</button></li>
    </ol>
    <Problem text={problem} />
    {result && <div className="mt-4" data-testid="bulk-result">
      <p className={`text-[14px] font-medium ${result.ready ? 'text-emerald-600' : 'text-destructive'}`}>{result.ready ? `All ${result.rows.length} rows are ready.` : `${failing.length} of ${result.rows.length} rows need fixing. Fix them in the file and choose it again.`}</p>
      {result.ignored && <p className="mt-1 text-[13px] text-muted-foreground">{result.ignored}</p>}
      <ul className="mt-2 max-h-80 overflow-y-auto text-[14px]">{result.rows.map((row) => <li key={row.row} className="border-t border-border py-2" data-testid={`bulk-row-${row.row}`}>
        <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-muted-foreground">Row {row.row}</span><b className="min-w-0 break-words">{row.name || 'No name'}</b>{row.area && <span className="text-muted-foreground">· {row.area}</span>}
          <span className={`ml-auto text-[13px] font-medium ${row.problems.length ? 'text-destructive' : 'text-emerald-600'}`}>{row.problems.length ? 'Needs fixing' : 'Ready'}</span></div>
        {row.problems.map((text) => <div key={text} className="mt-0.5 text-destructive">{text}</div>)}
        {row.warnings.map((text) => <div key={text} className="mt-0.5 text-amber-600">{text}</div>)}
      </li>)}</ul>
      {result.ready && <button type="button" className={`${primary} mt-3`} disabled={Boolean(busy)} onClick={() => run(false)} data-testid="bulk-add">{busy === 'add' ? 'Adding…' : `Add ${result.rows.length} screens`}</button>}
    </div>}
  </div>;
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
      setMessage(`Closed ${to && to !== from ? `${niceDate(from)} to ${niceDate(to)}` : niceDate(from)}. Brands can't book those days.`);
      setFrom(''); setTo(''); setNote('');
      await data.refresh();
    } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const reopen = async (blockId: string) => {
    setBusy(blockId); setProblem(''); setMessage('');
    try { await openDays(screenId, blockId); setMessage('Those days are open for bookings again.'); await data.refresh(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(''); }
  };
  const inRange = (date: string) => Boolean(from && (date === from || (to && date >= from && date <= to)));

  return <div className="mt-3" data-testid={`calendar-${screenId}`}>
    <Problem text={data.error} onRetry={data.refresh} />
    {!view ? (data.error ? null : <Loading />) : <>
      <MonthHead month={shown} minMonth={view.today.slice(0, 7)} onMove={setMonth} testId={`calendar-${screenId}`} />
      <Weekdays />
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: leadingBlanks(view.month) }, (_, i) => <div key={`b${i}`} />)}
        {view.days.map((day) => {
          const picked = inRange(day.date);
          const tone = day.closed ? 'bg-muted text-muted-foreground line-through' : day.full ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400' : day.booked ? 'bg-primary/10 text-primary' : 'bg-card';
          const words = `${niceDate(day.date)}: ${day.closed ? `closed${day.closed.note ? `, ${day.closed.note}` : ''}` : day.full ? 'full' : day.booked ? `${day.booked} of ${view.slots} slots booked` : 'free'}`;
          return <button key={day.date} type="button" disabled={day.past || !canClose || Boolean(day.closed)} onClick={() => pickDay(day.date)} title={words} aria-label={words} aria-pressed={picked}
            className={`flex aspect-square min-h-[38px] flex-col items-center justify-center rounded-lg border text-[13px] tabular-nums transition disabled:cursor-default ${day.past ? 'opacity-40' : ''} ${picked ? 'border-foreground ring-2 ring-foreground/30' : 'border-border'} ${tone}`}
            data-testid={`calendar-day-${day.date}`}>
            <span className="font-medium">{Number(day.date.slice(8))}</span>
            {!day.closed && day.booked > 0 && <span className="text-[10px] leading-none">{day.booked}/{view.slots}</span>}
          </button>;
        })}
      </div>
      <Legend items={[['border border-border bg-card', 'Free'], ['bg-primary/20', 'Some slots booked'], ['bg-amber-500/30', 'Full'], ['bg-muted', 'Closed']]} />
      {canClose && <div className="mt-4 rounded-xl border border-border p-3">
        <b className="text-[14px]">Close days</b>
        <p className="mt-0.5 text-[13px] text-muted-foreground">Tap the first and last day above, or pick them here. Days already booked can't be closed.</p>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="min-w-0"><span className={label}>First day</span><input className={field} type="date" min={view.today} value={from} onChange={(e) => setFrom(e.target.value)} data-testid={`close-from-${screenId}`} /></label>
          <label className="min-w-0"><span className={label}>Last day</span><input className={field} type="date" min={from || view.today} value={to} onChange={(e) => setTo(e.target.value)} data-testid={`close-to-${screenId}`} /></label>
          <label className="min-w-0"><span className={label}>Why (only you and ORKIVA see this)</span><input className={field} maxLength={120} placeholder="e.g. Mall maintenance" value={note} onChange={(e) => setNote(e.target.value)} data-testid={`close-note-${screenId}`} /></label>
        </div>
        <button type="button" className={`${primary} mt-3`} disabled={!from || busy === 'close'} onClick={close} data-testid={`close-days-${screenId}`}>{busy === 'close' ? 'Closing…' : 'Close these days'}</button>
      </div>}
      <Problem text={problem} />
      {message && <p className="mt-2 text-[14px] text-emerald-600" role="status">{message}</p>}
      {view.blocks.length > 0 && <div className="mt-3">
        <b className="text-[14px]">Closed days coming up</b>
        <ul className="mt-1 text-[14px]">{view.blocks.map((block) => <li key={block.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-2" data-testid={`block-${block.id}`}>
          <span className="min-w-0">{block.from === block.to ? niceDate(block.from) : `${niceDate(block.from)} to ${niceDate(block.to)}`}{block.note && <span className="text-muted-foreground"> · {block.note}</span>}</span>
          {canClose && <button type="button" className={quiet} disabled={busy === block.id} onClick={() => reopen(block.id)}>{busy === block.id ? 'Opening…' : 'Open again'}</button>}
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

/** Brands: for the screens they picked, which days in a month every screen can take the ad. */
export function FreeDaysCalendar({ screens }: { screens: string[] }) {
  const [month, setMonth] = useState('');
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
    <summary className="cursor-pointer text-[14px] font-medium">See which days are free{data && fullDays > 0 ? ` · ${fullDays} busy days in ${monthTitle(data.month)}` : ''}</summary>
    <Problem text={problem} />
    {!data ? (problem ? null : <div className="mt-3"><Loading /></div>) : <div className="mt-3">
      <MonthHead month={month || data.month} minMonth={data.today.slice(0, 7)} onMove={(next) => { setMonth(next); setShownDay(null); }} testId="free-days" />
      <Weekdays />
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: leadingBlanks(data.month) }, (_, i) => <div key={`b${i}`} />)}
        {data.days.map((day) => {
          const words = `${niceDate(day.date)}: ${day.state === 'past' ? 'passed' : day.state === 'free' ? 'free on every screen' : day.state === 'full' ? 'no picked screen is free' : `not free on ${day.notFree.join(', ')}`}`;
          return <button key={day.date} type="button" disabled={day.state === 'past'} onClick={() => setShownDay(day)} title={words} aria-label={words}
            className={`flex aspect-square min-h-[36px] items-center justify-center rounded-lg border border-border text-[13px] font-medium tabular-nums ${freeTone[day.state]} ${shownDay?.date === day.date ? 'ring-2 ring-foreground/30' : ''}`} data-testid={`free-day-${day.date}`}>
            {Number(day.date.slice(8))}
          </button>;
        })}
      </div>
      <Legend items={[['bg-emerald-500/30', 'Free on every screen'], ['bg-amber-500/30', 'Some screens taken'], ['bg-destructive/25', 'None free']]} />
      {shownDay && shownDay.state !== 'past' && <p className="mt-2 text-[14px]" role="status" data-testid="free-day-detail">{niceDate(shownDay.date)}: {shownDay.state === 'free' ? 'every screen you picked is free.' : `not free on ${shownDay.notFree.join(', ')}.`}</p>}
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
    try { await requestRefund(row.id, { reason, note: note.trim() || undefined }); setShown(false); setNote(''); onChanged(); } catch (error) { setProblem(errorText(error)); } finally { setBusy(false); }
  };
  const money = row.data.currency;
  const fullyCredited = (row.data.credits ?? []).reduce((sum, credit) => sum + credit.totalAed, 0) >= row.data.totalAed - 0.005;
  const nothingLeft = estimate !== null && estimate.remaining <= 0;

  return <div className="mt-3" data-testid={`refund-${row.id}`}>
    {mine.slice(0, 2).map((request) => <div key={request.id} className={`mb-2 rounded-xl p-3 text-[14px] ${request.status === 'refused' ? 'bg-destructive/5' : request.status === 'approved' ? 'bg-emerald-500/5' : 'bg-amber-500/5'}`} data-testid={`refund-request-${request.id}`}>
      <b>{stateWords[request.status] ?? request.status}</b>
      <div className="text-muted-foreground">{refundReasonWords[request.data.reason]}{request.data.suggestedAed !== null && request.status === 'open' ? ` · about ${aed(request.data.suggestedAed, money)}` : ''}{request.data.decision?.amountAed ? ` · ${aed(request.data.decision.amountAed, money)} on credit note ${request.data.decision.creditNoteNumber ?? ''}` : ''}</div>
      {request.data.decision?.note && <div className="mt-1">{request.status === 'refused' ? 'Why: ' : ''}{request.data.decision.note}</div>}
    </div>)}
    {!open && !shown && !fullyCredited && <button type="button" className={quiet} onClick={() => setShown(true)} data-testid={`refund-open-${row.id}`}>Ask for a refund</button>}
    {shown && <div className="rounded-xl border border-border p-3" data-testid={`refund-form-${row.id}`}>
      <b className="text-[14px]">Ask for a refund</b>
      {!estimate ? (problem ? null : <div className="mt-2"><Loading /></div>) : nothingLeft ? <p className="mt-1 text-[14px] text-muted-foreground">Everything on this bill has already been given back.</p> : <>
        <fieldset className="mt-2 space-y-1.5 text-[14px]">
          <legend className="sr-only">Why</legend>
          {(['cancel', 'not_shown', 'other'] as RefundReason[]).map((value) => <label key={value} className={`flex items-start gap-2 rounded-lg border p-2.5 ${reason === value ? 'border-primary bg-primary/5' : 'border-border'} ${value === 'cancel' && estimate.finished ? 'opacity-50' : 'cursor-pointer'}`}>
            <input type="radio" name={`reason-${row.id}`} className="mt-1" checked={reason === value} disabled={value === 'cancel' && estimate.finished} onChange={() => setReason(value)} data-testid={`refund-reason-${value}`} />
            <span className="min-w-0"><span className="font-medium">{refundReasonWords[value]}</span>
              {value === 'cancel' && <span className="block text-muted-foreground">{estimate.finished ? 'The ad has finished.' : estimate.beforeStart ? `It hasn't started, so all ${aed(estimate.suggestedAed, money)} comes back and the screens are freed.` : `It stops on every screen and ${aed(estimate.suggestedAed, money)} comes back for the whole days left.`}</span>}
              {value === 'not_shown' && <span className="block text-muted-foreground">The team checks the play records, then decides what comes back.</span>}
            </span>
          </label>)}
        </fieldset>
        <label className="mt-2 block"><span className={label}>{reason === 'cancel' ? 'Anything to add (optional)' : 'What went wrong, with the screens and dates'}</span>
          <textarea className={`${field} min-h-[80px]`} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`refund-note-${row.id}`} /></label>
        <p className="mt-1 text-[13px] text-muted-foreground">The ORKIVA team checks each request. An approved refund comes back on a credit note to the way you paid.</p>
      </>}
      <Problem text={problem} />
      <div className="mt-3 flex flex-wrap gap-2">
        {estimate && !nothingLeft && <button type="button" className={primary} disabled={busy || (reason !== 'cancel' && note.trim().length < 10)} onClick={send} data-testid={`refund-send-${row.id}`}>{busy ? 'Sending…' : 'Send request'}</button>}
        <button type="button" className={quiet} onClick={() => { setShown(false); setProblem(''); }}>Cancel</button>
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
    <div className="flex flex-wrap items-baseline justify-between gap-2"><b className="min-w-0 break-words">{request.data.brandName} · {request.data.title}</b><span className="text-muted-foreground">{request.data.invoiceNumber ?? request.data.invoiceId}</span></div>
    <div className="text-muted-foreground">{refundReasonWords[request.data.reason]}{request.data.reason === 'cancel' ? (request.data.beforeStart ? ', before the ad starts' : ', while it runs') : ''} · asked by {request.data.requestedBy}</div>
    {request.data.note && <p className="mt-1 break-words">“{request.data.note}”</p>}
    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[160px_1fr]">
      <label className="min-w-0"><span className={label}>Give back ({money})</span><input className={field} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid={`refund-amount-${request.id}`} /></label>
      <label className="min-w-0"><span className={label}>Note for the brand (needed to refuse)</span><input className={field} maxLength={400} value={note} onChange={(e) => setNote(e.target.value)} data-testid={`refund-decide-note-${request.id}`} /></label>
    </div>
    {request.data.suggestedAed !== null && <p className="mt-1 text-[13px] text-muted-foreground">Suggested {aed(request.data.suggestedAed, money)}. Approving a cancel also stops the ad and takes the refunded days out of the owners' earnings.</p>}
    <Problem text={problem} />
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className={primary} disabled={Boolean(busy) || !(Number(amount) > 0)} onClick={() => decide('approve')} data-testid={`refund-approve-${request.id}`}>{busy === 'approve' ? 'Approving…' : `Approve ${Number(amount) > 0 ? aed(Number(amount), money) : ''}`}</button>
      <button type="button" className={quiet} disabled={Boolean(busy) || note.trim().length < 5} onClick={() => decide('refuse')} data-testid={`refund-refuse-${request.id}`}>{busy === 'refuse' ? 'Refusing…' : 'Refuse'}</button>
    </div>
  </li>;
}

/** Team: refund requests waiting for a decision, and the last few decided. */
export function RefundRequestsPanel() {
  const data = useLoad(() => listRefunds());
  const open = (data.data ?? []).filter((row) => row.status === 'open');
  const decided = (data.data ?? []).filter((row) => row.status !== 'open').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
  return <section className="space-y-3" data-testid="refund-requests">
    <h2 className="pt-4 text-[20px] font-semibold tracking-[-.02em]">Refund requests{open.length ? ` (${open.length})` : ''}</h2>
    <Problem text={data.error} onRetry={data.refresh} />
    {!data.data ? (data.error ? null : <Loading />) : <div className={card}>
      {open.length === 0 ? <p className="text-[14px] text-muted-foreground">No refund requests waiting.</p> : <ul>{open.map((request) => <RefundDecision key={request.id} request={request} onDone={() => void data.refresh()} />)}</ul>}
      {decided.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-[14px] font-medium">Recently decided</summary>
        <ul className="mt-1 text-[14px]">{decided.map((row) => <li key={row.id} className="flex flex-wrap justify-between gap-2 border-t border-border py-2"><span className="min-w-0">{row.data.brandName} · {row.data.title}</span><span className={row.status === 'approved' ? 'text-emerald-600' : 'text-muted-foreground'}>{row.status === 'approved' ? `Approved ${aed(row.data.decision?.amountAed ?? 0, row.data.currency)}` : 'Refused'}</span></li>)}</ul>
      </details>}
    </div>}
  </section>;
}
