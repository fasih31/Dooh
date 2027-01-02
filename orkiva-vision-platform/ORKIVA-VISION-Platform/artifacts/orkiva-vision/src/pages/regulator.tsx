import { dubaiInput, fromDubai } from '@/lib/booking-time';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, Upload } from 'lucide-react';
import { card, danger, field, h2Class, label, Loading, Page, Problem, quiet, Segmented } from '@/components/app-ui';
import { AdPicture, AdThumb } from '@/components/ad-thumb';
import { Detail, Details } from '@/components/detail-lines';
import { Fold } from '@/components/fold';
import { Empty, Row, Rows, SearchBox, Sheet, Tile } from '@/components/rows';
import {
  getLedger, getOverview, getToday, issueApproval, listCreatives, pullApproval, registerScreen, uploadCreative, verifyLedger,
  type ApprovalView, type ChainCheck, type CreativeSummary, type LedgerEntry, type Overview, type ReviewerToday, type ScreenView,
} from '@/lib/governance-client';
import { t, tf } from '@/lib/site-lang';
import { counted, screensCounted } from '@/lib/counted';
import { fmtDateTime } from '@/lib/dates';
import { placeKind, THINGS } from '@/lib/kinds';
import { builtInArabic, placeLine, placeList, placeName } from '@/lib/place-names';
import { countryNameOf } from '@/lib/countries';
import { reviewerWords } from '@/lib/approval-authority';
import { isReviewOff, ReviewOffNotice } from '@/components/review-off';

/**
 * Screen governance console. It opens on what is playing now, as picture rows with one search over screens and ads;
 * a tap opens the screen, and from there the ad it plays. The regulator approves ads for screens, signs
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
  const [onlyBad, setOnlyBad] = useState(false);
  const [find, setFind] = useState('');
  const [open, setOpen] = useState<{ screen?: string; ad?: string } | null>(null);
  const mimes = useMimes(Boolean(overview && (overview.viewer.canApprove || overview.viewer.seesAllScreens)));
  const toRecord = () => {
    setRecordOpen(true); setOnlyBad(true);
    window.requestAnimationFrame(() => document.getElementById('play-record')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  if (!overview) return <Page testId="regulator-console" title={t('Live view')}>{isReviewOff(error) ? <ReviewOffNotice /> : error ? <Problem text={t(error)} onRetry={refresh} /> : <Loading />}</Page>;
  const { viewer, screens, approvals } = overview;
  // Owners and brands come here from "Play record" in their menu. Owners add screens under Your screens, where price and permit are.
  const ownerView = !viewer.canApprove && !viewer.seesAllScreens;
  const record = <LedgerPanel entries={ledger} titles={titles} screenNames={screenNames} canVerify={viewer.seesAllScreens} signed={tf('Stamp {kid}', { kid: overview.signingKey.kid })} open={recordOpen ?? ownerView} onToggle={setRecordOpen} onlyBad={onlyBad} onOnlyBad={setOnlyBad} />;

  // One search for both lists: a screen by its name, place, owner or the ad on it, and an ad by its name.
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (...texts: Array<string | null | undefined>) => { const text = texts.join(' ').toLowerCase(); return words.every((word) => text.includes(word)); };
  const playing = (screen: ScreenView) => (screen.online && screen.lastReport?.playingTid ? screen.lastReport.playingTid : null);
  const foundScreens = words.length ? screens.filter((s) => has(s.name, s.nameAr, s.area, s.areaAr, s.venue, s.venueAr, s.ownerOrganizationName, titles.get(playing(s) ?? ''))) : screens;
  const foundAds = words.length ? approvals.filter((a) => has(a.claims.title, a.tid, ...a.claims.screens.map((id) => screenNames.get(id)))) : approvals;
  const openScreen = open?.screen ? screens.find((s) => s.id === open.screen) : undefined;
  const openAd = open?.ad ? approvals.find((a) => a.tid === open.ad) : undefined;

  return <Page testId="regulator-console" title={viewer.canApprove ? t('Live view') : ownerView ? t('Play record') : t('All screens')}
    intro={viewer.canApprove ? undefined : ownerView ? t('What played on your screens, and when.') : t(reviewerWords('Only the government reviewer approves.'))}>
    <Problem text={t(error)} onRetry={refresh} />
    {viewer.canApprove && <TodayPanel onRecord={toRecord} />}
    {ownerView && record}
    {screens.length + approvals.length > 10 && <SearchBox label={t('Find a screen or an ad')} value={find} onChange={setFind} found={`${tf('Screens found: {n}', { n: foundScreens.length })} · ${tf('Ads found: {n}', { n: foundAds.length })}`} testId="live-search" />}
    {words.length > 0 && foundScreens.length === 0 && foundAds.length === 0 ? <p className="text-[16px] text-muted-foreground">{t('Try a place, a company or the name of the ad.')}</p> : <>
      {(foundScreens.length > 0 || !words.length) && <ScreensPanel key={words.length ? 'found' : 'all'} screens={foundScreens} approvals={approvals} titles={titles} mimes={mimes} searching={words.length > 0} playing={playing} showOwner={!ownerView} onOpen={(id) => setOpen({ screen: id })} />}
      {(foundAds.length > 0 || !words.length) && <ApprovalsPanel approvals={foundAds} mimes={mimes} onOpen={(tid) => setOpen({ ad: tid })} />}
    </>}
    {overview.signingKey.temporary && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[15px] text-amber-800 dark:text-amber-300">{t('Temporary key: approvals stop verifying when the server restarts')}</p>}
    {!ownerView && record}
    {/* What is live and on record comes first; the two forms wait behind a line each. */}
    {viewer.canApprove && <section className="space-y-3" data-testid="regulator-tools">
      <h2 className={h2Class}>{t('Other tools')}</h2>
      <div className={`${card} divide-y divide-border !py-1`}>
        <Fold title={t('Register a screen')} testId="fold-register"><RegisterScreen onDone={refresh} /></Fold>
        <Fold title={t('Approve a file directly')} testId="fold-approve"><ApprovePanel screens={screens} onDone={refresh} /></Fold>
      </div>
    </section>}
    {openScreen && <ScreenSheet key={openScreen.id} screen={openScreen} ad={approvals.find((a) => a.tid === playing(openScreen))} showOwner={!ownerView} onAd={(tid) => setOpen({ ad: tid })} onClose={() => setOpen(null)} />}
    {openAd && <ApprovalSheet key={openAd.tid} approval={openAd} screenNames={screenNames} canPull={viewer.canApprove} onDone={refresh} onClose={() => setOpen(null)} />}
  </Page>;
}

