import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, Info, Loader2, PencilLine, Play, Send, Siren, Sparkles, XCircle } from 'lucide-react';
import { Link } from 'wouter';
import {
  aed, aiLabel, listListings, countryName, views, creativeBlobUrl, decide, endAlert, governmentReport, hourlyPricing,
  COUNTRIES, listAlerts, listSubmissions, marketMap, screenHealth, sendAlert, when,
  type AlertRecord, type GovernmentReport, type Health, type HourPrice, type Pricing,
  type Country, type ListingRow, type Stored, type Submission, type Written,
} from '@/lib/market-client';
import { getPermitsToCheck, openPermitFile, reviewPermit, type PermitToCheck } from '@/lib/governance-client';
import { useReviewRights } from '@/lib/approval-authority';
import { placeLine, placeList, placeName } from '@/lib/place-names';
import { WhatChanged } from '@/components/what-changed';
import { AiLearned } from '@/components/ai-learned';
import { GetHelpLink } from '@/components/get-help';
import { DemoNextStep } from '@/components/demo-role-bar';
import { isSandboxBuild } from '@/lib/demo-link';
import { canGetPlayerKey, PlayerKeyButton } from '@/components/player-key';
import { useWorkspace } from '@/lib/workspace-context';
import { siteLang, t, tf } from '@/lib/site-lang';
import { isReviewOff, ReviewOffNotice } from '@/components/review-off';
import { fmtDate } from '@/lib/dates';
import { csvText } from '@/lib/csv';
import { momentSentence } from '@/lib/moment-words';
import { card, button, primary, quiet, danger, field, label, h2Class, Page, Section, Segmented, Problem, Loading, Stat, useLoad } from '@/components/app-ui';
import { FitList } from '@/components/booking/ad-check';
import { ageWords, aimedAtMinors, counted, daysCounted, listSep, screensCounted, verdictText, verdictTone } from '@/components/booking/words';

// Booking and results have their own files; the app and other pages still find them, and the counted words, here.
export { SendAdPage } from '@/components/booking/send-ad';
export { ResultsPage } from '@/pages/results';
export { counted, daysCounted, FitList, screensCounted };

/**
 * The simple marketplace's own pages. Each one does one job in plain words,
 * with the AI's part marked so people know what it wrote and what it didn't.
 */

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

function Summary({ written }: { written: Written }) {
  return <section className={card}>
    <div className="flex items-center gap-2 text-[13px] font-medium text-accent"><Sparkles size={14} /> {t('Summary')}</div>
    <p className="mt-2 text-[14px] leading-6">{written.summary}</p>
    {written.tips.length > 0 && <ul className="mt-3 space-y-1.5 text-[14px] text-muted-foreground">{written.tips.map((tip) => <li key={tip}>• {tip}</li>)}</ul>}
    <div className="mt-3 text-[12px] text-muted-foreground">{t(aiLabel(written.ai))}</div>
  </section>;
}

/** A permit's last day (yyyy-mm-dd) as people read it: 31 Dec 2027. */
const permitDay = (value?: string | null) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? fmtDate(`${value}T12:00:00Z`, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }, 'en-GB') : value ?? '');

// ------------------------------------------------------------------ government: approvals queue

type FileState = 'ready' | 'failed';
/**
 * The ad's own file, as the screen will play it. It reports whether it can really be seen, because nobody may
 * approve an ad they haven't been shown, and offers another try when it didn't load.
 */
function Preview({ creativeId, mime, small, onState }: { creativeId: string; mime: string; small?: boolean; onState?: (id: string, state: FileState | null) => void }) {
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
  if (failed) return <div role="alert" className={`flex ${small ? 'min-h-24' : 'min-h-40'} flex-col items-center justify-center gap-2 rounded-lg bg-destructive/10 p-3 text-center text-[13px] text-destructive`} data-testid={`file-failed-${creativeId}`}>
    {t("The file didn't load.")}
    <button type="button" className="min-h-[44px] rounded-lg border border-destructive/40 px-3 text-[14px] font-semibold" onClick={() => setTries(tries + 1)}>{t('Try again')}</button>
  </div>;
  if (!url) return <div className={`flex ${small ? 'h-24' : 'h-40'} items-center justify-center rounded-lg bg-muted text-[13px] text-muted-foreground`}>{t('Loading the file…')}</div>;
  if (mime.startsWith('video/')) return <video src={url} controls muted onLoadedData={ready} onError={broken} className={small ? 'h-24 w-full rounded-md bg-black object-contain' : 'max-h-56 w-full rounded-lg bg-black object-contain'} />;
  return <img src={url} alt="" onLoad={ready} onError={broken} className={small ? 'h-24 w-full rounded-md bg-black object-contain' : 'max-h-56 w-full rounded-lg bg-black object-contain'} />;
}

/** Says who reviews, and whether this page is read-only for the person looking. */
function ReviewerNotice({ testId, what }: { testId: string; what: 'ads' | 'messages' }) {
  const { mode, canAct, team } = useReviewRights();
  if (!team && mode === 'government') return null;
  const text = mode === 'orkiva'
    ? (canAct ? t('ORKIVA Verification is on. You review ads, permits and emergency messages for every country.') : t('ORKIVA Verification is on. ORKIVA administrators and compliance staff review here.'))
    : what === 'ads' ? t('Read only. The government reviewer approves or refuses ads and checks permits.') : t('Read only. The government reviewer sends and ends emergency messages.');
  return <div className="rounded-lg border border-border bg-muted/50 p-3 text-[14px] text-muted-foreground" data-testid={testId}>{text}</div>;
}

