import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUp, Check, Map, Monitor, Repeat, Send, Wallet } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import {
  aed, currentBookings, moneyTotal, brandResults, cancelAd, repeatAd, quote, type Quote, downloadExposure, listBookings, listInvoices, listRefunds, listListings, listSubmissions, myCompanyCheck, ownerEarnings, screenHealth, when, pacingFor, pauseScreen, setAutoPause, type ScreenPace,
  type AdResult, type Booking, type InvoiceRow, type Signoff, type Stored, type Submission,
} from '@/lib/market-client';
import { card, field, Loading, Page, primary, Problem, quiet, Stat, useLoad } from '@/components/app-ui';
import { useWorkspace } from '@/lib/workspace-context';
import { PosterProgress, ScanResults } from '@/pages/print-jobs';
import { listInstalls } from '@/lib/market-client';
import { ApprovalEta } from '@/components/approval-meter';
import { t, tf } from '@/lib/site-lang';
import { fmtDate } from '@/lib/dates';
import { countText } from '@/lib/site-count';
import { placeName } from '@/lib/place-names';
import { GetHelpLink } from '@/components/get-help';
import { SendChanges } from '@/components/send-changes';

/**
 * "Campaigns" for a brand is simply the ads they sent through the marketplace:
 * each one's review, booking, invoice and plays in one place. Owners get a
 * home page built from their screens, bookings and earnings. Both read only
 * the marketplace records, so what a person sees here is what really happened.
 */

