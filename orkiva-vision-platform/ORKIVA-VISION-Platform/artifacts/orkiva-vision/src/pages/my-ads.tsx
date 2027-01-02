import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronDown, Download, Monitor, Plus, Repeat, Send, X } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import {
  aed, currentBookings, brandResults, cancelAd, repeatAd, quote, type Quote, downloadExposure, listBookings, listInvoices, listRefunds, listListings, listSubmissions, myCompanyCheck, ownerEarnings, screenHealth, when, pacingFor, pauseScreen, setAutoPause, type ScreenPace,
  type AdResult, type Booking, type InvoiceRow, type Signoff, type Stored, type Submission,
} from '@/lib/market-client';
import { button, card, field, h2Class, Loading, Page, primary, Problem, quiet, Stat, useLoad } from '@/components/app-ui';
import { Empty, MainAction, mainButton, Row, Rows, SearchBox, Sheet, Tile } from '@/components/rows';
import { placeKind, THINGS } from '@/lib/kinds';
import { AdPicture, AdThumb } from '@/components/booking/ad-picture';
import { Over } from '@/components/booking/over';
import { useWorkspace } from '@/lib/workspace-context';
import { PosterProgress, ScanResults } from '@/pages/print-jobs';
import { listInstalls } from '@/lib/market-client';
import { ApprovalEta, hoursText } from '@/components/approval-meter';
import { dubaiInput } from '@/lib/booking-time';
import { momentSentence } from '@/lib/moment-words';
import { dateRangeText } from '@/lib/screen-filters';
import { t, tf } from '@/lib/site-lang';
import { fmtDate } from '@/lib/dates';
import { countText } from '@/lib/site-count';
import { placeName } from '@/lib/place-names';
import { GetHelpLink } from '@/components/get-help';
import { useTellNeedsYou } from '@/lib/needs-you';
import { SendChanges } from '@/components/send-changes';

/**
 * "Campaigns" for a brand is simply the ads they sent through the marketplace:
 * each one's review, booking, invoice and plays in one place. Owners get a
 * home page built from their screens, bookings and earnings. Both read only
 * the marketplace records, so what a person sees here is what really happened.
 */

