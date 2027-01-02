import { useTellNeedsYou } from '@/lib/needs-you';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, PencilLine, XCircle } from 'lucide-react';
import { aiLabel, countryName, creativeBlobUrl, decide, listSubmissions, problemCode, when, type FitFinding, type Stored, type Submission, type TargetAge } from '@/lib/market-client';
import { getPermitsToCheck, openPermitFile, reviewPermit, type PermitToCheck } from '@/lib/governance-client';
import { useReviewRights } from '@/lib/approval-authority';
import { card, field, h2Class, label, Loading, Page, primary, Problem, quiet, Segmented, useLoad } from '@/components/app-ui';
import { ConfirmStep } from '@/components/confirm-step';
import { DemoNextStep } from '@/components/demo-role-bar';
import { Fold } from '@/components/fold';
import { isReviewOff, ReviewOffNotice } from '@/components/review-off';
import { ReviewerNotice } from '@/components/reviewer-notice';
import { changedWhat, WhatChanged } from '@/components/what-changed';
import { counted, listSep, screensCounted } from '@/lib/counted';
import { fmtDate } from '@/lib/dates';
import { isSandboxBuild } from '@/lib/demo-link';
import { momentSentence } from '@/lib/moment-words';
import { placeLine, placeList, placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/**
 * Ads to approve, and the permits to check with them. One item is open at a time: the picture beside four short
 * facts, one line for the automatic check, and the decision. The rest wait as one line each.
 */

const verdictText = { clear: 'Looks fine', needs_changes: 'Needs changes', likely_refused: 'Likely to be refused' } as const;
const verdictTone = { clear: 'text-emerald-700 dark:text-emerald-400', needs_changes: 'text-amber-700 dark:text-amber-400', likely_refused: 'text-destructive' } as const;
const warn = 'text-amber-700 dark:text-amber-400';
const aimedAtMinors = (age: TargetAge | undefined) => Boolean(age && ((age.min !== null && age.min < 18) || (age.max !== null && age.max < 18)));
const agesText = (min: number | null, max: number | null) => max === null ? tf('{min} and over', { min: min ?? 0 }) : `${min ?? 0}–${max}`;
const thingsToCheck = (n: number) => counted(n, { one: '1 thing to check', two: '2 things to check', few: '{n} things to check, 3 to 10', many: '{n} things to check' });
/** A permit's last day (yyyy-mm-dd) as people read it: 31 Dec 2027. */
const permitDay = (value?: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? fmtDate(`${value}T12:00:00Z`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }, 'en-GB') : value ?? '');

// ------------------------------------------------------------------ the look both lists share

/** Picture at 45% beside the facts; on a phone everything is one column and the decision stays at the bottom. */
const openLayout = 'flex flex-col gap-4 pb-4 md:grid md:grid-cols-[minmax(0,45fr)_minmax(0,55fr)] md:grid-rows-[auto_1fr] md:gap-x-6';
/** Above the phone's own tab bar, over the card it belongs to. */
const actionBar = 'flex flex-wrap items-center gap-2 max-sm:sticky max-sm:bottom-[calc(68px+env(safe-area-inset-bottom))] max-sm:z-10 max-sm:-mx-4 max-sm:border-t max-sm:border-border max-sm:bg-card max-sm:px-4 max-sm:py-3 md:col-start-2 md:self-start';
const scrollStop = isSandboxBuild ? 'scroll-mt-64 sm:scroll-mt-48' : 'scroll-mt-32';

/** One line of the list: what it is, who sent it, and the arrow. The open one shows its title larger and its facts below. */
function RowHead({ as: Heading = 'h3', open, panel, onToggle, title, line, pill, testId }: { as?: 'h2' | 'h3'; open: boolean; panel: string; onToggle: () => void; title: ReactNode; line: string; pill?: ReactNode; testId: string }) {
  return <Heading><button type="button" aria-expanded={open} aria-controls={open ? panel : undefined} onClick={onToggle} data-testid={testId}
    className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg py-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span className="min-w-0"><span className={`block font-semibold [overflow-wrap:anywhere] ${open ? 'text-[17px] leading-6 tracking-[-.015em]' : 'text-[14px]'}`}>{title}</span>
      {!open && <span className="mt-0.5 block text-[13px] font-normal text-muted-foreground">{line}</span>}</span>
    <span className="flex shrink-0 items-center gap-2">{pill}<ChevronDown size={16} className={`text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden /></span>
  </button></Heading>;
}

function Fact({ name, children, testId }: { name: string; children: ReactNode; testId?: string }) {
  return <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-3 py-2" data-testid={testId}><dt className="text-[13px] leading-5 text-muted-foreground">{name}</dt><dd className="min-w-0 leading-5 [overflow-wrap:anywhere]">{children}</dd></div>;
}

/** The letter that does the same as the button. Only wide screens have the keyboard it is for. */
const Key = ({ letter }: { letter: string }) => <kbd aria-hidden className="hidden rounded border border-current px-1 text-[12px] font-normal leading-4 opacity-60 lg:inline">{letter}</kbd>;

/** The note the other side reads: asked for only once "Ask for changes" or "Refuse" is pressed, and needed before it goes. */
function NoteStep({ id, title, least, value, onChange, testId }: { id: string; title: string; least: number; value: string; onChange: (next: string) => void; testId: string }) {
  return <div className="basis-full">
    <label className={label} htmlFor={id}>{title}</label>
    <textarea id={id} className={field} rows={2} required autoFocus maxLength={400} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-least`} data-testid={testId} />
    {value.trim().length < least && <p id={`${id}-least`} className="mt-1 text-[13px] text-muted-foreground">{t('Needed before you send it.')}</p>}
  </div>;
}

