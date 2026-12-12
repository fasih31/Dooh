import { useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, CircleDollarSign, HeartPulse, Map, Monitor, Send, Sparkles, Wallet } from 'lucide-react';
import { Link } from 'wouter';
import {
  aed, moneyTotal, brandResults, cancelAd, downloadExposure, listStudies, requestStudy, listBookings, listInvoices, listListings, listSubmissions, ownerEarnings, when,
  type AdResult, type Booking, type InvoiceRow, type Stored, type Submission,
} from '@/lib/market-client';
import { card, Loading, Page, primary, Problem, quiet, Stat, useLoad } from '@/pages/market';
import { useWorkspace } from '@/lib/workspace-context';

/**
 * "Campaigns" for a brand is simply the ads they sent through the marketplace:
 * each one's review, booking, invoice and plays in one place. Owners get a
 * home page built from their screens, bookings and earnings. Both read only
 * the marketplace records, so what a person sees here is what really happened.
 */

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short', year: 'numeric' });
const verdictText = { clear: 'Looks fine', needs_changes: 'Needs changes', likely_refused: 'Likely to be refused' } as const;
const playText: Record<AdResult['state'], string> = { running: 'Playing now', scheduled: 'Starts soon', finished: 'Finished', pulled: 'Taken off the screens' };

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
  return status === 'approved' ? 'Approved' : status === 'refused' ? 'Refused' : status === 'cancelled' ? 'Cancelled' : 'Waiting for the regulator';
}

function Pill({ tone, children }: { tone: 'good' | 'bad' | 'wait' | 'plain'; children: ReactNode }) {
  const color = tone === 'good' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : tone === 'bad' ? 'bg-destructive/10 text-destructive' : tone === 'wait' ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400' : 'bg-muted text-muted-foreground';
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ${color}`}>{children}</span>;
}

function payWords(invoice?: InvoiceRow) {
  if (!invoice || invoice.status === 'void') return null;
  if (invoice.status === 'paid') return <Pill tone="good">Paid</Pill>;
  return <Pill tone={invoice.overdue ? 'bad' : 'wait'}>{invoice.overdue ? 'Not paid: not playing' : `Pay by ${day(invoice.data.dueOn)} to start`}</Pill>;
}

/** An approved ad plays only after its invoice is paid. */
const unpaid = (ad: Ad) => ad.invoice?.status === 'due';
const playingNow = (ad: Ad) => ad.result?.state === 'running' && !unpaid(ad);

function AdRow({ ad }: { ad: Ad }) {
  const s = ad.submission;
  return <Link href={`/campaigns/${encodeURIComponent(s.id)}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3 text-[12px] hover:bg-muted/40 sm:px-2" data-testid={`row-ad-${s.id}`}>
    <span className="min-w-0 flex-1 basis-[180px]"><span className="block truncate text-[13px] font-bold">{s.data.title}</span>
      <span className="text-muted-foreground">{day(s.data.validFrom)} to {day(s.data.validTo)} · {s.data.screens.length} {s.data.screens.length === 1 ? 'screen' : 'screens'}{s.data.price ? ` · ${aed(s.data.price.totalAed, s.data.price.currency)}` : ''}</span></span>
    <span className="flex flex-wrap gap-1.5">
      <Pill tone={s.status === 'approved' ? 'good' : s.status === 'refused' ? 'bad' : s.status === 'cancelled' ? 'plain' : 'wait'}>{reviewWords(s.status)}</Pill>
      {payWords(ad.invoice)}
      {ad.result && !unpaid(ad) && <Pill tone={ad.result.state === 'pulled' ? 'bad' : ad.result.state === 'running' ? 'good' : 'plain'}>{playText[ad.result.state]}</Pill>}
    </span>
  </Link>;
}