const day = (iso: string) => fmtDate(iso, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB');
/** The day something falls on in Dubai, as yyyy-mm-dd. */
const dubaiDay = (iso: string) => dubaiInput(new Date(iso)).slice(0, 10);
const verdictText = { clear: 'Looks fine', needs_changes: 'Needs changes', likely_refused: 'Likely to be refused' } as const;
const playText: Record<AdResult['state'], string> = { running: 'Playing now', scheduled: 'Starts soon', finished: 'Finished', pulled: 'Taken off the screens', cancelled: 'Cancelled' };

/** A translated sentence with a link inside it: the sentence marks the link's place with {link}. */
const LINK = { link: '{link}' };
function withLink(sentence: string, link: ReactNode) {
  const [before, after = ''] = sentence.split('{link}');
  return <>{before}{link}{after}</>;
}

// Counted the Arabic way too (يومان، 5 أيام، 14 يومًا).
const daysWords = (n: number) => countText(n, 'day');

type Ad = { submission: Stored<Submission>; booking?: Stored<Booking>; invoice?: InvoiceRow; result?: AdResult };

/** Every ad with its bill and plays. Bookings are asked for only on an ad's own page, which is where they show. */
function useAds(withBookings = false) {
  const submissions = useLoad(() => listSubmissions().then((r) => r.submissions));
  const bookings = useLoad(() => (withBookings ? listBookings().then((r) => r.bookings) : Promise.resolve([])), [withBookings]);
  const invoices = useLoad(() => listInvoices().then((r) => r.invoices));
  const results = useLoad(() => brandResults(90));
  // An ad's state needs its bill and its plays too, so nothing shows "Approved" for a moment and then "To pay".
  const settled = Boolean((invoices.data || invoices.error) && (results.data || results.error) && (bookings.data || bookings.error));
  const ads = useMemo<Ad[] | null>(() => {
    if (!submissions.data || !settled) return null;
    return submissions.data.map((submission) => ({
      submission,
      booking: bookings.data?.find((b) => b.id === submission.data.bookingId || b.data.submissionId === submission.id),
      invoice: invoices.data?.find((i) => i.id === submission.data.invoiceId || i.data.submissionId === submission.id),
      result: submission.data.decision?.tid ? results.data?.ads.find((a) => a.tid === submission.data.decision?.tid) : undefined,
    }));
  }, [submissions.data, bookings.data, invoices.data, results.data, settled]);
  const refresh = () => Promise.all([submissions.refresh(), bookings.refresh(), invoices.refresh(), results.refresh()]);
  return { ads, error: submissions.error || bookings.error || invoices.error, refresh };
}

function reviewWords(status: string) {
  return status === 'approved' ? t('Approved') : status === 'refused' ? t('Refused') : status === 'changes' ? t('Changes asked') : status === 'cancelled' ? t('Cancelled') : status === 'signoff' ? t("Waiting for your team's sign-off") : t('Waiting for approval');
}

/** The ad's state in words. One the reviewer took off, or that was never paid, says so instead of a bare "Cancelled". */
const adWords = (s: Stored<Submission>) => (s.data.pulled ? t('Taken off by the reviewer') : s.status === 'cancelled' && s.data.cancelled?.unpaid ? t('Cancelled, not paid in time') : reviewWords(s.status));

const gateWords = { queued: 'Next', waiting: 'Waiting', approved: 'Signed off', declined: 'Declined', expired: 'Ran out of time', cancelled: 'Cancelled' } as const;

/** The brand's own sign-off steps, and the ORKIVA team's check, as the brand may see them. */
function SignoffSteps({ signoff }: { signoff: Signoff }) {
  return <div className="space-y-1.5" data-testid="ad-signoff">
    {signoff.gates.map((gate) => <div key={gate.id}>
      <b>{gate.side === 'team' ? t('ORKIVA team check') : t(gate.workflowName ?? '')}</b>: {t(gateWords[gate.state])}
      {gate.steps?.map((step, index) => <span key={index} className="block text-[14px]">{tf('Step {n}', { n: index + 1 })}: {t(step.label)}{step.by ? `, ${tf('signed off by {name}', { name: step.by })} ${when(step.at ?? '')}` : ''}</span>)}
      {gate.note && <span className="block text-[14px]">{tf('Note: {note}', { note: gate.note })}</span>}
      {gate.problem === 'no_one' && gate.state === 'waiting' && <span className="block text-[14px] text-amber-600 dark:text-amber-400">{t('Nobody in your company can sign this step. Add a colleague or change the workflow.')}</span>}
      {gate.problem === 'check_failed' && gate.state === 'waiting' && <span className="block text-[14px] text-amber-600 dark:text-amber-400">{t("The workflow's conditions couldn't be checked, so the ad waits for a sign-off to be safe.")}</span>}
    </div>)}
    {signoff.problem === 'setup_failed' && <span className="block text-[14px] text-amber-600 dark:text-amber-400">{t("The sign-off couldn't be set up, so the ad waits. Ask a manager to check Workflows, or cancel the ad.")}</span>}
    {signoff.state === 'waiting' && <span className="block text-[14px]">{tf('Screens held until {date}. With no sign-off by then the ad is cancelled and the screens released.', { date: when(signoff.expiresAt) })}</span>}
    {signoff.state === 'expired' && <span className="block text-[14px]">{t('Nobody signed it off in time, so it was cancelled and the screens released.')}</span>}
    {signoff.state === 'declined' && <span className="block text-[14px]">{t('It was not signed off, so it was cancelled and the screens released. Nothing was charged.')}</span>}
  </div>;
}

type Tone = 'good' | 'bad' | 'wait' | 'plain';
function Pill({ tone, children, testId }: { tone: Tone; children: ReactNode; testId?: string }) {
  const color = tone === 'good' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' : tone === 'bad' ? 'bg-destructive/10 text-destructive' : tone === 'wait' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400' : 'bg-muted text-muted-foreground';
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-[13px] font-medium ${color}`} data-testid={testId}>{children}</span>;
}
/** The state's words in its colour. The words always say it in full, the colour only helps the eye. */
const toneText: Record<Tone, string> = { good: 'text-emerald-700 dark:text-emerald-400', bad: 'text-destructive', wait: 'text-amber-700 dark:text-amber-400', plain: '' };
const textLink = 'inline-flex min-h-[44px] items-center text-[15px] font-semibold text-accent hover:underline';

/** An approved ad plays only after its invoice is paid. */
const unpaid = (ad: Ad) => ad.invoice?.status === 'due';
const playingNow = (ad: Ad) => ad.result?.state === 'running' && !unpaid(ad);

/** Where the ad is right now, in one word or two: never its history. */
function stateOf(ad: Ad): { text: string; tone: Tone } {
  const s = ad.submission;
  if (s.status === 'refused') return s.data.fixedBy ? { text: t('Sent again'), tone: 'plain' } : { text: t('Refused'), tone: 'bad' };
  if (s.status === 'cancelled' && (s.data.signoff?.state === 'declined' || s.data.signoff?.state === 'expired')) return { text: t(s.data.signoff.state === 'declined' ? 'Not signed off' : 'Sign-off ran out of time'), tone: 'plain' };
  if (s.data.pulled) return { text: adWords(s), tone: 'bad' };
  if (s.status === 'cancelled') return { text: adWords(s), tone: 'plain' };
  if (s.status !== 'approved') return { text: adWords(s), tone: 'wait' };
  if (unpaid(ad)) return ad.invoice?.overdue ? { text: t('Not paid: not playing'), tone: 'bad' } : { text: tf('Pay by {date} to start', { date: day(ad.invoice!.data.dueOn) }), tone: 'wait' };
  if (!ad.result) return { text: t('Approved'), tone: 'good' };
  if (ad.result.state === 'running') return ad.result.waitingForMoment ? { text: t('Waiting for its moment'), tone: 'plain' } : { text: t('Playing now'), tone: 'good' };
  return { text: t(playText[ad.result.state]), tone: ad.result.state === 'pulled' ? 'bad' : 'plain' };
}

/** The state with the day that matters next: "Playing now, 12 days left". */
function stateLine(ad: Ad): { text: string; tone: Tone } {
  const state = stateOf(ad);
  const s = ad.submission;
  if (!ad.result || s.status !== 'approved' || unpaid(ad)) return state;
  const left = Math.ceil((Date.parse(s.data.validTo) - Date.now()) / 86_400_000);
  if (ad.result.state === 'running' && !ad.result.waitingForMoment) return { ...state, text: left > 1 ? tf('Playing now, {days} left', { days: daysWords(left) }) : t('Playing now, last day') };
  if (ad.result.state === 'scheduled') return { ...state, text: tf('Starts {date}', { date: day(s.data.validFrom) }) };
  if (ad.result.state === 'finished') return { ...state, text: tf('Finished {date}', { date: day(s.data.validTo) }) };
  return state;
}

/** The ad waits on the brand: to pay, change, fix or sign off. Its own page opens with that step. */
const needsBrand = (ad: Ad) => unpaid(ad) || ad.submission.status === 'changes' || ad.submission.status === 'signoff' || (ad.submission.status === 'refused' && !ad.submission.data.fixedBy);

/** One ad: its picture, its name, and where it is now. The whole row opens the ad. */
function AdRow({ ad }: { ad: Ad }) {
  const s = ad.submission;
  const state = stateLine(ad);
  return <Row testId={`row-ad-${s.id}`} href={`/campaigns/${encodeURIComponent(s.id)}`} lead={<AdThumb creativeId={s.data.creativeId} mime={s.data.mime} />} title={s.data.title}
    line={<><span className={toneText[state.tone]} data-testid={`state-${s.id}`}>{state.text}</span> · {countText(s.data.screens.length, 'screen')}</>} />;
}

const AdList = ({ ads, label }: { ads: Ad[]; label?: string }) => <Rows label={label}>{ads.map((ad) => <AdRow key={ad.submission.id} ad={ad} />)}</Rows>;

const isOver = (ad: Ad) => ['refused', 'cancelled'].includes(ad.submission.status) || Boolean(ad.submission.data.pulled) || ['finished', 'pulled', 'cancelled'].includes(ad.result?.state ?? '');
const FIRST_ENDED = 8;

export function MyAdsPage({ focus }: { focus?: string }) {
  const { ads, error, refresh } = useAds(Boolean(focus));
  const [find, setFind] = useState('');
  const [all, setAll] = useState(false);
  if (focus) return <AdDetail id={focus} ads={ads} error={error} refresh={refresh} />;
  const list = ads ?? [];
  const words = find.trim().toLowerCase();
  const found = words ? list.filter((ad) => `${ad.submission.data.title} ${stateLine(ad).text}`.toLowerCase().includes(words)) : [];
  // What waits on the person comes first, then what plays, what is on its way, and last what is over.
  const needs = list.filter(needsBrand);
  const rest = list.filter((ad) => !needsBrand(ad));
  const playing = rest.filter(playingNow);
  const over = rest.filter((ad) => !playingNow(ad) && isOver(ad));
  const coming = rest.filter((ad) => !playingNow(ad) && !isOver(ad));
  const groups = [
    { id: 'needs', name: t('Needs you'), ads: needs }, { id: 'playing', name: t('Playing now'), ads: playing },
    { id: 'coming', name: t('Coming up'), ads: coming }, { id: 'over', name: t('Ended ads'), ads: over },
  ].filter((group) => group.ads.length > 0);
  return <Page testId="my-ads" title={t('Your ads')}
    actions={list.length > 0 ? <Link href="/send-ad" className={`${primary} max-sm:!hidden`} data-testid="button-new-ad"><Plus size={18} aria-hidden /> {t('Book screens')}</Link> : undefined}>
    <Problem text={error} onRetry={refresh} />
    {!ads ? (error ? null : <Loading />) : list.length === 0
      ? <Empty testId="empty-ads" kind={THINGS.ad} title={t('No ads yet')} line={t('Pick screens and dates, add your ad, and follow it here.')}><Link href="/send-ad" className={mainButton} data-testid="button-new-ad"><Monitor size={18} aria-hidden /> {t('Book screens')}</Link></Empty>
      : <div className="space-y-6">
        {list.length > 12 && <SearchBox label={t('Find an ad')} value={find} onChange={setFind} testId="input-find-ad"
          found={found.length ? tf('Ads found: {n}', { n: found.length }) : t('No ad found. Try a shorter name, or a word like "playing".')} />}
        {words ? found.length > 0 && <AdList ads={found} label={t('Your ads')} />
          : groups.map((group) => <section key={group.id} className="space-y-3" data-testid={`ads-${group.id}`}>
            {groups.length > 1 && <h2 className={h2Class}>{group.name}</h2>}
            <AdList label={group.name} ads={group.id === 'over' && !all ? group.ads.slice(0, FIRST_ENDED) : group.ads} />
            {group.id === 'over' && !all && group.ads.length > FIRST_ENDED && <button type="button" className={textLink} onClick={() => setAll(true)} data-testid="button-all-ended">{tf('Show all {n}', { n: group.ads.length })}</button>}
          </section>)}
        {/* On a phone the same button stays in the thumb's reach while the list scrolls. */}
        <div className="contents sm:hidden"><MainAction><Link href="/send-ad" className={mainButton} data-testid="button-new-ad-phone"><Plus size={18} aria-hidden /> {t('Book screens')}</Link></MainAction></div>
      </div>}
  </Page>;
}

// ------------------------------------------------------------------ one ad

/** The ad's way from sent to finished: what is done, where it is, and where it stopped if it did. */
function Tracker({ ad }: { ad: Ad }) {
  const s = ad.submission;
  const stopped = s.status === 'cancelled' || s.status === 'refused' || Boolean(s.data.pulled) || ad.result?.state === 'cancelled';
  const approved = s.status === 'approved' || Boolean(s.data.decision?.tid);
  const paid = ad.invoice?.status === 'paid' || (approved && !ad.invoice && s.status === 'approved');
  const played = ad.result?.state === 'running' || ad.result?.state === 'finished' || (ad.result?.plays ?? 0) > 0;
  const done = paid && Date.parse(s.data.validTo) < Date.now();
  const at = done && !stopped ? 5 : !approved ? 1 : !paid ? 2 : 3;
  const now = stateOf(ad).text;
  const on = (iso?: string) => (iso ? day(iso) : '');
  const stages = [
    { name: t('Ad sent'), note: on(s.createdAt) },
    { name: t('Approved'), note: approved ? on(s.data.decision?.at) : '' },
    { name: t('Paid'), note: ad.invoice?.status === 'paid' ? on(ad.invoice.data.payment?.at) : '' },
    { name: t('Playing'), note: on(s.data.validFrom) },
    { name: t('Finished'), note: on(s.data.validTo) },
  ];
  return <ol className="m-0 flex list-none flex-col p-0 sm:grid sm:grid-cols-5" aria-label={t('Where this ad is')} data-testid="ad-tracker">
    {stages.map((stage, index) => {
      const passed = index < at;
      const here = index === at;
      const broken = here && stopped;
      // The line to the next stage is filled once this one is passed.
      const line = index < stages.length - 1 ? `before:absolute before:bg-border max-sm:before:bottom-0 max-sm:before:start-[11px] max-sm:before:top-6 max-sm:before:w-0.5 sm:before:end-0 sm:before:start-6 sm:before:top-[11px] sm:before:h-0.5 ${index < at ? 'before:!bg-primary' : ''}` : '';
      return <li key={stage.name} className={`relative flex min-w-0 gap-3 pb-4 text-[16px] last:pb-2 sm:text-[15px] sm:flex-col sm:gap-2 sm:pb-0 sm:pe-3 ${line}`} aria-current={here ? 'step' : undefined}>
        <span className={`relative grid h-6 w-6 shrink-0 place-items-center rounded-full ${broken ? 'bg-destructive text-destructive-foreground' : passed ? 'bg-primary text-primary-foreground' : here ? 'border-2 border-primary bg-background' : 'border-2 border-border bg-background'}`} aria-hidden>
          {broken ? <X size={14} /> : passed ? <Check size={14} /> : here ? <span className={`h-2 w-2 rounded-full bg-primary ${index === 3 && played ? 'motion-safe:animate-pulse' : ''}`} /> : null}
        </span>
        <span className="min-w-0"><span className={`block ${here ? 'font-semibold' : passed ? '' : 'text-muted-foreground'}`}>{stage.name}<span className="sr-only">: {broken ? t('stopped here') : passed ? t('step done') : here ? t('now') : t('still to come')}</span></span>
          <span className="block text-[14px] text-muted-foreground">{here ? now : index > at && stopped ? '' : stage.note}</span></span>
      </li>;
    })}
  </ol>;
}

/** What needs doing on this ad now: the page's one main action, when there is one. */
function NextStep({ tone, title, children, action, testId }: { tone: 'wait' | 'bad'; title: string; children?: ReactNode; action?: ReactNode; testId: string }) {
  return <section className={`space-y-4 rounded-xl p-4 text-[15px] leading-6 sm:p-5 ${tone === 'bad' ? 'bg-destructive/10' : 'bg-amber-500/10'}`} data-testid={testId}>
    <div className="min-w-0 [overflow-wrap:anywhere]"><h2 className="text-[17px] font-semibold leading-6">{title}</h2>{children && <p className="mt-1">{children}</p>}</div>
    {action}
  </section>;
}

function AdDetail({ id, ads, error, refresh }: { id: string; ads: Ad[] | null; error: string; refresh: () => unknown }) {
  const back = <Link href="/campaigns" className="inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-medium text-muted-foreground hover:text-foreground"><ArrowLeft size={18} className="rtl:rotate-180" aria-hidden /> {t('Your ads')}</Link>;
  const frame = 'app-page mx-auto w-full max-w-[1040px]';
  if (!ads) return <div className={`${frame} space-y-4`}>{back}<Problem text={error} onRetry={refresh} />{!error && <Loading />}</div>;
  const ad = ads.find((a) => a.submission.id === id);
  if (!ad) return <div className={`${frame} space-y-4`}>{back}<Empty testId="ad-missing" kind={THINGS.ad} title={t("We can't find this ad in your company.")}><Link href="/campaigns" className={quiet}>{t('See all your ads')}</Link></Empty></div>;
  const s = ad.submission;
  const state = stateLine(ad);
  const bill = ad.invoice ? `/billing#invoice-${ad.invoice.id}` : '/billing';
  // Pacing means something only once the ad has played for a day.
  const started = s.status === 'approved' && ad.invoice?.status === 'paid' && Date.now() - Date.parse(s.data.validFrom) >= 86_400_000;
  const scans = s.status === 'approved' && s.data.links?.length ? <ScanResults submissionId={s.id} /> : null;
  const ended = s.status === 'cancelled' || ad.result?.state === 'finished';
  return <div className={`${frame} space-y-4`} data-testid="ad-detail">
    {back}
    {/* Where it stands and the one next step come first, then the picture. On a computer the picture stands beside them. */}
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr] lg:gap-x-8">
      <div className="min-w-0 space-y-4">
        <header>
          <h1 className="text-[28px] font-semibold leading-[1.2] tracking-[-.025em] [overflow-wrap:anywhere]">{s.data.title}</h1>
          <p className={`mt-2 text-[18px] font-semibold leading-6 ${toneText[state.tone]}`} data-testid="ad-state">{state.text}</p>
          <p className="mt-1 text-[15px] leading-6 text-muted-foreground">{dateRangeText(dubaiDay(s.data.validFrom), dubaiDay(s.data.validTo))}{s.data.dailyHours ? `, ${tf('{start} to {end} each day', { start: s.data.dailyHours.start, end: s.data.dailyHours.end })}` : ''} · {countText(s.data.screens.length, 'screen')}</p>
          {s.status === 'waiting' && <div className="mt-2"><ApprovalEta country={s.data.country ?? 'AE'} sentAt={s.createdAt} /></div>}
        </header>
        {unpaid(ad) && ad.invoice && <NextStep testId="ad-next-pay" tone={ad.invoice.overdue ? 'bad' : 'wait'} title={t('Approved. Pay to start it.')}
          action={<Link href={bill} className={mainButton} data-testid="button-pay-ad">{tf('Pay {amount}', { amount: aed(ad.invoice.data.totalAed, ad.invoice.data.currency) })}</Link>}>{tf('It plays only once paid, so pay by {date}.', { date: day(ad.invoice.data.dueOn) })}</NextStep>}
        {s.data.pulled && <NextStep testId="ad-pulled" tone="bad" title={t('The reviewer took this ad off the screens.')}
          action={s.data.pulled.bill === 'refund_requested' || s.data.pulled.bill === 'nothing_left' ? <Link href={bill} className={mainButton}>{t('Open the bill')}</Link> : undefined}>
          {t('The reviewer said:')} <bdi>{s.data.pulled.reason}</bdi>. {s.data.pulled.bill === 'cancelled' ? t('Its bill is cancelled. You pay nothing.')
            : s.data.pulled.bill === 'payment_pending' ? t('Your payment is still being checked. If it went through, we ask for a refund of the days that did not play.')
            : s.data.pulled.bill === 'refund_requested' ? t("You already paid, so we asked the ORKIVA team to refund the days that didn't play.")
              : s.data.pulled.bill === 'nothing_left' ? t('No whole day was left to play, so no refund was asked for. You can ask for one from the bill.') : t("You haven't been charged.")}</NextStep>}
        {s.status === 'changes' && <SendChanges key={s.updatedAt} ad={s} onDone={refresh} />}
        {s.status === 'signoff' && <NextStep testId="ad-next-signoff" tone="wait" title={t("Waiting for your team's sign-off")} action={<Link href="/workflows" className={mainButton}>{t('Open Workflows')}</Link>}>
          {s.data.signoff ? tf('Screens held until {date}. With no sign-off by then the ad is cancelled and the screens released.', { date: when(s.data.signoff.expiresAt) }) : null}</NextStep>}
        {s.status === 'refused' && (s.data.fixedBy
          ? <p className="text-[16px]" data-testid="fixed-by">{withLink(tf('Sent again as {link}, {when}.', { ...LINK, when: when(s.data.fixedBy.at) }), <Link href={`/campaigns/${s.data.fixedBy.id}`} className="font-semibold text-accent">{s.data.fixedBy.title}</Link>)}</p>
          : <NextStep testId="ad-next-fix" tone="bad" title={t('Refused. Fix it and send it again.')} action={<Link href={`/send-ad?fixes=${encodeURIComponent(s.id)}`} className={mainButton} data-testid="button-fix-ad"><Send size={18} aria-hidden /> {t('Fix and send again')}</Link>}>
            {s.data.decision?.note ? <>{t('The reviewer said:')} <bdi>{s.data.decision.note}</bdi></> : null}</NextStep>)}
        {ad.result && s.status === 'approved' && !unpaid(ad) && ad.result.plays > 0 && <Link href="/results" className="block rounded-xl border border-card-border bg-card p-4 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5" data-testid="ad-plays">
          <span className="block text-[28px] font-semibold leading-tight tracking-[-.025em] tabular-nums">{ad.result.plays === 1 ? t('1 play') : tf('{n} plays', { n: ad.result.plays.toLocaleString() })}</span>
          <span className="mt-1 block text-[15px] leading-6 text-muted-foreground">{[
            hoursText(ad.result.hours),
            ad.result.screensBooked === 1 ? tf('on {played} of 1 screen', { played: ad.result.screensPlayed }) : tf('on {played} of {booked} screens', { played: ad.result.screensPlayed, booked: ad.result.screensBooked }),
            ...(ad.result.lastPlayedAt ? [tf('last played {date}', { date: when(ad.result.lastPlayedAt) })] : []),
          ].join(' · ')}</span>
          <span className="mt-2 block text-[15px] font-semibold text-accent">{t('See results')}</span>
        </Link>}
      </div>
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1"><AdPicture creativeId={s.data.creativeId} mime={s.data.mime} title={s.data.title} /></div>
      <div className="min-w-0 space-y-6 lg:col-start-1">
        <Tracker ad={ad} />
        {started && <Pacing submissionId={s.id} />}
        {s.status === 'approved' && <PosterProgress submissionId={s.id} />}
        {/* Scans come first once the ad plays; before that the codes are only there to be saved. */}
        {started && scans}
        <AdFacts ad={ad} />
        {!started && scans}
        <div className="flex flex-wrap items-start gap-2">
          {(s.status === 'approved' || s.status === 'cancelled') && !s.data.pulled && <BookAgain ad={ad} onDone={refresh} main={ended} />}
          <CancelAd ad={ad} onDone={refresh} />
        </div>
        <GetHelpLink topic={s.status === 'refused' ? 'approval' : ad.invoice?.status === 'due' ? 'payment' : 'booking'} refId={s.id} label="A question about this ad? Get help" className="inline-flex min-h-[44px] items-center gap-1.5 text-[15px] text-muted-foreground hover:text-foreground" />
      </div>
    </div>
  </div>;
}