/** A single letter pressed anywhere on the page, unless the person is typing, holding another key or in a dialog. */
function useLetters(on: boolean, press: (letter: string) => void) {
  const latest = useRef(press);
  latest.current = press;
  useEffect(() => {
    if (!on) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const at = event.target instanceof Element ? event.target : null;
      if (at?.closest('input, textarea, select, video, [contenteditable="true"], [role="dialog"], dialog') || document.querySelector('dialog[open], [aria-modal="true"]')) return;
      // On an Arabic keyboard the same key gives another letter, so its place on the keyboard counts there.
      const letter = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : event.code === 'KeyA' ? 'a' : event.code === 'KeyC' ? 'c' : event.code === 'KeyR' ? 'r' : '';
      if (letter !== 'a' && letter !== 'c' && letter !== 'r') return;
      event.preventDefault();
      latest.current(letter);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [on]);
}

/** Brings the next item into view with the keyboard on it, so the reviewer never goes back to the list. */
const goTo = (id: string) => window.requestAnimationFrame(() => {
  const next = document.querySelector<HTMLElement>(`[data-review="${id}"]`);
  next?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  next?.focus({ preventScroll: true });
});

// ------------------------------------------------------------------ the ad's own file

type FileState = 'ready' | 'failed';
/**
 * The ad's own file, as the screen will play it. It reports whether it can really be seen, because nobody may
 * approve an ad they haven't been shown, and offers another try when it didn't load.
 */
function Preview({ creativeId, mime, name, small, onState }: { creativeId: string; mime: string; name: string; small?: boolean; onState?: (id: string, state: FileState | null) => void }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let made = ''; let live = true;
    setUrl(''); setFailed(false); onState?.(creativeId, null);
    creativeBlobUrl(creativeId).then((next) => { made = next; if (live) setUrl(next); else URL.revokeObjectURL(next); }).catch(() => { if (live) { setFailed(true); onState?.(creativeId, 'failed'); } });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [creativeId, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = () => onState?.(creativeId, 'ready');
  const broken = () => { setFailed(true); onState?.(creativeId, 'failed'); };
  const look = small ? 'h-24 w-full rounded-md bg-black object-contain' : 'max-h-[60dvh] w-full rounded-lg bg-black object-contain md:max-h-[460px]';
  if (failed) return <div role="alert" className={`flex ${small ? 'min-h-24' : 'min-h-56'} flex-col items-center justify-center gap-2 rounded-lg bg-destructive/10 p-3 text-center text-[13px] text-destructive`} data-testid={`file-failed-${creativeId}`}>
    {t("The file didn't load.")}
    <button type="button" className={quiet} onClick={() => setTries(tries + 1)}>{t('Try again')}</button>
  </div>;
  if (!url) return <div className={`flex ${small ? 'h-24' : 'h-56'} items-center justify-center rounded-lg bg-muted text-[13px] text-muted-foreground`}>{t('Loading the file…')}</div>;
  if (mime.startsWith('video/')) return <video src={url} controls muted aria-label={name} onLoadedData={ready} onError={broken} className={look} />;
  return <img src={url} alt={name} onLoad={ready} onError={broken} className={look} />;
}

/** The words on an ad, English and Arabic each on a line of its own, so neither changes the other's order. */
function AdWordsShown({ text }: { text: string }) {
  const runs: Array<{ arabic: boolean; text: string }> = [];
  for (const part of text.split(/(?<=[.!?؟])\s+|\n+/).filter((line) => line.trim())) {
    const arabic = /[\u0600-\u06ff]/.test(part);
    const last = runs[runs.length - 1];
    if (last && last.arabic === arabic) last.text += ` ${part}`; else runs.push({ arabic, text: part });
  }
  return <>{runs.map((run, i) => <bdi key={i} data-no-translate lang={run.arabic ? 'ar' : 'en'} dir={run.arabic ? 'rtl' : 'ltr'} className={runs.length > 1 ? 'block w-fit max-w-full' : undefined}>“{run.text}”</bdi>)}</>;
}

/** What the check found about the file and the screens, one line each. */
function FitLines({ findings }: { findings: FitFinding[] }) {
  return <ul className="space-y-2">{findings.map((f) => <li key={f.id}><b className="font-semibold">{f.title}.</b> {f.detail} <span className="text-muted-foreground">{f.screens.length === 1 ? placeName(f.screens[0]!.name, f.screens[0]!.nameAr) : screensCounted(f.screens.length)}</span></li>)}</ul>;
}

// ------------------------------------------------------------------ one ad

type Ad = Stored<Submission>;
type Decision = 'approve' | 'refuse' | 'changes';
const filesOf = (ad: Ad) => [ad.data.creativeId, ...(ad.data.versions ?? []).map((v) => v.creativeId)];

function AdReview({ ad, canAct, shortcuts, onDecide }: { ad: Ad; canAct: boolean; shortcuts: boolean; /** Gives back the problem in words, or nothing when it went through. */ onDecide: (decision: Decision, note: string) => Promise<string> }) {
  const uid = useId();
  const s = ad.data;
  // Which files are really on the reviewer's screen: Approve stays off until every one of the ad's files is.
  const [files, setFiles] = useState<Record<string, FileState | null>>({});
  const onFile = useCallback((id: string, state: FileState | null) => setFiles((now) => (now[id] === state ? now : { ...now, [id]: state })), []);
  const [asking, setAsking] = useState<'changes' | 'refuse' | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const changesButton = useRef<HTMLButtonElement>(null);
  const refuseButton = useRef<HTMLButtonElement>(null);
  const waiting = filesOf(ad).filter((id) => files[id] !== 'ready');
  const canChange = (s.changeRounds ?? []).length < 3;
  const decides = canAct && ad.status === 'waiting';
  const act = async (decision: Decision) => {
    setBusy(true); setProblem('');
    setProblem(await onDecide(decision, note.trim()));
    setBusy(false);
  };
  const cancel = () => {
    const back = asking === 'changes' ? changesButton : refuseButton;
    setAsking(null);
    window.requestAnimationFrame(() => back.current?.focus());
  };
  useLetters(shortcuts && decides && !asking && !busy, (letter) => {
    if (letter === 'a') { if (!waiting.length) void act('approve'); }
    else if (letter === 'c') { if (canChange) setAsking('changes'); }
    else setAsking('refuse');
  });
  // Nothing but an outside model reads a picture, and never a video: then the line says it was the words that were checked.
  const wordsOnly = s.check.ai.mode === 'rules' || !s.mime.startsWith('image/');
  const places = s.places ?? [];
  const changed = s.fixOf ? changedWhat(s.fixOf) : [];
  const enough = note.trim().length >= 5;
  return <>
    <div className="min-w-0 space-y-3 md:row-span-2">
      <Preview creativeId={s.creativeId} mime={s.mime} name={s.title} onState={onFile} />
      {/* Every version is approved with the ad, so each one is shown here and never behind a fold. */}
      {(s.versions ?? []).length > 0 && <div data-testid={`versions-${ad.id}`}>
        <p className="text-[13px] text-muted-foreground">{t('Approving the ad approves these resized versions too.')}</p>
        <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{s.versions!.map((v) => <li key={v.creativeId} className="space-y-1 text-[13px]">
          <Preview creativeId={v.creativeId} mime={v.mime} name={`${v.width}×${v.height}`} small onState={onFile} />
          <div><bdi dir="ltr">{v.width}×{v.height}</bdi>{listSep()}{v.fit === 'crop' ? t('cropped') : t('fitted')} · {screensCounted(v.screens.length)}</div>
        </li>)}</ul>
      </div>}
    </div>
    <div className="min-w-0 space-y-2 text-[14px]">
      <dl className="divide-y divide-border">
        <Fact name={t('Brand')}>{s.submittedBy.organization}</Fact>
        <Fact name={t('Screens')} testId={`places-${ad.id}`}>{screensCounted(s.screens.length)}{listSep()}{t(countryName(s.country))}
          {places.length > 0 && <span className="block text-muted-foreground">{places.slice(0, 3).map((p) => placeLine([p.name, p.nameAr], [p.area, p.areaAr])).join(' | ')}{s.screens.length > 3 ? ` ${tf('and {n} more', { n: s.screens.length - Math.min(3, places.length) })}` : ''}</span>}</Fact>
        <Fact name={t('Dates')}>{tf('from {from} to {to}', { from: when(s.validFrom), to: when(s.validTo) })}{s.dailyHours && <span className="block text-muted-foreground">{tf('{start} to {end} daily', { start: s.dailyHours.start, end: s.dailyHours.end })}</span>}</Fact>
        {s.fixOf && <Fact name={t('Changed')}>{changed.join(listSep())}<span className="block text-muted-foreground">{s.fixOf.asked ? t('The reviewer asked:') : t('It was refused because:')} <bdi data-no-translate>“{s.fixOf.note}”</bdi></span></Fact>}
        {/* The page behind the code is approved with the ad, so it always shows. */}
        {(s.landingUrl || !s.fixOf) && <Fact name={t('Website')} testId={s.landingUrl ? `landing-${ad.id}` : undefined}>{s.landingUrl ? <><bdi dir="ltr" className="break-all">{s.landingUrl}</bdi><span className="block text-muted-foreground">{s.qrOnScreen ? t('Opens from a code shown on the screen. Approved with the ad.') : t('Approved with the ad.')}</span></> : t('No link')}</Fact>}
        {/* Only some ads have these, and each one changes what people see or who it is for. */}
        {s.moment && <Fact name={t('Moment')} testId={`moment-${ad.id}`}>{momentSentence(s.moment.description)}</Fact>}
        {s.liveLine && <Fact name={t('Live text')} testId={`live-line-${ad.id}`}><bdi>“{s.liveLine.template}”</bdi> <span className="text-muted-foreground">({t(s.liveLine.position)})</span></Fact>}
        {aimedAtMinors(s.targetAge) && <Fact name={t('Ages')} testId={`minors-${ad.id}`}><span className={`font-semibold ${warn}`}>{t('Aimed at under-18s')}</span> ({tf('ages {ages}', { ages: agesText(s.targetAge!.min, s.targetAge!.max) })})</Fact>}
        {(s.adPermit || s.check.findings.some((f) => f.permit)) && <Fact name={t('Ad permit')} testId={`ad-permit-${ad.id}`}>{s.adPermit ? <bdi>{s.adPermit}</bdi> : <span className={`font-semibold ${warn}`}>{t('No ad permit given')}</span>}</Fact>}
      </dl>
      <Fold className="border-t border-border" testId={`check-${ad.id}`} title={<span className="flex flex-wrap items-center gap-x-1.5" data-testid={wordsOnly ? `picture-not-read-${ad.id}` : undefined}>
        {s.check.verdict === 'clear' ? <CheckCircle2 size={15} className={`shrink-0 ${verdictTone.clear}`} aria-hidden /> : <AlertTriangle size={15} className={`shrink-0 ${verdictTone[s.check.verdict]}`} aria-hidden />}
        {wordsOnly ? t('Automatic check of the words:') : t('Automatic check:')} <span className={verdictTone[s.check.verdict]}>{t(verdictText[s.check.verdict])}</span>
        {s.check.findings.length > 0 && <span className="font-normal text-muted-foreground">({thingsToCheck(s.check.findings.length)})</span>}</span>}>
        <div className="space-y-3 rounded-lg bg-muted/50 p-3">
          {s.check.findings.length > 0 ? <ul className="space-y-2">{s.check.findings.map((f) => <li key={f.ruleId + f.detail}><b className="font-semibold">{f.title}.</b> {f.detail}</li>)}</ul> : <p>{s.check.summary}</p>}
          {(s.check.fit ?? []).length > 0 && <div data-testid={`fit-${ad.id}`}><FitLines findings={s.check.fit!} /></div>}
          {s.copy && <p><span className="text-muted-foreground">{t('Words on the ad')}:</span> <AdWordsShown text={s.copy} /></p>}
          <p className="text-[13px] text-muted-foreground">{t(aiLabel(s.check.ai))}</p>
        </div>
      </Fold>
      {s.fixOf && <Fold className="border-t border-border" title={t('See each change')}><WhatChanged fix={s.fixOf} preview={(id, mime) => <Preview creativeId={id} mime={mime} name={t('Before')} />} /></Fold>}
      {ad.status === 'changes' && <p className="border-t border-border pt-3" data-testid={`changes-asked-${ad.id}`}>{tf('Changes asked by {name} on {date}', { name: s.changesAsked?.name ?? '', date: when(s.changesAsked?.at ?? null) })}: <bdi data-no-translate>{s.changesAsked?.note}</bdi></p>}
      {(ad.status === 'approved' || ad.status === 'refused') && <p className="border-t border-border pt-3">{ad.status === 'approved' ? tf('Approved by {name} on {date}', { name: s.decision?.name ?? '', date: when(s.decision?.at ?? null) }) : tf('Refused by {name} on {date}', { name: s.decision?.name ?? '', date: when(s.decision?.at ?? null) })}{s.decision?.note ? <>: <bdi data-no-translate>{s.decision.note}</bdi></> : null}</p>}
      {ad.status === 'waiting' && !canAct && <p className="border-t border-border pt-3 text-muted-foreground" data-testid={`waiting-read-only-${ad.id}`}>{t('Waiting for review')}</p>}
    </div>
    {decides && <div className={actionBar} data-testid={`decide-${ad.id}`}>
      {problem && <div className="basis-full"><Problem text={problem} /></div>}
      {asking === null ? <>
        <button type="button" className={`${primary} basis-full sm:basis-auto`} disabled={busy || waiting.length > 0} aria-keyshortcuts={shortcuts ? 'A' : undefined} aria-describedby={waiting.length ? `${uid}-why` : undefined} onClick={() => void act('approve')} data-testid={`approve-${ad.id}`}>{busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <CheckCircle2 size={14} aria-hidden />} {t('Approve')} {shortcuts && <Key letter="A" />}</button>
        {canChange && <button ref={changesButton} type="button" className={`${quiet} flex-1 sm:flex-none`} disabled={busy} aria-keyshortcuts={shortcuts ? 'C' : undefined} onClick={() => setAsking('changes')} data-testid={`changes-${ad.id}`}><PencilLine size={14} aria-hidden /> {t('Ask for changes')} {shortcuts && <Key letter="C" />}</button>}
        <button ref={refuseButton} type="button" className={`${quiet} flex-1 sm:flex-none`} disabled={busy} aria-keyshortcuts={shortcuts ? 'R' : undefined} onClick={() => setAsking('refuse')} data-testid={`refuse-${ad.id}`}><XCircle size={14} aria-hidden /> {t('Refuse')} {shortcuts && <Key letter="R" />}</button>
        {waiting.length > 0 && <p id={`${uid}-why`} className={`basis-full text-[13px] ${waiting.some((id) => files[id] === 'failed') ? warn : 'text-muted-foreground'}`} data-testid={`approve-why-${ad.id}`}>{waiting.some((id) => files[id] === 'failed') ? t("You can approve once the ad's file shows. Press Try again on the file.") : t("You can approve once the ad's file shows.")}</p>}
      </> : <>
        <NoteStep key={asking} id={`${uid}-note`} least={5} value={note} onChange={setNote} testId={`review-note-${ad.id}`}
          title={asking === 'changes' ? t('What should the brand change?') : t('Why is the ad refused? The brand sees this.')} />
        {asking === 'changes'
          ? <button type="button" className={primary} disabled={busy || !enough} onClick={() => void act('changes')} data-testid={`changes-send-${ad.id}`}>{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{t('Send to the brand')}</button>
          : <ConfirmStep label={t('Refuse')} question={t('Refuse this ad? The brand gets your note and can send a fixed version.')} yes={t('Refuse the ad')} tone="danger" disabled={!enough} busy={busy} onYes={() => act('refuse')} testId={`refuse-send-${ad.id}`} />}
        <button type="button" className={quiet} disabled={busy} onClick={cancel}>{t('Back')}</button>
        {asking === 'changes' && <p className="basis-full text-[13px] text-muted-foreground">{t('The booking and its dates stay. The fixed ad comes back here.')}</p>}
      </>}
    </div>}
  </>;
}

// ------------------------------------------------------------------ the page

const statePill: Record<string, [string, string]> = {
  approved: ['Approved', 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'],
  refused: ['Refused', 'bg-destructive/10 text-destructive'],
  changes: ['Changes asked', 'bg-amber-500/10 text-amber-700 dark:text-amber-400'],
};
const DECIDED = 'approved,refused,changes';

export function ApprovalsQueuePage() {
  const { mode, canAct } = useReviewRights();
  const [tab, setTab] = useState<'waiting' | typeof DECIDED>('waiting');
  const queue = useLoad(() => listSubmissions(tab).then((r) => r.submissions), [tab], { clear: true });
  // The open ad. Until one is picked, the first one waiting is open, so a visit starts with the work and not with a list.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [permitOpen, setPermitOpen] = useState(false);
  // What just happened, kept in view while the next ad comes up.
  const [said, setSaid] = useState<{ text: string; tone: 'good' | 'warn'; approved?: boolean } | null>(null);
  // Goes up when an ad turned out to have changed, so its review starts over.
  const [round, setRound] = useState(0);
  // Ten lines at a time, so a long queue stays short on a phone.
  const [limit, setLimit] = useState(10);
  const show = (next: typeof tab) => { setTab(next); setPicked(undefined); setLimit(10); setSaid(null); };
  const rows = queue.data ?? [];
  // The number on the bell, for people who decide. The list of past decisions doesn't count.
  useTellNeedsYou(canAct && tab === 'waiting' && queue.data ? rows.length : null);
  const gone = typeof picked === 'string' && !rows.some((row) => row.id === picked);
  const openId = picked === undefined || gone ? (tab === 'waiting' ? rows[0]?.id : undefined) : picked;

  const act = async (ad: Ad, decision: Decision, note: string): Promise<string> => {
    setSaid(null);
    const next = rows[rows.findIndex((row) => row.id === ad.id) + 1]?.id ?? rows.find((row) => row.id !== ad.id)?.id;
    try {
      await decide(ad.id, decision, note, { sha256: ad.data.sha256, updatedAt: ad.updatedAt });
    } catch (problem) {
      // The brand changed it in the meantime: nothing was decided, and the new version takes its place.
      if (problemCode(problem) === 'VERSION_CHANGED') {
        await queue.refresh();
        setSaid({ tone: 'warn', text: t('The brand changed this ad while you had it open, so nothing was decided. This is the new version.') });
        setRound((n) => n + 1); setPicked(ad.id); goTo(ad.id);
        return '';
      }
      // A colleague decided it first: say so and take it off the list, instead of leaving buttons that can't work.
      if (problemCode(problem) === 'ALREADY_DECIDED') {
        await queue.refresh();
        setSaid({ tone: 'warn', text: t((problem as Error).message) });
        setPicked(next); if (next) goTo(next);
        return '';
      }
      return t(problem instanceof Error ? problem.message : 'That did not work');
    }
    const left = rows.length - 1;
    setSaid({ tone: 'good', approved: decision === 'approve', text: `${decision === 'approve' ? t('Approved.') : decision === 'changes' ? t('Changes asked. The brand gets your note.') : t('Refused.')} ${left === 0 ? t('Nothing else is waiting.') : counted(left, { one: '1 ad left.', two: '2 ads left.', few: '{n} ads left, 3 to 10', many: '{n} ads left.' })}` });
    await queue.refresh();
    setPicked(next);
    if (next) goTo(next);
    return '';
  };

  return <Page testId="approvals-queue" title={mode === 'orkiva' ? t('Ads to verify') : t('Ads to approve')} intro={!isReviewOff(queue.error) && canAct ? t('Look at the picture, then decide.') : undefined}>
    <ReviewerNotice testId="approvals-reviewer-notice" what="ads" />
    {isReviewOff(queue.error) ? <ReviewOffNotice /> : <>
      <PermitsToCheck onOpen={setPermitOpen} />
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented name={t('Show')} value={tab} options={[['waiting', t('Waiting')], [DECIDED, t('Decided')]] as const} onChange={show} />
          {rows.length > 0 && <span className="text-[14px] text-muted-foreground" data-testid="queue-count">{tab === 'waiting'
            ? counted(rows.length, { one: '1 ad waiting', two: '2 ads waiting', few: '{n} ads waiting, 3 to 10', many: '{n} ads waiting' })
            : counted(rows.length, { one: '1 decision', two: '2 decisions', few: '{n} decisions, 3 to 10', many: '{n} decisions' })}</span>}
        </div>
        {/* Stays in view while the next ad comes up, so the reviewer sees that the last decision went through. */}
        {said && <div className="sticky top-[calc(60px+env(safe-area-inset-top))] z-20 space-y-2 rounded-lg bg-background">
          <p role={said.tone === 'warn' ? 'alert' : 'status'} className={`rounded-lg px-3 py-2 text-[14px] font-medium ${said.tone === 'warn' ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'}`} data-testid={said.tone === 'warn' ? 'queue-changed' : 'queue-done'}>{said.text}</p>
          {said.approved && <DemoNextStep role="advertiser" text={t('Next in this demo: pay the bill as the advertiser, so the ad can play.')} action={t('Open the advertiser')} />}
        </div>}
        <Problem text={queue.error} onRetry={queue.refresh} />
        {!queue.data ? (queue.error ? null : <Loading />) : rows.length === 0 ? <div className={card}><p className="text-[14px] text-muted-foreground">{tab === 'waiting' ? t('Nothing is waiting. New ads appear here as brands send them.') : t('No decisions yet.')}</p></div>
          : <ul className={`${card} divide-y divide-border !py-1`}>{rows.slice(0, limit).map((s) => {
            const open = openId === s.id;
            const pill = tab === 'waiting' ? undefined : statePill[s.status];
            return <li key={s.id} tabIndex={-1} data-review={s.id} className={`${scrollStop} outline-none`} aria-label={s.data.title} data-testid={`submission-${s.id}`}>
              <RowHead as="h2" open={open} panel={`ad-${s.id}`} onToggle={() => setPicked(open ? null : s.id)} testId={`open-${s.id}`}
                title={<bdi data-no-translate>{s.data.title}</bdi>} line={[s.data.submittedBy.organization, screensCounted(s.data.screens.length), when(s.createdAt)].join(' · ')}
                pill={pill && <span className={`rounded-full px-2 py-0.5 text-[13px] font-medium ${pill[1]}`}>{t(pill[0])}</span>} />
              {/* A new version starts clean: its own pictures to load, and nothing typed for the old one sent by mistake. */}
              {open && <div id={`ad-${s.id}`} className={openLayout}><AdReview key={`${round}-${s.updatedAt}-${s.data.sha256}`} ad={s} canAct={canAct} shortcuts={canAct && !permitOpen} onDecide={(decision, note) => act(s, decision, note)} /></div>}
            </li>;
          })}</ul>}
        {rows.length > limit && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setLimit(limit + 10)} data-testid="button-queue-more">{tf('Show 10 more ({n} left)', { n: rows.length - limit })}</button>}
      </div>
    </>}
  </Page>;
}

// ------------------------------------------------------------------ permits

/** False on phones whose browser has no PDF viewer of its own, where the box would stay empty. */
const canShowPdf = () => (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled !== false && !/Android|iPhone|iPad/i.test(navigator.userAgent);

/** The permit document, shown inside the portal. It's fetched with the reviewer's own session and never leaves the page. */
function PermitViewer({ screenId, name, onSeen }: { screenId: string; name: string; /** The document is really on the page. */ onSeen: () => void }) {
  const [file, setFile] = useState<{ url: string; mime: string } | null>(null);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let url = ''; let live = true;
    setError(''); setFile(null);
    openPermitFile(screenId).then((f) => { url = f.url; if (live) setFile(f); else URL.revokeObjectURL(f.url); }, (problem) => { if (live) setError(problem instanceof Error ? problem.message : 'The file could not be opened'); });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [screenId, tries]);
  const title = tf('Permit document {name}', { name });
  return <div data-testid={`permit-viewer-${screenId}`}>
    {error ? <Problem text={t(error)} onRetry={() => setTries(tries + 1)} />
      : !file ? <div className="flex h-56 items-center justify-center rounded-lg bg-muted text-[13px] text-muted-foreground">{t('Loading the file…')}</div>
      : file.mime === 'application/pdf' ? (canShowPdf() ? <iframe title={title} src={file.url} onLoad={onSeen} className="h-[420px] w-full rounded-lg bg-white" />
        : <div className="rounded-lg bg-muted/50 p-4 text-center"><p className="mb-3 text-[14px] text-muted-foreground">{t('This phone opens the document in its own page.')}</p><a href={file.url} target="_blank" rel="noreferrer" onClick={onSeen} className={quiet}>{t('Open the document')}</a></div>)
      : <img src={file.url} alt={title} onLoad={onSeen} onError={() => setError('The file could not be opened')} className="max-h-[460px] w-full rounded-lg bg-white object-contain" />}
    {file && (file.mime !== 'application/pdf' || canShowPdf()) && <a href={file.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-[44px] items-center text-[13px] text-muted-foreground hover:text-foreground">{t('Open in a new tab')}</a>}
  </div>;
}

/** What the automatic permit checks found: problems and things to check by eye are counted apart. */
function PermitFlags({ checks }: { checks: PermitToCheck['checks'] }) {
  const problems = checks.filter((c) => c.ok === false).length;
  const look = checks.filter((c) => c.ok === null).length;
  const Icon = problems ? XCircle : look ? AlertTriangle : CheckCircle2;
  const tone = problems ? 'text-destructive' : look ? warn : verdictTone.clear;
  const found = [problems ? counted(problems, { one: '1 problem', two: '2 problems', few: '{n} problems, 3 to 10', many: '{n} problems' }) : '', look ? thingsToCheck(look) : ''].filter(Boolean).join(listSep());
  return <span className="flex flex-wrap items-center gap-x-1.5"><Icon size={15} className={`shrink-0 ${tone}`} aria-hidden />{t('Automatic check:')} <span className={tone}>{found || t('Looks fine')}</span></span>;
}

function PermitReview({ permit: p, onDecide }: { permit: PermitToCheck; onDecide: (decision: 'accept' | 'refuse', note: string) => Promise<string> }) {
  const uid = useId();
  // A permit with a document can be accepted only after the document was really shown here.
  const [seen, setSeen] = useState(!p.file);
  const [refusing, setRefusing] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const refuseButton = useRef<HTMLButtonElement>(null);
  const act = async (decision: 'accept' | 'refuse') => { setBusy(true); setProblem(''); setProblem(await onDecide(decision, note.trim())); setBusy(false); };
  return <>
    <div className="min-w-0 md:row-span-2">{p.file ? <PermitViewer screenId={p.id} name={p.file.name} onSeen={() => setSeen(true)} /> : <div className={`flex h-32 items-center justify-center rounded-lg bg-muted text-[14px] font-medium ${warn}`}>{t('No document attached')}</div>}</div>
    <div className="min-w-0 space-y-2 text-[14px]">
      <dl className="divide-y divide-border">
        <Fact name={t('Owner')}>{p.ownerOrganizationName}</Fact>
        <Fact name={t('Place')}>{placeName(p.area, p.areaAr)}{listSep()}{t(p.countryName)}</Fact>
        <Fact name={t('Permit')}><bdi>{p.permitRef}</bdi></Fact>
        <Fact name={t('Valid until')}>{permitDay(p.permitExpiresOn)}{p.renewal && p.acceptedUntil && <span className="block text-muted-foreground" data-testid={`permit-renewal-tag-${p.id}`}>{tf('A renewal. The current permit runs to {date}.', { date: permitDay(p.acceptedUntil) })}</span>}</Fact>
      </dl>
      <Fold className="border-t border-border" title={<PermitFlags checks={p.checks} />}>
        <ul className="space-y-2 rounded-lg bg-muted/50 p-3" data-testid={`permit-checks-${p.id}`}>{p.checks.map((c) => <li key={c.id} className="flex gap-2">
          {c.ok === true ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-label={t('Fine')} /> : c.ok === false ? <XCircle size={15} className="mt-0.5 shrink-0 text-destructive" aria-label={t('Problem')} /> : <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" aria-label={t('To check')} />}
          <span><span className="font-medium">{c.title}</span><span className="block text-[13px] text-muted-foreground">{c.detail}</span></span>
        </li>)}</ul>
      </Fold>
    </div>
    <div className={actionBar}>
      {problem && <div className="basis-full"><Problem text={problem} /></div>}
      {!refusing ? <>
        <button type="button" className={`${primary} flex-1 sm:flex-none`} disabled={busy || !seen} aria-describedby={seen ? undefined : `${uid}-why`} onClick={() => void act('accept')} data-testid={`permit-accept-${p.id}`}><CheckCircle2 size={14} aria-hidden /> {t('Accept')}</button>
        <button ref={refuseButton} type="button" className={`${quiet} flex-1 sm:flex-none`} disabled={busy} onClick={() => setRefusing(true)} data-testid={`permit-refuse-${p.id}`}><XCircle size={14} aria-hidden /> {t('Refuse')}</button>
        {!seen && <p id={`${uid}-why`} className="basis-full text-[13px] text-muted-foreground" data-testid={`permit-why-${p.id}`}>{t('You can accept it once the document shows.')}</p>}
      </> : <>
        <NoteStep id={`${uid}-note`} least={1} value={note} onChange={setNote} testId={`permit-note-${p.id}`} title={t('Why is the permit refused? The owner sees this.')} />
        <ConfirmStep label={t('Refuse')} question={t("Refuse this permit? The owner gets your note, and brands still can't book the screen.")} yes={t('Refuse the permit')} tone="danger" disabled={!note.trim()} busy={busy} onYes={() => act('refuse')} testId={`permit-refuse-send-${p.id}`} />
        <button type="button" className={quiet} disabled={busy} onClick={() => { setRefusing(false); window.requestAnimationFrame(() => refuseButton.current?.focus()); }}>{t('Back')}</button>
      </>}
    </div>
  </>;
}

/** Owners' screen permits waiting for a check. A screen can't be booked until its permit is accepted. */
function PermitsToCheck({ onOpen }: { /** While a permit is open, the letters for the ad below are off. */ onOpen: (open: boolean) => void }) {
  // The government reviewer, or ORKIVA's administrators and compliance staff while ORKIVA Verification is on.
  const { canAct: reviewer } = useReviewRights();
  const permits = useLoad(() => (reviewer ? getPermitsToCheck().then((r) => r.permits) : Promise.resolve([] as PermitToCheck[])), [reviewer]);
  const [open, setOpen] = useState('');
  const pick = (id: string) => { setOpen(id); onOpen(Boolean(id)); };
  // Reached from "Permits waiting" on Live view (#permits): the list comes into view with the first one open.
  const first = permits.data?.[0]?.id ?? '';
  useEffect(() => {
    if (!first || window.location.hash !== '#permits') return;
    setOpen((now) => now || first); onOpen(true);
    document.getElementById('permits')?.scrollIntoView({ block: 'start' });
  }, [first]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!reviewer || !permits.data || permits.data.length === 0) return permits.error ? <Problem text={permits.error} onRetry={permits.refresh} /> : null;
  const rows = permits.data;
  const act = async (id: string, decision: 'accept' | 'refuse', note: string) => {
    const next = rows[rows.findIndex((row) => row.id === id) + 1]?.id ?? rows.find((row) => row.id !== id)?.id ?? '';
    try { await reviewPermit(id, decision, note); } catch (problem) { return t(problem instanceof Error ? problem.message : 'That did not work'); }
    await permits.refresh();
    pick(next);
    if (next) goTo(next);
    return '';
  };
  return <section className="scroll-mt-24 space-y-3" id="permits" data-testid="permits-to-check">
    <h2 className={h2Class}>{tf('Permits to check ({n})', { n: rows.length })}</h2>
    <ul className={`${card} divide-y divide-border !py-1`}>{rows.map((p) => {
      const isOpen = open === p.id;
      return <li key={p.id} tabIndex={-1} data-review={p.id} aria-label={placeName(p.name, p.nameAr)} className={`${scrollStop} outline-none`} data-testid={`permit-${p.id}`}>
        <RowHead open={isOpen} panel={`permit-panel-${p.id}`} onToggle={() => pick(isOpen ? '' : p.id)} testId={`permit-open-${p.id}`} title={placeName(p.name, p.nameAr)} line={[p.ownerOrganizationName, placeName(p.area, p.areaAr), t(p.countryName)].join(' · ')}
          pill={p.renewal ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[13px] font-medium text-primary">{t('Renewal')}</span> : undefined} />
        {isOpen && <div id={`permit-panel-${p.id}`} className={openLayout}><PermitReview permit={p} onDecide={(decision, note) => act(p.id, decision, note)} /></div>}
      </li>;
    })}</ul>
  </section>;
}