/** What kind of file each ad is, so a row knows whether it has a picture to show. Without the list, rows keep their tile. Owners may not read the list, so it isn't asked for. */
function useMimes(may: boolean) {
  const [mimes, setMimes] = useState<Map<string, string>>(() => new Map());
  useEffect(() => { if (!may) return undefined; let live = true; void listCreatives().then((r) => { if (live) setMimes(new Map(r.creatives.map((c) => [c.id, c.mime]))); }, () => undefined); return () => { live = false; }; }, [may]);
  return mimes;
}

/**
 * What waits for the reviewer today, in one line of links: only what is there, each one tap from the page that holds it.
 * Counts are the reviewer's own countries only, and a country on ORKIVA Verification has no government queue.
 */
function TodayPanel({ onRecord }: { onRecord: () => void }) {
  const [today, setToday] = useState<ReviewerToday | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => getToday().then((next) => { setToday(next); setFailed(false); }, () => setFailed(true)), []);
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);
  if (!today) return failed ? <Problem text={t("Today's counts could not load.")} onRetry={load} /> : <Loading />;
  const pill = 'inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
  const calm = `${pill} border-border bg-card hover:bg-muted`;
  const alarm = `${pill} border-amber-500/40 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300`;
  const where = today.countries.length ? placeList(today.countries.map((code) => countryNameOf(code))) : '';
  const nothing = !today.adsWaiting && !today.permitsWaiting && !today.screensWithAlerts && !today.playsWithoutApproval;
  return <section aria-label={t('Today')} data-testid="regulator-today">
    <div className="flex flex-wrap gap-2" data-testid="today-tiles">
      {today.adsWaiting > 0 && <Link href="/approvals-queue" className={`${pill} border-primary bg-primary text-primary-foreground hover:opacity-90`} data-testid="button-review-next">{counted(today.adsWaiting, { one: 'Review 1 ad', two: 'Review 2 ads', few: 'Review {n} ads, 3 to 10', many: 'Review {n} ads' })}</Link>}
      {today.permitsWaiting > 0 && <Link href="/approvals-queue#permits" className={calm} data-testid="today-permits">{counted(today.permitsWaiting, { one: 'Check 1 permit', two: 'Check 2 permits', few: 'Check {n} permits, 3 to 10', many: 'Check {n} permits' })}</Link>}
      {today.screensWithAlerts > 0 && <Link href="/screen-health" className={alarm} data-testid="today-alerts"><AlertTriangle size={16} aria-hidden />{tf('Screens with alerts: {n}', { n: today.screensWithAlerts })}</Link>}
      {today.playsWithoutApproval > 0 && <button type="button" onClick={onRecord} className={alarm} data-testid="today-plays"><AlertTriangle size={16} aria-hidden />{tf('Plays without an approval: {n}', { n: today.playsWithoutApproval })}</button>}
      {nothing && <p className="flex items-center gap-2 text-[16px]" data-testid="today-nothing"><CheckCircle2 size={18} className="shrink-0 text-emerald-600" aria-hidden />{t('Nothing waits for you.')}</p>}
    </div>
    {(where || today.orkivaCountries.length > 0) && <p className="mt-2 text-[14px] leading-5 text-muted-foreground"><span data-testid="today-countries">{where}</span>{today.orkivaCountries.length > 0 && <span className="block" data-testid="today-orkiva-note">{tf('{countries}: ORKIVA Verification reviews ads and permits there, so nothing waits for you from there.', { countries: placeList(today.orkivaCountries.map((code) => countryNameOf(code))) })}</span>}</p>}
  </section>;
}