/** Everything else on record about the ad, one tap away. */
function AdFacts({ ad }: { ad: Ad }) {
  const s = ad.submission;
  const none = s.status === 'refused' || s.status === 'cancelled';
  const facts: Array<{ name: string; state?: ReactNode; detail?: ReactNode }> = [
    { name: t('Content check'), state: t(verdictText[s.data.check.verdict]), detail: <>{s.data.check.summary}{s.status === 'approved' && s.data.check.verdict !== 'clear' ? ` ${t('The reviewer approved it after reading this.')}` : ''}
      {s.data.check.findings.length > 0 && <span className="mt-2 block space-y-1">{s.data.check.findings.map((f) => <span key={f.ruleId} className="block"><b className="font-medium text-foreground">{f.title}.</b> {f.detail} {t('Fix:')} {f.fix}</span>)}</span>}</> },
    ...(s.data.signoff ? [{ name: t("Your team's sign-off"), state: s.data.signoff.state === 'waiting' ? t('Waiting') : s.data.signoff.state === 'cleared' ? t('Signed off') : t(gateWords[s.data.signoff.state === 'declined' ? 'declined' : s.data.signoff.state === 'expired' ? 'expired' : 'cancelled']), detail: <SignoffSteps signoff={s.data.signoff} /> }] : []),
    { name: t('Approval'), state: s.status === 'signoff' ? t('After your sign-off') : s.data.pulled || s.data.cancelled?.unpaid ? t('Approved') : reviewWords(s.status), detail: s.data.decision ? <>{s.data.decision.name}, {when(s.data.decision.at)}{s.data.decision.note ? <>: <bdi>{s.data.decision.note}</bdi></> : null}</> : tf('Sent {when}', { when: when(s.createdAt) }) },
    ...(s.data.pulled ? [{ name: t('Taken off the screens'), detail: `${s.data.pulled.name}, ${when(s.data.pulled.at)}` }] : []),
    ...(s.status === 'cancelled' && s.data.cancelled && !s.data.pulled ? [{ name: t('Cancelled'), detail: `${s.data.cancelled.name}, ${when(s.data.cancelled.at)}` }] : []),
    ...(ad.booking ? [{ name: t('Booking'), state: ad.booking.status === 'held' ? t('Slots held') : ad.booking.status === 'confirmed' ? t('Booked') : t('Released'), detail: <>{ad.booking.data.lines.map((l) => <span key={l.screenId} className="block">{placeName(l.screenName, l.screenNameAr)} ({placeName(l.area, l.areaAr)}): {daysWords(l.days)} × {aed(l.dailyAed, ad.booking!.data.currency)}{ad.booking!.data.dayShare < 1 ? `, ${tf('{n}% of each day', { n: Math.round(ad.booking!.data.dayShare * 100) })}` : ''} = {aed(l.amountAed, ad.booking!.data.currency)}</span>)}<span className="block">{t('Screen price, before fee and VAT')}</span></> }] : []),
    { name: t('Invoice'), state: ad.invoice ? (ad.invoice.status === 'void' ? t('Cancelled') : ad.invoice.status === 'paid' ? t('Paid') : ad.invoice.overdue ? t('Overdue') : t('To pay')) : none ? t('None') : t('Not yet'), detail: ad.invoice ? <>{tf('{amount} in total, with fee and VAT', { amount: aed(ad.invoice.data.totalAed, ad.invoice.data.currency) })} · <Link href={`/billing#invoice-${ad.invoice.id}`} className="font-semibold text-accent">{t('Open the bill')}</Link></> : none ? t('No invoice, so nothing to pay.') : t('An invoice is made once the ad is approved.') },
    ...(s.data.moment ? [{ name: t('Moment'), detail: momentSentence(s.data.moment.description) }] : []),
    ...(s.data.landingUrl ? [{ name: t('QR codes go to'), detail: <bdi>{s.data.landingUrl}</bdi> }] : []),
    ...(s.data.adPermit ? [{ name: t('Ad permit number'), detail: <bdi>{s.data.adPermit}</bdi> }] : []),
    ...(s.data.fixOf ? [{ name: t('Earlier version'), detail: s.data.fixOf.asked ? <span data-testid="fix-of">{tf('Sent back with the changes {name} asked for.', { name: s.data.fixOf.refusedBy || t('the reviewer') })}</span> : <span data-testid="fix-of">{withLink(tf('A fixed version of {link}, which was refused.', LINK), <Link href={`/campaigns/${s.data.fixOf.id}`} className="font-semibold text-accent">{s.data.fixOf.title}</Link>)}</span> }] : []),
    ...(s.data.repeatOf ? [{ name: t('Earlier booking'), detail: withLink(tf('Booked again from {link}', LINK), <Link href={`/campaigns/${s.data.repeatOf.id}`} className="font-semibold text-accent">{s.data.repeatOf.title}</Link>) }] : []),
    { name: t('Sent by'), detail: s.data.submittedBy.name },
    ...(s.status === 'approved' && (ad.result?.plays ?? 0) > 0 ? [{ name: t('Play log'), detail: <PlayLog submissionId={s.id} /> }] : []),
  ];
  return <details className="group rounded-xl border border-card-border bg-card text-[15px]" data-testid="ad-facts">
    <summary className="flex min-h-[60px] cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 text-[16px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden">{t('Details')} <ChevronDown size={18} className="text-muted-foreground transition-transform group-open:rotate-180" aria-hidden /></summary>
    <dl className="m-0 divide-y divide-border border-t border-border px-4 sm:px-5">
      {facts.map((fact) => <div key={fact.name} className="grid gap-x-4 gap-y-1 py-3 sm:grid-cols-[180px_1fr]"><dt className="text-muted-foreground">{fact.name}</dt><dd className="m-0 min-w-0 [overflow-wrap:anywhere]">{fact.state && <span className="block font-medium">{fact.state}</span>}{fact.detail && <span className={`block ${fact.state ? 'text-muted-foreground' : ''}`}>{fact.detail}</span>}</dd></div>)}
    </dl>
  </details>;
}