export function ApprovalsQueuePage() {
  const { mode, canAct } = useReviewRights();
  const [tab, setTab] = useState<'waiting' | 'approved,refused,changes'>('waiting');
  const queue = useLoad(() => listSubmissions(tab).then((r) => r.submissions), [tab], { clear: true });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  // Which files are really on the reviewer's screen: Approve stays off until every one of an ad's files is.
  const [files, setFiles] = useState<Record<string, FileState | null>>({});
  const onFile = useCallback((id: string, state: FileState | null) => setFiles((now) => (now[id] === state ? now : { ...now, [id]: state })), []);
  const filesOf = (s: Stored<Submission>) => [s.data.creativeId, ...(s.data.versions ?? []).map((v) => v.creativeId)];
  // A refusal or a request for changes needs a note for the brand: asked for beside the field, before anything is sent.
  const [needNote, setNeedNote] = useState('');
  const [needFor, setNeedFor] = useState<'refuse' | 'changes'>('refuse');
  // After a decision: what was done, and the next ad comes into view so the reviewer doesn't go back to the list.
  const [done, setDone] = useState('');
  const [lastApproved, setLastApproved] = useState(false);
  // Refusing sends the ad back to the brand, so it asks once more before it goes.
  const [confirmRefuse, setConfirmRefuse] = useState('');
  // Ten at a time: each ad is a full card, so a long queue would run for many screens on a phone.
  const [limit, setLimit] = useState(10);
  useEffect(() => setLimit(10), [tab]);
  const act = async (id: string, decision: 'approve' | 'refuse' | 'changes') => {
    if (decision !== 'approve' && (notes[id] ?? '').trim().length < 5) { setNeedNote(id); setNeedFor(decision); return; }
    if (decision === 'refuse' && confirmRefuse !== id) { setNeedNote(''); setConfirmRefuse(id); return; }
    setNeedNote(''); setConfirmRefuse(''); setDone('');
    setBusy(id);
    const rows = queue.data ?? [];
    const next = rows[rows.findIndex((row) => row.id === id) + 1]?.id;
    try {
      await decide(id, decision, notes[id] ?? '');
      setLastApproved(decision === 'approve');
      const left = rows.length - 1;
      setDone(`${decision === 'approve' ? t('Approved.') : decision === 'changes' ? t('Changes asked. The brand gets your note.') : t('Refused.')} ${left === 0 ? t('Nothing else is waiting.') : counted(left, { one: '1 ad left.', two: '2 ads left.', few: '{n} ads left, 3 to 10', many: '{n} ads left.' })}`);
      await queue.refresh();
      // The next ad comes into view, with its first button ready for the keyboard.
      window.requestAnimationFrame(() => {
        const card = next ? document.querySelector<HTMLElement>(`[data-testid="submission-${next}"]`) : null;
        card?.scrollIntoView({ block: 'start', behavior: 'smooth' });
        card?.querySelector<HTMLElement>('[data-testid^="approve-"]')?.focus({ preventScroll: true });
      });
    } catch (problem) { queue.setError(problem instanceof Error ? problem.message : t('That did not work')); } finally { setBusy(''); }
  };
  return <Page testId="approvals-queue" title={mode === 'orkiva' ? t('Ads to verify') : t('Ads to approve')} intro={isReviewOff(queue.error) ? undefined : canAct ? t('The words were checked automatically. Look at each picture yourself, then approve or refuse with a reason.') : t('The words were checked automatically. The reviewer looks at each picture.')}>
    <ReviewerNotice testId="approvals-reviewer-notice" what="ads" />
    {isReviewOff(queue.error) ? <ReviewOffNotice /> : <>
    <PermitsToCheck />
    <div className="flex flex-wrap gap-2">
      <button className={tab === 'waiting' ? primary : quiet} onClick={() => setTab('waiting')}>{t('Waiting')}</button>
      <button className={tab !== 'waiting' ? primary : quiet} onClick={() => { setTab('approved,refused,changes'); setDone(''); }}>{t('Decided')}</button>
      {queue.data && queue.data.length > 0 && <span className="self-center text-[14px] text-muted-foreground" data-testid="queue-count">{tab === 'waiting' ? (queue.data.length === 1 ? t('1 ad waiting') : tf('{n} ads waiting', { n: queue.data.length })) : (queue.data.length === 1 ? t('1 decision') : tf('{n} decisions', { n: queue.data.length }))}</span>}
    </div>
    {/* Stays in view while the next ad comes up, so the reviewer sees that the last decision went through. */}
    {done && <div className="sticky top-[calc(60px+env(safe-area-inset-top))] z-20 space-y-2 rounded-xl border border-border bg-background p-2 shadow-sm">
      {done && <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-[14px] font-medium text-emerald-800 dark:text-emerald-300" role="status" data-testid="queue-done">{done}</p>}
      {done && lastApproved && <DemoNextStep role="advertiser" text={t('Next in this demo: pay the bill as the advertiser, so the ad can play.')} action={t('Open the advertiser')} />}
    </div>}
    <Problem text={queue.error} onRetry={queue.refresh} />
    {!queue.data ? (queue.error ? null : <Loading />) : queue.data.length === 0 ? <div className={card}><p className="text-[13px] text-muted-foreground">{tab === 'waiting' ? t('Nothing is waiting. New ads appear here as brands send them.') : t('No decisions yet.')}</p></div> : queue.data.slice(0, limit).map((s) => <section key={s.id} className={`${card} ${isSandboxBuild ? 'scroll-mt-64 sm:scroll-mt-48' : 'scroll-mt-32'} grid gap-4 md:grid-cols-[260px_1fr]`} data-testid={`submission-${s.id}`}>
      <Preview creativeId={s.data.creativeId} mime={s.data.mime} onState={onFile} />
      <div className="space-y-2.5 text-[14px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-[17px] font-semibold tracking-[-.02em]" data-no-translate>{s.data.title}</h2><span className="text-muted-foreground">{tf('sent by {org}', { org: s.data.submittedBy.organization })} · {when(s.createdAt)}</span></div>
        {s.data.fixOf && <WhatChanged fix={s.data.fixOf} after={{ creativeId: s.data.creativeId, mime: s.data.mime }} preview={(id, mime) => <Preview creativeId={id} mime={mime} />} />}
        <div className="text-muted-foreground">{t(countryName(s.data.country))} · {s.data.screens.length === 1 ? t('1 screen') : tf('{n} screens', { n: s.data.screens.length })} · {tf('from {from} to {to}', { from: when(s.data.validFrom), to: when(s.data.validTo) })}{s.data.dailyHours ? ` · ${tf('{start} to {end} daily', { start: s.data.dailyHours.start, end: s.data.dailyHours.end })}` : ''}</div>
        {(s.data.places?.length ?? 0) > 0 && <div data-testid={`places-${s.id}`}><span className="text-muted-foreground">{t('Where it shows:')} </span>{s.data.places!.map((p) => placeLine([p.name, p.nameAr], [p.area, p.areaAr], [p.venue, p.venueAr])).join(' | ')}{s.data.screens.length > s.data.places!.length ? ` ${tf('and {n} more', { n: s.data.screens.length - s.data.places!.length })}` : ''}</div>}
        {s.data.copy && <div>{t('Words on the ad')}: <AdWordsShown text={s.data.copy} /></div>}
        {s.data.moment && <div data-testid={`moment-${s.id}`}><b>{t('Moment:')}</b> {momentSentence(s.data.moment.description)}</div>}
        {aimedAtMinors(s.data.targetAge) && <div className="font-semibold text-amber-700 dark:text-amber-400" data-testid={`minors-${s.id}`}>{t('Aimed at under-18s')} <span className="font-normal">({tf('ages {ages}', { ages: ageWords(s.data.targetAge!.min, s.data.targetAge!.max) })})</span></div>}
        {(s.data.adPermit || s.data.check.findings.some((f) => f.permit)) && <div data-testid={`ad-permit-${s.id}`}><b>{t('Ad permit:')}</b> {s.data.adPermit ? <bdi>{s.data.adPermit}</bdi> : <span className="text-amber-700 dark:text-amber-400">{t('No ad permit given')}</span>}</div>}
        {s.data.liveLine && <div data-testid={`live-line-${s.id}`}><b>{tf('Live text ({position}):', { position: t(s.data.liveLine.position) })}</b> “{s.data.liveLine.template}”</div>}
        {s.data.landingUrl && <div data-testid={`landing-${s.id}`}><b>{t('Website behind the QR codes')}:</b> <span className="break-all">{s.data.landingUrl}</span>{s.data.qrOnScreen ? ` · ${t('shown in the corner of digital screens')}` : ''}<div className="text-[13px] text-muted-foreground">{t('Approving the ad also approves this page. The codes stop working if the ad is cancelled or pulled.')}</div></div>}
        <div className={`font-semibold ${verdictTone[s.data.check.verdict]}`}>{tf('Content check: {verdict}', { verdict: t(verdictText[s.data.check.verdict]) })}</div>
        <p className="text-muted-foreground">{s.data.check.summary}</p>
        {/* Nothing but a model reads a picture, and never a video: say so, so nobody takes the word check for more than it is. */}
        {(s.data.check.ai.mode === 'rules' || !s.data.mime.startsWith('image/')) && <p className="font-semibold" data-testid={`picture-not-read-${s.id}`}>{s.data.mime.startsWith('video/') ? t('Video not read automatically: watch it yourself.') : t('Picture not read automatically: look at it yourself.')}</p>}
        {s.data.check.findings.length > 0 && <ul className="space-y-1">{s.data.check.findings.slice(0, 5).map((f) => <li key={f.ruleId + f.detail} className="flex gap-2"><AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-500" /><span><b>{f.title}.</b> {f.detail}</span></li>)}</ul>}
        {/* Sections of the card are divided by a line, not boxed again inside the card. */}
        {(s.data.versions ?? []).length > 0 && <div className="border-t border-border pt-3" data-testid={`versions-${s.id}`}>
          <div className="font-semibold">{tf('Resized versions ({n})', { n: s.data.versions!.length })}</div>
          <p className="text-[13px] text-muted-foreground">{t('The same ad, reshaped for some screens. Approving approves each version, and each screen plays only its own.')}</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{s.data.versions!.map((v) => <div key={v.creativeId} className="space-y-1 text-[12px]">
            <Preview creativeId={v.creativeId} mime={v.mime} small onState={onFile} />
            <div>{v.width}×{v.height}, {v.fit === 'crop' ? t('cropped') : t('fitted')} · {v.screens.length === 1 ? t('1 screen') : tf('{n} screens', { n: v.screens.length })}</div>
          </div>)}</div>
        </div>}
        {(s.data.check.fit ?? []).length > 0 && <details className="border-t border-border" data-testid={`fit-${s.id}`}>
          <summary className="cursor-pointer py-3 font-semibold sm:py-0">{tf('How it fits the screens ({n})', { n: s.data.check.fit!.length })}</summary>
          <div className="mt-2"><FitList findings={s.data.check.fit!} /></div>
        </details>}
        <div className="text-[12px] text-muted-foreground">{t(aiLabel(s.data.check.ai))}</div>
        {s.status === 'waiting' ? !canAct ? <div className="text-[13px] text-muted-foreground" data-testid={`waiting-read-only-${s.id}`}>{t('Waiting for review')}</div> : <div className="flex flex-wrap items-center gap-2 pt-1">
          {/* The guidance is a visible label above the field, so it never gets cut off on a phone. */}
          <label className="block min-w-0 basis-full" htmlFor={`review-note-${s.id}`}>
            <span className={label}>{t('Note for the brand (needed to ask for changes or refuse)')}</span>
            <input id={`review-note-${s.id}`} className={field} value={notes[s.id] ?? ''} onChange={(e) => { setNotes({ ...notes, [s.id]: e.target.value }); if (needNote === s.id) setNeedNote(''); }} maxLength={400} aria-invalid={needNote === s.id || undefined} autoFocus={needNote === s.id} key={needNote === s.id ? 'note-needed' : 'note'} data-testid={`review-note-${s.id}`} />
          </label>
          {needNote === s.id && <p className="basis-full text-[13px] font-semibold text-destructive" role="alert" data-testid={`refuse-needs-note-${s.id}`}>{needFor === 'changes' ? t('Say what to change, so the brand can fix it') : t('Say why the ad is refused, so the brand can fix it')}</p>}
          {confirmRefuse === s.id ? <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-3" role="alertdialog" aria-label={t('Refuse this ad?')} data-testid={`refuse-confirm-${s.id}`}>
            <span className="basis-full text-[14px]">{t('Refuse this ad? The brand gets your note and can send a fixed version.')}</span>
            <button className={`${button} bg-destructive text-destructive-foreground`} disabled={busy === s.id} onClick={() => void act(s.id, 'refuse')} data-testid={`refuse-yes-${s.id}`}><XCircle size={14} aria-hidden /> {t('Refuse the ad')}</button>
            <button className={quiet} onClick={() => setConfirmRefuse('')}>{t('Cancel')}</button>
          </div> : <>
          <button className={`${primary} basis-full sm:basis-auto`} disabled={busy === s.id || filesOf(s).some((id) => files[id] !== 'ready')} aria-describedby={`approve-why-${s.id}`} onClick={() => void act(s.id, 'approve')} data-testid={`approve-${s.id}`}><CheckCircle2 size={14} aria-hidden /> {t('Approve')}</button>
          {(s.data.changeRounds ?? []).length < 3 && <button className={`${quiet} flex-1 sm:flex-none`} disabled={busy === s.id} onClick={() => void act(s.id, 'changes')} data-testid={`changes-${s.id}`}><PencilLine size={14} aria-hidden /> {t('Ask for changes')}</button>}
          <button className={`${button} flex-1 border border-destructive/50 bg-card text-destructive hover:bg-destructive/10 sm:flex-none`} disabled={busy === s.id} onClick={() => void act(s.id, 'refuse')} data-testid={`refuse-${s.id}`}><XCircle size={14} aria-hidden /> {t('Refuse')}</button>
          {filesOf(s).some((id) => files[id] !== 'ready') && <p id={`approve-why-${s.id}`} className="basis-full text-[14px] font-medium text-amber-700 dark:text-amber-400" data-testid={`approve-why-${s.id}`}>{filesOf(s).some((id) => files[id] === 'failed') ? t("You can approve once the ad's file shows. Press Try again on the file.") : t("You can approve once the ad's file shows.")}</p>}
          <p className="basis-full text-[13px] text-muted-foreground">{t('Asking for changes keeps the booking and dates, and the fixed ad comes back here.')}</p>
          </>}
        </div> : s.status === 'changes' ? <div className="font-semibold" data-testid={`changes-asked-${s.id}`}>{tf('Changes asked by {name} on {date}', { name: s.data.changesAsked?.name ?? '', date: when(s.data.changesAsked?.at ?? null) })}: <bdi className="font-normal">{s.data.changesAsked?.note}</bdi> <span className="font-normal text-muted-foreground">{t('Waiting for the brand to send the changed ad.')}</span></div>
        : <div className="font-semibold">{s.status === 'approved' ? tf('Approved by {name} on {date}', { name: s.data.decision?.name ?? '', date: when(s.data.decision?.at ?? null) }) : tf('Refused by {name} on {date}', { name: s.data.decision?.name ?? '', date: when(s.data.decision?.at ?? null) })}{s.data.decision?.note ? `: ${s.data.decision.note}` : ''}</div>}
      </div>
    </section>)}
    {queue.data && queue.data.length > limit && <button type="button" className={`${quiet} w-full sm:w-auto`} onClick={() => setLimit(limit + 10)} data-testid="button-queue-more">{tf('Show 10 more ({n} left)', { n: queue.data.length - limit })}</button>}
    </>}
  </Page>;
}

/** Owners' screen permits waiting for a government check. A screen can't be booked until its permit is accepted. */
const checkTone = (ok: boolean | null) => (ok === true ? 'text-emerald-600' : ok === false ? 'text-destructive' : 'text-amber-600');

/** False on phones whose browser has no PDF viewer of its own, where the box would stay empty. */
const canShowPdf = () => (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled !== false && !/Android|iPhone|iPad/i.test(navigator.userAgent);

/** The permit document, shown inside the portal. It's fetched with the reviewer's own session and never leaves the page. */
function PermitViewer({ screenId, name, onClose, onSeen }: { screenId: string; name: string; onClose: () => void; /** The document is really on the page. */ onSeen: () => void }) {
  const [file, setFile] = useState<{ url: string; mime: string } | null>(null);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let url = '';
    setError(''); setFile(null);
    openPermitFile(screenId).then((f) => { url = f.url; setFile(f); }, (problem) => setError(problem instanceof Error ? problem.message : t('The file could not be opened')));
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [screenId, tries]);
  return <div className="mt-3 overflow-hidden rounded-lg border border-border" data-testid={`permit-viewer-${screenId}`}>
    <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-3 py-2 text-[13px]">
      <span className="truncate font-medium">{name}</span>
      <span className="flex shrink-0 items-center gap-3">
        {file ? <a href={file.url} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-foreground">{t('Open in a new tab')}</a> : null}
        <button type="button" className="text-muted-foreground hover:text-foreground" onClick={onClose}>{t('Close')}</button>
      </span>
    </div>
    {error ? <div className="p-3"><Problem text={t(error)} onRetry={() => setTries(tries + 1)} /></div>
      : !file ? <div className="grid h-40 place-items-center text-muted-foreground"><Loader2 className="animate-spin" size={18} /></div>
      : file.mime === 'application/pdf' ? (canShowPdf() ? <iframe title={tf('Permit document {name}', { name })} src={file.url} onLoad={onSeen} className="h-[420px] w-full bg-white" />
        : <div className="p-4 text-center"><p className="mb-3 text-[14px] text-muted-foreground">{t('This phone opens the document in its own page.')}</p><a href={file.url} target="_blank" rel="noreferrer" onClick={onSeen} className={primary}>{t('Open the document')}</a></div>)
      : <img src={file.url} alt={tf('Permit document {name}', { name })} onLoad={onSeen} onError={() => setError('The file could not be opened')} className="max-h-[420px] w-full bg-white object-contain" />}
  </div>;
}

/** What the automatic permit checks found: problems and things to check by eye are counted apart, so the line agrees with the list below it. */
function PermitFlags({ checks }: { checks: PermitToCheck['checks'] }) {
  const problems = checks.filter((c) => c.ok === false).length;
  const look = checks.filter((c) => c.ok === null).length;
  if (!problems && !look) return <span className="text-[13px] text-emerald-600">{t('Automatic checks found nothing wrong')}</span>;
  const parts = [
    problems ? (problems === 1 ? t('1 problem') : tf('{n} problems', { n: problems })) : '',
    look ? (look === 1 ? t('1 thing to check') : tf('{n} things to check', { n: look })) : '',
  ].filter(Boolean);
  return <span className={`text-[13px] font-medium ${problems ? 'text-destructive' : 'text-amber-700 dark:text-amber-400'}`}>{parts.join(siteLang() === 'ar' ? '، ' : ', ')}</span>;
}

function PermitsToCheck() {
  // The government reviewer, or ORKIVA's administrators and compliance staff while ORKIVA Verification is on.
  const { canAct: reviewer } = useReviewRights();
  const permits = useLoad(() => (reviewer ? getPermitsToCheck().then((r) => r.permits) : Promise.resolve([] as PermitToCheck[])), [reviewer]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState('');
  const [needNote, setNeedNote] = useState('');
  const [confirmRefuse, setConfirmRefuse] = useState('');
  // Documents that were really shown here. A permit with a document can be accepted only after it was.
  const [seen, setSeen] = useState<Record<string, true>>({});
  // Reached from "Permits waiting" on Live view (#permits): bring the list into view once it has loaded.
  const hasPermits = Boolean(permits.data?.length);
  useEffect(() => {
    if (hasPermits && window.location.hash === '#permits') document.getElementById('permits')?.scrollIntoView({ block: 'start' });
  }, [hasPermits]);
  if (!reviewer || !permits.data || permits.data.length === 0) return permits.error ? <Problem text={permits.error} onRetry={permits.refresh} /> : null;
  const act = async (id: string, decision: 'accept' | 'refuse') => {
    // A refusal tells the owner why, and asks once more before it goes.
    if (decision === 'refuse' && !(notes[id] ?? '').trim()) { setNeedNote(id); return; }
    if (decision === 'refuse' && confirmRefuse !== id) { setNeedNote(''); setConfirmRefuse(id); return; }
    setNeedNote(''); setConfirmRefuse('');
    setBusy(id);
    try { await reviewPermit(id, decision, notes[id] ?? ''); setOpen(''); await permits.refresh(); } catch (problem) { permits.setError(problem instanceof Error ? problem.message : t('That did not work')); } finally { setBusy(''); }
  };
  return <section className={`${card} scroll-mt-24`} id="permits" data-testid="permits-to-check">
    <h2 className={h2Class}>{tf('Permits to check ({n})', { n: permits.data.length })}</h2>
    <p className="mt-1 text-[14px] text-muted-foreground">{t('Open each document here. Automatic checks point things out; you decide, and the owner gets an email.')}</p>
    <div className="mt-3 space-y-3">
      {permits.data.map((p) => <div key={p.id} className="rounded-lg border border-border p-3 text-[14px]" data-testid={`permit-${p.id}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <b className="text-[14px]">{placeName(p.name, p.nameAr)}</b>
          <span className="text-muted-foreground">{p.ownerOrganizationName} · {placeName(p.area, p.areaAr)} <span className="ms-1 inline-block whitespace-nowrap rounded-full bg-muted px-2 py-0.5 text-[12px] font-medium text-foreground">{t(p.countryName)}</span></span>
        </div>
        <div className="mt-1">{p.renewal && <span className="me-2 rounded-full bg-primary/10 px-2 py-0.5 text-[12px] font-semibold text-primary" data-testid={`permit-renewal-tag-${p.id}`}>{t('Renewal')}</span>}{t('Permit')} <b>{p.permitRef}</b>, {tf('valid until {date}', { date: permitDay(p.permitExpiresOn) })}{p.renewal && p.acceptedUntil ? <span className="text-muted-foreground"> · {tf('the current permit runs to {date}, so bookings continue until then', { date: permitDay(p.acceptedUntil) })}</span> : null}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {p.file
            ? <button type="button" className={quiet} onClick={() => setOpen(open === p.id ? '' : p.id)} data-testid={`permit-open-${p.id}`}>{open === p.id ? t('Hide permit') : t('Open permit')}</button>
            : <span className="text-amber-600">{t('No document attached')}</span>}
          <PermitFlags checks={p.checks} />
        </div>
        {open === p.id && p.file && <PermitViewer screenId={p.id} name={p.file.name} onClose={() => setOpen('')} onSeen={() => setSeen((now) => ({ ...now, [p.id]: true }))} />}
        <ul className="mt-3 grid gap-1.5 sm:grid-cols-2" data-testid={`permit-checks-${p.id}`}>
          {p.checks.map((c) => <li key={c.id} className="flex gap-2">
            {c.ok === true ? <CheckCircle2 size={15} className={`mt-0.5 shrink-0 ${checkTone(c.ok)}`} /> : c.ok === false ? <XCircle size={15} className={`mt-0.5 shrink-0 ${checkTone(c.ok)}`} /> : <AlertTriangle size={15} className={`mt-0.5 shrink-0 ${checkTone(c.ok)}`} />}
            <span><span className="font-medium">{c.title}</span><span className="block text-[13px] text-muted-foreground">{c.detail}</span></span>
          </li>)}
        </ul>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input aria-label={t('Note for the owner (needed to refuse)')} className={`${field} basis-full sm:basis-auto sm:min-w-[220px] sm:flex-1`} placeholder={t('Note for the owner (needed to refuse)')} value={notes[p.id] ?? ''} onChange={(e) => { setNotes({ ...notes, [p.id]: e.target.value }); if (needNote === p.id) setNeedNote(''); }} maxLength={400} aria-invalid={needNote === p.id || undefined} data-testid={`permit-note-${p.id}`} />
          {needNote === p.id && <p className="basis-full text-[13px] font-semibold text-destructive" role="alert">{t('Say why the permit is refused, so the owner can fix it')}</p>}
          {confirmRefuse === p.id ? <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-3" role="alertdialog" aria-label={t('Refuse this permit?')} data-testid={`permit-refuse-confirm-${p.id}`}>
            <span className="basis-full text-[14px]">{t('Refuse this permit? The owner gets your note, and brands still can\'t book the screen.')}</span>
            <button className={`${button} bg-destructive text-destructive-foreground`} disabled={busy === p.id} onClick={() => void act(p.id, 'refuse')} data-testid={`permit-refuse-yes-${p.id}`}><XCircle size={14} aria-hidden /> {t('Refuse the permit')}</button>
            <button className={quiet} onClick={() => setConfirmRefuse('')}>{t('Cancel')}</button>
          </div> : <>
          <button className={primary} disabled={busy === p.id || Boolean(p.file && !seen[p.id])} onClick={() => void act(p.id, 'accept')} data-testid={`permit-accept-${p.id}`}><CheckCircle2 size={14} aria-hidden /> {t('Accept')}</button>
          <button className={`${button} border border-destructive/50 bg-card text-destructive hover:bg-destructive/10`} disabled={busy === p.id} onClick={() => void act(p.id, 'refuse')} data-testid={`permit-refuse-${p.id}`}><XCircle size={14} aria-hidden /> {t('Refuse')}</button>
          {p.file && !seen[p.id] && <p className="basis-full text-[14px] font-medium text-amber-700 dark:text-amber-400" data-testid={`permit-why-${p.id}`}>{t('Open the permit document first. Then you can accept it.')}</p>}
          </>}
        </div>
      </div>)}
    </div>
  </section>;
}

// ------------------------------------------------------------------ government: emergency messages

const emptyAlert = { headline: '', message: '', headlineAr: '', messageAr: '', severity: 'emergency', minutes: 60 };
const forHowLong = (minutes: number) => (minutes < 60 ? tf('{n} minutes', { n: minutes }) : minutes === 1440 ? t('24 hours') : minutes === 60 ? t('1 hour') : tf('{n} hours', { n: minutes / 60 }));

export function EmergencyPage() {
  const uid = useId();
  const { canAct } = useReviewRights();
  const alerts = useLoad(() => listAlerts().then((r) => r.alerts));
  // Digital screens by area, permit or not: an emergency message reaches them all. A printed billboard can't show one.
  const places = useLoad(() => marketMap().then((r) => r.screens.filter((s) => s.details?.format !== 'printed')));
  const areas = useMemo(() => [...new Set((places.data ?? []).map((s) => s.area))].sort(), [places.data]);
  const [form, setForm] = useState(emptyAlert);
  // Where it shows is always picked: every screen, or some areas. Nothing is picked to begin with.
  const [where, setWhere] = useState<'' | 'every' | 'areas'>('');
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [ending, setEnding] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const count = (places.data ?? []).filter((s) => where === 'every' || picked.includes(s.area)).length;
  const missing = [
    form.headline.trim() && form.message.trim() ? '' : t('the English headline and message'),
    form.headlineAr.trim() && form.messageAr.trim() ? '' : t('the Arabic headline and message'),
    where === 'every' || (where === 'areas' && picked.length) ? '' : t('where it shows'),
  ].filter(Boolean);
  const send = async () => {
    setBusy(true); setError(''); setDone('');
    try {
      const sent = await sendAlert({ ...form, everyScreen: where === 'every', areas: where === 'areas' ? picked : [] });
      const n = sent.data.claims.screens.length;
      const now = sent.data.reachedNow ?? 0;
      setDone(`${tf('Sent. It shows on {screens} until {time}.', { screens: screensCounted(n), time: when(sent.data.claims.validTo) })}${now < n ? ` ${tf('Connected right now: {n}. A screen that is offline shows it as soon as it reconnects.', { n: now })}` : ''}`);
      setForm(emptyAlert); setPicked([]); setWhere(''); setConfirm(false);
      await alerts.refresh();
    } catch (problem) { setError(problem instanceof Error ? problem.message : t('The message could not be sent')); } finally { setBusy(false); }
  };
  const stop = async (id: string) => {
    setBusy(true); setDone('');
    try { await endAlert(id); setEnding(''); setDone(t('Ended. Screens that are connected go back to their ads now.')); await alerts.refresh(); }
    catch (problem) { alerts.setError(problem instanceof Error ? problem.message : t('Could not end it')); } finally { setBusy(false); }
  };
  const live = (alerts.data ?? []).filter((a) => a.status === 'live');

  // While ORKIVA Verification reviews this office's countries the server refuses the list; say why instead of a form that can't send.
  if (isReviewOff(alerts.error)) return <Page testId="emergency" title={t('Emergency messages')}><ReviewOffNotice /></Page>;
  return <Page testId="emergency" title={t('Emergency messages')} intro={t('Show a signed message on every screen, or chosen areas, in seconds.')}>
    <ReviewerNotice testId="emergency-reviewer-notice" what="messages" />
    {done && <p role="status" className="rounded-lg bg-emerald-500/10 px-4 py-3 text-[14px] font-medium text-emerald-800 dark:text-emerald-300" data-testid="alert-done">{done}</p>}
    {canAct && !confirm && <section className={`${card} space-y-4 border-destructive/30`}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor={`${uid}-type`} className={label}>{t('Type')}</label><select id={`${uid}-type`} className={field} value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value })}><option value="emergency">{t('Emergency (red)')}</option><option value="warning">{t('Warning (amber)')}</option><option value="information">{t('Information (blue)')}</option></select></div>
        <div><label htmlFor={`${uid}-show-for`} className={label}>{t('Show for')}</label><select id={`${uid}-show-for`} className={field} value={form.minutes} onChange={(e) => setForm({ ...form, minutes: Number(e.target.value) })}>{[15, 30, 60, 120, 240, 480, 1440].map((m) => <option key={m} value={m}>{forHowLong(m)}</option>)}</select></div>
        <div className="space-y-3">
          <div><label htmlFor={`${uid}-headline`} className={label}>{t('Headline in English (up to 80 characters)')}</label><input id={`${uid}-headline`} className={field} dir="ltr" lang="en" value={form.headline} onChange={(e) => setForm({ ...form, headline: e.target.value })} maxLength={80} data-testid="input-alert-headline" /></div>
          <div><label htmlFor={`${uid}-message`} className={label}>{t('Message in English (up to 280)')}</label><textarea id={`${uid}-message`} className={field} dir="ltr" lang="en" rows={3} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} maxLength={280} data-testid="input-alert-message" /></div>
        </div>
        <div className="space-y-3">
          <div><label htmlFor={`${uid}-headline-ar`} className={label}>{t('Headline in Arabic (up to 80 characters)')}</label><input id={`${uid}-headline-ar`} className={field} dir="rtl" lang="ar" value={form.headlineAr} onChange={(e) => setForm({ ...form, headlineAr: e.target.value })} maxLength={80} data-testid="input-alert-headline-ar" /></div>
          <div><label htmlFor={`${uid}-message-ar`} className={label}>{t('Message in Arabic (up to 280)')}</label><textarea id={`${uid}-message-ar`} className={field} dir="rtl" lang="ar" rows={3} value={form.messageAr} onChange={(e) => setForm({ ...form, messageAr: e.target.value })} maxLength={280} data-testid="input-alert-message-ar" /></div>
        </div>
      </div>
      <fieldset>
        <legend className={label}>{t('Where it shows')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">{([['every', 'Every screen'], ['areas', 'Only some areas']] as const).map(([id, name]) => <label key={id} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border px-3 text-[14px] font-medium ${where === id ? 'border-destructive bg-destructive/10' : 'border-border'}`}>
          <input type="radio" name={`${uid}-where`} className="h-4 w-4" checked={where === id} onChange={() => setWhere(id)} data-testid={`alert-where-${id}`} /> {t(name)}</label>)}</div>
        {where === 'areas' && <div className="mt-3">
          {places.error ? <Problem text={`${t('The areas could not be loaded, so you can\'t pick one.')} ${t(places.error)}`} onRetry={places.refresh} /> : !places.data ? <Loading />
            : areas.length === 0 ? <p className="text-[14px] text-muted-foreground">{t('No digital screens are registered yet.')}</p>
              : <div className="flex flex-wrap gap-2">{areas.map((a) => <button key={a} type="button" aria-pressed={picked.includes(a)} onClick={() => setPicked(picked.includes(a) ? picked.filter((x) => x !== a) : [...picked, a])} className={`min-h-[44px] rounded-full border px-3.5 py-2 text-[14px] font-medium ${picked.includes(a) ? 'border-destructive bg-destructive/10 text-destructive' : 'border-border text-muted-foreground'}`}>{placeName(a)}</button>)}</div>}
        </div>}
      </fieldset>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button className={`${button} bg-destructive text-destructive-foreground`} disabled={missing.length > 0} onClick={() => { setError(''); setDone(''); setConfirm(true); }} data-testid="button-alert-review"><Siren size={14} aria-hidden /> {t('Review and send')}</button>
        {missing.length > 0 && <span className="text-[14px] text-muted-foreground">{tf('Still needed: {items}.', { items: missing.join(listSep()) })}</span>}
      </div>
    </section>}
    {canAct && confirm && <section className={`${card} space-y-4 border-destructive/50`} role="alertdialog" aria-label={t('Send this message?')} data-testid="alert-confirm">
      <h2 className={h2Class}>{t('Send this message?')}</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div dir="ltr" lang="en" className="rounded-lg bg-muted p-3 text-[14px]"><b className="block text-[16px]">{form.headline}</b>{form.message}</div>
        <div dir="rtl" lang="ar" className="rounded-lg bg-muted p-3 text-[14px]"><b className="block text-[16px]">{form.headlineAr}</b>{form.messageAr}</div>
      </div>
      <p className="text-[14px]">{tf('It covers the ads on {where} for {duration}.', { where: where === 'every' ? t('every screen') : tf('screens in {areas}', { areas: placeList(picked.map((area) => placeName(area))) }), duration: forHowLong(form.minutes) })}{places.data ? ` ${tf('Screens: {n}.', { n: count })}` : ''}</p>
      <Problem text={error} />
      <div className="flex flex-wrap gap-2">
        <button className={`${button} bg-destructive text-destructive-foreground`} disabled={busy} onClick={() => void send()} data-testid="button-alert-send">{busy ? <Loader2 size={14} className="animate-spin" /> : <Siren size={14} />} {t('Send now')}</button>
        <button className={quiet} disabled={busy} onClick={() => setConfirm(false)}>{t('Go back')}</button>
      </div>
    </section>}
    <section className={card}>
      <div className="text-[17px] font-semibold tracking-[-.02em]">{live.length ? tf('On screens now: {n}', { n: live.length }) : t('On screens now')}</div>
      {alerts.data && !live.length && <p className="mt-1 text-[14px] text-muted-foreground" data-testid="no-live-alert">{alerts.data.length ? t('No message is showing right now. Earlier messages are listed below.') : t('No message is showing, and none has been sent yet.')}</p>}
      <Problem text={alerts.error} onRetry={alerts.refresh} />
      {!alerts.data ? (alerts.error ? null : <Loading />) : <div className="mt-3 divide-y divide-border">{alerts.data.slice(0, 30).map((a: Stored<AlertRecord>) => <div key={a.id} className="flex flex-wrap items-center gap-3 py-2.5 text-[14px]">
        <span className={`h-2 w-2 rounded-full ${a.status === 'live' ? 'animate-pulse bg-destructive' : 'bg-muted-foreground/40'}`} />
        <span className="min-w-0 flex-1"><b>{siteLang() === 'ar' && a.data.claims.headlineAr ? a.data.claims.headlineAr : a.data.claims.headline}</b> · {screensCounted(a.data.claims.screens.length)} · {a.data.claims.areas.length ? placeList(a.data.claims.areas.map((area) => placeName(area))) : t('all areas')}</span>
        <span className="text-muted-foreground">{a.status === 'live' ? tf('until {date}', { date: when(a.data.claims.validTo) }) : tf('ended {date}', { date: when(a.data.endedBy?.at ?? a.data.claims.validTo) })}</span>
        {a.status === 'live' && canAct && ending !== a.id && <button className={danger} onClick={() => setEnding(a.id)} data-testid={`alert-end-${a.id}`}>{t('End now')}</button>}
        {ending === a.id && <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg bg-destructive/10 p-3" role="alertdialog" aria-label={t('End this message?')} data-testid={`alert-end-confirm-${a.id}`}>
          <span className="basis-full">{t('End this message now? It comes off every screen it is on, and the ads carry on.')}</span>
          <button className={`${button} bg-destructive text-destructive-foreground`} disabled={busy} onClick={() => void stop(a.id)} data-testid={`alert-end-yes-${a.id}`}>{t('Yes, end it')}</button>
          <button className={quiet} disabled={busy} onClick={() => setEnding('')}>{t('Keep it on')}</button>
        </div>}
      </div>)}</div>}
    </section>
  </Page>;
}

// ------------------------------------------------------------------ government and team: reports

const amount = (value: number) => value.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 });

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
  return <Page testId="area-reports" title={t('Reports')} intro={t('Screens, permits, approvals and plays by area.')}>
    {/* The period is picked from the group; the download is an action of its own, set apart from it. */}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-2" role="group" aria-label={t('Period')}>{[7, 30, 90, 365].map((d) => <button key={d} className={days === d ? primary : quiet} aria-pressed={days === d} onClick={() => setDays(d)}>{d === 365 ? t('Last year') : tf('Last {n} days', { n: d })}</button>)}</div>
      <button className={quiet} onClick={download} disabled={!report.data} data-testid="button-report-csv"><Download size={14} aria-hidden /> {t('Download CSV')}</button>
    </div>
    <Problem text={report.error} onRetry={report.refresh} />
    {!report.data || !totals ? (report.error ? null : <Loading />) : <>
      <Summary written={report.data} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat name={t('Screens')} value={tf('{online} of {total} online', { online: totals.online, total: totals.screens })} />
        <Stat name={t('Permits needing action')} value={totals.permitsExpired + totals.permitsMissing + totals.permitsExpiringSoon} tone={totals.permitsExpired + totals.permitsMissing ? 'bad' : totals.permitsExpiringSoon ? 'warn' : 'good'} />
        <Stat name={t('Ads approved / taken off')} value={`${totals.approvalsIssued} / ${totals.approvalsPulled}`} />
        <Stat name={t('Plays without approval')} value={totals.violations} tone={totals.violations ? 'bad' : 'good'} />
      </div>
      {(report.data.revenue ?? []).map((r) => <section key={r.country} className={card} data-testid={`government-revenue-${r.country}`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className={h2Class}>{tf('Revenue to government, {country}', { country: t(r.countryName) })}</h2>
          <span className="text-[13px] text-muted-foreground">{r.bookingsPaid === 1 ? t('1 paid booking in this period') : tf('{n} paid bookings in this period', { n: r.bookingsPaid })}</span>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat name={t('Government share')} value={`${r.currency} ${amount(r.governmentAed)}`} hint={tf('{pct}% of platform fees', { pct: r.governmentPercent })} tone="good" />
          <Stat name={t('VAT on these bookings')} value={`${r.currency} ${amount(r.vatAed)}`} hint={t('Collected on every invoice')} />
          <Stat name={t('Paid for screen time')} value={`${r.currency} ${amount(r.screenTimeAed)}`} hint={tf('Still owed: {amount}', { amount: `${r.currency} ${amount(r.dueAed)}` })} />
          <Stat name={t('To building owners')} value={`${r.currency} ${amount(r.toOwnersAed)}`} hint={tf('Owners keep {pct}% of each booking', { pct: r.ownersKeepPercent })} />
        </div>
        <p className="mt-3 text-[13px] text-muted-foreground">{t("Your share comes out of ORKIVA's fees, so brands and owners pay nothing extra for it. Each invoice keeps the share it was issued with.")}</p>
      </section>)}
      {report.data.fees && <div className={card}><span className="text-[14px] text-muted-foreground">{t('Approval fees in this period:')} </span><b>AED {report.data.fees.totalAed.toLocaleString()}</b> <span className="text-[13px] text-muted-foreground">{tf('(AED {n} per approval)', { n: report.data.fees.perApprovalAed })}</span></div>}
      <section className={`${card} overflow-x-auto`} data-testid="area-table">
        <table className="stack-table w-full min-w-[720px] text-start text-[14px] [&_th]:pe-3 [&_th]:text-start">
          <thead className="text-[13px] text-muted-foreground"><tr><th className="py-2">{t('Area')}</th><th>{t('Screens online')}</th><th>{t('Permits OK')}</th><th>{t('Ending soon')}</th><th>{t('No permit')}</th><th>{t('Approved')}</th><th>{t('Taken off')}</th><th>{t('Plays')}</th><th>{t('Without approval')}</th><th>{t('Hours played')}</th><th>{t('Alerts')}</th></tr></thead>
          <tbody className="divide-y divide-border">{report.data.areas.map((r) => <tr key={r.area}><td className="py-2 pe-3 font-semibold">{placeName(r.area)}</td><td data-label={t('Screens online')}>{tf('{online} of {total}', { online: r.online, total: r.screens })}</td><td data-label={t('Permits OK')}>{r.permits.valid}</td><td data-label={t('Ending soon')} data-empty={r.permits.expiringSoon ? undefined : 'true'} className={r.permits.expiringSoon ? 'text-amber-600' : ''}>{r.permits.expiringSoon}</td><td data-label={t('No permit')} className={r.permits.expired + r.permits.missing ? 'text-destructive' : ''}>{r.permits.expired + r.permits.missing}</td><td data-label={t('Approved')}>{r.approvalsIssued}</td><td data-label={t('Taken off')} data-empty={r.approvalsPulled ? undefined : 'true'}>{r.approvalsPulled}</td><td data-label={t('Plays')}>{r.plays}</td><td data-label={t('Without approval')} className={r.violations ? 'font-semibold text-destructive' : ''}>{r.violations}</td><td data-label={t('Hours played')} data-empty={r.playHours ? undefined : 'true'}>{r.playHours}</td><td data-label={t('Alerts')} data-empty={r.alerts ? undefined : 'true'}>{r.alerts}</td></tr>)}</tbody>
        </table>
      </section>
    </>}
  </Page>;
}

// ------------------------------------------------------------------ owners: suggested prices

function HourBars({ title, hours, currency }: { title: string; hours: HourPrice[]; currency: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const shown = hours.find((h) => h.hour === picked);
  const max = Math.max(...hours.map((h) => h.cpm), 1);
  const tone = { peak: 'bg-primary', normal: 'bg-primary/55', quiet: 'bg-primary/25' } as const;
  return <div>
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-[14px]"><span className="font-semibold">{title}</span><span className="text-muted-foreground" role="status">{shown ? <bdi dir="ltr">{`${String(shown.hour).padStart(2, '0')}:00 · ${currency} ${shown.cpm.toFixed(2)}`}</bdi> : t('Tap a bar for its price')}</span></div>
    <div className="flex h-32 items-end gap-[3px]">{hours.map((h) => <button key={h.hour} type="button" data-tap="small" aria-pressed={picked === h.hour} aria-label={`${String(h.hour).padStart(2, '0')}:00, ${currency} ${h.cpm.toFixed(2)}`} onClick={() => setPicked(h.hour)} onMouseEnter={() => setPicked(h.hour)} className="flex h-full min-w-0 flex-1 items-end">
      <span className={`${tone[h.band]} block w-full rounded-t ${picked === h.hour ? 'ring-2 ring-foreground' : ''}`} style={{ height: `${Math.max(6, (h.cpm / max) * 120)}px` }} />
    </button>)}</div>
    <div className="mt-1 flex justify-between text-[12px] text-muted-foreground"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>23:00</span></div>
  </div>;
}

export function PricingAiPage() {
  const uid = useId();
  const [form, setForm] = useState({ category: 'Retail / Indoor', location: '', footfall: 15000, resolution: '1920x1080' });
  // The screen being priced, if it is one already listed: its bookings add a price idea.
  const [screens, setScreens] = useState<ListingRow[]>([]);
  const [screenId, setScreenId] = useState('');
  const fill = (row: ListingRow, onlyIfEmpty = false) => {
    const venue = (row.venue || '').toLowerCase();
    const category = /airport/.test(venue) ? 'Airport' : /metro|transit/.test(venue) ? 'Transit / Metro' : /mall/.test(venue) ? 'Mall' : /office/.test(venue) ? 'Office / Business' : /road|outdoor|plaza/.test(venue) ? 'Outdoor / Roadside' : 'Retail / Indoor';
    setForm((f) => (onlyIfEmpty && f.location ? f : { ...f, category, location: row.area, footfall: row.reach?.dailyViews ?? f.footfall }));
  };
  // "Suggest a price" on a screen opens with that screen; otherwise start from the owner's newest one.
  const [asked] = useState(() => new URLSearchParams(window.location.search).get('screen') ?? '');
  useEffect(() => {
    let live = true;
    listListings().then(({ screens: rows }) => {
      if (!live) return;
      const mine = rows.filter((row) => row.listing);
      setScreens(mine);
      const last = mine.find((row) => row.screenId === asked) ?? mine[mine.length - 1];
      if (last) setScreenId((id) => id || last.screenId);
      const start = last ?? rows[rows.length - 1];
      if (start) fill(start, true);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  // A screen that isn't listed yet has no country of its own, so the owner says it.
  const [country, setCountry] = useState<Country>('AE');
  const [result, setResult] = useState<Pricing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    setBusy(true); setError('');
    try { setResult(await hourlyPricing({ ...form, ...(screenId ? { screenId } : { country }) })); } catch (problem) { setError(problem instanceof Error ? problem.message : t('Pricing failed')); } finally { setBusy(false); }
  };
  const bands = (hours: HourPrice[], band: HourPrice['band']) => {
    const picked = hours.filter((h) => h.band === band);
    return picked.length ? `${result?.currency ?? 'AED'} ${Math.min(...picked.map((h) => h.cpm)).toFixed(2)}–${Math.max(...picked.map((h) => h.cpm)).toFixed(2)}` : '—';
  };
  const fridayOff = result?.weekendDays?.includes(5) ?? false;
  // The same sum the server does when a screen is priced by views: one ad's share of the day's audience.
  const listing = screens.find((s) => s.screenId === screenId)?.listing ?? null;
  const perDay = result?.floor.suggestedCpm ? Math.max(10, Math.round((result.floor.suggestedCpm * form.footfall) / Math.max(1, listing?.slots ?? 1) / 1000)) : 0;
  const byViews = listing?.audience?.cpmAed != null;
  return <Page testId="pricing-ai" title={t('Suggested prices')} intro={t('Get a fair price for every hour. You set the final price.')}>
    <section className={`${card} grid gap-3 sm:grid-cols-2 sm:items-end xl:grid-cols-[1fr_1fr_140px_140px_auto]`}>
      {screens.length > 0 && <div className="sm:col-span-full"><label className={label} htmlFor="pricing-screen">{t('Screen')}</label><select id="pricing-screen" className={field} value={screenId} onChange={(e) => { setScreenId(e.target.value); setResult(null); const row = screens.find((s) => s.screenId === e.target.value); if (row) fill(row); }} data-testid="select-pricing-screen">
        <option value="">{t('A new screen, not listed yet')}</option>
        {screens.map((s) => <option key={s.screenId} value={s.screenId}>{placeLine([s.name, s.nameAr], [s.area, s.areaAr])}</option>)}
      </select></div>}
      {!screenId && <div className="sm:col-span-full"><label className={label} htmlFor="pricing-country">{t('Country')}</label><select id="pricing-country" className={field} value={country} onChange={(e) => { setCountry(e.target.value as Country); setResult(null); }} data-testid="select-pricing-country">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{t(c.name)}</option>)}</select></div>}
      <div><span id={`${uid}-place-type`} className={label}>{t('Type of place')}</span><select aria-labelledby={`${uid}-place-type`} className={field} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{['Retail / Indoor', 'Mall', 'Transit / Metro', 'Airport', 'Office / Business', 'Fitness / Gym', 'Luxury / Premium', 'Outdoor / Roadside'].map((c) => <option key={c} value={c}>{t(c)}</option>)}</select></div>
      <div><span id={`${uid}-area`} className={label}>{t('Area')}</span><input aria-labelledby={`${uid}-area`} className={field} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} maxLength={80} /></div>
      <div><span id={`${uid}-people`} className={label}>{t('People per day')}</span><input aria-labelledby={`${uid}-people`} type="number" min={0} className={field} value={form.footfall} onChange={(e) => setForm({ ...form, footfall: Number(e.target.value) })} /></div>
      <div><span id={`${uid}-resolution`} className={label}>{t('Resolution')}</span><select aria-labelledby={`${uid}-resolution`} className={field} value={form.resolution} onChange={(e) => setForm({ ...form, resolution: e.target.value })}><option>1920x1080</option><option>3840x2160</option><option>1080x1920</option></select></div>
      <button className={primary} disabled={busy} onClick={() => void run()} data-testid="button-price">{busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {t('Suggest prices')}</button>
    </section>
    <Problem text={error} />
    {result && <>
      <div className={`grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 ${perDay > 0 && listing ? 'xl:grid-cols-4' : 'lg:grid-cols-3'}`}>
        {perDay > 0 && listing && <Stat name={t('About this much a day, for each ad')} value={`${result.currency ?? 'AED'} ${perDay.toLocaleString('en-US')}`} hint={!byViews ? tf('Your price now: {amount} a day', { amount: aed(listing.dailyAed, result.currency ?? 'AED') }) : undefined} />}
        <Stat name={t('Lowest fair price per 1,000 views')} value={result.floor.suggestedCpm ? `${result.currency ?? 'AED'} ${result.floor.suggestedCpm.toFixed(2)}` : t('Set by hand')} />
        {result.floor.suggestedCpm > 0 && <Stat name={t('Busy hours (weekdays)')} value={<span className="text-[18px]">{bands(result.weekday, 'peak')}</span>} />}
        {result.floor.suggestedCpm > 0 && <Stat name={t('Quiet hours (weekdays)')} value={<span className="text-[18px]">{bands(result.weekday, 'quiet')}</span>} />}
      </div>
      {screenId && result.floor.suggestedCpm > 0 ? result.floor.basis !== 'own price' && <section className={`${card} flex flex-wrap items-center justify-between gap-3`} data-testid="pricing-use">
        <p className="min-w-0 flex-1 basis-[240px] text-[14px]">{byViews || !perDay ? tf('Use {price} per 1,000 views for this screen? You see it in the form first, and it changes only when you save.', { price: `${result.currency ?? 'AED'} ${result.floor.suggestedCpm.toFixed(2)}` }) : tf('Use {price} a day for this screen? You see it in the form first, and it changes only when you save.', { price: `${result.currency ?? 'AED'} ${perDay.toLocaleString('en-US')}` })}</p>
        <Link href={`/listings?screen=${encodeURIComponent(screenId)}${byViews || !perDay ? `&views-price=${result.floor.suggestedCpm}` : `&day-price=${perDay}`}`} className={primary} data-testid="button-use-price">{t('Use on this screen')}</Link>
      </section> : !screenId && <p className="text-[14px] text-muted-foreground">{t('Add the screen in My screens first, then come back to use this price.')} <Link href="/listings" className="inline-flex min-h-[44px] items-center font-medium text-primary hover:underline">{t('My screens')}</Link></p>}
      {result.floor.suggestedCpm > 0 && <section className={`${card} space-y-5`}>
        <HourBars title={fridayOff ? t('Sunday to Thursday') : t('Monday to Friday')} hours={result.weekday} currency={result.currency ?? 'AED'} />
        <HourBars title={fridayOff ? t('Friday and Saturday') : t('Saturday and Sunday')} hours={result.weekend} currency={result.currency ?? 'AED'} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground"><span><i className="me-1 inline-block h-2 w-3 rounded bg-primary" />{t('Busy')}</span><span><i className="me-1 inline-block h-2 w-3 rounded bg-primary/55" />{t('Normal')}</span><span><i className="me-1 inline-block h-2 w-3 rounded bg-primary/25" />{t('Quiet')}</span></div>
      </section>}
      {result.priceHint && <section className={`${card} flex items-start gap-3`} data-testid="pricing-hint">
        <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
        <div className="min-w-0 space-y-1">
          <div className="text-[13px] font-medium text-muted-foreground">{t('Daily price, from this screen\'s bookings')}</div>
          <p className="text-[14px] leading-6">{result.priceHint.text}</p>
          <p className="text-[13px] text-muted-foreground">{t('This is a suggestion. Your price stays as it is until you change it.')}</p>
        </div>
      </section>}
      <section className={card}>
        {result.floor.suggestedCpm > 0 && <p className="text-[13px] leading-6">{result.explanation}</p>}
        <ul className="mt-3 space-y-1 text-[14px] text-muted-foreground">{result.floor.adjustments.map((a) => <li key={a}>• {a}</li>)}</ul>
        <div className="mt-3 text-[13px] text-muted-foreground">{result.note} {t(aiLabel(result.ai))}</div>
      </section>
    </>}
    <AiLearned />
  </Page>;
}

// ------------------------------------------------------------------ owners and team: screen health

export function ScreenHealthPage() {
  const health = useLoad<Health>(() => screenHealth());
  const keys = canGetPlayerKey(useWorkspace().session);
  useEffect(() => { const timer = window.setInterval(() => void health.refresh(), 30_000); return () => window.clearInterval(timer); }, [health.refresh]);
  const tone = { good: 'text-emerald-600', attention: 'text-amber-600', problem: 'text-destructive' } as const;
  const word = { good: 'Fine', attention: 'Needs a look', problem: 'Fix now' } as const;
  return <Page testId="screen-health" title={t('Screen health')} intro={t('Which screens need a look. Updates every 30 seconds.')}>
    <Problem text={health.error} onRetry={health.refresh} />
    <GetHelpLink topic="screens" label="A screen still offline after checking power and internet? Get help" />
    {!health.data ? (health.error ? null : <Loading />) : <>
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <Stat name={t('Fine')} value={health.data.counts.good} tone="good" />
        <Stat name={t('Need a look')} value={health.data.counts.attention} tone={health.data.counts.attention ? 'warn' : undefined} />
        <Stat name={t('Fix now')} value={health.data.counts.problem} tone={health.data.counts.problem ? 'bad' : undefined} />
      </div>
      <Summary written={health.data} />
      {/* The fix for a screen that never connected or went offline is on the screen itself: say how, once, with the way there. */}
      {health.data.screens.some((s) => s.reasons.some((r) => r.code === 'never_connected' || r.code === 'offline')) && <section className={`${card} flex flex-wrap items-center justify-between gap-3`} data-testid="connect-help">
        <p className="min-w-0 flex-1 basis-[240px] text-[14px]"><b>{t('To connect a screen')}</b> <span className="text-muted-foreground">{t('open the player page in the browser on the screen itself, then enter that screen\'s player key.')}</span>{keys && <span className="text-muted-foreground"> {t('Lost the key? Get a new one on the screen below.')}</span>}</p>
        <Link href="/screen-player" className={quiet}>{t('Open the player page')}</Link>
      </section>}
      <section className={card}><div className="divide-y divide-border">{health.data.screens.map((s) => <div key={s.id} className="py-3 text-[14px]">
        {/* Name and state on one line, the details under it: side by side the name was squeezed on a phone. */}
        <div className="flex items-start justify-between gap-3"><b className="min-w-0 break-words">{placeName(s.name, s.nameAr)}</b><span className={`shrink-0 font-semibold ${tone[s.state]}`}>{t(word[s.state])}</span></div>
        <div className="mt-0.5 text-muted-foreground">{s.format === 'printed' ? <>{placeName(s.area, s.areaAr)} · {t('printed billboard')} · <Link href="/print-jobs" className="font-semibold text-primary">{t('print jobs')}</Link></> : `${placeName(s.area, s.areaAr)} · ${s.lastSeenAt ? (s.playsThisWeek === 1 ? tf('1 play this week · seen {date}', { date: when(s.lastSeenAt) }) : tf('{n} plays this week · seen {date}', { n: s.playsThisWeek, date: when(s.lastSeenAt) })) : t('never connected yet')}`}</div>
        {s.reasons.map((r) => <div key={r.code} className="mt-1.5 flex gap-2 text-muted-foreground">{r.level === 'info' ? <Info size={13} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden /> : <AlertTriangle size={13} className={`mt-0.5 shrink-0 ${r.level === 'problem' ? 'text-destructive' : 'text-amber-500'}`} />}<span>{r.text} <span className="text-foreground">{r.fix}</span></span></div>)}
        {/* A screen that never connected or went offline may have lost its key: a new one is a tap away. */}
        {keys && s.format !== 'printed' && (isSandboxBuild || s.reasons.some((r) => r.code === 'never_connected' || r.code === 'offline')) && <div className="mt-2"><PlayerKeyButton screenId={s.id} screenName={placeName(s.name, s.nameAr)} /></div>}
      </div>)}</div></section>
    </>}
  </Page>;
}

// Help and the support inbox are in support-desk.tsx.