/** A screen without a valid permit: a permit sent and waiting for a check reads as such, not as "None". */
function PermitGap({ status }: { status: ScreenView['permitStatus'] }) {
  if (status === 'unchecked') return <span className="font-semibold text-amber-600">{t('Being checked')}</span>;
  return <span className="font-semibold text-destructive">{status === 'expired' ? t('Expired') : status === 'refused' ? t('Refused') : t('None')}</span>;
}

/** Connection, in words and colour that match Screen health: a screen that never connected needs fixing. */
function Connection({ screen }: { screen: ScreenView }) {
  if (screen.liveConnection) return <span className="text-emerald-700 dark:text-emerald-400">● {t('Live link')}</span>;
  if (screen.online) return <span className="text-emerald-700 dark:text-emerald-400">● {t('Online')}</span>;
  return screen.lastSeenAt
    ? <span className="text-amber-700 dark:text-amber-400">○ {tf('Offline, last seen {when}', { when: when(screen.lastSeenAt) })}</span>
    : <span className="font-medium text-destructive">○ {t('Never connected')}</span>;
}

/** The one thing wrong with a screen that matters most, in its row. */
function ScreenState({ screen, playing }: { screen: ScreenView; playing: boolean }) {
  if (screen.lastReport?.canVerify === false) return <span className="font-medium text-destructive">{t('Cannot check approvals')}</span>;
  if (screen.permitStatus !== 'valid') return <span className={`font-medium ${screen.permitStatus === 'unchecked' ? 'text-amber-700 dark:text-amber-400' : 'text-destructive'}`}>{screen.permitStatus === 'unchecked' ? t('Permit being checked') : screen.permitStatus === 'expired' ? t('Permit expired') : screen.permitStatus === 'refused' ? t('Permit refused') : t('No permit')}</span>;
  if (playing) return null;
  return screen.online ? <span className="text-muted-foreground">{t('Online')}</span> : screen.lastSeenAt ? <span className="text-amber-700 dark:text-amber-400">{t('Offline')}</span> : <span className="text-destructive">{t('Never connected')}</span>;
}