const paceWords: Record<ScreenPace['status'], string> = {
  waiting: 'Too early to tell', strong: 'Better than booked', on_pace: 'On pace', behind: 'Behind', weak: 'Well behind', paused: 'Paused', printed: 'Printed board, checked by photo proof',
};
const paceTone: Record<ScreenPace['status'], 'good' | 'bad' | 'wait' | 'plain'> = { waiting: 'plain', strong: 'good', on_pace: 'good', behind: 'wait', weak: 'bad', paused: 'plain', printed: 'plain' };

/**
 * Budget pacing for a paid ad: spend so far against an even spread, the air time each screen has
 * played against the air time booked so far, pausing a weak screen, and automatic pausing.
 */
function Pacing({ submissionId }: { submissionId: string }) {
  const pace = useLoad(() => pacingFor(submissionId));
  const [busy, setBusy] = useState('');
  const [asking, setAsking] = useState('');
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const data = pace.data;
  if (!data) return pace.error ? <Problem text={pace.error} onRetry={pace.refresh} /> : null;
  if (data.state === 'not_running') return null;
  const money = (value?: number) => aed(value ?? 0, data.currency);
  const playing = data.screens.filter((row) => row.status !== 'paused').length;
  const pause = async (row: ScreenPace) => {
    setBusy(row.screenId); setProblem(''); setMessage('');
    try {
      const done = await pauseScreen(submissionId, row.screenId);
      setMessage(tf('{screen} is paused. {days} unused days, {amount} with fees and VAT, go back to you. Our team will confirm the refund.', { screen: placeName(row.name), days: done.unusedDays, amount: aed(done.refundAed, done.currency) }));
      setAsking(''); await pace.refresh();
    } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not pause')); } finally { setBusy(''); }
  };
  const toggle = async () => {
    setBusy('auto'); setProblem('');
    try { await setAutoPause(submissionId, !data.autoPause); await pace.refresh(); } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not change')); } finally { setBusy(''); }
  };
  const open = data.screens.find((row) => row.screenId === asking);
  const canPause = (row: (typeof data.screens)[number]) => data.state === 'running' && row.status !== 'paused' && row.status !== 'printed' && playing > 1;
  return <section className="space-y-4 text-[15px]" data-testid="ad-pacing">
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className={h2Class}>{t('Budget pacing')}</h2>
        {data.status && data.state === 'running' && <Pill tone={data.status === 'weak' || data.status === 'behind' ? 'wait' : data.status === 'waiting' ? 'plain' : 'good'}>{t(paceWords[data.status as ScreenPace['status']] ?? data.status)}</Pill>}</div>
      <p className="mt-1 text-muted-foreground">{data.state === 'scheduled' ? t('Starts soon. Pacing begins on the first day.') : data.state === 'finished' ? t('This ad has finished.') : tf('Day {day} of {total}. Your budget is spread evenly, about {daily} a day.', { day: Math.ceil(data.elapsedDays ?? 0), total: Math.round(data.totalDays ?? 0), daily: money(data.dailySpendAed) })}</p>
    </div>
    <div className="grid grid-cols-2 gap-4 min-[560px]:grid-cols-3">
      <Stat name={t('Spent so far')} value={money(data.plannedSpendAed)} />
      <Stat name={t('Budget')} value={money(data.budgetAed)} />
      <Stat name={t('Air time played')} value={typeof data.index === 'number' ? `${Math.round(data.index * 100)}%` : '–'} hint={t('Of the air time booked so far')} />
    </div>
    {(data.tips ?? []).length > 0 && <ul className="space-y-1">{data.tips!.map((tip) => <li key={tip}>{tip}</li>)}</ul>}
    {message && <p role="status" className="text-emerald-700 dark:text-emerald-400">{message}</p>}
    <Rows label={t('Screens')}>
      {data.screens.map((row) => <Row key={row.screenId} testId={`pace-${row.screenId}`} opens="dialog" onClick={() => { setProblem(''); setAsking(row.screenId); }} lead={<Tile kind={placeKind(row.name, row.area)} />} title={placeName(row.name)}
        line={`${placeName(row.area)} · ${t(paceWords[row.status])}`} end={typeof row.index === 'number' ? <b className="text-[16px] font-semibold tabular-nums">{Math.round(row.index * 100)}%</b> : undefined} />)}
    </Rows>
    {data.state === 'running' && <label className="flex min-h-[44px] items-start gap-3"><input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={Boolean(data.autoPause)} disabled={busy === 'auto'} onChange={() => void toggle()} data-testid="toggle-auto-pause" />
      <span>{t('Pause screens that play under half their booked air time, automatically. We check every 6 hours, never before day 2, and always keep one screen playing.')}</span></label>}
    {!open && <Problem text={problem} />}
    {open && <Over><Sheet title={placeName(open.name)} onClose={() => setAsking('')} testId={`pace-sheet-${open.screenId}`}
      footer={canPause(open) ? <div className="flex flex-wrap gap-2"><button type="button" className={`${mainButton} sm:flex-1`} disabled={busy === open.screenId} onClick={() => void pause(open)} data-testid={`button-confirm-pause-${open.screenId}`}>{busy === open.screenId ? t('Pausing…') : t('Pause for the rest of the run')}</button><button type="button" className={`${quiet} max-sm:w-full`} onClick={() => setAsking('')}>{t('Keep it')}</button></div> : undefined}>
      <dl className="m-0 divide-y divide-border text-[16px]">
        {([[t('Area'), placeName(open.area)], [t('Air time played'), typeof open.index === 'number' ? `${Math.round(open.index * 100)}%` : t('Too early to tell')], [t('Pace'), <Pill key="pace" tone={paceTone[open.status]}>{t(paceWords[open.status])}</Pill>],
          ...(open.paused ? [[open.paused.auto ? t('Paused automatically') : tf('Paused by {name}', { name: open.paused.by }), tf('{amount} back to you', { amount: aed(open.paused.refundAed, data.currency) })]] : [])] as Array<[string, ReactNode]>)
          .map(([name, value]) => <div key={name} className="flex items-baseline justify-between gap-4 py-3"><dt className="text-[15px] text-muted-foreground">{name}</dt><dd className="m-0 min-w-0 text-end font-medium [overflow-wrap:anywhere]">{value}</dd></div>)}
      </dl>
      {canPause(open) && <p className="text-[15px] leading-6 text-muted-foreground">{t('Pausing stops your ad on this screen. The unused days go back to you once our team confirms the refund.')}</p>}
      <Problem text={problem} />
    </Sheet></Over>}
  </section>;
}