const day = (iso: string) => fmtDate(iso, { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' }, 'en-GB');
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

function useAds() {
  const submissions = useLoad(() => listSubmissions().then((r) => r.submissions));
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  const invoices = useLoad(() => listInvoices().then((r) => r.invoices));
  const results = useLoad(() => brandResults(90));
  const ads = useMemo<Ad[] | null>(() => {
    if (!submissions.data) return null;
    return submissions.data.map((submission) => ({
      submission,
      booking: bookings.data?.find((b) => b.id === submission.data.bookingId || b.data.submissionId === submission.id),
      invoice: invoices.data?.find((i) => i.id === submission.data.invoiceId || i.data.submissionId === submission.id),
      result: submission.data.decision?.tid ? results.data?.ads.find((a) => a.tid === submission.data.decision?.tid) : undefined,
    }));
  }, [submissions.data, bookings.data, invoices.data, results.data]);
  const refresh = () => Promise.all([submissions.refresh(), bookings.refresh(), invoices.refresh(), results.refresh()]);
  return { ads, error: submissions.error || bookings.error || invoices.error, refresh };
}

function reviewWords(status: string) {
  return status === 'approved' ? t('Approved') : status === 'refused' ? t('Refused') : status === 'changes' ? t('Changes asked') : status === 'cancelled' ? t('Cancelled') : status === 'signoff' ? t("Waiting for your team's sign-off") : t('Waiting for approval');
}

/** The ad's state in words. One the reviewer took off, or that was never paid, says so instead of a bare "Cancelled". */
const adWords = (s: Stored<Submission>) => (s.data.pulled ? t('Taken off by the reviewer') : s.status === 'cancelled' && s.data.cancelled?.unpaid ? t('Cancelled, not paid in time') : reviewWords(s.status));

/** Waiting on the regulator, or on the brand's own sign-off first. */
const inReview = (ad: Ad) => ad.submission.status === 'waiting' || ad.submission.status === 'signoff';

const gateWords = { queued: 'Next', waiting: 'Waiting', approved: 'Signed off', declined: 'Declined', expired: 'Ran out of time', cancelled: 'Cancelled' } as const;

/** The brand's own sign-off steps, and the ORKIVA team's check, as the brand may see them. */
function SignoffSteps({ signoff }: { signoff: Signoff }) {
  return <div className="space-y-1.5" data-testid="ad-signoff">
    {signoff.gates.map((gate) => <div key={gate.id}>
      <b>{gate.side === 'team' ? t('ORKIVA team check') : t(gate.workflowName ?? '')}</b>: {t(gateWords[gate.state])}
      {gate.steps?.map((step, index) => <span key={index} className="block text-[13px]">{tf('Step {n}', { n: index + 1 })}: {t(step.label)}{step.by ? `, ${tf('signed off by {name}', { name: step.by })} ${when(step.at ?? '')}` : ''}</span>)}
      {gate.note && <span className="block text-[13px]">{tf('Note: {note}', { note: gate.note })}</span>}
      {gate.problem === 'no_one' && gate.state === 'waiting' && <span className="block text-[13px] text-amber-600 dark:text-amber-400">{t('Nobody in your company can sign this step. Add a colleague or change the workflow.')}</span>}
      {gate.problem === 'check_failed' && gate.state === 'waiting' && <span className="block text-[13px] text-amber-600 dark:text-amber-400">{t("The workflow's conditions couldn't be checked, so the ad waits for a sign-off to be safe.")}</span>}
    </div>)}
    {signoff.problem === 'setup_failed' && <span className="block text-[13px] text-amber-600 dark:text-amber-400">{t("The sign-off couldn't be set up, so the ad waits. Ask a manager to check Workflows, or cancel the ad.")}</span>}
    {signoff.state === 'waiting' && <span className="block text-[13px]">{tf('Screens held until {date}. With no sign-off by then the ad is cancelled and the screens released.', { date: when(signoff.expiresAt) })}</span>}
    {signoff.state === 'expired' && <span className="block text-[13px]">{t('Nobody signed it off in time, so it was cancelled and the screens released.')}</span>}
    {signoff.state === 'declined' && <span className="block text-[13px]">{t('It was not signed off, so it was cancelled and the screens released. Nothing was charged.')}</span>}
  </div>;
}

function Pill({ tone, children }: { tone: 'good' | 'bad' | 'wait' | 'plain'; children: ReactNode }) {
  const color = tone === 'good' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : tone === 'bad' ? 'bg-destructive/10 text-destructive' : tone === 'wait' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-muted text-muted-foreground';
  return <span className={`rounded-full px-2.5 sm:whitespace-nowrap py-0.5 text-[13px] font-medium ${color}`}>{children}</span>;
}

function payWords(invoice?: InvoiceRow) {
  if (!invoice || invoice.status === 'void') return null;
  if (invoice.status === 'paid') return <Pill tone="good">{t('Paid')}</Pill>;
  return <Pill tone={invoice.overdue ? 'bad' : 'wait'}>{invoice.overdue ? t('Not paid: not playing') : tf('Pay by {date} to start', { date: day(invoice.data.dueOn) })}</Pill>;
}

/** An approved ad plays only after its invoice is paid. */
const unpaid = (ad: Ad) => ad.invoice?.status === 'due';
const playingNow = (ad: Ad) => ad.result?.state === 'running' && !unpaid(ad);

function AdRow({ ad }: { ad: Ad }) {
  const s = ad.submission;
  return <Link href={`/campaigns/${encodeURIComponent(s.id)}`} className="flex flex-col gap-1.5 py-3 text-[14px] hover:bg-muted/40 lg:flex-row lg:items-center lg:gap-3 lg:px-2" data-testid={`row-ad-${s.id}`}>
    <span className="min-w-0 lg:flex-1"><span className="block break-words text-[15px] font-medium">{s.data.title}</span>
      <span className="text-muted-foreground">{`${day(s.data.validFrom)} – ${day(s.data.validTo)}`} · {s.data.screens.length === 1 ? t('1 screen') : tf('{n} screens', { n: s.data.screens.length })}{s.data.price ? ` · ${aed(s.data.price.totalAed, s.data.price.currency)}` : ''}</span></span>
    <span className="flex flex-wrap gap-1.5 lg:justify-end">
      <Pill tone={s.status === 'approved' ? 'good' : s.status === 'refused' || s.data.pulled ? 'bad' : s.status === 'cancelled' ? 'plain' : 'wait'}>{adWords(s)}</Pill>
      {s.status === 'cancelled' && (s.data.signoff?.state === 'declined' || s.data.signoff?.state === 'expired') && <Pill tone="bad">{t(s.data.signoff.state === 'declined' ? 'Not signed off' : 'Sign-off ran out of time')}</Pill>}
      {payWords(ad.invoice)}
      {ad.result && s.status === 'approved' && !unpaid(ad) && <Pill tone={ad.result.state === 'pulled' ? 'bad' : ad.result.state === 'running' ? 'good' : 'plain'}>{t(playText[ad.result.state])}</Pill>}
    </span>
  </Link>;
}

export function MyAdsPage({ focus }: { focus?: string }) {
  const { ads, error, refresh } = useAds();
  if (focus) return <AdDetail id={focus} ads={ads} error={error} refresh={refresh} />;
  const list = ads ?? [];
  const waiting = list.filter(inReview).length;
  const toPay = list.filter(unpaid);
  const playing = list.filter(playingNow).length;
  return <Page testId="my-ads" title={t('Your ads')} intro={t("Every ad you've sent and where it stands.")}>
    <div className="flex flex-wrap gap-2"><Link href="/send-ad" className={primary} data-testid="button-new-ad"><Send size={14} /> {t('Book screens')}</Link><Link href="/market-map" className={quiet}><Map size={14} /> {t('Find screens')}</Link></div>
    <Problem text={error} onRetry={refresh} />
    {!ads ? (error ? null : <Loading />) : <>
      {list.length > 0 && <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
        <Stat name={t('Waiting for approval')} value={waiting} tone={waiting ? 'warn' : undefined} />
        <Stat name={t('Playing now')} value={playing} tone={playing ? 'good' : undefined} />
        <Stat name={t('To pay')} value={moneyTotal(toPay.map((a) => ({ amount: a.invoice?.data.totalAed ?? 0, currency: a.invoice?.data.currency })), list.find((a) => a.invoice?.data.currency)?.invoice?.data.currency)} tone={toPay.some((a) => a.invoice?.overdue) ? 'bad' : undefined} />
      </div>}
      <section className={card}>
        {list.length === 0 ? <p className="text-[13px] text-muted-foreground" data-testid="empty-ads">{withLink(tf("You haven't sent an ad yet. {link}.", LINK), <Link href="/send-ad" className="font-semibold text-primary">{t('Send your first one')}</Link>)}</p>
          : <div className="divide-y divide-border">{list.map((ad) => <AdRow key={ad.submission.id} ad={ad} />)}</div>}
      </section>
    </>}
  </Page>;
}

function AdDetail({ id, ads, error, refresh }: { id: string; ads: Ad[] | null; error: string; refresh: () => unknown }) {
  const back = <Link href="/campaigns" className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft size={14} className="rtl:rotate-180" /> {t('All your ads')}</Link>;
  if (!ads) return <div className="mx-auto max-w-[1080px] space-y-4">{back}<Problem text={error} onRetry={refresh} />{!error && <Loading />}</div>;
  const ad = ads.find((a) => a.submission.id === id);
  if (!ad) return <div className="mx-auto max-w-[1080px] space-y-4" data-testid="ad-missing">{back}<div className={card}>{t("We can't find this ad in your company.")}</div></div>;
  const s = ad.submission;
  const steps: Array<{ name: string; state: ReactNode; detail: ReactNode }> = [
    { name: t('Content check'), state: t(verdictText[s.data.check.verdict]), detail: s.status === 'approved' && s.data.check.verdict !== 'clear' ? <><span>{s.data.check.summary}</span> <span>{t('The reviewer approved it after reading this.')}</span></> : s.data.check.summary },
    ...(s.data.signoff ? [{ name: t("Your team's sign-off"), state: s.data.signoff.state === 'waiting' ? t("Waiting for your team's sign-off") : s.data.signoff.state === 'cleared' ? t('Signed off') : t(gateWords[s.data.signoff.state === 'declined' ? 'declined' : s.data.signoff.state === 'expired' ? 'expired' : 'cancelled']), detail: <SignoffSteps signoff={s.data.signoff} /> }] : []),
    { name: t('Approval'), state: s.status === 'signoff' ? t('After your sign-off') : s.data.pulled || s.data.cancelled?.unpaid ? t('Approved') : reviewWords(s.status), detail: s.status === 'signoff' ? t('Reviewers and screen owners see it once your team signs it off.') : s.data.decision ? <>{s.data.decision.name}, {when(s.data.decision.at)}{s.data.decision.note ? <>: <bdi>{s.data.decision.note}</bdi></> : null}</> : tf('Sent {when}', { when: when(s.createdAt) }) },
    { name: t('Booking'), state: ad.booking ? (ad.booking.status === 'held' ? t('Slots held') : ad.booking.status === 'confirmed' ? t('Booked') : t('Released')) : t('None'), detail: ad.booking ? ad.booking.data.lines.map((l) => `${placeName(l.screenName, l.screenNameAr)} (${placeName(l.area, l.areaAr)}): ${daysWords(l.days)} × ${aed(l.dailyAed, ad.booking!.data.currency)}${ad.booking!.data.dayShare < 1 ? `, ${tf('{n}% of each day', { n: Math.round(ad.booking!.data.dayShare * 100) })}` : ''} = ${aed(l.amountAed, ad.booking!.data.currency)}`).join('; ') + ` (${t('screen price, before fee and VAT')})` : t('Slots are held when you send the ad.') },
    ...(s.data.pulled ? [{ name: t('Taken off the screens'), state: t('By the reviewer'), detail: <>{s.data.pulled.name}, {when(s.data.pulled.at)}: <bdi>{s.data.pulled.reason}</bdi></> }] : []),
    ...(s.status === 'cancelled' && s.data.cancelled && !s.data.pulled ? [{ name: t('Cancelled'), state: t('Yes'), detail: `${s.data.cancelled.name}, ${when(s.data.cancelled.at)}` }] : []),
    { name: t('Invoice'), state: ad.invoice ? (ad.invoice.status === 'void' ? t('Cancelled') : ad.invoice.status === 'paid' ? t('Paid') : ad.invoice.overdue ? t('Overdue') : t('To pay')) : s.status === 'refused' || s.status === 'cancelled' ? t('None') : t('Not yet'), detail: ad.invoice ? <>{tf('{amount} in total, with fee and VAT', { amount: aed(ad.invoice.data.totalAed, ad.invoice.data.currency) })} · {ad.invoice.status === 'paid' ? t('paid') : tf('due {date}', { date: day(ad.invoice.data.dueOn) })} · <Link href={`/billing#invoice-${ad.invoice.id}`} className="font-semibold text-primary">{t('Open the bill')}</Link></> : s.status === 'refused' || s.status === 'cancelled' ? t('No invoice, so nothing to pay.') : t('An invoice is made once the ad is approved.') },
    { name: t('Plays'), state: unpaid(ad) ? t('Starts once paid') : ad.result ? (ad.result.waitingForMoment ? t('Waiting for its moment') : t(playText[ad.result.state])) : s.status === 'approved' ? t('No plays yet') : t('Not playing'), detail: unpaid(ad) ? t('Nothing has played yet. Plays start once the bill is paid.') : ad.result && !ad.result.plays && !ad.result.lastPlayedAt ? (ad.result.waitingForMoment ? t('Nothing has played yet. It plays by itself when its moment comes.') : t('Nothing has played yet.')) : ad.result ? [
      ad.result.plays === 1 ? t('1 play') : tf('{n} plays', { n: ad.result.plays.toLocaleString() }),
      ad.result.hours === 1 ? t('1 hour') : tf('{n} hours', { n: ad.result.hours }),
      ad.result.screensBooked === 1 ? tf('on {played} of 1 screen', { played: ad.result.screensPlayed }) : tf('on {played} of {booked} screens', { played: ad.result.screensPlayed, booked: ad.result.screensBooked }),
      ad.result.lastPlayedAt ? tf('last played {date}', { date: when(ad.result.lastPlayedAt) }) : t('not played yet'),
      ...(ad.result.pullReason ? [tf('Reason: {reason}', { reason: ad.result.pullReason })] : []),
    ].join(' · ') : t('Plays are counted from what the screens report.') },
  ];
  return <div className="mx-auto max-w-[1080px] space-y-5" data-testid="ad-detail">
    {back}
    <header><h1 className="text-[clamp(26px,2.6vw,32px)] font-semibold tracking-[-.02em]">{s.data.title}</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">{`${day(s.data.validFrom)} – ${day(s.data.validTo)}`}{s.data.dailyHours ? `, ${tf('{start} to {end} each day', { start: s.data.dailyHours.start, end: s.data.dailyHours.end })}` : ''} · {tf('sent by {name}', { name: s.data.submittedBy.name })}</p>
      {s.data.landingUrl && <p className="mt-1 break-all text-[13px] text-muted-foreground">{tf('QR codes go to {url}', { url: s.data.landingUrl })}</p>}
      {s.data.adPermit && <p className="mt-1 text-[13px] text-muted-foreground">{t('Ad permit:')} <bdi>{s.data.adPermit}</bdi></p>}
      {s.data.fixOf?.asked && <p className="mt-1 text-[13px] text-muted-foreground" data-testid="fix-of">{tf('Sent back with the changes {name} asked for.', { name: s.data.fixOf.refusedBy || t('the reviewer') })}</p>}
      {s.data.fixOf && !s.data.fixOf.asked && <p className="mt-1 text-[13px] text-muted-foreground" data-testid="fix-of">{withLink(tf('A fixed version of {link}, which was refused.', LINK), <Link href={`/campaigns/${s.data.fixOf.id}`} className="font-semibold text-primary">{s.data.fixOf.title}</Link>)}</p>}
      {s.status === 'waiting' && <div className="mt-1"><ApprovalEta country={s.data.country ?? 'AE'} sentAt={s.createdAt} /></div>}
      {s.data.repeatOf && <p className="mt-1 text-[13px] text-muted-foreground">{withLink(tf('Booked again from {link}', LINK), <Link href={`/campaigns/${s.data.repeatOf.id}`} className="font-semibold text-primary">{s.data.repeatOf.title}</Link>)}</p>}</header>
    {unpaid(ad) && ad.invoice && <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="ad-next-pay">
      <p className="text-[14px]"><b>{t('Approved. Pay to start it.')}</b> <span className="text-muted-foreground">{tf('It plays only once paid, so pay by {date}.', { date: day(ad.invoice.data.dueOn) })}</span></p>
      <Link href={`/billing#invoice-${ad.invoice.id}`} className={`${primary} w-full justify-center sm:w-auto`} data-testid="button-pay-ad">{tf('Pay {amount}', { amount: aed(ad.invoice.data.totalAed, ad.invoice.data.currency) })}</Link>
    </div>}
    {s.data.pulled && <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-[14px]" data-testid="ad-pulled">
      <p><b>{t('The reviewer took this ad off the screens.')}</b> <span className="text-muted-foreground">{t('The reviewer said:')} <bdi>{s.data.pulled.reason}</bdi></span></p>
      <p className="mt-1 text-muted-foreground">{s.data.pulled.bill === 'cancelled' ? t('Its bill is cancelled. You pay nothing.')
        : s.data.pulled.bill === 'refund_requested' ? <>{t("You already paid, so we asked the ORKIVA team to refund the days that didn't play.")} <Link href={`/billing#invoice-${ad.invoice?.id ?? ''}`} className="font-semibold text-primary">{t('See the refund in Bills')}</Link></>
          : s.data.pulled.bill === 'nothing_left' ? <>{t('No whole day was left to play, so no refund was asked for.')} <Link href={`/billing#invoice-${ad.invoice?.id ?? ''}`} className="font-semibold text-primary">{t("Ask for one from Bills if that's wrong")}</Link></>
            : t("You haven't been charged.")}</p>
    </div>}
    {s.status === 'changes' && <SendChanges key={s.updatedAt} ad={s} onDone={refresh} />}
    {s.status === 'refused' && !s.data.fixedBy && <div className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between" data-testid="ad-next-fix">
      <p className="text-[14px]"><b>{t('Refused. Fix it and send it again.')}</b>{s.data.decision?.note ? <span className="text-muted-foreground"> {t('The reviewer said:')} <bdi>{s.data.decision.note}</bdi></span> : null}</p>
      <Link href={`/send-ad?fixes=${encodeURIComponent(s.id)}`} className={`${primary} w-full justify-center sm:w-auto`} data-testid="button-fix-ad"><Send size={14} /> {t('Fix and send again')}</Link>
    </div>}
    <section className={`${card} divide-y divide-border p-0`}>
      {steps.map((step) => <div key={step.name} className="flex flex-col gap-1 p-4 lg:grid lg:grid-cols-[180px_160px_1fr] lg:gap-4"><b className="text-[13px]">{step.name}</b><span className="text-[13px] font-semibold">{step.state}</span><span className="text-[14px] text-muted-foreground">{step.detail}</span></div>)}
    </section>
    {s.data.check.findings.length > 0 && <section className={card}><b className="text-[13px]">{t('What the content check found')}</b><ul className="mt-2 space-y-2 text-[14px]">{s.data.check.findings.map((f) => <li key={f.ruleId}><b>{f.title}.</b> <span className="text-muted-foreground">{f.detail} {t('Fix:')} {f.fix}</span></li>)}</ul></section>}
    {s.status === 'refused' && (s.data.fixedBy
      ? <p className="text-[14px]" data-testid="fixed-by">{withLink(tf('Sent again as {link}, {when}.', { ...LINK, when: when(s.data.fixedBy.at) }), <Link href={`/campaigns/${s.data.fixedBy.id}`} className="font-semibold text-primary">{s.data.fixedBy.title}</Link>)}</p>
      : null)}
    {s.status === 'cancelled' && <Link href="/send-ad" className={primary}><Send size={14} /> {t('Send a new version')}</Link>}
    {(s.status === 'approved' || s.status === 'cancelled') && !s.data.pulled && <BookAgain ad={ad} onDone={refresh} />}
    {s.status === 'approved' && <PosterProgress submissionId={s.id} />}
    {s.status !== 'refused' && s.data.links?.length ? <ScanResults submissionId={s.id} /> : null}
    {s.status === 'approved' && ad.invoice?.status === 'paid' && <Pacing submissionId={s.id} />}
    {s.status === 'approved' && (ad.result?.plays ?? 0) > 0 && <Measure submissionId={s.id} />}
    <CancelAd ad={ad} onDone={refresh} />
    <GetHelpLink topic={s.status === 'refused' ? 'approval' : ad.invoice?.status === 'due' ? 'payment' : 'booking'} refId={s.id} label="A question about this ad? Get help" />
  </div>;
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
  return <section className={`${card} space-y-3 text-[14px]`} data-testid="ad-pacing">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><b className="text-[13px]">{t('Budget pacing')}</b>
        <p className="mt-1 text-muted-foreground">{data.state === 'scheduled' ? t('Starts soon. Pacing begins on the first day.') : data.state === 'finished' ? t('This ad has finished.') : tf('Day {day} of {total}. Your budget is spread evenly, about {daily} a day.', { day: Math.ceil(data.elapsedDays ?? 0), total: Math.round(data.totalDays ?? 0), daily: money(data.dailySpendAed) })}</p></div>
      {data.status && data.state === 'running' && <Pill tone={data.status === 'weak' || data.status === 'behind' ? 'wait' : data.status === 'waiting' ? 'plain' : 'good'}>{t(paceWords[data.status as ScreenPace['status']] ?? data.status)}</Pill>}
    </div>
    <div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-3">
      <Stat name={t('Spent so far')} value={money(data.plannedSpendAed)} />
      <Stat name={t('Budget')} value={money(data.budgetAed)} />
      <Stat name={t('Air time played')} value={typeof data.index === 'number' ? `${Math.round(data.index * 100)}%` : '–'} hint={t('Of the air time booked so far')} />
    </div>
    <p className="text-[13px] text-muted-foreground">{t('Pacing compares the air time each screen has reported playing with the air time booked so far. Nobody counts viewers.')}</p>
    {(data.tips ?? []).length > 0 && <ul className="space-y-1">{data.tips!.map((tip) => <li key={tip}>{tip}</li>)}</ul>}
    <div className="overflow-x-auto"><table className="stack-table stack-until-lg w-full min-w-[520px]"><thead><tr className="text-start text-muted-foreground"><th className="py-1.5">{t('Screen')}</th><th className="py-1.5 text-end">{t('Air time played')}</th><th className="py-1.5 ps-3">{t('Pace')}</th><th /></tr></thead><tbody>
      {data.screens.map((row) => <tr key={row.screenId} className="border-t border-border" data-testid={`pace-${row.screenId}`}>
        <td className="py-2">{placeName(row.name)}<span className="text-muted-foreground"> · {placeName(row.area)}</span></td>
        <td data-label={t('Air time played')} className="whitespace-nowrap py-2 text-end">{typeof row.index === 'number' ? `${Math.round(row.index * 100)}%` : '–'}</td>
        <td data-label={t('Pace')} className="py-2 ps-3"><Pill tone={paceTone[row.status]}>{t(paceWords[row.status])}</Pill>{row.paused && <div className="mt-1 text-[13px] text-muted-foreground">{row.paused.auto ? t('Paused automatically') : tf('Paused by {name}', { name: row.paused.by })} · {tf('{amount} back to you', { amount: aed(row.paused.refundAed, data.currency) })}</div>}</td>
        <td className="py-2 text-end">{data.state === 'running' && row.status !== 'paused' && row.status !== 'printed' && playing > 1 && (asking === row.screenId
          ? <span className="inline-flex gap-1.5"><button className={primary} disabled={busy === row.screenId} onClick={() => void pause(row)} data-testid={`button-confirm-pause-${row.screenId}`}>{busy === row.screenId ? t('Pausing…') : t('Pause for the rest of the run')}</button><button className={quiet} onClick={() => setAsking('')}>{t('Keep it')}</button></span>
          : <button className={quiet} onClick={() => setAsking(row.screenId)} data-testid={`button-pause-${row.screenId}`}>{t('Pause')}</button>)}</td>
      </tr>)}
    </tbody></table></div>
    {data.state === 'running' && <label className="flex min-h-[44px] items-start gap-2"><input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={Boolean(data.autoPause)} disabled={busy === 'auto'} onChange={() => void toggle()} data-testid="toggle-auto-pause" />
      <span>{t('Pause screens that play under half their booked air time, automatically. We check every 6 hours, never before day 2, and always keep one screen playing.')}</span></label>}
    {message && <p className="text-emerald-600">{message}</p>}
    <Problem text={problem} />
  </section>;
}

/** The exposure log: where and when the ad played, per screen and hour. Footfall studies stay hidden until a data partner is in place. */
function Measure({ submissionId }: { submissionId: string }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const download = async () => {
    setBusy(true); setProblem('');
    try { await downloadExposure(submissionId); } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not download')); } finally { setBusy(false); }
  };
  return <section className={`${card} space-y-3 text-[14px]`} data-testid="ad-measure">
    <div><b className="text-[13px]">{t('Where and when it played')}</b>
      <p className="mt-1 text-muted-foreground">{t('Where and when it played, per screen and hour. No personal data.')}</p>
      <button className={`${quiet} mt-2`} disabled={busy} onClick={() => void download()} data-testid="button-download-exposure">{t('Download exposure log (CSV)')}</button></div>
    <Problem text={problem} />
  </section>;
}

// ------------------------------------------------------------------ home pages

/** One thing that waits on the person, with the button that settles it. */
function Todo({ href, title, text, action, tone }: { href: string; title: string; text: string; action: string; tone?: 'bad' }) {
  return <div className="flex flex-wrap items-center gap-3 py-3" data-testid="home-todo">
    <span className={`h-2 w-2 shrink-0 rounded-full ${tone === 'bad' ? 'bg-destructive' : 'bg-amber-500'}`} />
    <span className="min-w-0 flex-1 basis-[200px]"><span className="block text-[15px] font-medium">{title}</span><span className="text-[14px] text-muted-foreground">{text}</span></span>
    <Link href={href} className={quiet}>{action}</Link>
  </div>;
}

function NeedsYou({ children, empty }: { children: ReactNode[]; empty: string }) {
  // Lists of rows come in as nested arrays: flatten them so the heading counts every row it shows.
  const items = (children.flat(2) as ReactNode[]).filter(Boolean);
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
  return <section id="needs-you" tabIndex={-1} className="mx-auto w-full max-w-[680px] scroll-mt-20 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring" data-testid="needs-you">
    {items.length ? <>
      <Heading>{items.length === 1 ? t('1 thing needs you') : tf('{n} things need you', { n: items.length })}</Heading>
      <div className="divide-y divide-border">{items}</div>
    </> : <div className="flex items-center justify-center gap-2 text-[14px] text-muted-foreground">
      <Check size={15} className="text-emerald-600" /><span><span className="text-foreground">{t('Nothing needs you right now.')}</span> {empty}</span>
    </div>}
  </section>;
}

/** The home page opens like a chat: one question, one box, a few ideas to start from. */
function Greeting({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return <section className="mx-auto max-w-[680px] pt-4 text-center sm:pt-12" data-testid="home-hero">
    <h2 className="text-[clamp(26px,2.6vw,32px)] font-semibold leading-[1.15] tracking-[-.025em]">{title}</h2>
    {text && <p className="mt-2 text-[15px] text-muted-foreground">{text}</p>}
    {children}
  </section>;
}

const IDEAS = ['A new game for teens, AED 20,000', 'My café, near offices, mornings', 'A sale in Dubai malls next week'];

function AskBox() {
  const [, navigate] = useLocation();
  // Words typed on the public website before signing up wait here for the person.
  const [text, setText] = useState(() => { try { return localStorage.getItem('orkiva.ask') ?? ''; } catch { return ''; } });
  const go = (words: string) => { try { localStorage.removeItem('orkiva.ask'); } catch { /* private mode */ } navigate(words.trim() ? `/send-ad?ask=${encodeURIComponent(words.trim())}` : '/send-ad'); };
  // A screen they picked while browsing before signing up: carry on booking it.
  useEffect(() => { try { if (localStorage.getItem('orkiva.screen')) navigate('/send-ad', { replace: true }); } catch { /* private mode */ } }, [navigate]);
  return <>
    <form className="mt-7 flex items-end gap-2 rounded-[22px] border border-input bg-card p-2 ps-4 text-start shadow-[0_1px_2px_rgb(0_0_0/.03),0_8px_28px_-14px_rgb(0_0_0/.14)] transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring" onSubmit={(e) => { e.preventDefault(); go(text); }} data-testid="home-ask">
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(text); } }}
        placeholder={t('What are you advertising, who for, and your budget?')} aria-label={t('What you want to advertise')} maxLength={2000}
        className="min-h-[52px] flex-1 resize-none bg-transparent py-2 text-[16px] leading-6 outline-none placeholder:text-muted-foreground" data-testid="input-home-ask" />
      <button type="submit" aria-label={t('Plan it')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:opacity-90 disabled:opacity-25" disabled={!text.trim()} data-testid="button-home-ask"><ArrowUp size={18} /></button>
    </form>
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      {IDEAS.map((idea) => <button key={idea} type="button" onClick={() => go(t(idea))} className="min-h-[44px] rounded-full border border-border px-4 py-2 text-[14px] text-muted-foreground transition hover:bg-muted hover:text-foreground">{t(idea)}</button>)}
    </div>
  </>;
}

const quietLink = 'inline-flex min-h-[44px] items-center gap-1.5 text-[14px] text-muted-foreground transition hover:text-foreground';

function Heading({ children, href, more }: { children: ReactNode; href?: string; more?: string }) {
  return <div className="flex items-center justify-between border-b border-border pb-2"><h3 className="text-[15px] font-semibold">{children}</h3>{href && <Link href={href} className="inline-flex min-h-[44px] items-center px-1 text-[14px] text-muted-foreground hover:text-foreground">{t(more ?? 'See all')}</Link>}</div>;
}

export function BrandHome() {
  const { session } = useWorkspace();
  const { ads, error, refresh } = useAds();
  const list = ads ?? [];
  const toPay = list.filter(unpaid);
  // A refused ad already sent again as a new ad needs nothing more.
  const fix = list.filter((a) => a.submission.status === 'refused' && !a.submission.data.fixedBy);
  const changes = list.filter((a) => a.submission.status === 'changes');
  const waiting = list.filter(inReview).length;
  const signoff = list.filter((a) => a.submission.status === 'signoff');
  const playing = list.filter(playingNow).length;
  // Ads wait for the company check, so a company that hasn't sent it sees that first, not only under Bills.
  const check = useLoad(() => myCompanyCheck().catch(() => null));
  const checkTodo = check.data && check.data.required && check.data.status !== 'verified' && check.data.status !== 'waiting' ? check.data.status : null;
  const first = session?.name ? session.name.split(' ')[0] : '';
  return <Page bare testId="brand-home" title={first ? tf('Welcome, {name}', { name: first }) : t('Welcome')}>
    <Greeting title={first ? tf('What would you like to advertise, {name}?', { name: first }) : t('What would you like to advertise?')}>
      <AskBox />
      <div className="mt-6 flex justify-center gap-5">
        <Link href="/send-ad" className={quietLink} data-testid="button-home-book"><Send size={14} /> {t('Pick screens myself')}</Link>
        <Link href="/market-map" className={quietLink}><Map size={14} /> {t('See the map')}</Link>
      </div>
    </Greeting>
    <Problem text={error} onRetry={refresh} />
    {!ads ? (error ? null : <Loading />) : <>
      <NeedsYou empty={list.length ? t('We email you when something changes.') : t('Ask above to start.')}>
        {[
          checkTodo ? <Todo key="company-check" href="/billing" tone={checkTodo === 'refused' || checkTodo === 'expired' ? 'bad' : undefined} title={checkTodo === 'refused' ? t('Send your company document again') : checkTodo === 'expired' ? t('Send your renewed company document') : t('Verify your company')} text={t('Needed once before you send your first ad. The ORKIVA team checks your trade licence or commercial registration.')} action={t('Open')} /> : null,
          ...toPay.map((ad) => <Todo key={`pay-${ad.submission.id}`} href={`/billing#invoice-${ad.invoice!.id}`} tone={ad.invoice?.overdue ? 'bad' : undefined} title={tf('Pay for "{title}"', { title: ad.submission.data.title })} text={tf('{amount}. It plays only once paid, so pay by {date}.', { amount: aed(ad.invoice!.data.totalAed, ad.invoice!.data.currency), date: day(ad.invoice!.data.dueOn) })} action={t('Pay now')} />),
          ...signoff.map((ad) => <Todo key={`signoff-${ad.submission.id}`} href="/workflows" title={tf('Sign off "{title}"', { title: ad.submission.data.title })} text={t('It waits for your team before it goes for approval.')} action={t('Open')} />),
          ...changes.map((ad) => <Todo key={`changes-${ad.submission.id}`} href={`/campaigns/${encodeURIComponent(ad.submission.id)}`} tone="bad" title={tf('Change "{title}"', { title: ad.submission.data.title })} text={t('The reviewer asked for changes. Your screens stay held.')} action={t('Change it')} />),
          ...fix.map((ad) => <Todo key={`fix-${ad.submission.id}`} href={`/campaigns/${encodeURIComponent(ad.submission.id)}`} tone="bad" title={tf('Fix "{title}"', { title: ad.submission.data.title })} text={t('Changes asked. Fix and send again.')} action={t('See why')} />),
        ]}
      </NeedsYou>
      {/* A label that wraps to two lines keeps its number on the same line as its neighbours' numbers. */}
      {list.length > 0 && <div className="mx-auto grid max-w-[680px] grid-cols-3 gap-4 sm:gap-8 [&>div]:flex [&>div]:flex-col [&>div>div:first-child]:flex-1">
        <Stat name={t('Waiting for approval')} value={waiting} tone={waiting ? 'warn' : undefined} />
        <Stat name={t('Playing now')} value={playing} tone={playing ? 'good' : undefined} />
        <Stat name={t('Ads sent')} value={list.length} />
      </div>}
      {list.length > 0 && <section className="mx-auto max-w-[680px]">
        <Heading href="/campaigns">{t('Your latest ads')}</Heading>
        <div className="divide-y divide-border">{list.slice(0, 4).map((ad) => <AdRow key={ad.submission.id} ad={ad} />)}</div>
      </section>}
    </>}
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
  const waitingWork = rows.filter((r) => !(r.listing && !r.listing.paused && r.permitStatus === 'valid'));
  // Running now or coming up; ended bookings stay under Finished bookings on the Bookings and money page.
  const active = currentBookings(bookings.data ?? []).length;
  const first = session?.name ? session.name.split(' ')[0] : '';
  return <Page bare testId="owner-home" title={first ? tf('Welcome, {name}', { name: first }) : t('Welcome')}>
    <Greeting title={first ? tf('Good to see you, {name}', { name: first }) : t('Good to see you')} text={rows.length ? t('Brands pay before their ad plays. Your share gets ready to pay out as each booked day runs.') : t('Add the place, size, permit and a daily price.')}>
      <div className="mt-7 flex flex-wrap justify-center gap-2">
        <Link href="/listings" className={primary} data-testid="button-home-add-screen"><Monitor size={15} /> {rows.length ? t('Add or edit screens') : t('Add a screen')}</Link>
        {rows.length > 0 && <Link href="/earnings" className={quiet}><Wallet size={15} /> {t('Bookings and money')}</Link>}
      </div>
    </Greeting>
    <Problem text={screens.error || money.error || bookings.error} onRetry={() => Promise.all([screens.refresh(), money.refresh(), bookings.refresh()])} />
    {!screens.data ? (screens.error ? null : <Loading />) : <>
      <NeedsYou empty={rows.length ? t('All your screens are open for booking.') : t('Add a screen above to start.')}>
        {offline > 0 && <Todo key="screen-health" href="/screen-health" tone="bad" title={offline === 1 ? t('1 screen needs fixing') : tf('{n} screens need fixing', { n: offline })} text={t("Offline or never connected. Ads can't play on them until they connect.")} action={t('Open')} />}
        {jobsToDo.length > 0 && <Todo key="print-jobs" href="/print-jobs" title={jobsToDo.length === 1 ? t('1 poster to print or put up') : tf('{n} posters to print or put up', { n: jobsToDo.length })} text={tf("First by {date}. Add a photo when it's up.", { date: day(jobsToDo.map((j) => j.data.from).sort()[0]!) })} action={t('Open')} />}
        {waitingWork.slice(0, 5).map((r) => { const checking = r.permitStatus === 'pending' || r.permitStatus === 'unchecked'; return <Todo key={r.screenId} href="/listings" title={placeName(r.name, r.nameAr)} tone={r.permitStatus !== 'valid' && !checking ? 'bad' : undefined}
          text={!r.listing ? t('Set a daily price.') : r.listing.paused ? t('Paused.') : checking ? t('Permit being checked.') : t('Fix the permit.')} action={t('Open')} />; })}
      </NeedsYou>
      {rows.length > 0 && <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-4 lg:grid-cols-4 lg:gap-8">
        <Stat name={t('Screens')} value={rows.length} />
        <Stat name={t('Open for booking')} value={bookable} tone={bookable ? 'good' : undefined} />
        <Stat name={t('Bookings')} value={active} hint={t('Running now or coming up')} />
        <Stat name={t('Ready to pay out')} value={money.data ? aed(money.data.totals.availableAed, money.data.currency) : '…'} hint={money.data && money.data.totals.onTheWayAed > 0 ? tf('{amount} on the way', { amount: aed(money.data.totals.onTheWayAed, money.data.currency) }) : undefined} />
      </div>}
    </>}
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
  if (s.status === 'approved' && paid && asked) return <p className="rounded-lg bg-amber-500/10 px-3 py-2.5 text-[14px]" data-testid="refund-asked"><b>{t('You asked for a refund.')}</b> {t('The ORKIVA team is checking it. Until they decide, the ad stays booked.')} <Link href={`/billing#invoice-${ad.invoice!.id}`} className="font-semibold text-primary">{t('Open the bill')}</Link></p>;
  if (s.status === 'approved' && paid) return <p className="text-[14px] text-muted-foreground" data-testid="cancel-not-here">{t('It is paid. To cancel it, ask for a refund and our team checks it.')} <Link href={`/billing#invoice-${ad.invoice!.id}`} className="font-semibold text-primary">{t('Open the bill')}</Link></p>;
  const cancel = async () => {
    setBusy(true); setProblem('');
    try { await cancelAd(s.id); setAsking(false); await onDone(); } catch (error) { setProblem(error instanceof Error ? error.message : t('Could not cancel')); } finally { setBusy(false); }
  };
  return <section className={card} data-testid="cancel-ad">
    {!asking ? <button className={quiet} onClick={() => setAsking(true)} data-testid="button-cancel-ad">{t('Cancel this ad')}</button> : <>
      <p className="text-[13px]"><b>{tf('Cancel "{title}"?', { title: s.data.title })}</b> {s.status === 'approved' ? t('The bill is cancelled. You pay nothing.') : t('The screens are released. You pay nothing.')} {t("This can't be undone.")}</p>
      <div className="mt-3 flex flex-wrap gap-2"><button className={`${primary} bg-destructive`} disabled={busy} onClick={cancel} data-testid="button-confirm-cancel">{busy ? t('Cancelling…') : t('Yes, cancel it')}</button><button className={quiet} disabled={busy} onClick={() => setAsking(false)}>{t('Keep it')}</button></div>
    </>}
    <Problem text={problem} />
  </section>;
}

const dayInput = (date: Date) => new Date(date.getTime() + 4 * 3_600_000).toISOString().slice(0, 10);
const startOf = (dayText: string) => new Date(`${dayText}T00:00:00+04:00`).toISOString();
const endOf = (dayText: string) => new Date(`${dayText}T23:59:00+04:00`).toISOString();

/** Runs the same ad again on new dates: same file, words and screens, one press. It goes to the regulator like any ad. */
function BookAgain({ ad, onDone }: { ad: Ad; onDone: () => unknown }) {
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

  if (sent) return <section className={card} data-testid="book-again-sent">
    <p className="text-[15px] font-semibold">{t('Sent for review.')}</p>
    <p className="mt-1 text-[14px] text-muted-foreground">{tf("It is checked like any ad. Once it's approved, pay the bill and it starts playing on {date}.", { date: day(startOf(from)) })}{sent.leftOut.length ? ` ${tf("Left out because they can't be booked now: {screens}.", { screens: sent.leftOut.join(', ') })}` : ''}</p>
    <button className={`${primary} mt-3`} onClick={async () => { const id = sent.id; await onDone(); setSent(null); setOpen(false); navigate(`/campaigns/${id}`); }} data-testid="button-open-repeat">{t('Open the new ad')}</button>
  </section>;

  if (!open) return <button className={quiet} onClick={() => setOpen(true)} data-testid="button-book-again"><Repeat size={14} /> {t('Book again')}</button>;

  return <section className={card} data-testid="book-again">
    <b className="text-[15px]">{tf('Book "{title}" again', { title: s.data.title })}</b>
    <p className="mt-1 text-[14px] text-muted-foreground">{s.data.screens.length === 1 ? t('Same file, words and screen') : tf('Same file, words and {n} screens', { n: s.data.screens.length })}{s.data.dailyHours ? `, ${tf('{start} to {end} each day', { start: s.data.dailyHours.start, end: s.data.dailyHours.end })}` : ''}. {t('Pick the new dates.')}</p>
    <div className="mt-3 grid gap-3 sm:max-w-[420px] sm:grid-cols-2">
      <label className="grid gap-1 text-[13px] font-semibold">{t('Starts')}<input type="date" className={field} value={from} min={dayInput(new Date())} onChange={(e) => setFrom(e.target.value)} data-testid="input-repeat-from" /></label>
      <label className="grid gap-1 text-[13px] font-semibold">{t('Ends')}<input type="date" className={field} value={to} min={from} onChange={(e) => setTo(e.target.value)} data-testid="input-repeat-to" /></label>
    </div>
    {!datesOk && <p className="mt-2 text-[13px] text-destructive">{t('The end date is before the start date.')}</p>}
    {price && <p className="mt-3 text-[14px]" data-testid="repeat-price"><b>{aed(price.totalAed, price.currency)}</b> <span className="text-muted-foreground">{tf("for {days}, with fees and VAT. You pay once it's approved, before it plays.", { days: daysWords(price.days) })}</span></p>}
    {priceProblem && <p className="mt-3 text-[13px] text-muted-foreground">{priceProblem}</p>}
    <div className="mt-4 flex flex-wrap gap-2">
      <button className={primary} disabled={busy || !datesOk} onClick={send} data-testid="button-send-repeat"><Send size={14} /> {busy ? t('Sending…') : t('Send for review')}</button>
      <button className={quiet} disabled={busy} onClick={() => setOpen(false)}>{t('Not now')}</button>
    </div>
    <Problem text={problem} />
  </section>;
}
