import { dubaiInput, fromDubai } from '@/lib/booking-time';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link } from 'wouter';
import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, Upload } from 'lucide-react';
import { card, danger, field, h2Class, label, Loading, Page, primary, Problem, quiet } from '@/components/app-ui';
import { Fold } from '@/components/fold';
import {
  getLedger, getOverview, getToday, issueApproval, listCreatives, pullApproval, registerScreen, uploadCreative, verifyLedger,
  type ApprovalView, type ChainCheck, type CreativeSummary, type LedgerEntry, type Overview, type ReviewerToday, type ScreenView,
} from '@/lib/governance-client';
import { t, tf } from '@/lib/site-lang';
import { fmtDateTime } from '@/lib/dates';
import { builtInArabic, placeLine, placeList, placeName } from '@/lib/place-names';
import { countryNameOf } from '@/lib/countries';
import { reviewerWords } from '@/lib/approval-authority';
import { isReviewOff, ReviewOffNotice } from '@/components/review-off';

/**
 * Screen governance console. The regulator approves ads for screens, signs
 * each approval, can pull an ad off every screen at once, and sees what each
 * screen actually played. Screen owners see what played on their own
 * screens ("Play record"). ORKIVA staff can watch but cannot approve or pull.
 */

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const when = (iso: string | null) => (iso ? fmtDateTime(iso, { timeZone: 'Asia/Dubai', dateStyle: 'medium', timeStyle: 'short' }, 'en-GB') : '—');
/** A permit's last day (yyyy-mm-dd) as people read it: 31 Dec 2027. */
const ymd = (value?: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? fmtDateTime(`${value}T12:00:00Z`, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB') : value ?? '');
const localInput = dubaiInput;

export function RegulatorConsole() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [error, setError] = useState('');

  const running = useRef(false);
  const refresh = useCallback(async () => {
    // A slow answer is waited for: rounds never pile up behind a sleeping server.
    if (running.current) return;
    running.current = true;
    try {
      const [next, record] = await Promise.all([getOverview(), getLedger()]);
      setOverview(next);
      setLedger(record.entries);
      setError('');
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : t('The console could not load'));
    } finally { running.current = false; }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const titles = useMemo(() => new Map((overview?.approvals ?? []).map((a) => [a.tid, a.claims.title])), [overview]);
  const screenNames = useMemo(() => new Map((overview?.screens ?? []).map((s) => [s.id, placeName(s.name, s.nameAr)])), [overview]);

  // The reviewer's page shows the record closed; an owner comes here for the record itself.
  const [recordOpen, setRecordOpen] = useState<boolean | null>(null);
  const toRecord = (event: MouseEvent) => {
    event.preventDefault();
    setRecordOpen(true);
    window.requestAnimationFrame(() => document.getElementById('play-record')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  if (!overview) return <Page testId="regulator-console" title={t('Live view')}>{isReviewOff(error) ? <ReviewOffNotice /> : error ? <Problem text={t(error)} onRetry={refresh} /> : <Loading />}</Page>;
  const { viewer } = overview;
  // Owners and brands come here from "Play record" in their menu. Owners add screens under Your screens, where price and permit are.
  const ownerView = !viewer.canApprove && !viewer.seesAllScreens;
  const record = <LedgerPanel entries={ledger} titles={titles} screenNames={screenNames} canVerify={viewer.seesAllScreens} signed={tf('Stamp {kid}', { kid: overview.signingKey.kid })} open={recordOpen ?? ownerView} onToggle={setRecordOpen} />;

  return <Page testId="regulator-console" title={viewer.canApprove ? t('Live view') : ownerView ? t('Play record') : t('All screens')}
    intro={viewer.canApprove ? undefined : ownerView ? t('What played on your screens, when, and the approval behind each play.') : t(reviewerWords('Every screen, approval and play. Only the government reviewer approves.'))}>
    {overview.signingKey.temporary && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[14px] text-amber-800 dark:text-amber-300">{t('Temporary key: approvals stop verifying when the server restarts')}</p>}
    <Problem text={t(error)} onRetry={refresh} />
    {viewer.canApprove && <TodayPanel onRecord={toRecord} />}
    {ownerView && record}
    <ScreensPanel screens={overview.screens} titles={titles} showOwner={!ownerView} />
    <ApprovalsPanel approvals={overview.approvals} screenNames={screenNames} canPull={viewer.canApprove} onDone={refresh} />
    {!ownerView && record}
    {/* What is live and on record comes first; the two forms wait behind a line each. */}
    {viewer.canApprove && <section className="space-y-3" data-testid="regulator-tools">
      <h2 className={h2Class}>{t('Other tools')}</h2>
      <div className={`${card} divide-y divide-border !py-1`}>
        <Fold title={t('Register a screen')} testId="fold-register"><RegisterScreen onDone={refresh} /></Fold>
        <Fold title={t('Approve a file directly')} testId="fold-approve"><ApprovePanel screens={overview.screens} onDone={refresh} /></Fold>
      </div>
    </section>}
  </Page>;
}

/**
 * "Today" for the reviewer: four counts, each one tap from the page that holds them.
 * Counts are the reviewer's own countries only, and a country on ORKIVA Verification has no government queue.
 */
function TodayPanel({ onRecord }: { onRecord: (event: MouseEvent) => void }) {
  const [today, setToday] = useState<ReviewerToday | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => getToday().then((next) => { setToday(next); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);
  const tiles: Array<{ id: string; label: string; count: number | undefined; action: string; href: string; warn?: boolean; onClick?: (event: MouseEvent) => void }> = [
    { id: 'ads', label: t('Ads waiting for approval'), count: today?.adsWaiting, action: t('See ads'), href: '/approvals-queue' },
    { id: 'permits', label: t('Permits waiting'), count: today?.permitsWaiting, action: t('Check permits'), href: '/approvals-queue#permits' },
    { id: 'alerts', label: t('Screens with alerts'), count: today?.screensWithAlerts, action: t('See screens'), href: '/screen-health', warn: true },
    { id: 'plays', label: t('Plays without an approval, last 24 hours'), count: today?.playsWithoutApproval, action: t('See plays'), href: '#play-record', warn: true, onClick: onRecord },
  ];
  const where = today?.countries.length ? placeList(today.countries.map((code) => countryNameOf(code))) : '';
  return <section className="space-y-3" aria-labelledby="today-title" data-testid="regulator-today">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 id="today-title" className={h2Class}>{t('Today')}</h2>{where && <p className="text-[14px] text-muted-foreground" data-testid="today-countries">{where}</p>}</div>
      {today && today.adsWaiting > 0 && <Link href="/approvals-queue" className={`${primary} max-sm:w-full`} data-testid="button-review-next">{t('Review next ad')}</Link>}
    </div>
    {failed && !today ? <Problem text={t("Today's counts could not load.")} onRetry={load} />
      : <ul className={`${card} grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4`} data-testid="today-tiles">
        {tiles.map((tile) => {
          const some = Boolean(tile.count);
          const body = <>
            <span className="block text-[13px] leading-5 text-muted-foreground">{tile.label}</span>
            <span className={`mt-auto block pt-1 text-[24px] font-semibold leading-tight tracking-[-.025em] tabular-nums ${some ? (tile.warn ? 'text-amber-700 dark:text-amber-400' : '') : 'text-muted-foreground'}`} data-testid={`today-count-${tile.id}`}>{tile.count ?? <Loader2 size={18} className="animate-spin text-muted-foreground" aria-label={t('Loading…')} />}</span>
            {/* A count of nothing leads nowhere, so only the others say where they go. */}
            {some && <span className="mt-1 block text-[13px] font-medium text-primary">{tile.action}</span>}
          </>;
          const box = 'flex h-full min-h-[72px] flex-col rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
          return <li key={tile.id} className="min-w-0">{!some ? <div className={box} data-testid={`today-${tile.id}`}>{body}</div>
            : tile.onClick ? <a href={tile.href} onClick={tile.onClick} className={box} data-testid={`today-${tile.id}`}>{body}</a>
              : <Link href={tile.href} className={box} data-testid={`today-${tile.id}`}>{body}</Link>}</li>;
        })}
      </ul>}
    {today && today.orkivaCountries.length > 0 && <p className="text-[14px] text-muted-foreground" data-testid="today-orkiva-note">{tf('{countries}: ORKIVA Verification reviews ads and permits there, so nothing waits for you from there.', { countries: placeList(today.orkivaCountries.map((code) => countryNameOf(code))) })}</p>}
  </section>;
}

/** A screen without a valid permit: a permit sent and waiting for a check reads as such, not as "None". */
function PermitGap({ status }: { status: ScreenView['permitStatus'] }) {
  if (status === 'unchecked') return <span className="font-semibold text-amber-600">{t('Being checked')}</span>;
  return <span className="font-semibold text-destructive">{status === 'expired' ? t('Expired') : status === 'refused' ? t('Refused') : t('None')}</span>;
}

/** A zero as a faint dash; read aloud, it is still a zero. */
const NoneYet = () => <><span aria-hidden className="text-muted-foreground/50">–</span><span className="sr-only">0</span></>;

/** Connection, in words and colour that match Screen health: a screen that never connected needs fixing. */
function Connection({ screen }: { screen: ScreenView }) {
  if (screen.liveConnection) return <span className="text-emerald-700 dark:text-emerald-400">● {t('Live link')}</span>;
  if (screen.online) return <span className="text-emerald-700 dark:text-emerald-400">● {t('Online')}</span>;
  return screen.lastSeenAt
    ? <span className="text-amber-700 dark:text-amber-400">○ {tf('Offline, last seen {when}', { when: when(screen.lastSeenAt) })}</span>
    : <span className="font-medium text-destructive">○ {t('Never connected')}</span>;
}

function ScreensPanel({ screens, titles, showOwner }: { screens: ScreenView[]; titles: Map<string, string>; showOwner: boolean }) {
  const [all, setAll] = useState(false);
  const shown = all ? screens : screens.slice(0, 10);
  return <section className="space-y-3">
    <h2 className={h2Class}>{tf('Screens ({n})', { n: screens.length })}</h2>
    {screens.length === 0 ? <div className={card}><p className="text-[14px] text-muted-foreground">{t('No screens registered yet.')}</p></div> : <div className={`${card} !py-1`}>
    <ul className="divide-y divide-border md:hidden" data-testid="screen-cards">{shown.map((screen) => <li key={screen.id} className="py-3 text-[14px]" data-testid={`screen-card-${screen.id}`}>
      <div className="font-semibold">{placeName(screen.name, screen.nameAr)}</div>
      <div className="text-[13px] text-muted-foreground">{placeLine([screen.area, screen.areaAr], [screen.venue, screen.venueAr])}</div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
        {showOwner && <><dt className="text-muted-foreground">{t('Owner')}</dt><dd className="min-w-0 break-words">{screen.ownerOrganizationName}</dd></>}
        <dt className="text-muted-foreground">{t('Permit')}</dt><dd className="min-w-0 break-words">{screen.permitStatus === 'valid' ? <>{screen.permitRef} <span className="text-muted-foreground">{t('to')} {ymd(screen.permitExpiresOn)}</span></> : <PermitGap status={screen.permitStatus} />}</dd>
        <dt className="text-muted-foreground">{t('Status')}</dt><dd className="min-w-0"><Connection screen={screen} />{screen.lastReport?.canVerify === false && <div className="font-semibold text-destructive">{t('Cannot check approvals')}</div>}</dd>
        <dt className="text-muted-foreground">{t('Approved ads')}</dt><dd>{screen.activeApprovals || <NoneYet />}</dd>
        {/* An offline screen plays nothing, so the line shows only while it is connected. */}
        {screen.online && <><dt className="text-muted-foreground">{t('Playing now')}</dt><dd className="min-w-0 break-words">{screen.lastReport?.playingTid ? titles.get(screen.lastReport.playingTid) ?? t('An approved ad') : t('Nothing playing')}</dd></>}
      </dl>
    </li>)}</ul>
    <div className="hidden overflow-x-auto py-2 md:block">
      <table className="w-full min-w-[640px] text-start text-[13px] [&_th]:text-start">
        <thead className="text-[13px] text-muted-foreground"><tr><th className="py-1.5 pe-3">{t('Screen')}</th>{showOwner && <th className="pe-3">{t('Owner')}</th>}<th className="pe-3">{t('Permit')}</th><th className="pe-3">{t('Status')}</th><th className="pe-3">{t('Approved ads')}</th><th>{t('Playing now')}</th></tr></thead>
        <tbody>{shown.map((screen) => <tr key={screen.id} className="border-t border-border" data-testid={`screen-row-${screen.id}`}>
          <td className="py-2 pe-3"><div className="font-semibold">{placeName(screen.name, screen.nameAr)}</div><div className="text-[13px] text-muted-foreground">{placeLine([screen.area, screen.areaAr], [screen.venue, screen.venueAr])}</div></td>
          {showOwner && <td className="pe-3">{screen.ownerOrganizationName}</td>}
          <td className="pe-3">{screen.permitStatus === 'valid' ? <span>{screen.permitRef}<br /><span className="text-[13px] text-muted-foreground">{t('to')} {ymd(screen.permitExpiresOn)}</span></span> : <PermitGap status={screen.permitStatus} />}</td>
          <td className="pe-3"><Connection screen={screen} />
            {screen.lastReport?.canVerify === false && <div className="text-[13px] font-semibold text-destructive">{t('Cannot check approvals')}</div>}</td>
          <td className="pe-3">{screen.activeApprovals || <NoneYet />}</td>
          <td>{screen.online ? (screen.lastReport?.playingTid ? titles.get(screen.lastReport.playingTid) ?? t('An approved ad') : <span className="text-muted-foreground">{t('Nothing playing')}</span>) : <span className="text-muted-foreground">{t('Offline')}</span>}</td>
        </tr>)}</tbody>
      </table>
    </div></div>}
    {screens.length > shown.length && <button type="button" className={quiet} onClick={() => setAll(true)}>{tf('Show all {n} screens', { n: screens.length })}</button>}
  </section>;
}

function RegisterScreen({ onDone }: { onDone: () => Promise<void> }) {
  const uid = useId();
  const [form, setForm] = useState({ name: '', area: '', venue: 'Outdoor', permitRef: '', permitExpiresOn: '', ownerOrganizationName: '', nameAr: '', areaAr: '', venueAr: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [issued, setIssued] = useState<{ name: string; key: string } | null>(null);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: event.target.value });

  const submit = async () => {
    setBusy(true); setError('');
    try {
      const result = await registerScreen({ ...form, permitRef: form.permitRef || undefined, permitExpiresOn: form.permitExpiresOn || undefined, ownerOrganizationName: form.ownerOrganizationName || undefined,
        nameAr: form.nameAr.trim() || undefined, areaAr: form.areaAr.trim() || undefined, venueAr: form.venueAr.trim() || undefined });
      setIssued({ name: result.screen.name, key: result.deviceKey });
      setForm({ name: '', area: '', venue: 'Outdoor', permitRef: '', permitExpiresOn: '', ownerOrganizationName: '', nameAr: '', areaAr: '', venueAr: '' });
      await onDone();
    } catch (problem) { setError(problem instanceof Error ? problem.message : t('The screen could not be registered')); }
    finally { setBusy(false); }
  };

  const box = (key: keyof typeof form, name: string, more: React.InputHTMLAttributes<HTMLInputElement> & { 'data-testid'?: string } = {}) => <div>
    <label htmlFor={`${uid}-${key}`} className={label}>{name}</label>
    <input id={`${uid}-${key}`} className={field} value={form[key]} onChange={set(key)} {...more} />
  </div>;
  const arabic = { dir: 'rtl', lang: 'ar', maxLength: 120 } as const;
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
      {box('name', t('Screen name'), { required: true, 'data-testid': 'input-screen-name' })}
      {box('area', t('Area, e.g. Dubai Marina'), { required: true, 'data-testid': 'input-screen-area' })}
      {box('venue', t('Venue type'))}
      {box('nameAr', t('Arabic name (optional)'), { ...arabic, 'data-testid': 'input-screen-name-ar' })}
      {box('areaAr', t('Arabic area (optional)'), { ...arabic, placeholder: builtInArabic(form.area), 'data-testid': 'input-screen-area-ar' })}
      {box('venueAr', t('Arabic address or venue (optional)'), { ...arabic, 'data-testid': 'input-screen-venue-ar' })}
      {box('permitRef', t('Permit number'), { 'data-testid': 'input-permit-ref' })}
      {box('permitExpiresOn', t('Permit expires'), { type: 'date', 'data-testid': 'input-permit-expiry' })}
      {box('ownerOrganizationName', t('Owner company (if not you)'))}
    </div>
    <Problem text={error} />
    <button disabled={busy || !form.name.trim() || !form.area.trim()} className={quiet} data-testid="button-register-screen">{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{t('Register')}</button>
    {issued && <div className="rounded-lg bg-amber-500/10 p-3 text-[14px]" data-testid="device-key-panel">
      <div className="font-semibold">{tf('Player key for {name}', { name: issued.name })}</div>
      <p className="mt-1 text-muted-foreground">{t('This key is shown only once. Open')} <span className="">/screen-player</span> {t('on the screen and paste it there. Anyone with the key can report plays as this screen, so keep it on the device.')}</p>
      <div className="mt-2 flex gap-2"><code className="flex-1 break-all rounded bg-secondary px-2 py-1.5 text-[13px]" data-testid="device-key">{issued.key}</code>
        <button type="button" onClick={() => void navigator.clipboard?.writeText(issued.key)} className={quiet}>{t('Copy')}</button></div>
      <button type="button" onClick={() => setIssued(null)} className={`${quiet} mt-2`}>{t("I've saved it")}</button>
    </div>}
  </form>;
}

function ApprovePanel({ screens, onDone }: { screens: ScreenView[]; onDone: () => Promise<void> }) {
  const uid = useId();
  const [creatives, setCreatives] = useState<CreativeSummary[]>([]);
  const [title, setTitle] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [creativeId, setCreativeId] = useState('');
  const [chosen, setChosen] = useState<string[]>([]);
  const [from, setFrom] = useState(() => localInput(new Date()));
  const [to, setTo] = useState(() => localInput(new Date(Date.now() + 14 * 86_400_000)));
  const [hours, setHours] = useState({ on: false, start: '07:00', end: '23:00' });
  const [permitRef, setPermitRef] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const eligible = screens.filter((screen) => screen.permitStatus === 'valid');

  useEffect(() => { void listCreatives().then((result) => setCreatives(result.creatives)).catch(() => undefined); }, []);

  const upload = async () => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return setError(t('The file must be 8 MB or smaller'));
    setBusy(true); setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error(t('The file could not be read'))); reader.readAsDataURL(file); });
      const created = await uploadCreative({ title: title || file.name, dataUrl });
      setCreatives([created, ...creatives]);
      setCreativeId(created.id);
      setFile(null); setTitle('');
    } catch (problem) { setError(problem instanceof Error ? problem.message : t('The file could not be uploaded')); }
    finally { setBusy(false); }
  };

  const approve = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      const approval = await issueApproval({ creativeId, screens: chosen, validFrom: fromDubai(from).toISOString(), validTo: fromDubai(to).toISOString(), dailyHours: hours.on ? { start: hours.start, end: hours.end } : undefined, permitRef: permitRef || undefined });
      setDone(approval.claims.screens.length === 1
        ? tf('Approved "{title}" for 1 screen. Connected screens have been told.', { title: approval.claims.title })
        : tf('Approved "{title}" for {n} screens. Connected screens have been told.', { title: approval.claims.title, n: approval.claims.screens.length }));
      setChosen([]);
      await onDone();
    } catch (problem) { setError(problem instanceof Error ? problem.message : t('The approval could not be issued')); }
    finally { setBusy(false); }
  };

  return <div>
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div className="min-w-0 space-y-2">
        <div id={`${uid}-file`} className="text-[13px] font-semibold">{t('1. The exact file')}</div>
        <div className="flex flex-wrap gap-2">
          <label className="min-w-0 basis-full"><span className={label}>{t('Title')}</span><input className={field} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
          {/* Our own words on the file button: the browser's reads "Choose File" in English on Arabic pages. */}
          <label className={`${quiet} min-w-0 basis-full cursor-pointer !justify-start focus-within:ring-2 focus-within:ring-ring sm:basis-auto sm:flex-1`}>
            <Upload size={13} aria-hidden /><span className={`min-w-0 truncate ${file ? '' : 'font-normal text-muted-foreground'}`}>{file ? file.name : t('Choose a file')}</span>
            <input type="file" aria-labelledby={`${uid}-file`} accept="image/png,image/jpeg,image/webp,video/mp4,video/webm" onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="sr-only" data-testid="input-creative-file" />
          </label>
          <button onClick={() => void upload()} disabled={!file || busy} className={quiet} data-testid="button-upload-creative"><Upload size={13} />{t('Upload')}</button>
        </div>
        <select className={field} aria-label={t('Choose an uploaded file…')} value={creativeId} onChange={(event) => setCreativeId(event.target.value)} data-testid="select-creative">
          <option value="">{t('Choose an uploaded file…')}</option>
          {creatives.map((creative) => <option key={creative.id} value={creative.id}>{creative.title} · {creative.mime} · {creative.sha256.slice(0, 10)}</option>)}
        </select>
        <p className="text-[13px] text-muted-foreground">{t('Screens refuse any other file.')}</p>
      </div>
      <div className="min-w-0 space-y-2">
        <div className="text-[13px] font-semibold">{t('2. Screens, dates and hours')}</div>
        {eligible.length === 0 ? <p className="text-[13px] text-muted-foreground">{t('No screen has a valid permit yet.')}</p> :
          <div className="max-h-56 overflow-y-auto rounded-lg border border-border px-2 py-1">{eligible.map((screen) => <label key={screen.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[14px]">
            <input type="checkbox" checked={chosen.includes(screen.id)} onChange={(event) => setChosen(event.target.checked ? [...chosen, screen.id] : chosen.filter((id) => id !== screen.id))} data-testid={`check-screen-${screen.id}`} className="h-4 w-4 shrink-0" /><span className="min-w-0">{placeName(screen.name, screen.nameAr)} <span className="text-muted-foreground">· {placeName(screen.area, screen.areaAr)}</span></span></label>)}</div>}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="text-[13px] text-muted-foreground">{t('From')}<input type="datetime-local" className={`${field} mt-1`} value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="text-[13px] text-muted-foreground">{t('Until')}<input type="datetime-local" className={`${field} mt-1`} value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[14px]">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4" checked={hours.on} onChange={(event) => setHours({ ...hours, on: event.target.checked })} />{t('Only between')}</label>
          <span className="flex w-full items-center gap-2 sm:w-auto">
            <input type="time" aria-label={t('Starts')} className={`${field} !w-auto min-w-0 flex-1 sm:!w-[7.5rem] sm:flex-none`} value={hours.start} disabled={!hours.on} onChange={(event) => setHours({ ...hours, start: event.target.value })} />{t('and')}
            <input type="time" aria-label={t('Ends')} className={`${field} !w-auto min-w-0 flex-1 sm:!w-[7.5rem] sm:flex-none`} value={hours.end} disabled={!hours.on} onChange={(event) => setHours({ ...hours, end: event.target.value })} />
          </span>
          <span className="text-muted-foreground">{t('UAE time')}</span>
        </div>
        <label className="block"><span className={label}>{t('Advertising permit number (optional)')}</span><input className={field} value={permitRef} onChange={(event) => setPermitRef(event.target.value)} /></label>
      </div>
    </div>
    <div className="mt-4 space-y-3">
      <Problem text={error} />
      {done && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2 text-[14px] text-emerald-800 dark:text-emerald-300">{done}</p>}
      <button type="button" onClick={() => void approve()} disabled={busy || !creativeId || chosen.length === 0} className={quiet} data-testid="button-issue-approval">{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{t('Sign and approve')}</button>
    </div>
  </div>;
}

function ApprovalsPanel({ approvals, screenNames, canPull, onDone }: { approvals: ApprovalView[]; screenNames: Map<string, string>; canPull: boolean; onDone: () => Promise<void> }) {
  const [pulling, setPulling] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const [limit, setLimit] = useState(5);
  const sorted = [...approvals].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

  const pull = async (tid: string) => {
    setBusy(true); setMessage(''); setProblem('');
    try {
      const result = await pullApproval(tid, reason);
      setMessage(result.screensNotifiedNow === 1
        ? t('Taken off. 1 connected screen stopped at once; the rest stop within 30 seconds of their next check.')
        : tf('Taken off. {n} connected screens stopped at once; the rest stop within 30 seconds of their next check.', { n: result.screensNotifiedNow }));
      setPulling(null); setReason('');
      await onDone();
    } catch (failure) { setProblem(t(failure instanceof Error ? failure.message : 'The approval could not be pulled')); }
    finally { setBusy(false); }
  };

  return <section className="space-y-3">
    <h2 className={h2Class}>{tf('Approvals ({n})', { n: approvals.length })}</h2>
    {message && <p role="status" className="rounded-lg bg-muted/50 px-3 py-2 text-[14px]" data-testid="pull-message">{message}</p>}
    <Problem text={problem} />
    {sorted.length === 0 ? <div className={card}><p className="text-[14px] text-muted-foreground">{t('No approvals yet.')}</p></div> : <ul className={`${card} divide-y divide-border !py-1`}>{sorted.slice(0, limit).map((approval) => {
      const ended = Date.parse(approval.claims.validTo) <= Date.now();
      return <li key={approval.tid} className="py-3 text-[13px]" data-testid={`approval-${approval.tid}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[14px] font-semibold"><span data-no-translate>{approval.claims.title}</span> <span className={`ms-1 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] ${approval.status === 'pulled' ? 'bg-destructive/10 text-destructive' : ended ? 'bg-secondary text-muted-foreground' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}>{approval.status === 'pulled' ? t('Taken off') : ended ? t('Ended') : t('Active')}</span></div>
            <div className="mt-1 text-[13px] text-muted-foreground">{approval.claims.dailyHours
              ? tf('{from} to {to} · {start} to {end} daily · {screens}', { from: when(approval.claims.validFrom), to: when(approval.claims.validTo), start: approval.claims.dailyHours.start, end: approval.claims.dailyHours.end, screens: approval.claims.screens.map((id) => screenNames.get(id) ?? id).join(', ') })
              : tf('{from} to {to} · {screens}', { from: when(approval.claims.validFrom), to: when(approval.claims.validTo), screens: approval.claims.screens.map((id) => screenNames.get(id) ?? id).join(', ') })}</div>
            <div className="mt-1 text-[13px]">{tf('Signed by {name}, {organization}', { name: approval.claims.issuedBy.name, organization: approval.claims.issuedBy.organization })}</div>
            {/* The reference and file fingerprint stay reachable for anyone checking a signature, without filling the line. */}
            <div className="mt-0.5 text-[12px] text-muted-foreground" title={tf('file {hash}…', { hash: approval.claims.creativeSha256.slice(0, 16) })}>{t('Reference')} <span dir="ltr" data-no-translate>{approval.tid}</span></div>
            {approval.status === 'pulled' && <div className="mt-1 text-[13px] text-destructive">{tf('Taken off {when}: {reason}', { when: when(approval.pulledAt), reason: approval.pullReason ?? '' })}</div>}
          </div>
          {canPull && approval.status === 'active' && !ended && pulling !== approval.tid && <button onClick={() => { setPulling(approval.tid); setReason(''); }} className={quiet} data-testid={`button-pull-${approval.tid}`}>{t('Take off screens')}</button>}
        </div>
        {pulling === approval.tid && <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
          <p className="basis-full text-[13px] text-muted-foreground">{t('The ad stops on every screen. The brand is told, and the reason stays on the record.')}</p>
          <label className="min-w-0 basis-full"><span className={label}>{t('Reason, kept on the record')}</span><input className={field} autoFocus required value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} data-testid="input-pull-reason" /></label>
          <button type="button" onClick={() => void pull(approval.tid)} disabled={busy || reason.trim().length < 5} className={danger} data-testid="button-confirm-pull">{t('Take off every screen')}</button>
          <button type="button" onClick={() => setPulling(null)} className={quiet}>{t('Cancel')}</button>
        </div>}
      </li>;
    })}</ul>}
    {sorted.length > limit && <button type="button" className={quiet} onClick={() => setLimit(limit + 20)}>{t('Show more')}</button>}
  </section>;
}

function LedgerPanel({ entries, titles, screenNames, canVerify, signed, open, onToggle }: { entries: LedgerEntry[]; titles: Map<string, string>; screenNames: Map<string, string>; canVerify: boolean; /** The stamp every approval carries, for anyone checking one. */ signed: string; open: boolean; onToggle: (open: boolean) => void }) {
  const panel = useId();
  const [problem, setProblem] = useState('');
  const [check, setCheck] = useState<ChainCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const violations = entries.filter((entry) => entry.outcome === 'violation').length;
  // Phones show ten at a time.
  const [cards, setCards] = useState(10);

  const run = async () => {
    setBusy(true); setProblem('');
    try { setCheck(await verifyLedger()); } catch (failure) { setCheck(null); setProblem(t(failure instanceof Error ? failure.message : 'The record could not be checked')); } finally { setBusy(false); }
  };

  return <section className={`${card} scroll-mt-24 !py-1`} id="play-record" data-testid="play-record">
    <h2><button type="button" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={() => onToggle(!open)} data-testid="button-play-record" className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-lg text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className={h2Class}>{t('Play record')} {violations > 0 && <span className="text-[14px] font-medium tracking-normal text-destructive">{tf('Not allowed: {n}', { n: violations })}</span>}</span>
      <ChevronDown size={16} className={`shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
    </button></h2>
    {open && <div id={panel} className="space-y-3 pb-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-[14px] text-muted-foreground" title={signed}>{t('Every approval is signed. Every play is on record.')}</p>
      {canVerify && <button type="button" onClick={() => void run()} disabled={busy} className={quiet} data-testid="button-verify-ledger">{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{t('Check the whole record')}</button>}
    </div>
    <Problem text={problem} />
    {check && <div role="status" className={`flex items-start gap-2 rounded-lg p-3 text-[13px] ${check.ok ? 'bg-emerald-500/10' : 'bg-destructive/10'}`} data-testid="ledger-check">
      {check.ok ? <CheckCircle2 size={14} className="mt-0.5 text-emerald-600" /> : <AlertTriangle size={14} className="mt-0.5 text-destructive" />}
      {check.ok ? <span>{tf('All {n} entries are intact. Latest fingerprint', { n: check.checked })} <span className="">{check.head.slice(0, 16)}…</span></span> : <span>{tf('The record was changed at entry {seq}: {problem}.', { seq: check.brokenAtSeq ?? '', problem: check.problem ?? '' })}</span>}
    </div>}
    {entries.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No plays recorded yet.')}</p> : <>
    <ul className="divide-y divide-border md:hidden" data-testid="ledger-cards">{entries.slice(0, cards).map((entry) => <li key={entry.seq} className="py-2.5 text-[14px]">
      <div className="flex items-baseline justify-between gap-2"><span className="font-semibold">{entry.tid ? titles.get(entry.tid) ?? entry.tid : <span className="text-muted-foreground">{t('no approval')}</span>}</span><span className="shrink-0 text-[13px] text-muted-foreground">#{entry.seq}</span></div>
      <div className="text-[13px] text-muted-foreground">{screenNames.get(entry.screenId) ?? entry.screenId} · {when(entry.playedAt)} · {tf('{n} s', { n: Math.round(entry.durationMs / 1000) })}</div>
      <div className="text-[13px]">{entry.outcome === 'played' ? <span className="text-emerald-700 dark:text-emerald-300">{t('Allowed')}</span> : <span className="font-semibold text-destructive">{tf('Not allowed: {reason}', { reason: entry.reason ?? '' })}</span>}</div>
    </li>)}</ul>
    {entries.length > cards && <button type="button" className="mt-2 inline-flex min-h-[44px] items-center text-[14px] font-semibold text-primary md:hidden" onClick={() => setCards(cards + 20)}>{t('Show more')}</button>}
    <div className="hidden max-h-96 overflow-auto md:block">
      <table className="w-full min-w-[560px] text-start text-[13px] [&_th]:text-start">
        <thead className="sticky top-0 bg-card text-[13px] text-muted-foreground"><tr><th className="py-1.5 pe-3">#</th><th className="pe-3">{t('Played')}</th><th className="pe-3">{t('Screen')}</th><th className="pe-3">{t('Ad')}</th><th className="pe-3">{t('Length')}</th><th>{t('Result')}</th></tr></thead>
        <tbody>{entries.map((entry) => <tr key={entry.seq} className="border-t border-border">
          <td className="py-1.5 pe-3 text-[13px]">{entry.seq}</td>
          <td className="pe-3">{when(entry.playedAt)}</td>
          <td className="pe-3">{screenNames.get(entry.screenId) ?? entry.screenId}</td>
          <td className="pe-3">{entry.tid ? titles.get(entry.tid) ?? entry.tid : <span className="text-muted-foreground">{t('no approval')}</span>}</td>
          <td className="pe-3">{tf('{n} s', { n: Math.round(entry.durationMs / 1000) })}</td>
          <td>{entry.outcome === 'played' ? <span className="text-emerald-700 dark:text-emerald-300">{t('Allowed')}</span> : <span className="font-semibold text-destructive" title={entry.reason ?? ''}>{tf('Not allowed: {reason}', { reason: entry.reason ?? '' })}</span>}</td>
        </tr>)}</tbody>
      </table>
    </div></>}
    </div>}
  </section>;
}