/** Where and when the ad played, per screen and hour, as a file. No personal data is in it. */
function PlayLog({ submissionId }: { submissionId: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const download = async () => {
    setBusy(true); setProblem('');
    try { await downloadExposure(submissionId); } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not download')); } finally { setBusy(false); }
  };
  return <span className="block space-y-2" data-testid="ad-measure">
    <span className="block text-muted-foreground">{t('Where and when it played, per screen and hour. No personal data.')}</span>
    <button type="button" className={quiet} disabled={busy} onClick={() => void download()} data-testid="button-download-exposure"><Download size={16} aria-hidden /> {t('Download as CSV')}</button>
    <Problem text={problem} />
  </span>;
}

// ------------------------------------------------------------------ home pages

/** What waits on the person, each as a row that opens where it is settled. */
function NeedsYou({ children, empty }: { children: ReactNode[]; empty: string }) {
  // Lists of rows come in as nested arrays: flatten them so the heading counts every row it shows.
  const items = (children.flat(2) as ReactNode[]).filter(Boolean);
  useTellNeedsYou(items.length);
  // The bell in the top bar brings people here.
  useEffect(() => {
    const show = () => {
      window.sessionStorage.removeItem('orkiva-show-needs-you');
      const box = document.getElementById('needs-you');
      if (!box) return;
      box.scrollIntoView({ behavior: 'smooth', block: 'center' });
      box.focus({ preventScroll: true });
      // A short highlight, so the press always shows where the list is, even when it was already in view.
      box.classList.add('ring-2', 'ring-primary/40', 'ring-offset-4', 'ring-offset-background');
      window.setTimeout(() => box.classList.remove('ring-2', 'ring-primary/40', 'ring-offset-4', 'ring-offset-background'), 1600);
    };
    if (window.sessionStorage.getItem('orkiva-show-needs-you')) window.setTimeout(show, 50);
    window.addEventListener('orkiva-show-needs-you', show);
    return () => window.removeEventListener('orkiva-show-needs-you', show);
  }, []);
  return <section id="needs-you" tabIndex={-1} className="w-full scroll-mt-20 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="needs-you">
    {items.length ? <div className="space-y-3">
      <h2 className={h2Class}>{items.length === 1 ? t('1 thing needs you') : tf('{n} things need you', { n: items.length })}</h2>
      <Rows>{items}</Rows>
    </div> : <p className="flex items-start gap-2 text-[15px] leading-6">
      <Check size={18} className="mt-[3px] shrink-0 text-emerald-600" aria-hidden /><span>{t('Nothing needs you right now.')} <span className="text-muted-foreground">{empty}</span></span>
    </p>}
  </section>;
}

const IDEAS = ['A new game for teens, AED 20,000', 'My café, near offices, mornings', 'A sale in Dubai malls next week'];

/** Say what the ad is about and the planner picks screens for it. */
function AskBox({ ideas }: { ideas?: boolean }) {
  const [, navigate] = useLocation();
  // Words typed on the public website before signing up wait here for the person.
  const [text, setText] = useState(() => { try { return localStorage.getItem('orkiva.ask') ?? ''; } catch { return ''; } });
  const go = (words: string) => { try { localStorage.removeItem('orkiva.ask'); } catch { /* private mode */ } navigate(words.trim() ? `/send-ad?ask=${encodeURIComponent(words.trim())}` : '/send-ad'); };
  return <div className="space-y-4">
    <form className="rounded-xl border border-input bg-card p-2 transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring" onSubmit={(e) => { e.preventDefault(); go(text); }} data-testid="home-ask">
      <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(text); } }}
        placeholder={t('What are you advertising, who for, and your budget?')} aria-label={t('What you want to advertise')} maxLength={2000}
        className="block w-full resize-none bg-transparent px-2 py-1.5 text-[16px] leading-6 outline-none placeholder:text-muted-foreground" data-testid="input-home-ask" />
      <div className="flex justify-end"><button type="submit" className={quiet} disabled={!text.trim()} data-testid="button-home-ask">{t('Plan it')}</button></div>
    </form>
    {ideas && <div className="flex flex-wrap gap-2">
      {IDEAS.map((idea) => <button key={idea} type="button" onClick={() => go(t(idea))} className="min-h-[44px] rounded-full border border-border px-4 py-2 text-start text-[15px] text-muted-foreground transition hover:bg-muted hover:text-foreground">{t(idea)}</button>)}
    </div>}
  </div>;
}

