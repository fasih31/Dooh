import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUp, Check, Map, Monitor, Repeat, Send, Wallet } from 'lucide-react';
import { Link, useLocation } from 'wouter';
import {
  aed, moneyTotal, brandResults, cancelAd, repeatAd, quote, type Quote, downloadExposure, listStudies, requestStudy, listBookings, listInvoices, listListings, listSubmissions, ownerEarnings, when, pacingFor, pauseScreen, setAutoPause, type ScreenPace,
  type AdResult, type Booking, type InvoiceRow, type Stored, type Submission,
} from '@/lib/market-client';
import { card, field, Loading, Page, primary, Problem, quiet, Stat, useLoad } from '@/pages/market';
import { useWorkspace } from '@/lib/workspace-context';
import { PosterProgress, ScanResults } from '@/pages/print-jobs';
import { listInstalls } from '@/lib/market-client';
import { ApprovalEta } from '@/components/approval-meter';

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
  return <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-medium ${color}`}>{children}</span>;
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
    <span className="min-w-0 flex-1 basis-[180px]"><span className="block truncate text-[14px] font-medium">{s.data.title}</span>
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
  return <Page testId="my-ads" title="Your ads" intro="Every ad you've sent and where it stands.">
    <div className="flex flex-wrap gap-2"><Link href="/send-ad" className={primary} data-testid="button-new-ad"><Send size={14} /> Send a new ad</Link><Link href="/market-map" className={quiet}><Map size={14} /> Find screens</Link></div>
    <Problem text={error} onRetry={refresh} />
    {!ads ? (error ? null : <Loading />) : <>
      <div className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-3">
        <Stat name="Waiting for review" value={waiting} tone={waiting ? 'warn' : undefined} />
        <Stat name="Playing now" value={playing} tone={playing ? 'good' : undefined} />
        <Stat name="To pay" value={moneyTotal(toPay.map((a) => ({ amount: a.invoice?.data.totalAed ?? 0, currency: a.invoice?.data.currency })))} tone={toPay.some((a) => a.invoice?.overdue) ? 'bad' : undefined} />
      </div>
      <section className={card}>
        {list.length === 0 ? <p className="text-[13px] text-muted-foreground" data-testid="empty-ads">You haven't sent an ad yet. <Link href="/send-ad" className="font-semibold text-primary">Send your first one</Link>.</p>
          : <div className="divide-y divide-border">{list.map((ad) => <AdRow key={ad.submission.id} ad={ad} />)}</div>}
      </section>
    </>}
  </Page>;
}

function AdDetail({ id, ads, error, refresh }: { id: string; ads: Ad[] | null; error: string; refresh: () => unknown }) {
  const back = <Link href="/campaigns" className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft size={14} /> All your ads</Link>;
  if (!ads) return <div className="mx-auto max-w-[1080px] space-y-4">{back}<Problem text={error} onRetry={refresh} />{!error && <Loading />}</div>;
  const ad = ads.find((a) => a.submission.id === id);
  if (!ad) return <div className="mx-auto max-w-[1080px] space-y-4" data-testid="ad-missing">{back}<div className={card}>We can't find this ad in your company.</div></div>;
  const s = ad.submission;
  const steps: Array<{ name: string; state: ReactNode; detail: ReactNode }> = [
    { name: 'Content check', state: verdictText[s.data.check.verdict], detail: s.data.check.summary },
    { name: "Regulator's review", state: reviewWords(s.status), detail: s.data.decision ? `${s.data.decision.name}, ${when(s.data.decision.at)}${s.data.decision.note ? `: ${s.data.decision.note}` : ''}` : 'Sent ' + when(s.createdAt) },
    { name: 'Booking', state: ad.booking ? (ad.booking.status === 'held' ? 'Slots held' : ad.booking.status === 'confirmed' ? 'Booked' : 'Released') : 'None', detail: ad.booking ? ad.booking.data.lines.map((l) => `${l.screenName} (${l.area}): ${l.days} ${l.days === 1 ? 'day' : 'days'} × ${aed(l.dailyAed, ad.booking!.data.currency)}${ad.booking!.data.dayShare < 1 ? `, ${Math.round(ad.booking!.data.dayShare * 100)}% of each day` : ''} = ${aed(l.amountAed, ad.booking!.data.currency)}`).join('; ') : 'Slots are held when you send the ad.' },
    ...(s.status === 'cancelled' && s.data.cancelled ? [{ name: 'Cancelled', state: 'Yes', detail: `${s.data.cancelled.name}, ${when(s.data.cancelled.at)}` }] : []),
    { name: 'Invoice', state: ad.invoice ? (ad.invoice.status === 'void' ? 'Cancelled' : ad.invoice.status === 'paid' ? 'Paid' : ad.invoice.overdue ? 'Overdue' : 'To pay') : 'Not yet', detail: ad.invoice ? <>{aed(ad.invoice.data.totalAed, ad.invoice.data.currency)} · due {day(ad.invoice.data.dueOn)} · <Link href="/billing"className="font-semibold text-primary">Open bills</Link></> : 'An invoice is made when the regulator approves the ad.' },
    { name: 'Plays', state: unpaid(ad) ? 'Starts once paid' : ad.result ? playText[ad.result.state] : s.status === 'approved' ? 'No plays yet' : 'Not playing', detail: ad.result ? `${ad.result.plays.toLocaleString()} plays · ${ad.result.hours} hours · on ${ad.result.screensPlayed} of ${ad.result.screensBooked} screens · last played ${when(ad.result.lastPlayedAt)}${ad.result.pullReason ? ` · Reason: ${ad.result.pullReason}` : ''}` : 'Plays are counted from what the screens report.' },
  ];
  return <div className="mx-auto max-w-[1080px] space-y-5" data-testid="ad-detail">
    {back}
    <header><h1 className="text-[clamp(26px,2.6vw,32px)] font-semibold tracking-[-.02em]">{s.data.title}</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">{day(s.data.validFrom)} to {day(s.data.validTo)}{s.data.dailyHours ? `, ${s.data.dailyHours.start} to ${s.data.dailyHours.end} each day` : ''} · sent by {s.data.submittedBy.name}</p>
      {s.data.landingUrl && <p className="mt-1 break-all text-[13px] text-muted-foreground">QR codes go to {s.data.landingUrl}</p>}
      {s.data.fixOf && <p className="mt-1 text-[13px] text-muted-foreground" data-testid="fix-of">A fixed version of <Link href={`/campaigns/${s.data.fixOf.id}`} className="font-semibold text-primary">{s.data.fixOf.title}</Link>, which was refused.</p>}
      {s.status === 'waiting' && <div className="mt-1"><ApprovalEta country={s.data.country ?? 'AE'} sentAt={s.createdAt} /></div>}
      {s.data.repeatOf && <p className="mt-1 text-[13px] text-muted-foreground">Booked again from <Link href={`/campaigns/${s.data.repeatOf.id}`} className="font-semibold text-primary">{s.data.repeatOf.title}</Link></p>}</header>
    <section className={`${card} divide-y divide-border p-0`}>
      {steps.map((step) => <div key={step.name} className="grid gap-1 p-4 sm:grid-cols-[180px_160px_1fr] sm:gap-4"><b className="text-[13px]">{step.name}</b><span className="text-[13px] font-semibold">{step.state}</span><span className="text-[14px] text-muted-foreground">{step.detail}</span></div>)}
    </section>
    {s.data.check.findings.length > 0 && <section className={card}><b className="text-[13px]">What the content check found</b><ul className="mt-2 space-y-2 text-[14px]">{s.data.check.findings.map((f) => <li key={f.ruleId}><b>{f.title}.</b> <span className="text-muted-foreground">{f.detail} Fix: {f.fix}</span></li>)}</ul></section>}
    {s.status === 'refused' && (s.data.fixedBy
      ? <p className="text-[14px]" data-testid="fixed-by">Sent again as <Link href={`/campaigns/${s.data.fixedBy.id}`} className="font-semibold text-primary">{s.data.fixedBy.title}</Link>, {when(s.data.fixedBy.at)}.</p>
      : <Link href={`/send-ad?fixes=${encodeURIComponent(s.id)}`} className={primary} data-testid="button-fix-ad"><Send size={14} /> Fix and send again</Link>)}
    {s.status === 'cancelled' && <Link href="/send-ad" className={primary}><Send size={14} /> Send a new version</Link>}
    {(s.status === 'approved' || s.status === 'cancelled') && <BookAgain ad={ad} onDone={refresh} />}
    {s.status === 'approved' && <PosterProgress submissionId={s.id} />}
    {s.status !== 'refused' && s.data.links?.length ? <ScanResults submissionId={s.id} /> : null}
    {s.status === 'approved' && ad.invoice?.status === 'paid' && <Pacing submissionId={s.id} />}
    {s.status === 'approved' && <Measure submissionId={s.id} />}
    <CancelAd ad={ad} onDone={refresh} />
  </div>;
}

const paceWords: Record<ScreenPace['status'], string> = {
  waiting: 'Too early to tell', strong: 'Better than booked', on_pace: 'On pace', behind: 'Behind', weak: 'Well behind', paused: 'Paused', printed: 'Printed board, checked by photo proof',
};
const paceTone: Record<ScreenPace['status'], 'good' | 'bad' | 'wait' | 'plain'> = { waiting: 'plain', strong: 'good', on_pace: 'good', behind: 'wait', weak: 'bad', paused: 'plain', printed: 'plain' };

/**
 * Budget pacing for a paid ad: spend so far against an even spread, each screen's views against
 * what it should have delivered by now, pausing a weak screen, and automatic pausing.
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
      setMessage(`${row.name} is paused. ${done.unusedDays} unused days, ${aed(done.refundAed, done.currency)} with fees and VAT, go back to you. Our team will confirm the refund.`);
      setAsking(''); await pace.refresh();
    } catch (error) { setProblem(error instanceof Error ? error.message : 'Could not pause'); } finally { setBusy(''); }
  };
  const toggle = async () => {
    setBusy('auto'); setProblem('');
    try { await setAutoPause(submissionId, !data.autoPause); await pace.refresh(); } catch (error) { setProblem(error instanceof Error ? error.message : 'Could not change'); } finally { setBusy(''); }
  };
  return <section className={`${card} space-y-3 text-[14px]`} data-testid="ad-pacing">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div><b className="text-[13px]">Budget pacing</b>
        <p className="mt-1 text-muted-foreground">{data.state === 'scheduled' ? 'Starts soon. Pacing begins on the first day.' : data.state === 'finished' ? 'This ad has finished.' : `Day ${Math.ceil(data.elapsedDays ?? 0)} of ${Math.round(data.totalDays ?? 0)}. Your budget is spread evenly, about ${money(data.dailySpendAed)} a day.`}</p></div>
      {data.status && data.state === 'running' && <Pill tone={data.status === 'weak' || data.status === 'behind' ? 'wait' : data.status === 'waiting' ? 'plain' : 'good'}>{paceWords[data.status as ScreenPace['status']] ?? data.status}</Pill>}
    </div>
    <div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-4">
      <Stat name="Spent so far" value={money(data.plannedSpendAed)} />
      <Stat name="Budget" value={money(data.budgetAed)} />
      <Stat name="Views so far" value={(data.deliveredViews ?? 0).toLocaleString()} />
      <Stat name="Views expected by now" value={(data.expectedViews ?? 0).toLocaleString()} />
    </div>
    {(data.tips ?? []).length > 0 && <ul className="space-y-1">{data.tips!.map((tip) => <li key={tip}>{tip}</li>)}</ul>}
    <div className="overflow-x-auto"><table className="w-full min-w-[520px]"><thead><tr className="text-left text-muted-foreground"><th className="py-1.5">Screen</th><th className="py-1.5 text-right">Views / expected</th><th className="py-1.5 pl-3">Pace</th><th /></tr></thead><tbody>
      {data.screens.map((row) => <tr key={row.screenId} className="border-t border-border" data-testid={`pace-${row.screenId}`}>
        <td className="py-2">{row.name}<span className="text-muted-foreground"> · {row.area}</span></td>
        <td className="whitespace-nowrap py-2 text-right">{row.deliveredViews.toLocaleString()} / {row.expectedViews.toLocaleString()}</td>
        <td className="py-2 pl-3"><Pill tone={paceTone[row.status]}>{paceWords[row.status]}</Pill>{row.paused && <div className="mt-1 text-[13px] text-muted-foreground">{row.paused.auto ? 'Paused automatically' : `Paused by ${row.paused.by}`} · {aed(row.paused.refundAed, data.currency)} back to you</div>}</td>
        <td className="py-2 text-right">{data.state === 'running' && row.status !== 'paused' && row.status !== 'printed' && playing > 1 && (asking === row.screenId
          ? <span className="inline-flex gap-1.5"><button className={primary} disabled={busy === row.screenId} onClick={() => void pause(row)} data-testid={`button-confirm-pause-${row.screenId}`}>{busy === row.screenId ? 'Pausing…' : 'Pause for the rest of the run'}</button><button className={quiet} onClick={() => setAsking('')}>Keep it</button></span>
          : <button className={quiet} onClick={() => setAsking(row.screenId)} data-testid={`button-pause-${row.screenId}`}>Pause</button>)}</td>
      </tr>)}
    </tbody></table></div>
    {data.state === 'running' && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={Boolean(data.autoPause)} disabled={busy === 'auto'} onChange={() => void toggle()} data-testid="toggle-auto-pause" />
      <span>Pause screens that deliver under half their booked views, automatically. We check every 6 hours, never before day 2, and always keep one screen playing.</span></label>}
    {message && <p className="text-emerald-600">{message}</p>}
    <Problem text={problem} />
  </section>;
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
      <p className="mt-1 text-muted-foreground">Where and when it played, per screen and hour. No personal data.</p>
      <button className={`${quiet} mt-2`} disabled={busy} onClick={() => void download()} data-testid="button-download-exposure">Download exposure log (CSV)</button></div>
    <div className="border-t border-border pt-3"><b className="text-[13px]">Did it bring people to your stores?</b>
      <p className="mt-1 text-muted-foreground">We compare store visits from people who saw it and people who didn't. Price confirmed first.</p>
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
    <span className="min-w-0 flex-1 basis-[200px]"><span className="block text-[14px] font-medium">{title}</span><span className="text-[13px] text-muted-foreground">{text}</span></span>
    <Link href={href} className={quiet}>{action}</Link>
  </div>;
}

function NeedsYou({ children, empty }: { children: ReactNode[]; empty: string }) {
  const items = children.filter(Boolean);
  return <section className="mx-auto w-full max-w-[680px]" data-testid="needs-you">
    {items.length ? <>
      <Heading>{`${items.length} ${items.length === 1 ? 'thing needs' : 'things need'} you`}</Heading>
      <div className="divide-y divide-border">{items}</div>
    </> : <div className="flex items-center justify-center gap-2 text-[14px] text-muted-foreground">
      <Check size={15} className="text-emerald-600" /><span><span className="text-foreground">Nothing needs you right now.</span> {empty}</span>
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
    <form className="mt-7 flex items-end gap-2 rounded-[22px] border border-border bg-card p-2 pl-4 text-left shadow-[0_1px_2px_rgb(0_0_0/.03),0_8px_28px_-14px_rgb(0_0_0/.14)] transition focus-within:border-foreground/25" onSubmit={(e) => { e.preventDefault(); go(text); }} data-testid="home-ask">
      <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(text); } }}
        placeholder="What are you advertising, who for, and your budget?" aria-label="What you want to advertise" maxLength={2000}
        className="min-h-[52px] flex-1 resize-none bg-transparent py-2 text-[16px] leading-6 outline-none placeholder:text-muted-foreground" data-testid="input-home-ask" />
      <button type="submit" aria-label="Plan it" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition hover:opacity-90 disabled:opacity-25" disabled={!text.trim()} data-testid="button-home-ask"><ArrowUp size={18} /></button>
    </form>
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      {IDEAS.map((idea) => <button key={idea} type="button" onClick={() => go(idea)} className="rounded-full border border-border px-3.5 py-1.5 text-[13px] text-muted-foreground transition hover:bg-muted hover:text-foreground">{idea}</button>)}
    </div>
  </>;
}

const quietLink = 'inline-flex min-h-8 items-center gap-1.5 text-[14px] text-muted-foreground transition hover:text-foreground';

function Heading({ children, href, more }: { children: ReactNode; href?: string; more?: string }) {
  return <div className="flex items-center justify-between border-b border-border pb-2"><h3 className="text-[15px] font-semibold">{children}</h3>{href && <Link href={href} className="inline-flex min-h-8 items-center text-[13px] text-muted-foreground hover:text-foreground">{more ?? 'See all'}</Link>}</div>;
}

export function BrandHome() {
  const { session } = useWorkspace();
  const { ads, error, refresh } = useAds();
  const list = ads ?? [];
  const toPay = list.filter(unpaid);
  const fix = list.filter((a) => a.submission.status === 'refused');
  const waiting = list.filter((a) => a.submission.status === 'waiting').length;
  const playing = list.filter(playingNow).length;
  const first = session?.name ? session.name.split(' ')[0] : '';
  return <Page bare testId="brand-home" title={`Welcome${first ? `, ${first}` : ''}`}>
    <Greeting title={`What would you like to advertise${first ? `, ${first}` : ''}?`}>
      <AskBox />
      <div className="mt-6 flex justify-center gap-5">
        <Link href="/send-ad" className={quietLink} data-testid="button-home-book"><Send size={14} /> Pick screens myself</Link>
        <Link href="/market-map" className={quietLink}><Map size={14} /> See the map</Link>
      </div>
    </Greeting>
    <Problem text={error} onRetry={refresh} />
    {!ads ? (error ? null : <Loading />) : <>
      <NeedsYou empty={list.length ? 'We email you when something changes.' : 'Ask above to start.'}>
        {[
          ...toPay.map((ad) => <Todo key={`pay-${ad.submission.id}`} href="/billing" tone={ad.invoice?.overdue ? 'bad' : undefined} title={`Pay for "${ad.submission.data.title}"`} text={`${aed(ad.invoice!.data.totalAed, ad.invoice!.data.currency)}. It plays only once paid, so pay by ${day(ad.invoice!.data.dueOn)}.`} action="Pay now" />),
          ...fix.map((ad) => <Todo key={`fix-${ad.submission.id}`} href={`/campaigns/${encodeURIComponent(ad.submission.id)}`} tone="bad" title={`Fix "${ad.submission.data.title}"`} text="Changes asked. Fix and send again." action="See why" />),
        ]}
      </NeedsYou>
      {list.length > 0 && <div className="mx-auto grid max-w-[680px] grid-cols-3 gap-4 sm:gap-8">
        <Stat name="Waiting for approval" value={waiting} tone={waiting ? 'warn' : undefined} />
        <Stat name="Playing now" value={playing} tone={playing ? 'good' : undefined} />
        <Stat name="Ads sent" value={list.length} />
      </div>}
      {list.length > 0 && <section className="mx-auto max-w-[680px]">
        <Heading href="/campaigns">Your latest ads</Heading>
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
  const jobsToDo = (jobs.data ?? []).filter((j) => j.status === 'to_print' || j.status === 'printed' || (j.status === 'up' && j.canTakeDown));
  const rows = screens.data ?? [];
  const bookable = rows.filter((r) => r.listing && !r.listing.paused && r.permitStatus === 'valid').length;
  const waitingWork = rows.filter((r) => !(r.listing && !r.listing.paused && r.permitStatus === 'valid'));
  const active = (bookings.data ?? []).filter((b) => b.status !== 'released').length;
  const first = session?.name ? session.name.split(' ')[0] : '';
  return <Page bare testId="owner-home" title={`Welcome${first ? `, ${first}` : ''}`}>
    <Greeting title={`Good to see you${first ? `, ${first}` : ''}`} text={rows.length ? 'Brands pay before their ad plays. You get paid after each booking.' : 'Add the place, size, permit and a daily price.'}>
      <div className="mt-7 flex flex-wrap justify-center gap-2">
        <Link href="/listings" className={primary} data-testid="button-home-add-screen"><Monitor size={15} /> {rows.length ? 'Add or edit screens' : 'Add a screen'}</Link>
        {rows.length > 0 && <Link href="/earnings" className={quiet}><Wallet size={15} /> Bookings and money</Link>}
      </div>
    </Greeting>
    <Problem text={screens.error || money.error || bookings.error} onRetry={() => Promise.all([screens.refresh(), money.refresh(), bookings.refresh()])} />
    {!screens.data ? (screens.error ? null : <Loading />) : <>
      <NeedsYou empty={rows.length ? 'All your screens are open for booking.' : 'Add a screen above to start.'}>
        {jobsToDo.length > 0 && <Todo key="print-jobs" href="/print-jobs" title={`${jobsToDo.length} ${jobsToDo.length === 1 ? 'poster' : 'posters'} to print or put up`} text={`First by ${day(jobsToDo.map((j) => j.data.from).sort()[0]!)}. Add a photo when it's up.`} action="Open" />}
        {waitingWork.slice(0, 5).map((r) => <Todo key={r.screenId} href="/listings" title={r.name} tone={r.permitStatus !== 'valid' && r.permitStatus !== 'pending' ? 'bad' : undefined}
          text={!r.listing ? 'Set a daily price.' : r.listing.paused ? 'Paused.' : r.permitStatus === 'pending' ? 'Permit being checked.' : 'Fix the permit.'} action="Open" />)}
      </NeedsYou>
      {rows.length > 0 && <div className="mx-auto grid max-w-[760px] grid-cols-2 gap-4 sm:grid-cols-4 sm:gap-8">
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
  if (s.status === 'approved' && (started || paid)) return <p className="text-[14px] text-muted-foreground"data-testid="cancel-not-here">{paid ? 'It is paid, so our team cancels and refunds it.' : 'It has started, so our team stops it.'} <Link href="/help" className="font-semibold text-primary">Ask from Help</Link>.</p>;
  const cancel = async () => {
    setBusy(true); setProblem('');
    try { await cancelAd(s.id); setAsking(false); await onDone(); } catch (error) { setProblem(error instanceof Error ? error.message : 'Could not cancel'); } finally { setBusy(false); }
  };
  return <section className={card} data-testid="cancel-ad">
    {!asking ? <button className={quiet} onClick={() => setAsking(true)} data-testid="button-cancel-ad">Cancel this ad</button> : <>
      <p className="text-[13px]"><b>Cancel "{s.data.title}"?</b> {s.status === 'approved' ? 'The invoice is cancelled. You pay nothing.' : 'The screens are released. You pay nothing.'} This can't be undone.</p>
      <div className="mt-3 flex flex-wrap gap-2"><button className={`${primary} bg-destructive`} disabled={busy} onClick={cancel} data-testid="button-confirm-cancel">{busy ? 'Cancelling…' : 'Yes, cancel it'}</button><button className={quiet} disabled={busy} onClick={() => setAsking(false)}>Keep it</button></div>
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
      .catch((error) => { if (live) { setPrice(null); setPriceProblem(error instanceof Error ? error.message : 'No price for these dates'); } });
    return () => { live = false; };
  }, [open, from, to, datesOk, s.data.screens, s.data.dailyHours]);

  const send = async () => {
    setBusy(true); setProblem('');
    try {
      const result = await repeatAd(s.id, { validFrom: startOf(from), validTo: endOf(to) });
      setSent({ id: result.submission.id, leftOut: result.leftOut.map((screen) => screen.name) });
    } catch (error) { setProblem(error instanceof Error ? error.message : 'Could not book it again'); } finally { setBusy(false); }
  };

  if (sent) return <section className={card} data-testid="book-again-sent">
    <p className="text-[15px] font-semibold">Sent for review.</p>
    <p className="mt-1 text-[14px] text-muted-foreground">The regulator checks it like any ad. Once it's approved, pay the bill and it starts playing on {day(startOf(from))}.{sent.leftOut.length ? ` Left out because they can't be booked now: ${sent.leftOut.join(', ')}.` : ''}</p>
    <button className={`${primary} mt-3`} onClick={async () => { const id = sent.id; await onDone(); setSent(null); setOpen(false); navigate(`/campaigns/${id}`); }} data-testid="button-open-repeat">Open the new ad</button>
  </section>;

  if (!open) return <button className={quiet} onClick={() => setOpen(true)} data-testid="button-book-again"><Repeat size={14} /> Book again</button>;

  return <section className={card} data-testid="book-again">
    <b className="text-[15px]">Book "{s.data.title}" again</b>
    <p className="mt-1 text-[14px] text-muted-foreground">Same file, words and {s.data.screens.length === 1 ? 'screen' : `${s.data.screens.length} screens`}{s.data.dailyHours ? `, ${s.data.dailyHours.start} to ${s.data.dailyHours.end} each day` : ''}. Pick the new dates.</p>
    <div className="mt-3 grid gap-3 sm:max-w-[420px] sm:grid-cols-2">
      <label className="grid gap-1 text-[13px] font-semibold">Starts<input type="date" className={field} value={from} min={dayInput(new Date())} onChange={(e) => setFrom(e.target.value)} data-testid="input-repeat-from" /></label>
      <label className="grid gap-1 text-[13px] font-semibold">Ends<input type="date" className={field} value={to} min={from} onChange={(e) => setTo(e.target.value)} data-testid="input-repeat-to" /></label>
    </div>
    {!datesOk && <p className="mt-2 text-[13px] text-destructive">The end date is before the start date.</p>}
    {price && <p className="mt-3 text-[14px]" data-testid="repeat-price"><b>{aed(price.totalAed, price.currency)}</b> <span className="text-muted-foreground">for {price.days} {price.days === 1 ? 'day' : 'days'}, with fees and VAT. You pay once it's approved, before it plays.</span></p>}
    {priceProblem && <p className="mt-3 text-[13px] text-muted-foreground">{priceProblem}</p>}
    <div className="mt-4 flex flex-wrap gap-2">
      <button className={primary} disabled={busy || !datesOk} onClick={send} data-testid="button-send-repeat"><Send size={14} /> {busy ? 'Sending…' : 'Send for review'}</button>
      <button className={quiet} disabled={busy} onClick={() => setOpen(false)}>Not now</button>
    </div>
    <Problem text={problem} />
  </section>;
}
