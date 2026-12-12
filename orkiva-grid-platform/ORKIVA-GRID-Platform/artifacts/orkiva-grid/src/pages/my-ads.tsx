import { useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, Map, Monitor, Send, Wallet } from 'lucide-react';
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
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-bold ${color}`}>{children}</span>;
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
  return <Link href={`/campaigns/${encodeURIComponent(s.id)}`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-3 text-[14px] hover:bg-muted/40 sm:px-2" data-testid={`row-ad-${s.id}`}>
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
  const toPay = list.filter(unpaid);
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
  const back = <Link href="/campaigns" className="inline-flex items-center gap-1.5 text-[14px] font-bold text-muted-foreground hover:text-foreground"><ArrowLeft size={14} /> All your ads</Link>;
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
      {steps.map((step) => <div key={step.name} className="grid gap-1 p-4 sm:grid-cols-[180px_160px_1fr] sm:gap-3"><b className="text-[13px]">{step.name}</b><span className="text-[13px] font-bold">{step.state}</span><span className="text-[14px] text-muted-foreground">{step.detail}</span></div>)}
    </section>
    {s.data.check.findings.length > 0 && <section className={card}><b className="text-[13px]">What the content check found</b><ul className="mt-2 space-y-2 text-[14px]">{s.data.check.findings.map((f) => <li key={f.ruleId}><b>{f.title}.</b> <span className="text-muted-foreground">{f.detail} Fix: {f.fix}</span></li>)}</ul></section>}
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
  return <section className={`${card} space-y-3 text-[14px]`} data-testid="ad-measure">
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

/** One thing that waits on the person, with the button that settles it. */
function Todo({ href, title, text, action, tone }: { href: string; title: string; text: string; action: string; tone?: 'bad' }) {
  return <div className="flex flex-wrap items-center gap-3 py-3" data-testid="home-todo">
    <span className={`h-2 w-2 shrink-0 rounded-full ${tone === 'bad' ? 'bg-destructive' : 'bg-amber-500'}`} />
    <span className="min-w-0 flex-1 basis-[200px]"><b className="block text-[14px]">{title}</b><span className="text-[13px] text-muted-foreground">{text}</span></span>
    <Link href={href} className={primary}>{action}</Link>
  </div>;
}

function NeedsYou({ children, empty }: { children: ReactNode[]; empty: string }) {
  const items = children.filter(Boolean);
  return <section className={card} data-testid="needs-you">
    <b className="text-[15px]">{items.length ? `${items.length} ${items.length === 1 ? 'thing needs' : 'things need'} you` : 'Nothing needs you right now'}</b>
    {items.length ? <div className="mt-1 divide-y divide-border">{items}</div> : <p className="mt-1 text-[13px] text-muted-foreground">{empty}</p>}
  </section>;
}

function Hero({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return <section className="relative overflow-hidden rounded-3xl bg-[#100c2e] p-6 text-white shadow-[0_24px_60px_-28px_rgb(60_40_180/0.6)] sm:p-9" data-testid="home-hero">
    <img src="/images/hfd-all-home-v1.jpg" alt="" aria-hidden className="absolute inset-y-0 right-0 hidden h-full w-[55%] object-cover opacity-80 md:block" />
    <div aria-hidden className="absolute inset-0 bg-[linear-gradient(90deg,#100c2e_0%,#100c2e_45%,rgba(16,12,46,.55)_70%,rgba(16,12,46,.1)_100%)]" />
    <div aria-hidden className="absolute -left-24 -top-24 h-72 w-72 rounded-full bg-primary/40 blur-3xl" />
    <div className="relative">
      <h2 className="text-[clamp(24px,3vw,34px)] font-extrabold tracking-[-.035em]">{title}</h2>
      <p className="mt-2 max-w-[520px] text-[16px] leading-7 text-white/75">{text}</p>
      <div className="mt-5 flex flex-wrap gap-2 [&>a:not(:first-child)]:border-white/20 [&>a:not(:first-child)]:bg-white/10 [&>a:not(:first-child)]:text-white">{children}</div>
    </div>
  </section>;
}

export function BrandHome() {
  const { session } = useWorkspace();
  const { ads, error, refresh } = useAds();
  const list = ads ?? [];
  const toPay = list.filter(unpaid);
  const fix = list.filter((a) => a.submission.status === 'refused');
  const waiting = list.filter((a) => a.submission.status === 'waiting').length;
  const playing = list.filter(playingNow).length;
  return <Page testId="brand-home" title={`Welcome${session?.name ? `, ${session.name.split(' ')[0]}` : ''}`}>
    <Hero title="Put your ad on screens" text="Tell us who you want to reach and your budget, pick the screens, add your ad and send it. The government approves it, you pay, and it plays.">
      <Link href="/send-ad" className={`${primary} px-5 py-3 text-[14px]`} data-testid="button-home-book"><Send size={16} /> Book screens</Link>
      <Link href="/market-map" className={`${quiet} px-4 py-3 text-[14px]`}><Map size={16} /> See the map</Link>
    </Hero>
    <Problem text={error} onRetry={refresh} />
    {!ads ? (error ? null : <Loading />) : <>
      <NeedsYou empty={list.length ? 'Your ads are with the regulator or playing. We email you when something changes.' : 'Book your first screens above. It takes about two minutes.'}>
        {[
          ...toPay.map((ad) => <Todo key={`pay-${ad.submission.id}`} href="/billing" tone={ad.invoice?.overdue ? 'bad' : undefined} title={`Pay for "${ad.submission.data.title}"`} text={`${aed(ad.invoice!.data.totalAed, ad.invoice!.data.currency)}. It plays only once paid, so pay by ${day(ad.invoice!.data.dueOn)}.`} action="Pay now" />),
          ...fix.map((ad) => <Todo key={`fix-${ad.submission.id}`} href={`/campaigns/${encodeURIComponent(ad.submission.id)}`} tone="bad" title={`Fix "${ad.submission.data.title}"`} text="The regulator asked for changes. See what to change and send a new version." action="See why" />),
        ]}
      </NeedsYou>
      {list.length > 0 && <div className="grid grid-cols-3 gap-3">
        <Stat name="Waiting for approval" value={waiting} tone={waiting ? 'warn' : undefined} />
        <Stat name="Playing now" value={playing} tone={playing ? 'good' : undefined} />
        <Stat name="Ads sent" value={list.length} />
      </div>}
      {list.length > 0 && <section className={card}>
        <div className="flex items-center justify-between"><b className="text-[15px]">Your latest ads</b><Link href="/campaigns" className="text-[13px] font-bold text-primary">See all</Link></div>
        <div className="mt-1 divide-y divide-border">{list.slice(0, 4).map((ad) => <AdRow key={ad.submission.id} ad={ad} />)}</div>
      </section>}
    </>}
  </Page>;
}

export function OwnerHome() {
  const { session } = useWorkspace();
  const screens = useLoad(() => listListings().then((r) => r.screens));
  const money = useLoad(() => ownerEarnings());
  const bookings = useLoad(() => listBookings().then((r) => r.bookings));
  const rows = screens.data ?? [];
  const bookable = rows.filter((r) => r.listing && !r.listing.paused && r.permitStatus === 'valid').length;
  const waitingWork = rows.filter((r) => !(r.listing && !r.listing.paused && r.permitStatus === 'valid'));
  const active = (bookings.data ?? []).filter((b) => b.status !== 'released').length;
  return <Page testId="owner-home" title={`Welcome${session?.name ? `, ${session.name.split(' ')[0]}` : ''}`}>
    <Hero title={rows.length ? 'Earn from your screens' : 'Add your first screen'} text={rows.length ? 'Brands book your screens and pay before their ad plays. You get paid out after each booking, minus the ORKIVA commission.' : 'Add the building, street and size, the permit number and a daily price. Brands can book it once the permit is checked.'}>
      <Link href="/listings" className={`${primary} px-5 py-3 text-[14px]`} data-testid="button-home-add-screen"><Monitor size={16} /> {rows.length ? 'Add or edit screens' : 'Add a screen'}</Link>
      {rows.length > 0 && <Link href="/earnings" className={`${quiet} px-4 py-3 text-[14px]`}><Wallet size={16} /> Bookings and money</Link>}
    </Hero>
    <Problem text={screens.error || money.error || bookings.error} onRetry={() => Promise.all([screens.refresh(), money.refresh(), bookings.refresh()])} />
    {!screens.data ? (screens.error ? null : <Loading />) : <>
      <NeedsYou empty={rows.length ? 'All your screens are open for booking.' : 'Add a screen above to start.'}>
        {waitingWork.slice(0, 5).map((r) => <Todo key={r.screenId} href="/listings" title={r.name} tone={r.permitStatus !== 'valid' && r.permitStatus !== 'pending' ? 'bad' : undefined}
          text={!r.listing ? 'Set a daily price so brands can book it.' : r.listing.paused ? 'Paused. Turn it back on when it is ready.' : r.permitStatus === 'pending' ? 'The government is checking the permit.' : 'The permit needs fixing before brands can book it.'} action="Open" />)}
      </NeedsYou>
      {rows.length > 0 && <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat name="Screens" value={rows.length} />
        <Stat name="Open for booking" value={bookable} tone={bookable ? 'good' : undefined} />
        <Stat name="Bookings" value={active} />
        <Stat name="Ready to pay out" value={money.data ? aed(money.data.totals.availableAed, money.data.currency) : '…'} />
      </div>}
    </>}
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
  if (s.status === 'approved' && (started || paid)) return <p className="text-[14px] text-muted-foreground" data-testid="cancel-not-here">{paid ? 'This ad is paid, so the ORKIVA team cancels it and refunds you.' : 'This ad has started, so the ORKIVA team stops it.'} <Link href="/help" className="font-bold text-primary">Ask from Help</Link>.</p>;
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