export function BrandHome() {
  const { session } = useWorkspace();
  const [, navigate] = useLocation();
  const { ads, error, refresh } = useAds();
  // A screen they picked while browsing before signing up: carry on booking it.
  useEffect(() => { try { if (localStorage.getItem('orkiva.screen')) navigate('/send-ad', { replace: true }); } catch { /* private mode */ } }, [navigate]);
  const list = ads ?? [];
  const playing = list.filter(playingNow);
  // Ads wait for the company check, so a company that hasn't sent it sees that first, not only under Bills.
  const check = useLoad(() => myCompanyCheck().then((view) => ({ view })).catch(() => ({ view: null })));
  const company = check.data?.view;
  const checkTodo = company?.required && company.status !== 'verified' && company.status !== 'waiting' ? company.status : null;
  const first = session?.name ? session.name.split(' ')[0] : '';
  const bad = (text: string) => <span className="text-destructive">{text}</span>;
  const adPage = (ad: Ad) => `/campaigns/${encodeURIComponent(ad.submission.id)}`;
  const thumb = (ad: Ad) => <AdThumb creativeId={ad.submission.data.creativeId} mime={ad.submission.data.mime} />;
  const todo = [
    checkTodo ? <Row key="company-check" testId="home-todo" href="/billing" lead={<Tile kind={THINGS.company} />} title={checkTodo === 'refused' ? t('Send your company document again') : checkTodo === 'expired' ? t('Send your renewed company document') : t('Verify your company')} line={t('Needed once, before your first ad. Have your trade licence or commercial registration ready.')} /> : null,
    ...list.filter(unpaid).map((ad) => { const text = tf('{amount}, by {date}. It plays once paid.', { amount: aed(ad.invoice!.data.totalAed, ad.invoice!.data.currency), date: day(ad.invoice!.data.dueOn) }); return <Row key={`pay-${ad.submission.id}`} testId="home-todo" href={`/billing#invoice-${ad.invoice!.id}`} lead={<Tile kind={THINGS.bill} />} title={tf('Pay for "{title}"', { title: ad.submission.data.title })} line={ad.invoice?.overdue ? bad(text) : text} />; }),
    ...list.filter((ad) => ad.submission.status === 'signoff').map((ad) => <Row key={`signoff-${ad.submission.id}`} testId="home-todo" href="/workflows" lead={thumb(ad)} title={tf('Sign off "{title}"', { title: ad.submission.data.title })} line={t('It waits for your team before it goes for approval.')} />),
    ...list.filter((ad) => ad.submission.status === 'changes').map((ad) => <Row key={`changes-${ad.submission.id}`} testId="home-todo" href={adPage(ad)} lead={thumb(ad)} title={tf('Change "{title}"', { title: ad.submission.data.title })} line={t('The reviewer asked for changes. Your screens stay held.')} />),
    // A refused ad already sent again as a new ad needs nothing more.
    ...list.filter((ad) => ad.submission.status === 'refused' && !ad.submission.data.fixedBy).map((ad) => <Row key={`fix-${ad.submission.id}`} testId="home-todo" href={adPage(ad)} lead={thumb(ad)} title={tf('Fix "{title}"', { title: ad.submission.data.title })} line={t('Refused. See why, fix it and send it again.')} />),
  ].filter(Boolean) as ReactNode[];
  const ready = Boolean(ads && check.data);
  // The bell counts them too, also when there is nothing here to show.
  useTellNeedsYou(ready ? todo.length : null);
  const book = <MainAction><Link href="/send-ad" className={mainButton} data-testid="button-home-book"><Monitor size={18} aria-hidden /> {t('Book screens')}</Link></MainAction>;
  const title = first ? tf('Welcome, {name}', { name: first }) : t('Welcome');
  // The first time: one question to start from, and the button for those who would rather pick for themselves.
  if (ready && !list.length) return <Page testId="brand-home" title={title}>
    <div className="max-w-[680px] space-y-6">
      {todo.length > 0 && <NeedsYou empty="">{todo}</NeedsYou>}
      <section className="space-y-3" data-testid="home-hero"><h2 className="text-[20px] font-semibold leading-7 tracking-[-.02em]">{t('What would you like to advertise?')}</h2><AskBox ideas /></section>
      {book}
    </div>
  </Page>;
  return <Page testId="brand-home" title={title}>
    <Problem text={error} onRetry={refresh} />
    {!ready && !error ? <Loading /> : <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-8">
      <div className="min-w-0 space-y-6">
        {ready && <NeedsYou empty={t('We email you when something changes.')}>{todo}</NeedsYou>}
        {book}
        {list.length > 0 && <section className="space-y-3">
          <div className="flex items-center justify-between gap-3"><h2 className={h2Class}>{playing.length ? t('Playing now') : t('Your latest ads')}</h2><Link href="/campaigns" className={textLink}>{t('See all')}</Link></div>
          <AdList ads={(playing.length ? playing : list).slice(0, 4)} />
        </section>}
      </div>
      <section className="min-w-0 space-y-3" data-testid="home-hero"><h2 className={h2Class}>{t('Or let us plan it')}</h2><AskBox /></section>
    </div>}
  </Page>;
}