function ScreensPanel({ screens, approvals, titles, mimes, searching, playing, showOwner, onOpen }: { screens: ScreenView[]; approvals: ApprovalView[]; titles: Map<string, string>; mimes: Map<string, string>; searching: boolean; playing: (screen: ScreenView) => string | null; showOwner: boolean; onOpen: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const on = screens.filter(playing);
  const off = screens.filter((screen) => !playing(screen));
  const [view, setView] = useState<'on' | 'off' | null>(null);
  const current = view ?? (on.length ? 'on' : 'off');
  const list = searching ? [...on, ...off] : current === 'on' ? on : off;
  const shown = all ? list : list.slice(0, 10);
  const files = new Map(approvals.map((a) => [a.tid, a.claims.creativeId]));
  return <section className="space-y-3">
    <h2 className={h2Class}>{searching ? t('Screens') : on.length ? t('On screens now') : tf('Screens ({n})', { n: screens.length })}</h2>
    {!searching && on.length > 0 && off.length > 0 && <Segmented name={t('Show')} value={current} options={[['on', `${t('Playing')} ${on.length}`], ['off', `${t('Not playing')} ${off.length}`]] as const} onChange={(next) => { setView(next); setAll(false); }} wide testId="live-show" />}
    {screens.length === 0 ? <Empty kind={THINGS.screen} title={t('No screens yet')} line={t('Screens show here once their owners add them.')} />
      : <Rows testId="screen-cards" label={t('Screens')}>{shown.map((screen) => {
        const tid = playing(screen);
        return <Row key={screen.id} testId={`screen-card-${screen.id}`} opens="dialog" onClick={() => onOpen(screen.id)}
          lead={tid && files.has(tid) ? <AdThumb creativeId={files.get(tid)} mime={mimes.get(files.get(tid)!)} /> : <span className="flex w-16 shrink-0 justify-center"><Tile kind={placeKind(screen.venue, screen.name)} /></span>}
          title={placeName(screen.name, screen.nameAr)}
          line={<>{tid && <span className="block text-foreground" data-no-translate={titles.has(tid) || undefined}>{titles.get(tid) ?? t('An approved ad')}</span>}{[placeName(screen.area, screen.areaAr), showOwner ? screen.ownerOrganizationName : ''].filter(Boolean).join(' · ')}</>}
          end={<ScreenState screen={screen} playing={Boolean(tid)} />} />;
      })}</Rows>}
    {list.length > shown.length && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setAll(true)}>{tf('Show all {n} screens', { n: list.length })}</button>}
  </section>;
}