export function MyAdsPage({ focus }: { focus?: string }) {
  const { ads, error, refresh } = useAds();
  if (focus) return <AdDetail id={focus} ads={ads} error={error} refresh={refresh} />;
  const list = ads ?? [];
  const waiting = list.filter((a) => a.submission.status === 'waiting').length;
  const toPay = list.filter((a) => a.invoice && a.invoice.status !== 'paid');
  const playing = list.filter(playingNow).length;
  return <Page testId="my-ads" title="Your ads" intro="Every ad you've sent, with where it is: the regulator's review, the booking, the invoice and how often it has played.">
    <div className="flex flex-wrap gap-2"><Link href="/send-ad" className={primary} data-testid="button-new-ad"><Send size={14} /> Send a new ad</Link><Link href="/market-map" className={quiet}><Map size={14} /> Find screens</Link></div>
    <Problem text={error} onRetry={refresh} />
    {!ads ? (error ? null : <Loading />) : <>
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
        <Stat name="Waiting for review" value={waiting} tone={waiting ? 'warn' : undefined} />
        <Stat name="Playing now" value={playing} tone={playing ? 'good' : undefined} />
        <Stat name="To pay" value={moneyTotal(toPay.map((a) => ({ amount: a.invoice?.data.totalAed ?? 0, currency: a.invoice?.data.currency })))} tone={toPay.some((a) => a.invoice?.overdue) ? 'bad' : undefined} />
      </div>
      <section className={card}>
        {list.length === 0 ? <p className="text-[13px] text-muted-foreground" data-testid="empty-ads">You haven't sent an ad yet. <Link href="/send-ad" className="font-bold text-primary">Send your first one</Link>; it goes to the regulator for approval before it can play.</p>
          : <div className="divide-y divide-border">{list.map((ad) => <AdRow key={ad.submission.id} ad={ad} />)}</div>}
      </section>
    </>}
  </Page>;
}

function AdDetail({ id, ads, error, refresh }: { id: string; ads: Ad[] | null; error: string; refresh: () => unknown }) {
  const back = <Link href="/campaigns" className="inline-flex items-center gap-1.5 text-[12px] font-bold text-muted-foreground hover:text-foreground"><ArrowLeft size={14} /> All your ads</Link>;
  if (!ads) return <div className="mx-auto max-w-[1080px] space-y-4">{back}<Problem text={error} onRetry={refresh} />{!error && <Loading />}</div>;
  const ad = ads.find((a) => a.submission.id === id);
  if (!ad) return <div className="mx-auto max-w-[1080px] space-y-4" data-testid="ad-missing">{back}<div className={card}>This ad isn't in your company's list. It may belong to another company, or the link is wrong.</div></div>;
  const s = ad.submission;
  const steps: Array<{ name: string; state: ReactNode; detail: ReactNode }> = [
    { name: 'Content check', state: verdictText[s.data.check.verdict], detail: s.data.check.summary },
    { name: "Regulator's review", state: reviewWords(s.status), detail: s.data.decision ? `${s.data.decision.name}, ${when(s.data.decision.at)}${s.data.decision.note ? `: ${s.data.decision.note}` : ''}` : 'Sent ' + when(s.createdAt) },
    { name: 'Booking', state: ad.booking ? (ad.booking.status === 'held' ? 'Slots held' : ad.booking.status === 'confirmed' ? 'Booked' : 'Released') : 'None', detail: ad.booking ? ad.booking.data.lines.map((l) => `${l.screenName} (${l.area}): ${l.days} ${l.days === 1 ? 'day' : 'days'} × ${aed(l.dailyAed, ad.booking!.data.currency)}${ad.booking!.data.dayShare < 1 ? `, ${Math.round(ad.booking!.data.dayShare * 100)}% of each day` : ''} = ${aed(l.amountAed, ad.booking!.data.currency)}`).join('; ') : 'Slots are held when you send the ad.' },
    ...(s.status === 'cancelled' && s.data.cancelled ? [{ name: 'Cancelled', state: 'Yes', detail: `${s.data.cancelled.name}, ${when(s.data.cancelled.at)}` }] : []),
    { name: 'Invoice', state: ad.invoice ? (ad.invoice.status === 'void' ? 'Cancelled' : ad.invoice.status === 'paid' ? 'Paid' : ad.invoice.overdue ? 'Overdue' : 'To pay') : 'Not yet', detail: ad.invoice ? <>{aed(ad.invoice.data.totalAed, ad.invoice.data.currency)} · due {day(ad.invoice.data.dueOn)} · <Link href="/billing" className="font-bold text-primary">Open bills</Link></> : 'An invoice is made when the regulator approves the ad.' },
    { name: 'Plays', state: unpaid(ad) ? 'Starts once paid' : ad.result ? playText[ad.result.state] : s.status === 'approved' ? 'No plays yet' : 'Not playing', detail: ad.result ? `${ad.result.plays.toLocaleString()} plays · ${ad.result.hours} hours · on ${ad.result.screensPlayed} of ${ad.result.screensBooked} screens · last played ${when(ad.result.lastPlayedAt)}${ad.result.pullReason ? ` · Reason: ${ad.result.pullReason}` : ''}` : 'Plays are counted from what the screens report.' },
  ];
  return <div className="mx-auto max-w-[1080px] space-y-5" data-testid="ad-detail">
    {back}
    <header><h1 className="text-[clamp(24px,3.2vw,34px)] font-extrabold tracking-[-.05em]">{s.data.title}</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">{day(s.data.validFrom)} to {day(s.data.validTo)}{s.data.dailyHours ? `, ${s.data.dailyHours.start} to ${s.data.dailyHours.end} each day` : ''} · sent by {s.data.submittedBy.name}</p></header>
    <section className={`${card} divide-y divide-border p-0`}>
      {steps.map((step) => <div key={step.name} className="grid gap-1 p-4 sm:grid-cols-[180px_160px_1fr] sm:gap-3"><b className="text-[13px]">{step.name}</b><span className="text-[13px] font-bold">{step.state}</span><span className="text-[12px] text-muted-foreground">{step.detail}</span></div>)}
    </section>
    {s.data.check.findings.length > 0 && <section className={card}><b className="text-[13px]">What the content check found</b><ul className="mt-2 space-y-2 text-[12px]">{s.data.check.findings.map((f) => <li key={f.ruleId}><b>{f.title}.</b> <span className="text-muted-foreground">{f.detail} Fix: {f.fix}</span></li>)}</ul></section>}
    {(s.status === 'refused' || s.status === 'cancelled') && <Link href="/send-ad" className={primary}><Send size={14} /> Send a new version</Link>}
    {s.status === 'approved' && <Measure submissionId={s.id} />}
    <CancelAd ad={ad} onDone={refresh} />
  </div>;
}