export function OwnerHome() {
  const { session } = useWorkspace();
  const screens = useLoad(() => listListings().then((r) => r.screens));
  const money = useLoad(() => ownerEarnings());
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  const jobs = useLoad(() => listInstalls());
  const health = useLoad(() => screenHealth().catch(() => null));
  const offline = health.data?.counts.problem ?? 0;
  const jobsToDo = (jobs.data ?? []).filter((j) => j.status === 'to_print' || j.status === 'printed' || (j.status === 'up' && j.canTakeDown));
  const rows = screens.data ?? [];
  const bookable = rows.filter((r) => r.listing && !r.listing.paused && r.permitStatus === 'valid').length;
  // A permit being checked waits for the reviewer, not for the owner, so it is said under Your screens and never asked for here.
  const beingChecked = rows.filter((r) => r.listing && !r.listing.paused && (r.permitStatus === 'pending' || r.permitStatus === 'unchecked'));
  const waitingWork = rows.filter((r) => !(r.listing && !r.listing.paused && r.permitStatus === 'valid') && !beingChecked.includes(r));
  // Running now or coming up; ended bookings stay under Finished bookings on the Bookings and earnings page.
  const active = currentBookings(bookings.data ?? []).length;
  const first = session?.name ? session.name.split(' ')[0] : '';
  const figure = (value: ReactNode) => <b className="text-[17px] font-semibold tabular-nums text-foreground">{value}</b>;
  return <Page testId="owner-home" title={first ? tf('Welcome, {name}', { name: first }) : t('Welcome')}>
    <Problem text={screens.error || money.error || bookings.error} onRetry={() => Promise.all([screens.refresh(), money.refresh(), bookings.refresh()])} />
    {!screens.data ? (screens.error ? null : <Loading />) : !rows.length
      ? <Empty kind={THINGS.screen} title={t('Add your first screen')} line={t('Its place, size, permit and a daily price. Brands can book it once the permit is checked.')}><Link href="/listings" className={mainButton} data-testid="button-home-add-screen"><Plus size={18} aria-hidden /> {t('Add a screen')}</Link></Empty>
      : <div className="max-w-[760px] space-y-6">
        <NeedsYou empty={t('All your screens are open for booking.')}>
          {offline > 0 && <Row key="screen-health" testId="home-todo" href="/screen-health" lead={<Tile kind={THINGS.screen} />} title={offline === 1 ? t('1 screen needs fixing') : tf('{n} screens need fixing', { n: offline })} line={<span className="text-destructive">{t("Offline or never connected. Ads can't play on them until they connect.")}</span>} />}
          {jobsToDo.length > 0 && <Row key="print-jobs" testId="home-todo" href="/print-jobs" lead={<Tile kind={THINGS.print} />} title={jobsToDo.length === 1 ? t('1 poster to print or put up') : tf('{n} posters to print or put up', { n: jobsToDo.length })} line={tf("First by {date}. Add a photo when it's up.", { date: day(jobsToDo.map((j) => j.data.from).sort()[0]!) })} />}
          {waitingWork.slice(0, 5).map((r) => { const checking = r.permitStatus === 'pending' || r.permitStatus === 'unchecked'; return <Row key={r.screenId} testId="home-todo" href="/listings" lead={<Tile kind={placeKind(r.venue, r.name)} />} title={placeName(r.name, r.nameAr)}
            line={!r.listing ? t('Set a daily price.') : r.listing.paused ? t('Paused.') : checking ? t('Permit being checked.') : <span className="text-destructive">{t('Fix the permit.')}</span>} />; })}
        </NeedsYou>
        <section className="space-y-3">
          <h2 className={h2Class}>{t('Your business')}</h2>
          <Rows>
            <Row href="/earnings" lead={<Tile kind={THINGS.payout} />} title={t('Ready to pay out')} line={money.data && money.data.totals.onTheWayAed > 0 ? tf('{amount} on the way', { amount: aed(money.data.totals.onTheWayAed, money.data.currency) }) : undefined} end={figure(money.data ? aed(money.data.totals.availableAed, money.data.currency) : '…')} />
            <Row href="/earnings" lead={<Tile kind={THINGS.ad} />} title={t('Bookings')} line={t('Running now or coming up')} end={figure(bookings.data ? active : '…')} />
            <Row href="/listings" lead={<Tile kind={THINGS.screen} />} title={t('Your screens')} line={[tf('{n} open for booking', { n: bookable }), beingChecked.length ? tf('{n} waiting for a permit check', { n: beingChecked.length }) : ''].filter(Boolean).join(' · ')} end={figure(rows.length)} />
          </Rows>
        </section>
        <MainAction><Link href="/listings" className={mainButton} data-testid="button-home-add-screen"><Plus size={18} aria-hidden /> {t('Add a screen')}</Link></MainAction>
      </div>}
  </Page>;
}