/** One screen: what it plays now, large, then its owner, permit and connection. */
function ScreenSheet({ screen, ad, showOwner, onAd, onClose }: { screen: ScreenView; ad?: ApprovalView; showOwner: boolean; onAd: (tid: string) => void; onClose: () => void }) {
  return <Sheet title={placeName(screen.name, screen.nameAr)} onClose={onClose} testId="screen-sheet">
    {ad && <div className="space-y-3">
      <AdPicture creativeId={ad.claims.creativeId} name={ad.claims.title} />
      <Rows><Row title={<span data-no-translate>{ad.claims.title}</span>} line={t('Playing now')} onClick={() => onAd(ad.tid)} testId="screen-sheet-ad" /></Rows>
    </div>}
    <Details>
      {!ad && <Detail name={t('Playing now')}>{!screen.online ? t('Offline') : screen.lastReport?.playingTid ? t('An approved ad') : t('Nothing playing')}</Detail>}
      <Detail name={t('Place')}>{placeLine([screen.area, screen.areaAr], [screen.venue, screen.venueAr])}</Detail>
      {showOwner && <Detail name={t('Owner')}>{screen.ownerOrganizationName}</Detail>}
      <Detail name={t('Permit')}>{screen.permitStatus === 'valid' ? <>{screen.permitRef} <span className="text-muted-foreground">{t('to')} {ymd(screen.permitExpiresOn)}</span></> : <PermitGap status={screen.permitStatus} />}</Detail>
      <Detail name={t('Status')}><Connection screen={screen} />{screen.lastReport?.canVerify === false && <span className="block font-semibold text-destructive">{t('Cannot check approvals')}</span>}</Detail>
      <Detail name={t('Approved ads')}>{screen.activeApprovals}</Detail>
    </Details>
  </Sheet>;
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
    {issued && <div className="rounded-lg bg-amber-500/10 p-3 text-[15px]" data-testid="device-key-panel">
      <div className="font-semibold">{tf('Player key for {name}', { name: issued.name })}</div>
      <p className="mt-1 text-muted-foreground">{t('This key is shown only once. Open')} <span className="">/screen-player</span> {t('on the screen and paste it there. Anyone with the key can report plays as this screen, so keep it on the device.')}</p>
      <div className="mt-2 flex gap-2"><code className="flex-1 break-all rounded bg-secondary px-2 py-1.5 text-[14px]" data-testid="device-key">{issued.key}</code>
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
        <div id={`${uid}-file`} className="text-[14px] font-semibold">{t('1. The exact file')}</div>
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
        <p className="text-[14px] text-muted-foreground">{t('Screens refuse any other file.')}</p>
      </div>
      <div className="min-w-0 space-y-2">
        <div className="text-[14px] font-semibold">{t('2. Screens, dates and hours')}</div>
        {eligible.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No screen has a valid permit yet.')}</p> :
          <div className="max-h-56 overflow-y-auto rounded-lg border border-border px-2 py-1">{eligible.map((screen) => <label key={screen.id} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px]">
            <input type="checkbox" checked={chosen.includes(screen.id)} onChange={(event) => setChosen(event.target.checked ? [...chosen, screen.id] : chosen.filter((id) => id !== screen.id))} data-testid={`check-screen-${screen.id}`} className="h-4 w-4 shrink-0" /><span className="min-w-0">{placeName(screen.name, screen.nameAr)} <span className="text-muted-foreground">· {placeName(screen.area, screen.areaAr)}</span></span></label>)}</div>}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="text-[14px] text-muted-foreground">{t('From')}<input type="datetime-local" className={`${field} mt-1`} value={from} onChange={(event) => setFrom(event.target.value)} /></label>
          <label className="text-[14px] text-muted-foreground">{t('Until')}<input type="datetime-local" className={`${field} mt-1`} value={to} onChange={(event) => setTo(event.target.value)} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[15px]">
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
      {done && <p role="status" className="rounded-lg bg-emerald-500/10 px-3 py-2 text-[15px] text-emerald-800 dark:text-emerald-300">{done}</p>}
      <button type="button" onClick={() => void approve()} disabled={busy || !creativeId || chosen.length === 0} className={quiet} data-testid="button-issue-approval">{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{t('Sign and approve')}</button>
    </div>
  </div>;
}

const ended = (approval: ApprovalView) => Date.parse(approval.claims.validTo) <= Date.now();

function ApprovalState({ approval }: { approval: ApprovalView }) {
  const [text, tone] = approval.status === 'pulled' ? [t('Taken off'), 'bg-destructive/10 text-destructive'] : ended(approval) ? [t('Ended'), 'bg-secondary text-muted-foreground'] : [t('Active'), 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[13px] font-medium ${tone}`}>{text}</span>;
}

/** The approved ads, newest first. Each row opens its approval. */
function ApprovalsPanel({ approvals, mimes, onOpen }: { approvals: ApprovalView[]; mimes: Map<string, string>; onOpen: (tid: string) => void }) {
  const [limit, setLimit] = useState(5);
  const sorted = [...approvals].sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  return <section className="space-y-3">
    <h2 className={h2Class}>{t('Approved ads')}</h2>
    {sorted.length === 0 ? <Empty kind={THINGS.ad} title={t('No approved ads yet')} /> : <Rows label={t('Approved ads')}>{sorted.slice(0, limit).map((approval) => <Row key={approval.tid} testId={`approval-${approval.tid}`} opens="dialog" onClick={() => onOpen(approval.tid)}
      lead={<AdThumb creativeId={approval.claims.creativeId} mime={mimes.get(approval.claims.creativeId)} />} title={<span data-no-translate>{approval.claims.title}</span>}
      line={`${screensCounted(approval.claims.screens.length)} · ${tf('to {date}', { date: fmtDateTime(approval.claims.validTo, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB') })}`} end={<ApprovalState approval={approval} />} />)}</Rows>}
    {sorted.length > limit && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setLimit(limit + 20)}>{t('Show more')}</button>}
  </section>;
}

/** One approval: the ad, where and when it runs, who signed it, and taking it off every screen with a reason. */
function ApprovalSheet({ approval, screenNames, canPull, onDone, onClose }: { approval: ApprovalView; screenNames: Map<string, string>; canPull: boolean; onDone: () => Promise<void>; onClose: () => void }) {
  const [pulling, setPulling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const pull = async () => {
    setBusy(true); setMessage(''); setProblem('');
    try {
      const result = await pullApproval(approval.tid, reason);
      setMessage(result.screensNotifiedNow === 1
        ? t('Taken off. 1 connected screen stopped at once; the rest stop within 30 seconds of their next check.')
        : tf('Taken off. {n} connected screens stopped at once; the rest stop within 30 seconds of their next check.', { n: result.screensNotifiedNow }));
      setPulling(false); setReason('');
      await onDone();
    } catch (failure) { setProblem(t(failure instanceof Error ? failure.message : 'The approval could not be pulled')); }
    finally { setBusy(false); }
  };
  const c = approval.claims;
  return <Sheet title={c.title} onClose={onClose} testId="approval-sheet">
    {message && <p role="status" className="rounded-lg bg-muted/50 px-3 py-2 text-[15px]" data-testid="pull-message">{message}</p>}
    <AdPicture creativeId={c.creativeId} name={c.title} />
    <Details>
      <Detail name={t('Status')}><ApprovalState approval={approval} />{approval.status === 'pulled' && <span className="mt-1 block text-[15px] text-destructive">{tf('Taken off {when}: {reason}', { when: when(approval.pulledAt), reason: approval.pullReason ?? '' })}</span>}</Detail>
      <Detail name={t('Screens')}>{c.screens.map((id) => screenNames.get(id) ?? id).join(', ')}</Detail>
      <Detail name={t('Dates')}>{tf('from {from} to {to}', { from: when(c.validFrom), to: when(c.validTo) })}{c.dailyHours && <span className="block text-[15px] text-muted-foreground">{tf('{start} to {end} daily', { start: c.dailyHours.start, end: c.dailyHours.end })}</span>}</Detail>
      <Detail name={t('Signed by')}>{c.issuedBy.name}<span className="block text-[15px] text-muted-foreground">{c.issuedBy.organization}</span></Detail>
      {/* The reference and file fingerprint stay reachable for anyone checking a signature. */}
      <Detail name={t('Reference')}><span dir="ltr" data-no-translate className="text-[14px]" title={tf('file {hash}…', { hash: c.creativeSha256.slice(0, 16) })}>{approval.tid}</span></Detail>
    </Details>
    <Problem text={problem} />
    {canPull && approval.status === 'active' && !ended(approval) && (!pulling ? <button type="button" onClick={() => setPulling(true)} className={`${danger} w-full`} data-testid={`button-pull-${approval.tid}`}>{t('Take off screens')}</button>
      : <div className="space-y-3 border-t border-border pt-4">
        <p className="text-[15px] leading-6 text-muted-foreground">{t('The ad stops on every screen. The brand is told, and the reason stays on the record.')}</p>
        <label className="block"><span className={label}>{t('Reason, kept on the record')}</span><input className={field} autoFocus required value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} data-testid="input-pull-reason" /></label>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void pull()} disabled={busy || reason.trim().length < 5} className={danger} data-testid="button-confirm-pull">{t('Take off every screen')}</button>
          <button type="button" onClick={() => setPulling(false)} className={quiet}>{t('Cancel')}</button>
        </div>
      </div>)}
  </Sheet>;
}

function LedgerPanel({ entries, titles, screenNames, canVerify, signed, open, onToggle, onlyBad, onOnlyBad }: { entries: LedgerEntry[]; titles: Map<string, string>; screenNames: Map<string, string>; canVerify: boolean; /** The stamp every approval carries, for anyone checking one. */ signed: string; open: boolean; onToggle: (open: boolean) => void; /** Only the plays that weren't allowed. */ onlyBad: boolean; onOnlyBad: (on: boolean) => void }) {
  const panel = useId();
  const [problem, setProblem] = useState('');
  const [check, setCheck] = useState<ChainCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const violations = entries.filter((entry) => entry.outcome === 'violation').length;
  const list = onlyBad && violations > 0 ? entries.filter((entry) => entry.outcome === 'violation') : entries;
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
      <p className="text-[15px] text-muted-foreground" title={signed}>{t('Every approval is signed. Every play is on record.')}</p>
      {canVerify && <button type="button" onClick={() => void run()} disabled={busy} className={quiet} data-testid="button-verify-ledger">{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{t('Check the whole record')}</button>}
    </div>
    <Problem text={problem} />
    {violations > 0 && <Segmented name={t('Show')} value={onlyBad ? 'bad' : 'all'} options={[['all', t('All plays')], ['bad', `${t('Not allowed')} ${violations}`]] as const} onChange={(next) => onOnlyBad(next === 'bad')} testId="record-show" />}
    {check && <div role="status" className={`flex items-start gap-2 rounded-lg p-3 text-[15px] ${check.ok ? 'bg-emerald-500/10' : 'bg-destructive/10'}`} data-testid="ledger-check">
      {check.ok ? <CheckCircle2 size={14} className="mt-0.5 text-emerald-600" /> : <AlertTriangle size={14} className="mt-0.5 text-destructive" />}
      {check.ok ? <span>{tf('All {n} entries are intact. Latest fingerprint', { n: check.checked })} <span className="">{check.head.slice(0, 16)}…</span></span> : <span>{tf('The record was changed at entry {seq}: {problem}.', { seq: check.brokenAtSeq ?? '', problem: check.problem ?? '' })}</span>}
    </div>}
    {entries.length === 0 ? <p className="text-[16px] text-muted-foreground">{t('No plays recorded yet.')}</p> : <>
    <ul className="divide-y divide-border md:hidden" data-testid="ledger-cards">{list.slice(0, cards).map((entry) => <li key={entry.seq} className="py-3 text-[16px]">
      <div className="flex items-baseline justify-between gap-2"><span className="font-semibold">{entry.tid ? titles.get(entry.tid) ?? entry.tid : <span className="text-muted-foreground">{t('no approval')}</span>}</span><span className="shrink-0 text-[13px] text-muted-foreground">#{entry.seq}</span></div>
      <div className="text-[14px] text-muted-foreground">{screenNames.get(entry.screenId) ?? entry.screenId} · {when(entry.playedAt)} · {tf('{n} s', { n: Math.round(entry.durationMs / 1000) })}</div>
      <div className="text-[14px]">{entry.outcome === 'played' ? <span className="text-emerald-700 dark:text-emerald-300">{t('Allowed')}</span> : <span className="font-semibold text-destructive">{tf('Not allowed: {reason}', { reason: entry.reason ?? '' })}</span>}</div>
    </li>)}</ul>
    {list.length > cards && <button type="button" className="mt-2 inline-flex min-h-[44px] items-center text-[15px] font-semibold text-accent md:hidden" onClick={() => setCards(cards + 20)}>{t('Show more')}</button>}
    <div className="hidden max-h-96 overflow-auto md:block">
      <table className="w-full min-w-[560px] text-start text-[15px] [&_th]:text-start [&_td]:py-2">
        <thead className="sticky top-0 bg-card text-[13px] text-muted-foreground"><tr><th className="py-1.5 pe-3">#</th><th className="pe-3">{t('Played')}</th><th className="pe-3">{t('Screen')}</th><th className="pe-3">{t('Ad')}</th><th className="pe-3">{t('Length')}</th><th>{t('Result')}</th></tr></thead>
        <tbody>{list.map((entry) => <tr key={entry.seq} className="border-t border-border">
          <td className="pe-3 text-[14px] text-muted-foreground">{entry.seq}</td>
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
