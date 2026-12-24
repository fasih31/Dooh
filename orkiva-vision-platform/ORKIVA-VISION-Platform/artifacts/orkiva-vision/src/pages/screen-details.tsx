import { useEffect, useState } from 'react';
import { CalendarClock, Clock3, Image as ImageIcon, Maximize2, MonitorUp, Radio, ShieldAlert, ShieldCheck, Sparkles, Store, Users } from 'lucide-react';
import { aed, aiLearning, audienceWords, isPrinted, percentText, quote, vatLabel, views, countryName, type AudienceSource, type Country, type Quote, type ScreenDetails } from '@/lib/market-client';
import { siteLang, t, tf } from '@/lib/site-lang';
import { placeList, placeName } from '@/lib/place-names';
import { dateRangeText } from '@/lib/screen-filters';
import { ScreenSheet, SheetRow, SheetSection, type SheetChip, type SheetFact } from '@/components/screen-sheet';
import { ScreenMediaView } from '@/components/screen-media';
import { ScreenScene } from '@/components/motion';
import { apiUrl } from '@/lib/api-url';
import { FreeDaysCalendar } from '@/pages/market-extras';
import { daysCounted, screensCounted } from '@/pages/market';

/** What the signed-in details need about a screen; the Screen map and Book screens each fill it from their own list. */
export type SheetScreen = {
  id: string; name: string; nameAr?: string | null; area: string; areaAr?: string | null; venue: string; venueAr?: string | null; owner: string;
  country?: Country; currency?: string; dailyAed: number | null; slots: number | null; freeSlots?: number | null;
  details?: ScreenDetails; photos?: string[]; photo?: string | null; videoUrl?: string | null;
  dailyViews: number; audienceSource: AudienceSource; cpmAed: number | null;
  permitStatus?: string; online?: boolean; paused?: boolean; bookable?: boolean; pinned?: boolean; mine?: boolean;
};

/** Dates as the filter bar keeps them (YYYY-MM-DD) or as the booking form keeps them (local date and time). */
export type SheetDates = { from: string; to: string; kind: 'day' | 'local'; hours?: { start: string; end: string } };

const OFFSET: Record<string, string> = { AE: '+04:00', SA: '+03:00' };
const isoOf = (value: string, kind: SheetDates['kind'], end: boolean, country = 'AE') =>
  kind === 'local' ? new Date(value).toISOString() : new Date(`${value}T${end ? '23:59:00' : '00:00:00'}${OFFSET[country] ?? '+04:00'}`).toISOString();
const dayOf = (value: string) => value.slice(0, 10);

/** Brand-facing lines on what past bookings said about a screen, loaded once and shared by every sheet. */
let trackLines: Promise<Map<string, string>> | null = null;
function loadTrack(): Promise<Map<string, string>> {
  trackLines ??= aiLearning().then((r) => new Map(r.space === 'brands' ? r.screens.map((s) => [s.id, s.line] as const) : [])).catch(() => new Map());
  return trackLines;
}

const permitText: Record<string, string> = { expired: 'Permit expired', missing: 'Permit missing', unchecked: 'Permit unchecked', refused: 'Permit refused' };

