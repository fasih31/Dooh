import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Loader2 } from 'lucide-react';
import { aed, aiLabel, aiLearning, COUNTRIES, hourlyPricing, listListings, type Country, type HourPrice, type ListingRow, type Pricing } from '@/lib/market-client';
import { card, field, label, Loading, Page, primary, Problem, Stat, useLoad } from '@/components/app-ui';
import { Fold } from '@/components/fold';
import { ChosenRow, mainButton, Row, Rows, SearchBox, Sheet, Tile } from '@/components/rows';
import { placeKind, THINGS } from '@/lib/kinds';
import { counted } from '@/lib/counted';
import { placeLine, placeName } from '@/lib/place-names';
import { t, tf } from '@/lib/site-lang';

/** Suggested prices: pick a screen and its suggestion is there, next to the price it has now. Only the owner changes a price. */

type Facts = { category: string; location: string; footfall: number; resolution: string };
const CATEGORIES = ['Retail / Indoor', 'Mall', 'Transit / Metro', 'Airport', 'Office / Business', 'Fitness / Gym', 'Luxury / Premium', 'Outdoor / Roadside'];
const RESOLUTIONS = ['1920x1080', '3840x2160', '1080x1920'];
const EMPTY: Facts = { category: 'Retail / Indoor', location: '', footfall: 15000, resolution: '1920x1080' };

/** What is already known about a listed screen, so nobody types it again. */
function factsOf(row: ListingRow): Facts {
  const venue = (row.venue || '').toLowerCase();
  const category = /airport/.test(venue) ? 'Airport' : /metro|transit/.test(venue) ? 'Transit / Metro' : /mall/.test(venue) ? 'Mall' : /office/.test(venue) ? 'Office / Business' : /road|outdoor|plaza/.test(venue) ? 'Outdoor / Roadside' : 'Retail / Indoor';
  return { category, location: row.area, footfall: row.reach?.dailyViews || EMPTY.footfall, resolution: row.listing?.details?.resolution || EMPTY.resolution };
}
/** Only screens with a price and an audience have anything to compare. */
const hasData = (row: ListingRow) => Boolean(row.listing && row.listing.dailyAed > 0 && row.reach?.dailyViews > 0);
const hourText = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

function HourBars({ title, hours, currency }: { title: string; hours: HourPrice[]; currency: string }) {
  const [picked, setPicked] = useState<number | null>(null);
  const shown = hours.find((h) => h.hour === picked);
  const max = Math.max(...hours.map((h) => h.cpm), 1);
  const tone = { peak: 'bg-primary', normal: 'bg-primary/55', quiet: 'bg-primary/25' } as const;
  return <div>
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 text-[15px]"><span className="font-medium">{title}</span><span className="text-muted-foreground" role="status">{shown ? <bdi dir="ltr">{`${hourText(shown.hour)} · ${currency} ${shown.cpm.toFixed(2)}`}</bdi> : t('Tap a bar for its price')}</span></div>
    <div className="flex h-32 items-end gap-[3px]">{hours.map((h) => <button key={h.hour} type="button" data-tap="small" aria-pressed={picked === h.hour} aria-label={`${hourText(h.hour)}, ${currency} ${h.cpm.toFixed(2)}`} onClick={() => setPicked(h.hour)} onMouseEnter={() => setPicked(h.hour)} className="flex h-full min-w-0 flex-1 items-end">
      <span className={`${tone[h.band]} block w-full rounded-t ${picked === h.hour ? 'ring-2 ring-foreground' : ''}`} style={{ height: `${Math.max(6, (h.cpm / max) * 120)}px` }} />
    </button>)}</div>
    <div className="mt-1 flex justify-between text-[13px] text-muted-foreground" aria-hidden><span>00:00</span><span>12:00</span><span>23:00</span></div>
  </div>;
}