/** Retargeting and footfall: the exposure log to hand to a data partner, and a footfall study request. */
function Measure({ submissionId }: { submissionId: string }) {
  const studies = useLoad(() => listStudies().then((rows) => rows.filter((row) => row.data.submissionId === submissionId)));
  const [places, setPlaces] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const download = async () => {
    setBusy(true); setProblem('');
    try { await downloadExposure(submissionId); } catch (error) { setProblem(error instanceof Error ? error.message : 'Could not download'); } finally { setBusy(false); }
  };
  const ask = async () => {
    setBusy(true); setProblem('');
    try { await requestStudy({ submissionId, places: places.trim() }); setPlaces(''); await studies.refresh(); } catch (error) { setProblem(error instanceof Error ? error.message : 'Could not send'); } finally { setBusy(false); }
  };
  const statusWords = { requested: 'Asked for', running: 'Running', done: 'Done', declined: 'Declined' } as Record<string, string>;
  return <section className={`${card} space-y-3 text-[12px]`} data-testid="ad-measure">
    <div><b className="text-[13px]">Reach the same people again</b>
      <p className="mt-1 text-muted-foreground">Download when and where this ad played, per screen and hour, with how many people were likely in front of it. It holds no personal data. A mobile data partner can match it to their own audience to show your ad again on phones.</p>
      <button className={`${quiet} mt-2`} disabled={busy} onClick={() => void download()} data-testid="button-download-exposure">Download exposure log (CSV)</button></div>
    <div className="border-t border-border pt-3"><b className="text-[13px]">Did it bring people to your stores?</b>
      <p className="mt-1 text-muted-foreground">Ask for a footfall study. A data partner compares store visits by people who passed the screens with people who didn't. The ORKIVA team arranges it and confirms the price with you first.</p>
      {(studies.data ?? []).map((row) => <div key={row.id} className="mt-2 rounded-lg border border-border p-2" data-testid={`study-${row.id}`}>
        <b>{statusWords[row.status] ?? row.status}</b> · {row.data.places}
        {row.data.result && <p className="mt-1">{row.data.result.summary}{row.data.result.liftPercent !== null ? ` Visit lift: ${row.data.result.liftPercent}%.` : ''}{row.data.result.provider ? ` (${row.data.result.provider})` : ''}</p>}
      </div>)}
      <div className="mt-2 flex flex-wrap gap-2"><input className="min-w-[220px] flex-1 rounded-lg border border-border bg-background px-3 py-2" placeholder="Which stores, e.g. our Dubai Hills Mall and Mirdif shops" value={places} onChange={(e) => setPlaces(e.target.value)} maxLength={600} data-testid="input-study-places" />
        <button className={primary} disabled={busy || places.trim().length < 5} onClick={() => void ask()} data-testid="button-request-study">Ask for a study</button></div>
    </div>
    <Problem text={problem} />
  </section>;
}