export function BrandScreenSheet({ screen, all, dates, showPrice, showFreeDays }: {
  screen: SheetScreen;
  /** The screens this person can see, for the owner's count. */
  all: SheetScreen[];
  dates: SheetDates | null;
  showPrice: boolean;
  showFreeDays: boolean;
}) {
  const s = screen;
  const d = s.details;
  const printed = isPrinted(d);
  const name = placeName(s.name, s.nameAr);
  const [price, setPrice] = useState<Quote | null>(null);
  const [priceProblem, setPriceProblem] = useState('');
  const [track, setTrack] = useState<string | null>(null);
  const datesKey = dates ? `${dates.from}|${dates.to}|${dates.hours?.start ?? ''}|${dates.hours?.end ?? ''}` : '';
  useEffect(() => {
    setPrice(null); setPriceProblem('');
    if (!showPrice || !dates || s.dailyAed === null || !dates.from || !dates.to) return undefined;
    let live = true;
    const hours = !printed && dates.hours?.start && dates.hours?.end ? dates.hours : undefined;
    quote({ screens: [s.id], validFrom: isoOf(dates.from, dates.kind, false, s.country), validTo: isoOf(dates.to, dates.kind, true, s.country), ...(hours ? { dailyHours: hours } : {}) })
      .then((next) => { if (live) setPrice(next); })
      .catch((problem) => { if (live) setPriceProblem(problem instanceof Error ? problem.message : t('Could not price this booking')); });
    return () => { live = false; };
  }, [s.id, datesKey, showPrice]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let live = true; setTrack(null); loadTrack().then((m) => { if (live) setTrack(m.get(s.id) ?? null); }); return () => { live = false; }; }, [s.id]);

  const permitOk = (s.permitStatus ?? 'valid') === 'valid';
  const chips: SheetChip[] = [
    permitOk ? { icon: ShieldCheck, text: t('Permit checked'), tone: 'good', testId: 'sheet-permit' } : { icon: ShieldAlert, text: t(permitText[s.permitStatus ?? ''] ?? 'Permit problem'), tone: 'bad', testId: 'sheet-permit' },
    ...(s.online === undefined ? [] : [s.online ? { icon: Radio, text: t('Online now'), tone: 'good' as const } : { icon: Radio, text: t('Offline'), tone: 'warn' as const }]),
    ...(s.paused ? [{ text: t('Not taking bookings'), tone: 'warn' as const }] : []),
    { icon: printed ? ImageIcon : MonitorUp, text: t(printed ? 'Printed billboard' : 'Digital screen') },
  ];
  const source = t(audienceWords[s.audienceSource]);
  const facts: SheetFact[] = [
    { icon: Users, label: t(s.audienceSource === 'counter' ? 'People a day (counted)' : 'People a day (estimate)'), value: views(s.dailyViews), title: source, testId: 'sheet-people' },
    ...(d?.widthM && d?.heightM ? [{ icon: Maximize2, label: t('Size'), value: tf('{w} × {h} m', { w: `\u2066${d.widthM}`, h: `${d.heightM}\u2069` }) }] : []),
    ...(!printed && (d?.orientation || /\d/.test(d?.resolution ?? '')) ? [{ icon: MonitorUp, label: t('Screen'), value: <>{d?.orientation ? t(d.orientation === 'portrait' ? 'Portrait' : 'Landscape') : ''}{d?.orientation && /\d/.test(d?.resolution ?? '') ? ' · ' : ''}{/\d/.test(d?.resolution ?? '') ? <bdi dir="ltr">{d!.resolution.replace(/x/i, ' × ')}</bdi> : null}</> }] : []),
    ...(!printed && d?.spotSeconds && s.slots ? [{ icon: Clock3, label: t('Ad length'), value: tf('{seconds} s, {slots} slots', { seconds: d.spotSeconds, slots: s.slots }) }] : []),
    ...(printed ? [{ icon: CalendarClock, label: t('Shortest booking'), value: daysCounted(d?.minDays ?? 7) }] : []),
    ...(d?.openHours ? [{ icon: Clock3, label: t('Open hours'), value: tf('{from} to {to}', { from: d.openHours.start, to: d.openHours.end }) }] : []),
    ...(!printed && typeof s.freeSlots === 'number' && s.slots ? [{ icon: CalendarClock, label: t('Free today'), value: s.freeSlots ? tf('{free} of {total} slots', { free: s.freeSlots, total: String(s.slots) }) : t('Full today'), testId: 'sheet-free-today' }] : []),
  ];

  // In the reader's language, as describeScreen does: on Arabic pages the owner's Arabic address, else only the parts ORKIVA knows in Arabic.
  const place = !d ? '' : siteLang() === 'ar'
    ? (d.addressAr?.trim() || [d.building, d.street].map((part) => (part ? placeName(part) : '')).filter((part) => /[\u0621-\u064A]/.test(part)).join('، '))
    : [d.building, d.street].filter(Boolean).join(', ');
  const fromOwner = all.filter((row) => row.owner === s.owner).length;
  const currency = s.currency;
  const priceBlock = showPrice && s.dailyAed !== null ? <SheetSection title={t('Price')} tone="price" testId="sheet-price">
      <p className="ssh-big"><b>{aed(s.dailyAed, currency)}</b> <span>{t('a day per screen, before the ORKIVA fee and VAT')}</span></p>
      {printed && d?.printAed ? <p className="ssh-note">{tf('Plus {amount} once for printing and putting up.', { amount: aed(d.printAed, currency) })}</p> : null}
      {dates && price ? <div className="ssh-rows" data-testid="sheet-quote">
        <p className="ssh-note">{tf('For your dates: {dates}', { dates: dateRangeText(dayOf(isoLocalDay(dates.from)), dayOf(isoLocalDay(dates.to))) })}</p>
        <SheetRow label={tf('{days} of play on {screens}', { days: daysCounted(price.days), screens: screensCounted(1) })} value={aed(price.subtotalAed, price.currency)} />
        {price.serviceFeeAed > 0 && <SheetRow label={tf('ORKIVA service fee {pct}', { pct: percentText(price.brandFeeRate) })} value={aed(price.serviceFeeAed, price.currency)} />}
        <SheetRow label={<>{t(vatLabel(price.vatRate))}{price.country && price.country !== 'AE' ? ` (${t(countryName(price.country))})` : ''}</>} value={aed(price.vatAed, price.currency)} />
        <SheetRow strong label={t('Total, with fee and VAT')} value={aed(price.totalAed, price.currency)} testId="sheet-total" />
      </div> : dates && priceProblem ? <p className="ssh-note" role="status">{t(priceProblem)}</p>
        : dates ? <p className="ssh-note">{t('Working out the total for your dates.')}</p>
          : <p className="ssh-note">{t('Pick dates in the filters to see the total with the fee and VAT.')}</p>}
    </SheetSection> : null;
  const sections = [
    <SheetSection key="free" title={t("When it's free")} testId="sheet-free">
      <p className="ssh-note">{!permitOk ? t('Not bookable until the permit is fixed.') : s.paused ? t('The owner has paused bookings.') : printed ? tf('Shows your poster all day, for at least {days}.', { days: daysCounted(d?.minDays ?? 7) }) : typeof s.freeSlots === 'number' && s.slots ? (s.freeSlots ? tf('{free} of {total} slots free today.', { free: s.freeSlots, total: String(s.slots) }) : t('Full today. Other days may be free.')) : t('See the days below.')}</p>
      {showFreeDays && permitOk && !s.paused ? <FreeDaysCalendar screens={[s.id]} start={dates ? dayOf(isoLocalDay(dates.from)) : undefined} /> : null}
    </SheetSection>,
    <SheetSection key="owner" title={t('Screen owner')} testId="sheet-owner">
      <div className="ssh-owner">
        <span className="ssh-avatar" aria-hidden>{(s.owner.trim()[0] ?? '?').toUpperCase()}</span>
        <div className="min-w-0">
          <p className="ssh-owner-name"><bdi>{s.owner}</bdi></p>
          {fromOwner > 0 && <p className="ssh-note">{fromOwner === 1 ? t('1 screen from this owner on this list') : tf('{n} screens from this owner on this list', { n: fromOwner })}</p>}
        </div>
      </div>
      <ul className="ssh-list">
        {track ? <li data-testid="sheet-track"><Sparkles size={14} aria-hidden /> <span>{t(track)}</span></li>
          : <li><Store size={14} aria-hidden /> <span>{t('No past results to show yet for this screen.')}</span></li>}
      </ul>
    </SheetSection>,
    <SheetSection key="more" title={t('Details')} testId="sheet-more">
      <ul className="ssh-list">
        <li><Users size={14} aria-hidden /> <span>{s.cpmAed !== null ? tf('Estimated {n} views a day ({source}), so {price} per 1000 estimated views for one ad slot.', { n: views(s.dailyViews), source, price: aed(s.cpmAed, currency) }) : tf('Estimated {n} views a day ({source}).', { n: views(s.dailyViews), source })}</span></li>
        {s.pinned === false && <li><Store size={14} aria-hidden /> <span>{tf("Shown at the centre of {area}; the owner hasn't pinned the exact spot.", { area: placeName(s.area, s.areaAr) })}</span></li>}
      </ul>
    </SheetSection>,
  ];
  return <ScreenSheet testId="brand-screen-sheet"
    media={<ScreenMediaView photos={s.photos ?? (s.photo ? [s.photo] : [])} videoUrl={s.videoUrl} name={name}
      fallback={s.photo ? <img src={apiUrl(s.photo)} alt="" /> : <ScreenScene id={s.id} venue={s.venue} resolution={d?.resolution} orientation={d?.orientation ?? undefined} label={tf('Preview of {name}', { name })} />} />}
    place={placeList([placeName(s.area, s.areaAr), t(s.venue)])} address={place || undefined}
    chips={chips} facts={facts} price={priceBlock} sections={sections} />;
}

/** The booking form's local date and time, as the day it falls on. */
function isoLocalDay(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