/** Where the suggestion comes from, in one line. The full sum is in the fold below it. */
function reasonFor({ floor }: Pricing): string {
  // The server lists six screens at most, so a full list means "six or more" and no count is given.
  const n = floor.comparables.length;
  if (floor.basis === 'same area and type') return n && n < 6 ? counted(n, { one: 'From 1 similar screen in the same area.', two: 'From 2 similar screens in the same area.', few: 'From {n} similar screens in the same area. 3 to 10', many: 'From {n} similar screens in the same area.' }) : t('From similar screens in the same area.');
  if (floor.basis === 'same type') return n && n < 6 ? counted(n, { one: 'From 1 screen of the same type.', two: 'From 2 screens of the same type.', few: 'From {n} screens of the same type. 3 to 10', many: 'From {n} screens of the same type.' }) : t('From screens of the same type.');
  return t('From other screens in the country, because few are like this one.');
}

/** What this screen's own past bookings say, when there are any. Nothing counted yet, nothing shown. */
function PastBookings({ screenId }: { screenId: string }) {
  const learning = useLoad(() => aiLearning(screenId).catch(() => null), [screenId], { clear: true });
  const data = learning.data;
  const screen = data && data.space !== 'brands' ? data.screens?.find((row) => row.id === screenId) : undefined;
  if (!data || !screen || screen.confidence === 'none' || !screen.lessons.length) return null;
  return <Fold className="border-t border-border" title={t('What past bookings show')} testId="learned">
    <ul className="space-y-1 text-[15px]">{screen.lessons.map((lesson) => <li key={lesson}>{lesson}</li>)}</ul>
    <p className="mt-2 text-[13px] text-muted-foreground">{tf('From the last {n} days of bookings and plays', { n: data.windowDays })}</p>
  </Fold>;
}