/** Waiting ads, and approved ads whose bill isn't paid, can be cancelled here on any date. */
function CancelAd({ ad, onDone }: { ad: Ad; onDone: () => unknown }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const s = ad.submission;
  const paid = ad.invoice?.status === 'paid';
  const refunds = useLoad(() => (paid ? listRefunds() : Promise.resolve([])), [paid]);
  const asked = (refunds.data ?? []).some((row) => row.status === 'open' && row.data.invoiceId === ad.invoice?.id);
  if (s.status === 'cancelled' || s.status === 'refused') return null;
  if (s.status === 'approved' && paid && asked) return <p className="w-full rounded-lg bg-amber-500/10 px-3 py-2.5 text-[15px]" data-testid="refund-asked"><b>{t('You asked for a refund.')}</b> {t('The ORKIVA team is checking it. Until they decide, the ad stays booked.')} <Link href={`/billing#invoice-${ad.invoice!.id}`} className="font-semibold text-accent">{t('Open the bill')}</Link></p>;
  if (s.status === 'approved' && paid) return <p className="w-full text-[15px] text-muted-foreground" data-testid="cancel-not-here">{t('It is paid. To cancel it, ask for a refund and our team checks it.')} <Link href={`/billing#invoice-${ad.invoice!.id}`} className="font-semibold text-accent">{t('Open the bill')}</Link></p>;
  const cancel = async () => {
    setBusy(true); setProblem('');
    try { await cancelAd(s.id); setAsking(false); await onDone(); } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not cancel')); } finally { setBusy(false); }
  };
  if (!asking) return <button type="button" className={quiet} onClick={() => setAsking(true)} data-testid="button-cancel-ad">{t('Cancel this ad')}</button>;
  return <section role="alertdialog" aria-label={t('Cancel this ad')} className="w-full space-y-3 rounded-xl bg-destructive/10 p-4 text-[15px]" data-testid="cancel-ad">
    <p><b>{tf('Cancel "{title}"?', { title: s.data.title })}</b> {s.status === 'approved' ? t('The bill is cancelled. You pay nothing.') : t('The screens are released. You pay nothing.')} {t("This can't be undone.")}</p>
    <div className="flex flex-wrap gap-2"><button type="button" className={`${button} bg-destructive text-destructive-foreground`} disabled={busy} onClick={cancel} data-testid="button-confirm-cancel">{busy ? t('Cancelling…') : t('Yes, cancel it')}</button><button type="button" autoFocus className={quiet} disabled={busy} onClick={() => setAsking(false)}>{t('Keep it')}</button></div>
    <Problem text={problem} />
  </section>;
}

const dayInput = (date: Date) => new Date(date.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);
const startOf = (dayText: string) => new Date(`${dayText}T00:00:00+04:00`).toISOString();
const endOf = (dayText: string) => new Date(`${dayText}T23:59:00+04:00`).toISOString();

/** Runs the same ad again on new dates: same file, words and screens, one press. It goes to the regulator like any ad. */
function BookAgain({ ad, onDone, main }: { ad: Ad; onDone: () => unknown; /** Nothing else is left to do on this ad, so this is the page's main action. */ main?: boolean }) {
  const s = ad.submission;
  const [, navigate] = useLocation();
  const length = Math.max(1, Math.round((Date.parse(s.data.validTo) - Date.parse(s.data.validFrom)) / 86_400_000));
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(() => dayInput(new Date(Date.now() + 86_400_000)));
  const [to, setTo] = useState(() => dayInput(new Date(Date.now() + length * 86_400_000)));
  const [price, setPrice] = useState<Quote | null>(null);
  const [priceProblem, setPriceProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState<{ id: string; leftOut: string[] } | null>(null);
  const datesOk = Boolean(from && to && to >= from);

  useEffect(() => {
    if (!open || !datesOk) { setPrice(null); return; }
    let live = true;
    setPriceProblem('');
    quote({ screens: s.data.screens, validFrom: startOf(from), validTo: endOf(to), dailyHours: s.data.dailyHours })
      .then((result) => { if (live) setPrice(result); })
      .catch((error) => { if (live) { setPrice(null); setPriceProblem(error instanceof Error ? error.message : t('No price for these dates')); } });
    return () => { live = false; };
  }, [open, from, to, datesOk, s.data.screens, s.data.dailyHours]);

  const send = async () => {
    setBusy(true); setProblem('');
    try {
      const result = await repeatAd(s.id, { validFrom: startOf(from), validTo: endOf(to) });
      setSent({ id: result.submission.id, leftOut: result.leftOut.map((screen) => screen.name) });
    } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not book it again')); } finally { setBusy(false); }
  };

  if (sent) return <section className={`${card} w-full`} data-testid="book-again-sent">
    <p className="text-[16px] font-semibold">{t('Sent for review.')}</p>
    <p className="mt-1 text-[15px] text-muted-foreground">{tf("It is checked like any ad. Once it's approved, pay the bill and it starts playing on {date}.", { date: day(startOf(from)) })}{sent.leftOut.length ? ` ${tf("Left out because they can't be booked now: {screens}.", { screens: sent.leftOut.join(', ') })}` : ''}</p>
    <button className={`${primary} mt-3`} onClick={async () => { const id = sent.id; await onDone(); setSent(null); setOpen(false); navigate(`/campaigns/${id}`); }} data-testid="button-open-repeat">{t('Open the new ad')}</button>
  </section>;

  if (!open) return <button type="button" className={main ? mainButton : quiet} onClick={() => setOpen(true)} data-testid="button-book-again"><Repeat size={18} aria-hidden /> {t('Book again')}</button>;

  return <section className={`${card} w-full`} data-testid="book-again">
    <b className="text-[16px]">{tf('Book "{title}" again', { title: s.data.title })}</b>
    <p className="mt-1 text-[15px] text-muted-foreground">{s.data.screens.length === 1 ? t('Same file, words and screen') : tf('Same file, words and {n} screens', { n: s.data.screens.length })}{s.data.dailyHours ? `, ${tf('{start} to {end} each day', { start: s.data.dailyHours.start, end: s.data.dailyHours.end })}` : ''}. {t('Pick the new dates.')}</p>
    <div className="mt-3 grid gap-3 sm:max-w-[420px] sm:grid-cols-2">
      <label className="grid gap-1 text-[14px] font-semibold">{t('Starts')}<input type="date" className={field} value={from} min={dayInput(new Date())} onChange={(e) => setFrom(e.target.value)} data-testid="input-repeat-from" /></label>
      <label className="grid gap-1 text-[14px] font-semibold">{t('Ends')}<input type="date" className={field} value={to} min={from} onChange={(e) => setTo(e.target.value)} data-testid="input-repeat-to" /></label>
    </div>
    {!datesOk && <p className="mt-2 text-[14px] text-destructive">{t('The end date is before the start date.')}</p>}
    {price && <p className="mt-3 text-[15px]" data-testid="repeat-price"><b>{aed(price.totalAed, price.currency)}</b> <span className="text-muted-foreground">{tf("for {days}, with fees and VAT. You pay once it's approved, before it plays.", { days: daysWords(price.days) })}</span></p>}
    {priceProblem && <p className="mt-3 text-[14px] text-muted-foreground">{priceProblem}</p>}
    <div className="mt-4 flex flex-wrap gap-2">
      <button type="button" className={mainButton} disabled={busy || !datesOk} onClick={send} data-testid="button-send-repeat"><Send size={14} /> {busy ? t('Sending…') : t('Send for review')}</button>
      <button type="button" className={`${quiet} max-sm:w-full`} disabled={busy} onClick={() => setOpen(false)}>{t('Not now')}</button>
    </div>
    <Problem text={problem} />
  </section>;
}
