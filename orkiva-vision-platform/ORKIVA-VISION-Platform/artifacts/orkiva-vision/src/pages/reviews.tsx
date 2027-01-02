import { useTellNeedsYou } from '@/lib/needs-you';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, Loader2, Maximize2, Minimize2, XCircle } from 'lucide-react';
import { aiLabel, countryName, creativeBlobUrl, decide, listSubmissions, problemCode, when, type FitFinding, type Stored, type Submission, type TargetAge } from '@/lib/market-client';
import { getPermitsToCheck, openPermitFile, reviewPermit, type PermitToCheck } from '@/lib/governance-client';
import { useReviewRights } from '@/lib/approval-authority';
import { field, h2Class, label, Loading, Page, Problem, quiet, Segmented, useLoad } from '@/components/app-ui';
import { AdThumb } from '@/components/ad-thumb';
import { Empty, mainButton, Row, Rows, SearchBox, Tile } from '@/components/rows';
import { ConfirmStep } from '@/components/confirm-step';
import { DemoNextStep } from '@/components/demo-role-bar';
import { Fold } from '@/components/fold';
import { isReviewOff, ReviewOffNotice } from '@/components/review-off';
import { ReviewerNotice } from '@/components/reviewer-notice';
import { changedWhat, WhatChanged } from '@/components/what-changed';
import { counted, listSep, screensCounted } from '@/lib/counted';
import { daysText } from '@/lib/range-text';
import { fmtDate } from '@/lib/dates';
import { THINGS } from '@/lib/kinds';
import { isSandboxBuild } from '@/lib/demo-link';
import { momentSentence } from '@/lib/moment-words';
import { placeLine, placeList, placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/**
 * Ads to approve, and the permits to check with them. The page opens on the work itself: the ad, large, the few facts
 * that decide it, and the decision in the thumb's reach. The rest wait below it as rows with their pictures.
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

const scrollStop = isSandboxBuild ? 'scroll-mt-64 sm:scroll-mt-48' : 'scroll-mt-32';
/** The open item: its picture first, edge to edge on a phone, then the facts and the decision. Side by side from a tablet up. */
const openCard = `${scrollStop} rounded-xl border border-card-border bg-card outline-none md:grid md:grid-cols-2 md:grid-rows-[auto_1fr] md:gap-x-6 md:p-5 lg:grid-cols-[minmax(0,56fr)_minmax(0,44fr)]`;
const pictureSide = 'min-w-0 space-y-3 md:row-span-2';
const factSide = 'min-w-0 px-4 pt-4 text-[16px] leading-6 md:p-0';
/** Above the phone's own tab bar, over the card it belongs to. */
const actionBar = 'flex flex-wrap items-center gap-2 p-4 max-sm:sticky max-sm:bottom-[calc(68px+env(safe-area-inset-bottom))] max-sm:z-10 max-sm:mt-3 max-sm:rounded-b-xl max-sm:border-t max-sm:border-border max-sm:bg-card max-sm:py-3 md:col-start-2 md:self-start md:px-0 md:pb-0';

/** Where the person is in the list, the name, and who sent it. */
function OpenHead({ place, title, line, pill, testId }: { place?: string; title: ReactNode; line: string; pill?: ReactNode; testId?: string }) {
  return <header className="pb-2">
    {(place || pill) && <div className="mb-1 flex flex-wrap items-center gap-2 text-[14px] font-medium text-accent">{place && <span data-testid={testId}>{place}</span>}{pill}</div>}
    <h2 className="text-[20px] font-semibold leading-7 tracking-[-.02em] [overflow-wrap:anywhere]">{title}</h2>
    <p className="mt-0.5 text-[15px] text-muted-foreground [overflow-wrap:anywhere]">{line}</p>
  </header>;
}

function Fact({ name, children, testId }: { name: string; children: ReactNode; testId?: string }) {
  return <div className="grid grid-cols-[80px_minmax(0,1fr)] gap-3 py-2.5" data-testid={testId}><dt className="text-[14px] leading-6 text-muted-foreground">{name}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd></div>;
}
/** The quieter second line of a fact. */
const second = 'block text-[14px] leading-5 text-muted-foreground';

/** The letter that does the same as the button. Only wide screens have the keyboard it is for. */
const Key = ({ letter }: { letter: string }) => <kbd aria-hidden className="hidden rounded border border-current px-1 text-[12px] font-normal leading-4 opacity-60 lg:inline">{letter}</kbd>;

/** The note the other side reads: asked for only once "Ask for changes" or "Refuse" is pressed, and needed before it goes. */
function NoteStep({ id, title, least, value, onChange, testId }: { id: string; title: string; least: number; value: string; onChange: (next: string) => void; testId: string }) {
  return <div className="basis-full">
    <label className={label} htmlFor={id}>{title}</label>
    <textarea id={id} className={field} rows={2} required autoFocus maxLength={400} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={`${id}-least`} data-testid={testId} />
    {value.trim().length < least && <p id={`${id}-least`} className="mt-1 text-[14px] text-muted-foreground">{t('Needed before you send it.')}</p>}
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
  const [large, setLarge] = useState(false);
  useEffect(() => {
    let made = ''; let live = true;
    setUrl(''); setFailed(false); onState?.(creativeId, null);
    creativeBlobUrl(creativeId).then((next) => { made = next; if (live) setUrl(next); else URL.revokeObjectURL(next); }).catch(() => { if (live) { setFailed(true); onState?.(creativeId, 'failed'); } });
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [creativeId, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = () => onState?.(creativeId, 'ready');
  const broken = () => { setFailed(true); onState?.(creativeId, 'failed'); };
  const look = small ? 'h-24 w-full rounded-md bg-black object-contain' : `${large ? '' : 'max-h-[34dvh] md:max-h-[520px]'} min-h-40 w-full rounded-t-[11px] bg-black object-contain md:rounded-lg`;
  const shape = small ? 'rounded-lg' : 'rounded-t-[11px] md:rounded-lg';
  if (failed) return <div role="alert" className={`flex ${small ? 'min-h-24' : 'min-h-56'} ${shape} flex-col items-center justify-center gap-2 bg-destructive/10 p-3 text-center text-[14px] text-destructive`} data-testid={`file-failed-${creativeId}`}>
    {t("The file didn't load.")}
    <button type="button" className={quiet} onClick={() => setTries(tries + 1)}>{t('Try again')}</button>
  </div>;
  if (!url) return <div className={`flex ${small ? 'h-24' : 'h-52 md:h-72'} ${shape} items-center justify-center bg-muted text-[14px] text-muted-foreground`}>{t('Loading the file…')}</div>;
  if (mime.startsWith('video/')) return <video src={url} controls muted aria-label={name} onLoadedData={ready} onError={broken} className={look} />;
  const picture = <img src={url} alt={name} onLoad={ready} onError={broken} className={look} />;
  // The picture leaves room for who sent it and when it runs. One press shows it full width, to read the small print.
  return small ? picture : <button type="button" onClick={() => setLarge(!large)} aria-expanded={large} aria-label={large ? tf('Make {name} smaller', { name }) : tf('Show {name} larger', { name })} className="relative block w-full rounded-t-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:rounded-lg" data-testid={`enlarge-${creativeId}`}>{picture}
    <span className="absolute bottom-3 end-3 grid h-9 w-9 place-items-center rounded-full bg-black/60 text-white" aria-hidden>{large ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</span></button>;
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

function AdReview({ ad, place, canAct, shortcuts, onDecide }: { ad: Ad; /** "Ad 1 of 6" */ place?: string; canAct: boolean; shortcuts: boolean; /** Gives back the problem in words, or nothing when it went through. */ onDecide: (decision: Decision, note: string) => Promise<string> }) {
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
    <div className={pictureSide}>
      <Preview creativeId={s.creativeId} mime={s.mime} name={s.title} onState={onFile} />
      {/* Every version is approved with the ad, so each one is shown here and never behind a fold. */}
      {(s.versions ?? []).length > 0 && <div data-testid={`versions-${ad.id}`} className="px-4 md:px-0">
        <p className="text-[14px] text-muted-foreground">{t('Approving the ad approves these resized versions too.')}</p>
        <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{s.versions!.map((v) => <li key={v.creativeId} className="space-y-1 text-[14px]">
          <Preview creativeId={v.creativeId} mime={v.mime} name={`${v.width}×${v.height}`} small onState={onFile} />
          <div><bdi dir="ltr">{v.width}×{v.height}</bdi>{listSep()}{v.fit === 'crop' ? t('cropped') : t('fitted')} · {screensCounted(v.screens.length)}</div>
        </li>)}</ul>
      </div>}
    </div>
    <div className={factSide}>
      <OpenHead place={place} testId="queue-count" title={<bdi data-no-translate>{s.title}</bdi>} line={[s.submittedBy.organization, tf('sent {when}', { when: when(ad.createdAt) })].join(' · ')}
        pill={statePill[ad.status] && <span className={`rounded-full px-2 py-0.5 text-[13px] font-medium ${statePill[ad.status]![1]}`}>{t(statePill[ad.status]![0])}</span>} />
      <dl className="divide-y divide-border border-t border-border">
        <Fact name={t('Screens')} testId={`places-${ad.id}`}>{screensCounted(s.screens.length)}{listSep()}{t(countryName(s.country))}
          {places.length > 0 && <span className={second}>{places.slice(0, 3).map((p) => placeLine([p.name, p.nameAr], [p.area, p.areaAr])).join(' | ')}{s.screens.length > 3 ? ` ${tf('and {n} more', { n: s.screens.length - Math.min(3, places.length) })}` : ''}</span>}</Fact>
        <Fact name={t('Dates')}>{daysText(s.validFrom, s.validTo)}{s.dailyHours && <span className={second}>{tf('{start} to {end} daily', { start: s.dailyHours.start, end: s.dailyHours.end })}</span>}</Fact>
        {s.fixOf && <Fact name={t('Changed')}>{changed.join(listSep())}<span className={second}>{s.fixOf.asked ? t('The reviewer asked:') : t('It was refused because:')} <bdi data-no-translate>“{s.fixOf.note}”</bdi></span></Fact>}
        {/* The page behind the code is approved with the ad, so it always shows here. Without one, the line is in the fold below. */}
        {s.landingUrl && <Fact name={t('Website')} testId={`landing-${ad.id}`}><bdi dir="ltr" className="break-all">{s.landingUrl}</bdi><span className={second}>{s.qrOnScreen ? t('Opens from a code shown on the screen. Approved with the ad.') : t('Approved with the ad.')}</span></Fact>}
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
        <div className="space-y-3 rounded-lg bg-muted/50 p-3 text-[15px]">
          {s.check.findings.length > 0 ? <ul className="space-y-2">{s.check.findings.map((f) => <li key={f.ruleId + f.detail}><b className="font-semibold">{f.title}.</b> {f.detail}</li>)}</ul> : <p>{s.check.summary}</p>}
          {(s.check.fit ?? []).length > 0 && <div data-testid={`fit-${ad.id}`}><FitLines findings={s.check.fit!} /></div>}
          {!s.landingUrl && <p><span className="text-muted-foreground">{t('Website')}:</span> {t('No link')}</p>}
          {s.copy && <p><span className="text-muted-foreground">{t('Words on the ad')}:</span> <AdWordsShown text={s.copy} /></p>}
          <p className="text-[14px] text-muted-foreground">{t(aiLabel(s.check.ai))}</p>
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
        <button type="button" className={`${mainButton} basis-full`} disabled={busy || waiting.length > 0} aria-keyshortcuts={shortcuts ? 'A' : undefined} aria-describedby={waiting.length ? `${uid}-why` : undefined} onClick={() => void act('approve')} data-testid={`approve-${ad.id}`}>{busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <CheckCircle2 size={18} aria-hidden />} {t('Approve')} {shortcuts && <Key letter="A" />}</button>
        {canChange && <button ref={changesButton} type="button" className={`${quiet} flex-1 px-3`} disabled={busy} aria-keyshortcuts={shortcuts ? 'C' : undefined} onClick={() => setAsking('changes')} data-testid={`changes-${ad.id}`}>{t('Ask for changes')} {shortcuts && <Key letter="C" />}</button>}
        <button ref={refuseButton} type="button" className={`${quiet} flex-1 px-3`} disabled={busy} aria-keyshortcuts={shortcuts ? 'R' : undefined} onClick={() => setAsking('refuse')} data-testid={`refuse-${ad.id}`}>{t('Refuse')} {shortcuts && <Key letter="R" />}</button>
        {waiting.length > 0 && <p id={`${uid}-why`} className={`basis-full text-[14px] ${waiting.some((id) => files[id] === 'failed') ? warn : 'text-muted-foreground'}`} data-testid={`approve-why-${ad.id}`}>{waiting.some((id) => files[id] === 'failed') ? t("You can approve once the ad's file shows. Press Try again on the file.") : t("You can approve once the ad's file shows.")}</p>}
      </> : <>
        <NoteStep key={asking} id={`${uid}-note`} least={5} value={note} onChange={setNote} testId={`review-note-${ad.id}`}
          title={asking === 'changes' ? t('What should the brand change?') : t('Why is the ad refused? The brand sees this.')} />
        {asking === 'changes'
          ? <button type="button" className={`${mainButton} basis-full`} disabled={busy || !enough} onClick={() => void act('changes')} data-testid={`changes-send-${ad.id}`}>{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{t('Send to the brand')}</button>
          : <ConfirmStep label={t('Refuse')} question={t('Refuse this ad? The brand gets your note and can send a fixed version.')} yes={t('Refuse the ad')} tone="danger" disabled={!enough} busy={busy} onYes={() => act('refuse')} testId={`refuse-send-${ad.id}`} />}
        <button type="button" className={quiet} disabled={busy} onClick={cancel}>{t('Back')}</button>
        {asking === 'changes' && <p className="basis-full text-[14px] text-muted-foreground">{t('The booking and its dates stay. The fixed ad comes back here.')}</p>}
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
type Tab = 'waiting' | 'permits' | 'decided';
/** Letters typed in the search, looked for in an ad's name, its brand and its country. */
const matches = (ad: Ad, words: string[]) => { const text = `${ad.data.title} ${ad.data.submittedBy.organization} ${t(countryName(ad.data.country))}`.toLowerCase(); return words.every((word) => text.includes(word)); };

export function ApprovalsQueuePage() {
  const { mode, canAct } = useReviewRights();
  // Reached from "Permits waiting" on Live view (#permits): the permits are open.
  const [tab, setTab] = useState<Tab>(() => (window.location.hash === '#permits' ? 'permits' : 'waiting'));
  const status = tab === 'decided' ? DECIDED : 'waiting';
  const queue = useLoad(() => listSubmissions(status).then((r) => r.submissions), [status], { clear: true });
  // The government reviewer, or ORKIVA's administrators and compliance staff while ORKIVA Verification is on.
  const permits = useLoad(() => (canAct ? getPermitsToCheck().then((r) => r.permits) : Promise.resolve([] as PermitToCheck[])), [canAct]);
  const permitCount = permits.data?.length ?? 0;
  // The open ad. Until one is picked, the first one waiting is open, so a visit starts with the work and not with a list.
  const [picked, setPicked] = useState<string | undefined>(undefined);
  // What just happened, kept in view while the next ad comes up.
  const [said, setSaid] = useState<{ text: string; tone: 'good' | 'warn'; approved?: boolean } | null>(null);
  // Goes up when an ad turned out to have changed, so its review starts over.
  const [round, setRound] = useState(0);
  const [find, setFind] = useState('');
  // Ten lines at a time, so a long queue stays short on a phone.
  const [limit, setLimit] = useState(10);
  const show = (next: Tab) => { setTab(next); setPicked(undefined); setLimit(10); setSaid(null); setFind(''); };
  const rows = queue.data ?? [];
  // The number on the bell, for people who decide. The list of past decisions doesn't count.
  useTellNeedsYou(canAct && tab !== 'decided' && queue.data ? rows.length : null);
  const openAd = tab === 'permits' ? undefined : rows.find((row) => row.id === picked) ?? (tab === 'waiting' ? rows[0] : undefined);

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
        setPicked(next);
        await queue.refresh();
        setSaid({ tone: 'warn', text: t((problem as Error).message) });
        if (next) goTo(next);
        return '';
      }
      return t(problem instanceof Error ? problem.message : 'That did not work');
    }
    const left = rows.length - 1;
    setSaid({ tone: 'good', approved: decision === 'approve', text: `${decision === 'approve' ? t('Approved.') : decision === 'changes' ? t('Changes asked. The brand gets your note.') : t('Refused.')} ${left === 0 ? t('Nothing else is waiting.') : counted(left, { one: '1 ad left.', two: '2 ads left.', few: '{n} ads left, 3 to 10', many: '{n} ads left.' })}` });
    // Picked before the list comes back without this ad, so no other ad flashes by in between.
    setPicked(next);
    await queue.refresh();
    if (next) goTo(next);
    return '';
  };

  const others = rows.filter((row) => row.id !== openAd?.id);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? others.filter((row) => matches(row, words)) : others;
  const openRow = (id: string) => { setSaid(null); setPicked(id); goTo(id); };
  const backToList = () => { const id = openAd?.id; setPicked(undefined); window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-testid="open-${id}"]`)?.focus()); };
  const numbered = (text: string, n: number | undefined) => (n ? `${text} ${n.toLocaleString('en-US')}` : text);
  const tabs: Array<readonly [Tab, string]> = [['waiting', numbered(t('Ads'), tab === 'decided' ? undefined : queue.data?.length)]];
  if (canAct && (permitCount > 0 || tab === 'permits')) tabs.push(['permits', numbered(t('Permits'), permitCount)]);
  tabs.push(['decided', t('Decided')]);

  return <Page testId="approvals-queue" title={mode === 'orkiva' ? t('Ads to verify') : t('Ads to approve')}>
    {isReviewOff(queue.error) ? <><ReviewerNotice testId="approvals-reviewer-notice" what="ads" /><ReviewOffNotice /></> : <div className="space-y-4">
      <Segmented name={t('Show')} value={tab} options={tabs} onChange={show} wide testId="review-tab" />
      <Problem text={permits.error} onRetry={permits.refresh} />
      {/* Stays in view while the next ad comes up, so the reviewer sees that the last decision went through. */}
      {said && <div className="sticky top-[calc(60px+env(safe-area-inset-top))] z-20 space-y-2 rounded-lg bg-background">
        <p role={said.tone === 'warn' ? 'alert' : 'status'} className={`rounded-lg px-3 py-2.5 text-[15px] font-medium ${said.tone === 'warn' ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'}`} data-testid={said.tone === 'warn' ? 'queue-changed' : 'queue-done'}>{said.text}</p>
        {said.approved && <DemoNextStep role="advertiser" text={t('Next in this demo: pay the bill as the advertiser, so the ad can play.')} action={t('Open the advertiser')} />}
      </div>}
      {tab === 'permits' ? <PermitsToCheck permits={permits} onAds={() => show('waiting')} /> : <>
        <Problem text={queue.error} onRetry={queue.refresh} />
        {!queue.data ? (queue.error ? null : <Loading />) : rows.length === 0 ? (tab === 'waiting'
          ? <Empty kind={THINGS.ad} title={t('No ads waiting')} line={t('New ads appear here as brands send them.')}>
            {permitCount > 0 ? <button type="button" className={mainButton} onClick={() => show('permits')}>{t('Check permits')}</button> : <button type="button" className={quiet} onClick={() => show('decided')}>{t('See decided ads')}</button>}
          </Empty>
          : <Empty kind={THINGS.ad} title={t('No decisions yet')} line={t('Ads you approve or refuse are kept here.')}><button type="button" className={quiet} onClick={() => show('waiting')}>{t('See waiting ads')}</button></Empty>)
          : <>
            {openAd && tab === 'decided' && <button type="button" onClick={backToList} className="inline-flex min-h-[44px] items-center gap-1 text-[15px] font-semibold text-accent"><ChevronLeft size={18} aria-hidden className="rtl:-scale-x-100" />{t('All decisions')}</button>}
            {/* A new version starts clean: its own pictures to load, and nothing typed for the old one sent by mistake. */}
            {openAd && <article key={`${round}-${openAd.id}-${openAd.updatedAt}-${openAd.data.sha256}`} tabIndex={-1} data-review={openAd.id} className={openCard} aria-label={openAd.data.title} data-testid={`submission-${openAd.id}`}>
              <AdReview ad={openAd} place={tab === 'waiting' ? tf('Ad {n} of {total}', { n: rows.indexOf(openAd) + 1, total: rows.length }) : undefined} canAct={canAct} shortcuts={canAct} onDecide={(decision, note) => act(openAd, decision, note)} />
            </article>}
            {others.length > 0 && (tab === 'waiting' || !openAd) && <section className={`space-y-3 ${openAd ? 'pt-2' : ''}`}>
              {tab === 'waiting' && <h2 className={h2Class}>{t('Also waiting')}</h2>}
              {rows.length > 20 && <SearchBox label={t('Find an ad or a brand')} value={find} onChange={(next) => { setFind(next); setLimit(10); }} found={tf('Ads found: {n}', { n: found.length })} testId="queue-search" />}
              {found.length === 0 ? <p className="text-[15px] text-muted-foreground">{t('Try the name of the brand, or fewer letters.')}</p>
                : <Rows label={tab === 'waiting' ? t('Also waiting') : t('Decided')}>{found.slice(0, limit).map((row) => {
                  const pill = tab === 'waiting' ? undefined : statePill[row.status];
                  return <Row key={row.id} testId={`open-${row.id}`} onClick={() => openRow(row.id)} lead={<AdThumb creativeId={row.data.creativeId} mime={row.data.mime} />} title={<bdi data-no-translate>{row.data.title}</bdi>}
                    line={[row.data.submittedBy.organization, screensCounted(row.data.screens.length), when(row.createdAt)].join(' · ')}
                    end={pill && <span className={`rounded-full px-2 py-0.5 text-[13px] font-medium ${pill[1]}`}>{t(pill[0])}</span>} />;
                })}</Rows>}
              {found.length > limit && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setLimit(limit + 10)} data-testid="button-queue-more">{tf('Show 10 more ({n} left)', { n: found.length - limit })}</button>}
            </section>}
          </>}
      </>}
      {/* For the ORKIVA team: who decides here. Under the work, because it is the same on every visit. */}
      <ReviewerNotice testId="approvals-reviewer-notice" what="ads" />
    </div>}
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
    {error ? <div className="p-4 md:p-0"><Problem text={t(error)} onRetry={() => setTries(tries + 1)} /></div>
      : !file ? <div className="flex h-52 items-center justify-center rounded-t-[11px] bg-muted text-[14px] text-muted-foreground md:h-72 md:rounded-lg">{t('Loading the file…')}</div>
      : file.mime === 'application/pdf' ? (canShowPdf() ? <iframe title={title} src={file.url} onLoad={onSeen} className="h-[46dvh] min-h-64 w-full rounded-t-[11px] bg-white md:h-[520px] md:rounded-lg" />
        : <div className="rounded-t-[11px] bg-muted/50 p-6 text-center md:rounded-lg"><p className="mb-3 text-[15px] text-muted-foreground">{t('This phone opens the document in its own page.')}</p><a href={file.url} target="_blank" rel="noreferrer" onClick={onSeen} className={quiet}>{t('Open the document')}</a></div>)
      : <img src={file.url} alt={title} onLoad={onSeen} onError={() => setError('The file could not be opened')} className="max-h-[46dvh] w-full rounded-t-[11px] bg-white object-contain md:max-h-[520px] md:rounded-lg" />}
    {file && (file.mime !== 'application/pdf' || canShowPdf()) && <a href={file.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-[44px] items-center px-4 text-[15px] font-medium text-accent md:px-0">{t('Open in a new tab')}</a>}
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

function PermitReview({ permit: p, place, onDecide }: { permit: PermitToCheck; place?: string; onDecide: (decision: 'accept' | 'refuse', note: string) => Promise<string> }) {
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
    <div className={pictureSide}>{p.file ? <PermitViewer screenId={p.id} name={p.file.name} onSeen={() => setSeen(true)} /> : <div className={`flex h-32 items-center justify-center rounded-t-[11px] bg-muted text-[16px] font-medium md:rounded-lg ${warn}`}>{t('No document attached')}</div>}</div>
    <div className={factSide}>
      <OpenHead place={place} title={placeName(p.name, p.nameAr)} line={p.ownerOrganizationName} pill={p.renewal ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[13px] font-medium text-primary">{t('Renewal')}</span> : undefined} />
      <dl className="divide-y divide-border border-t border-border">
        <Fact name={t('Place')}>{placeName(p.area, p.areaAr)}{listSep()}{t(p.countryName)}</Fact>
        <Fact name={t('Permit')}><bdi>{p.permitRef}</bdi></Fact>
        <Fact name={t('Valid until')}>{permitDay(p.permitExpiresOn)}{p.renewal && p.acceptedUntil && <span className={second} data-testid={`permit-renewal-tag-${p.id}`}>{tf('A renewal. The current permit runs to {date}.', { date: permitDay(p.acceptedUntil) })}</span>}</Fact>
      </dl>
      <Fold className="border-t border-border" title={<PermitFlags checks={p.checks} />}>
        <ul className="space-y-2 rounded-lg bg-muted/50 p-3 text-[15px]" data-testid={`permit-checks-${p.id}`}>{p.checks.map((c) => <li key={c.id} className="flex gap-2">
          {c.ok === true ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-label={t('Fine')} /> : c.ok === false ? <XCircle size={15} className="mt-0.5 shrink-0 text-destructive" aria-label={t('Problem')} /> : <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-600" aria-label={t('To check')} />}
          <span><span className="font-medium">{c.title}</span><span className="block text-[14px] text-muted-foreground">{c.detail}</span></span>
        </li>)}</ul>
      </Fold>
    </div>
    <div className={actionBar}>
      {problem && <div className="basis-full"><Problem text={problem} /></div>}
      {!refusing ? <>
        <button type="button" className={`${mainButton} basis-full`} disabled={busy || !seen} aria-describedby={seen ? undefined : `${uid}-why`} onClick={() => void act('accept')} data-testid={`permit-accept-${p.id}`}><CheckCircle2 size={18} aria-hidden /> {t('Accept')}</button>
        <button ref={refuseButton} type="button" className={`${quiet} flex-1`} disabled={busy} onClick={() => setRefusing(true)} data-testid={`permit-refuse-${p.id}`}>{t('Refuse')}</button>
        {!seen && <p id={`${uid}-why`} className="basis-full text-[14px] text-muted-foreground" data-testid={`permit-why-${p.id}`}>{t('You can accept it once the document shows.')}</p>}
      </> : <>
        <NoteStep id={`${uid}-note`} least={1} value={note} onChange={setNote} testId={`permit-note-${p.id}`} title={t('Why is the permit refused? The owner sees this.')} />
        <ConfirmStep label={t('Refuse')} question={t("Refuse this permit? The owner gets your note, and brands still can't book the screen.")} yes={t('Refuse the permit')} tone="danger" disabled={!note.trim()} busy={busy} onYes={() => act('refuse')} testId={`permit-refuse-send-${p.id}`} />
        <button type="button" className={quiet} disabled={busy} onClick={() => { setRefusing(false); window.requestAnimationFrame(() => refuseButton.current?.focus()); }}>{t('Back')}</button>
      </>}
    </div>
  </>;
}

/** Owners' screen permits waiting for a check. A screen can't be booked until its permit is accepted. */
function PermitsToCheck({ permits, onAds }: { permits: { data: PermitToCheck[] | null; error: string; refresh: () => Promise<void> }; onAds: () => void }) {
  const [picked, setPicked] = useState('');
  if (!permits.data) return permits.error ? null : <Loading />;
  const rows = permits.data;
  const open = rows.find((row) => row.id === picked) ?? rows[0];
  if (!open) return <Empty kind={THINGS.permit} title={t('No permits waiting')} line={t('Permits appear here when owners send them.')}><button type="button" className={quiet} onClick={onAds}>{t('See waiting ads')}</button></Empty>;
  const act = async (id: string, decision: 'accept' | 'refuse', note: string) => {
    const next = rows[rows.findIndex((row) => row.id === id) + 1]?.id ?? rows.find((row) => row.id !== id)?.id ?? '';
    try { await reviewPermit(id, decision, note); } catch (problem) { return t(problem instanceof Error ? problem.message : 'That did not work'); }
    await permits.refresh();
    setPicked(next);
    if (next) goTo(next);
    return '';
  };
  const others = rows.filter((row) => row.id !== open.id);
  return <section className="space-y-4" id="permits" data-testid="permits-to-check">
    <article key={open.id} tabIndex={-1} data-review={open.id} aria-label={placeName(open.name, open.nameAr)} className={openCard} data-testid={`permit-${open.id}`}>
      <PermitReview permit={open} place={tf('Permit {n} of {total}', { n: rows.indexOf(open) + 1, total: rows.length })} onDecide={(decision, note) => act(open.id, decision, note)} />
    </article>
    {others.length > 0 && <div className="space-y-3 pt-2">
      <h2 className={h2Class}>{t('Also waiting')}</h2>
      <Rows label={t('Also waiting')}>{others.map((p) => <Row key={p.id} testId={`permit-open-${p.id}`} onClick={() => { setPicked(p.id); goTo(p.id); }} lead={<Tile kind={THINGS.permit} />} title={placeName(p.name, p.nameAr)}
        line={[p.ownerOrganizationName, placeName(p.area, p.areaAr), t(p.countryName)].join(' · ')} end={p.renewal ? <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[13px] font-medium text-primary">{t('Renewal')}</span> : undefined} />)}</Rows>
    </div>}
  </section>;
}