export function PricingAiPage() {
  const uid = useId();
  const listings = useLoad(() => listListings().then((r) => r.screens.filter(hasData)));
  const screens = listings.data ?? [];
  const [screenId, setScreenId] = useState('');
  const [form, setForm] = useState<Facts>(EMPTY);
  // A screen that isn't listed yet has no country of its own, so the owner says it.
  const [country, setCountry] = useState<Country>('AE');
  const [result, setResult] = useState<Pricing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [choosing, setChoosing] = useState(false);
  const [search, setSearch] = useState('');
  const turn = useRef(0);
  const run = async (facts: Facts, id: string) => {
    // Only the newest question counts: another screen picked meanwhile never gets this one's answer.
    const mine = ++turn.current;
    setBusy(true); setError(''); setResult(null);
    try { const next = await hourlyPricing({ ...facts, ...(id ? { screenId: id } : { country }) }); if (mine === turn.current) setResult(next); }
    catch (problem) { if (mine === turn.current) setError(t(problem instanceof Error ? problem.message : 'Pricing failed')); }
    finally { if (mine === turn.current) setBusy(false); }
  };
  const pick = (row: ListingRow | undefined) => {
    setScreenId(row?.screenId ?? '');
    if (row) { const facts = factsOf(row); setForm(facts); void run(facts, row.screenId); }
    else { turn.current += 1; setForm(EMPTY); setResult(null); setBusy(false); setError(''); }
  };
  // "Suggest a price" on a screen opens with that screen; otherwise start from the owner's newest one.
  const [asked] = useState(() => new URLSearchParams(window.location.search).get('screen') ?? '');
  useEffect(() => {
    if (!listings.data?.length) return;
    pick(listings.data.find((row) => row.screenId === asked) ?? listings.data[listings.data.length - 1]);
  }, [listings.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const row = screens.find((s) => s.screenId === screenId);
  const listing = row?.listing ?? null;
  const currency = result?.currency ?? 'AED';
  const fair = result?.floor.suggestedCpm ?? 0;
  const compared = fair > 0 && result?.floor.basis !== 'own price';
  // The same sum the server does when a screen is priced by views: one ad's share of the day's audience.
  const perDay = fair ? Math.max(10, Math.round((fair * form.footfall) / Math.max(1, listing?.slots ?? 1) / 1000)) : 0;
  const byViews = listing?.audience?.cpmAed != null;
  const perThousand = tf('{amount} per 1,000 views', { amount: `${currency} ${fair.toFixed(2)}` });
  const suggested = byViews || !listing ? perThousand : tf('{amount} a day', { amount: aed(perDay, currency) });
  const current = !listing ? '' : byViews ? tf('{amount} per 1,000 views', { amount: `${currency} ${listing.audience!.cpmAed!.toFixed(2)}` }) : tf('{amount} a day', { amount: aed(listing.dailyAed, currency) });
  const fridayOff = result?.weekendDays?.includes(5) ?? false;
  const set = <K extends keyof Facts>(key: K, value: Facts[K]) => setForm((now) => ({ ...now, [key]: value }));
  const hint = result?.priceHint && result.priceHint.kind !== 'wait' ? result.priceHint.text : '';

  const factsForm = <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void run(form, screenId); }}>
    {!screenId && <div className="sm:col-span-2"><label className={label} htmlFor={`${uid}-country`}>{t('Country')}</label><select id={`${uid}-country`} className={field} value={country} onChange={(e) => setCountry(e.target.value as Country)} data-testid="select-pricing-country">{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{t(c.name)}</option>)}</select></div>}
    <div><label htmlFor={`${uid}-type`} className={label}>{t('Type of place')}</label><select id={`${uid}-type`} className={field} value={form.category} onChange={(e) => set('category', e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}</select></div>
    <div><label htmlFor={`${uid}-area`} className={label}>{t('Area')}</label><input id={`${uid}-area`} className={field} value={form.location} onChange={(e) => set('location', e.target.value)} maxLength={80} required /></div>
    <div><label htmlFor={`${uid}-people`} className={label}>{t('People per day')}</label><input id={`${uid}-people`} type="number" inputMode="numeric" min={0} className={field} value={form.footfall} onChange={(e) => set('footfall', Number(e.target.value))} /></div>
    <div><label htmlFor={`${uid}-size`} className={label}>{t('Resolution')}</label><select id={`${uid}-size`} className={field} value={form.resolution} onChange={(e) => set('resolution', e.target.value)}>{[...new Set([form.resolution, ...RESOLUTIONS])].map((r) => <option key={r}>{r}</option>)}</select></div>
    <div className="sm:col-span-2"><button className={screenId ? 'inline-flex min-h-[44px] items-center gap-2 text-[15px] font-medium text-accent hover:underline disabled:opacity-60' : primary} disabled={busy || !form.location.trim()} data-testid="button-price">{busy && <Loader2 size={14} className="animate-spin" aria-hidden />}{screenId ? t('Suggest again') : t('Suggest a price')}</button></div>
  </form>;

  const wanted = search.trim().toLowerCase();
  const found = wanted ? screens.filter((s) => [s.name, s.nameAr, s.area, s.areaAr].some((text) => text?.toLowerCase().includes(wanted))) : screens;
  const choose = (next: ListingRow | undefined) => { setChoosing(false); setSearch(''); pick(next); };

  return <Page testId="pricing-ai" title={t('Suggested prices')}>
    <Problem text={listings.error} onRetry={listings.refresh} />
    {!listings.data && !listings.error ? <Loading /> : <>
      {screens.length > 0 && <ChosenRow kind={row ? placeKind(row.venue, row.name) : THINGS.screen} title={row ? placeName(row.name, row.nameAr) : t('A new screen, not listed yet')} line={row ? placeLine([row.area, row.areaAr], [row.venue, row.venueAr]) : undefined} onChange={() => setChoosing(true)} testId="select-pricing-screen" />}
      <section className={`${card} space-y-5`}>
      {!screenId && factsForm}
      {busy && <Loading />}
      <Problem text={error} onRetry={() => run(form, screenId)} />
      {result && <div className="space-y-5" data-testid="pricing-result">
        {compared ? <>
          <div>
            <h2 className="text-[15px] font-medium text-muted-foreground">{t('Suggested')}</h2>
            <p className="mt-1 text-[30px] font-semibold leading-tight tracking-[-.03em] tabular-nums [overflow-wrap:anywhere] sm:text-[36px]">{suggested}</p>
            {listing && <p className="mt-2 text-[16px]">{t('Your price now')}: <span className="font-semibold tabular-nums">{current}</span></p>}
            <p className="mt-1 text-[15px] leading-6 text-muted-foreground" data-testid="pricing-reason">{reasonFor(result)}</p>
          </div>
          {screenId ? <div className="space-y-2" data-testid="pricing-use">
            <Link href={`/listings?screen=${encodeURIComponent(screenId)}${byViews ? `&views-price=${fair}` : `&day-price=${perDay}`}`} className={mainButton} data-testid="button-use-price">{t('Use this price')}</Link>
            <p className="text-[14px] text-muted-foreground">{t('It changes only when you save it on the next page.')}</p>
          </div> : <p className="text-[15px] text-muted-foreground">{t('Add the screen in Your screens first, then come back to use this price.')} <Link href="/listings" className="inline-flex min-h-[44px] items-center font-medium text-accent hover:underline">{t('Your screens')}</Link></p>}
        </> : <>
          {listing && <Stat name={t('Your price now')} value={current} />}
          <p className="text-[16px] leading-6" data-testid="pricing-reason">{t('There are too few similar screens in this country to suggest a price yet.')}</p>
        </>}
        {hint && <p className="text-[15px]" data-testid="pricing-hint">{hint}</p>}
        <div>
          {fair > 0 && <Fold className="border-t border-border" title={t('Price by hour')} testId="pricing-hours"><div className="space-y-5">
            <p className="text-[13px] text-muted-foreground">{t('For each 1,000 views. Darker bars are busier hours.')}</p>
            <HourBars title={fridayOff ? t('Sunday to Thursday') : t('Monday to Friday')} hours={result.weekday} currency={currency} />
            <HourBars title={fridayOff ? t('Friday and Saturday') : t('Saturday and Sunday')} hours={result.weekend} currency={currency} />
          </div></Fold>}
          {compared && <Fold className="border-t border-border" title={t('How this was worked out')}>
            <ul className="space-y-1 text-[15px]">{result.floor.adjustments.map((a) => <li key={a}>{a}</li>)}</ul>
            <p className="mt-2 text-[13px] text-muted-foreground">{result.note} {t(aiLabel(result.ai))}</p>
          </Fold>}
          {screenId && <PastBookings screenId={screenId} />}
          {screenId && <Fold className="border-t border-border" title={t('Change the facts used')}>{factsForm}</Fold>}
        </div>
      </div>}
    </section></>}
    {choosing && <Sheet title={t('Which screen?')} onClose={() => { setChoosing(false); setSearch(''); }} testId="pricing-screens">
      {screens.length > 8 && <SearchBox label={t('Find a screen')} value={search} onChange={setSearch} found={tf('Screens found: {n}', { n: found.length })} />}
      {found.length === 0 ? <p className="text-[15px] text-muted-foreground">{t('No screen matches. Try its name, its area or a shorter word.')}</p>
        : <Rows>{found.map((s) => <Row key={s.screenId} lead={<Tile kind={placeKind(s.venue, s.name)} />} title={placeName(s.name, s.nameAr)} line={placeLine([s.area, s.areaAr], [s.venue, s.venueAr])} onClick={() => choose(s)} current={s.screenId === screenId} />)}
          {!wanted && <Row lead={<Tile kind={THINGS.screen} />} title={t('A new screen, not listed yet')} onClick={() => choose(undefined)} current={!screenId} testId="pricing-new-screen" />}</Rows>}
    </Sheet>}
  </Page>;
}