// ------------------------------------------------------------------ home pages

function Shortcut({ href, icon, title, text }: { href: string; icon: ReactNode; title: string; text: string }) {
  return <Link href={href} className={`${card} flex items-start gap-3 hover:border-primary/40`}><span className="mt-0.5 text-primary">{icon}</span><span><b className="block text-[13px]">{title}</b><span className="text-[12px] text-muted-foreground">{text}</span></span></Link>;
}

export function BrandHome() {
  const { session } = useWorkspace();
  const { ads, error, refresh } = useAds();
  const list = ads ?? [];
  const toPay = list.filter((a) => a.invoice && a.invoice.status !== 'paid');
  return <Page testId="brand-home" title={`Welcome${session?.name ? `, ${session.name.split(' ')[0]}` : ''}`} intro={`Book screens for ${session?.organizationName ?? 'your company'}: send an ad, the regulator approves it, you pay the invoice and it plays.`}>
    <Problem text={error} onRetry={refresh} />
    {!ads ? (error ? null : <Loading />) : <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-3">
      <Stat name="Ads sent" value={list.length} />
      <Stat name="Waiting for review" value={list.filter((a) => a.submission.status === 'waiting').length} />
      <Stat name="To pay" value={moneyTotal(toPay.map((a) => ({ amount: a.invoice?.data.totalAed ?? 0, currency: a.invoice?.data.currency })))} tone={toPay.some((a) => a.invoice?.overdue) ? 'bad' : undefined} />
    </div>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Shortcut href="/send-ad" icon={<Send size={18} />} title="Send an ad" text="Upload it, pick screens and dates, see the price." />
      <Shortcut href="/market-map" icon={<Map size={18} />} title="Screen map" text="See every screen open for booking and its price." />
      <Shortcut href="/planner" icon={<Sparkles size={18} />} title="Plan with AI" text="Describe your goal and get a suggested plan." />
      <Shortcut href="/billing" icon={<CircleDollarSign size={18} />} title="Pay and invoices" text="Pay for approved ads before they start." />
    </div>
    {ads && list.length > 0 && <section className={card}>
      <div className="flex items-center justify-between"><b className="text-[14px]">Latest ads</b><Link href="/campaigns" className="text-[12px] font-bold text-primary">See all</Link></div>
      <div className="mt-1 divide-y divide-border">{list.slice(0, 4).map((ad) => <AdRow key={ad.submission.id} ad={ad} />)}</div>
    </section>}
  </Page>;
}

export function OwnerHome() {
  const { session } = useWorkspace();
  const screens = useLoad(() => listListings().then((r) => r.screens));
  const money = useLoad(() => ownerEarnings());
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  const rows = screens.data ?? [];
  const bookable = rows.filter((r) => r.listing && !r.listing.paused && r.permitStatus === 'valid').length;
  const needsWork = rows.length - bookable;
  return <Page testId="owner-home" title={`Welcome${session?.name ? `, ${session.name.split(' ')[0]}` : ''}`} intro={`Rent out ${session?.organizationName ?? 'your company'}'s screens: add each screen with its permit and a daily price, and brands can book it once the permit is checked.`}>
    <Problem text={screens.error || money.error || bookings.error} onRetry={() => Promise.all([screens.refresh(), money.refresh(), bookings.refresh()])} />
    {!screens.data ? (screens.error ? null : <Loading />) : <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat name="Screens" value={rows.length} />
      <Stat name="Open for booking" value={bookable} tone={bookable ? 'good' : undefined} />
      <Stat name="Need your attention" value={needsWork} tone={needsWork ? 'warn' : undefined} />
      <Stat name="Ready to pay out" value={money.data ? aed(money.data.totals.availableAed, money.data.currency) : '…'} />
    </div>}
    {screens.data && rows.length === 0 && <div className={card}><p className="text-[13px]">You have no screens yet. <Link href="/listings" className="font-bold text-primary">Add your first screen</Link> with its permit number and a daily price.</p></div>}
    {screens.data && needsWork > 0 && rows.length > 0 && <div className={card}><p className="text-[13px]">{needsWork === 1 ? 'One screen is' : `${needsWork} screens are`} not open for booking yet. Each one needs a checked permit and a price. <Link href="/listings" className="font-bold text-primary">See what's missing</Link>.</p></div>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Shortcut href="/listings" icon={<Monitor size={18} />} title="My screens and prices" text="Add screens, permits, prices and slots." />
      <Shortcut href="/earnings" icon={<Wallet size={18} />} title="Bookings and earnings" text={bookings.data ? `${bookings.data.filter((b) => b.status !== 'released').length} bookings so far.` : 'See who booked and what you earned.'} />
      <Shortcut href="/screen-health" icon={<HeartPulse size={18} />} title="Screen health" text="Which screens are offline or need a fix." />
      <Shortcut href="/pricing-ai" icon={<Sparkles size={18} />} title="AI pricing" text="Suggested prices by hour of the day." />
    </div>
  </Page>;
}

/** Waiting ads, and approved ads that haven't started and aren't paid, can be cancelled here. */
function CancelAd({ ad, onDone }: { ad: Ad; onDone: () => unknown }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const s = ad.submission;
  const started = Date.parse(s.data.validFrom) <= Date.now();
  const paid = ad.invoice?.status === 'paid';
  if (s.status === 'cancelled' || s.status === 'refused') return null;
  if (s.status === 'approved' && (started || paid)) return <p className="text-[12px] text-muted-foreground" data-testid="cancel-not-here">{paid ? 'This ad is paid, so the ORKIVA team cancels it and refunds you.' : 'This ad has started, so the ORKIVA team stops it.'} <Link href="/help" className="font-bold text-primary">Ask from Help</Link>.</p>;
  const cancel = async () => {
    setBusy(true); setProblem('');
    try { await cancelAd(s.id); setAsking(false); await onDone(); } catch (error) { setProblem(error instanceof Error ? error.message : 'Could not cancel'); } finally { setBusy(false); }
  };
  return <section className={card} data-testid="cancel-ad">
    {!asking ? <button className={quiet} onClick={() => setAsking(true)} data-testid="button-cancel-ad">Cancel this ad</button> : <>
      <p className="text-[13px]"><b>Cancel "{s.data.title}"?</b> {s.status === 'approved' ? 'The screens stop holding it, the approval is withdrawn and the invoice is cancelled, so you pay nothing.' : 'The screens are released and the regulator no longer reviews it. You pay nothing.'} This can't be undone.</p>
      <div className="mt-3 flex flex-wrap gap-2"><button className={`${primary} bg-destructive`} disabled={busy} onClick={cancel} data-testid="button-confirm-cancel">{busy ? 'Cancelling…' : 'Yes, cancel it'}</button><button className={quiet} disabled={busy} onClick={() => setAsking(false)}>Keep it</button></div>
    </>}
    <Problem text={problem} />
  </section>;
}
