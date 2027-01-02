import { drawsMaps } from '@/lib/draws-maps';
import { lazy, memo, Suspense, useEffect, useId, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { primary, Problem, quiet, Segmented } from '@/components/app-ui';
import { Empty } from '@/components/rows';
import { PlacePhoto } from '@/components/booking/place-photo';
import { SavedToggle, SaveScreen } from '@/components/booking/save-screen';
import { keepTogether, screensCounted } from '@/components/booking/words';
import { NoResults, ScreenFilters } from '@/components/screen-filters';
import { CompactCard, DetailDialog } from '@/components/screen-results';
import { THINGS } from '@/lib/kinds';
import { aed, countryName, freeDays, isPrinted, NEARBY, views, type AudiencePackage, type BookableScreen, type Country } from '@/lib/market-client';
import { placeList, placeName } from '@/lib/place-names';
import { useSavedScreens } from '@/lib/saved-screens';
import { useBusyOnDates } from '@/lib/screen-filter-dates';
import { applyFilters, cityFor, cityWords, faceArea, type FilterItem, type FilterState } from '@/lib/screen-filters';
import { t, tf } from '@/lib/site-lang';
import { BrandScreenSheet, isOfflineScreen, OfflineFootNote, type SheetDates } from '@/pages/screen-details';

// The map's code is large, so it comes only when someone opens the map.
const ScreenResultsMap = lazy(() => import('@/components/screen-results-map'));
const NEAR_WORDS: Record<string, string> = Object.fromEntries(NEARBY);
const FIRST_SHOWN = 12;

type Free = Map<string, number | null> | null;

const rowList = 'm-0 list-none overflow-hidden rounded-xl border border-card-border bg-card p-0 max-lg:divide-y max-lg:divide-border lg:grid lg:grid-cols-2 lg:gap-3 lg:overflow-visible lg:rounded-none lg:border-0 lg:bg-transparent';
const rowBox = 'lg:overflow-hidden lg:rounded-xl lg:border lg:border-card-border lg:bg-card';
const mark = 'rounded-full bg-muted px-2 py-px text-[13px] font-medium text-foreground';

/** One screen in the list: its photo, name, place and price. A tap anywhere picks it; Details opens everything else about it. */
const PickRow = memo(function PickRow({ screen: s, on, free, onToggle, onDetails }: { screen: BookableScreen; on: boolean; free: number | null | undefined; onToggle: (id: string) => void; onDetails: (id: string) => void }) {
  const uid = useId();
  const name = placeName(s.name, s.nameAr);
  const printed = isPrinted(s.details);
  return <label htmlFor={uid} data-testid={`pick-${s.id}`} data-screen-id={s.id}
    className={`relative flex h-full min-h-[92px] cursor-pointer items-start gap-3 p-3 transition-colors focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring sm:p-4 ${on ? 'bg-accent/10' : 'hover:bg-muted/60'}`}>
    <PlacePhoto src={s.photos?.[0]} venue={s.venue} name={s.name} />
    {/* The label names its checkbox, so a tap on the row picks it while Details opens the rest. */}
    <input id={uid} type="checkbox" className="sr-only" checked={on} onChange={() => onToggle(s.id)} aria-label={tf('Pick the screen {name}', { name })} />
    <span className="min-w-0 flex-1">
      <span className="block text-[16px] font-semibold leading-[1.35] tracking-[-.01em] [overflow-wrap:anywhere]">{name}</span>
      <span className="mt-0.5 block text-[14px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{placeList([placeName(s.area, s.areaAr), t(s.venue)])}</span>
      <span className="hidden text-[14px] leading-5 text-muted-foreground sm:block">{keepTogether(tf('About {n} people a day (estimate)', { n: views(s.dailyViews) }))}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] leading-5">
        <span><b className="whitespace-nowrap font-semibold">{aed(s.dailyAed, s.currency)}</b> {t('a day')}{printed && s.details.printAed ? ` + ${tf('{amount} for printing', { amount: aed(s.details.printAed, s.currency) })}` : ''}</span>
        {s.sample && <span className={mark} data-testid={`sample-badge-${s.id}`}>{t('Sample')}</span>}
        {printed && <span className={mark} data-testid={`printed-badge-${s.id}`}>{t('Printed')}</span>}
        {typeof free === 'number' && <span className="text-[14px] text-muted-foreground">{free ? tf('{free} of {total} slots free', { free, total: String(s.slots) }) : t('Full today')}</span>}
        <button type="button" className="-my-3 -ms-1 inline-flex min-h-[44px] items-center px-1 text-[15px] font-semibold text-accent hover:underline" onClick={(event) => { event.preventDefault(); onDetails(s.id); }} aria-label={tf('See details of {name}', { name })} data-testid={`details-${s.id}`}>{t('Details')}</button>
      </span>
    </span>
    <span aria-hidden className={`flex w-[52px] shrink-0 flex-col items-center gap-1 pt-1 text-center text-[13px] font-semibold leading-4 ${on ? 'text-accent' : 'text-foreground'}`}>
      <span className={`grid h-9 w-9 place-items-center rounded-full border ${on ? 'border-accent bg-accent text-accent-foreground' : 'border-input bg-background'}`}>{on ? <Check size={20} strokeWidth={2.6} /> : <Plus size={20} />}</span>{on ? t('Picked') : t('Pick')}
    </span>
  </label>;
});

/** A grey row in the place of each screen while they load. */
const RowBones = () => <div className={rowList} role="status" aria-label={t('Loading…')}>{[0, 1, 2, 3].map((i) => <div key={i} className={`flex min-h-[92px] items-start gap-3 p-4 ${rowBox}`} aria-hidden><span className="h-16 w-16 shrink-0 rounded-xl bg-muted motion-safe:animate-pulse" /><span className="flex-1 space-y-2 pt-1"><span className="block h-4 w-3/4 rounded bg-muted motion-safe:animate-pulse" /><span className="block h-4 w-1/2 rounded bg-muted motion-safe:animate-pulse" /></span></div>)}</div>;

/**
 * Step 1, picking screens yourself: filters, then the same screens as a list or on a map.
 * The page loads only the screens. Audience groups and today's free slots come when More filters opens,
 * the map's code when the map opens, and free days once dates are set.
 */
export function PickStep({ screens, error, onRetry, picked, onToggle, onAdd, onClear, filters, onFilters, fixedCountry, pendingCountry, onPendingCountry, onSwitchCountry, packages, freeToday, onNeedMore, dates }: {
  screens: BookableScreen[] | null; error: string; onRetry: () => unknown;
  picked: string[]; onToggle: (id: string) => void; onAdd: (ids: string[], group?: AudiencePackage) => void; onClear: () => void;
  filters: FilterState; onFilters: Dispatch<SetStateAction<FilterState>>;
  /** The booking's country, once a screen is picked. */ fixedCountry: string | undefined;
  /** A country asked for while another country's screens are picked ('' is every country). */ pendingCountry: string | null; onPendingCountry: (code: string | null) => void; onSwitchCountry: (code: string) => void;
  packages: AudiencePackage[] | null; freeToday: Free; onNeedMore: () => void; dates: SheetDates | null;
}) {
  const all = useMemo(() => screens ?? [], [screens]);
  const [mode, setMode] = useState<'list' | 'map'>('list');
  const [detailId, setDetailId] = useState('');
  const [pinId, setPinId] = useState('');
  const [showAll, setShowAll] = useState(false);
  const saved = useSavedScreens();
  const [savedOnly, setSavedOnly] = useState(false);

  const items = useMemo(() => all.map((s, rank): FilterItem => {
    const city = cityFor({ area: s.area, name: s.name, latitude: s.latitude, longitude: s.longitude });
    return {
      id: s.id, rank, name: placeName(s.name, s.nameAr), lat: s.latitude, lng: s.longitude, country: s.country ?? 'AE', city, area: s.area, areaAr: s.areaAr, type: s.venue || undefined,
      search: [s.name, s.area, s.venue, s.owner, s.details?.building, s.details?.street, s.nameAr, s.areaAr, s.venueAr, s.details?.addressAr, ...cityWords(city)],
      nearby: s.details?.nearby, price: s.dailyAed, currency: s.currency ?? 'AED', shape: s.details?.orientation ?? null, format: s.details?.format ?? 'digital',
      areaM2: faceArea(s.details?.widthM, s.details?.heightM), freeSlots: freeToday?.get(s.id) ?? null, people: s.dailyViews,
    };
  }), [all, freeToday]);
  const freeOn = useBusyOnDates(freeDays, 'brand', useMemo(() => all.map((s) => s.id), [all]), filters.from, filters.to, true);
  const packageList = useMemo(() => (packages ?? []).filter((p) => p.screens.some((id) => all.some((s) => s.id === id))), [packages, all]);
  const packageMap = useMemo(() => (packages ? new Map(packages.map((p) => [p.id, p.screens])) : undefined), [packages]);
  const ctx = useMemo(() => ({ busy: freeOn.busy, packages: packageMap }), [freeOn.busy, packageMap]);
  // The screens every filter but the dates leaves, for the free days the date picker shades.
  const calendarIds = useMemo(() => applyFilters(items, { ...filters, from: '', to: '' }, { packages: packageMap }).map((item) => item.id), [items, filters, packageMap]);
  const matching = useMemo(() => {
    const byId = new Map(all.map((s) => [s.id, s]));
    return applyFilters(items, filters, ctx).map((item) => byId.get(item.id)!).filter((s) => !fixedCountry || (s.country ?? 'AE') === fixedCountry);
  }, [all, items, filters, ctx, fixedCountry]);
  const shown = useMemo(() => (savedOnly ? matching.filter((s) => saved.includes(s.id)) : matching), [matching, savedOnly, saved]);
  const savedCount = useMemo(() => all.filter((s) => saved.includes(s.id)).length, [all, saved]);
  const filterKey = JSON.stringify(filters) + savedOnly;
  useEffect(() => { setShowAll(false); setPinId(''); }, [filterKey]);
  const countries = new Set(shown.map((s) => s.country ?? 'AE'));
  const pin = shown.find((s) => s.id === pinId);
  const open = all.find((s) => s.id === detailId);

  const change = (next: FilterState) => {
    // One booking is for one country. Asking for another while screens are picked says so first, because it clears them.
    if (fixedCountry && next.country !== fixedCountry) { onPendingCountry(next.country); onFilters({ ...next, country: fixedCountry, city: filters.city, area: filters.area }); return; }
    onFilters(next);
  };

  return <section className="bk-pick space-y-3" data-testid="pick-yourself" data-mode={mode}>
    {all.length > 0 && <ScreenFilters items={items} state={filters} onChange={change} resultCount={shown.length}
      features={{ price: true, free: 'today', dates: 'check' }} packages={packageList} nearWords={NEAR_WORDS} datesNote={freeOn.note}
      freeDays={{ load: freeDays, scope: 'brand', screens: calendarIds }} onPanel={(panel) => { if (panel === 'more') onNeedMore(); }}
      searchPlaceholder={t('Search a city, place or screen')} testIds={{ root: 'send-ad-filters', search: 'input-screen-search' }}
      actions={<>
        <SavedToggle count={savedCount} on={savedOnly} onChange={setSavedOnly} />
        {drawsMaps() && <Segmented<'list' | 'map'> name={t('Show screens as')} value={mode} options={[['list', t('List')], ['map', t('Map')]] as const} onChange={setMode} testId="pick-view" />}
      </>} />}
    {pendingCountry !== null && fixedCountry && <div role="alert" className="ox-fade rounded-xl bg-amber-500/10 p-4 text-[15px] leading-6" data-testid="country-change">
      <p><b className="font-semibold">{tf('You picked {screens} in {country}.', { screens: screensCounted(picked.length), country: t(countryName(fixedCountry as Country)) })}</b>{' '}
        {pendingCountry ? tf('A booking is for one country, so showing {other} clears your picks.', { other: t(countryName(pendingCountry as Country)) }) : t('A booking is for one country, so only its screens show while they are picked.')}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primary} onClick={() => onSwitchCountry(pendingCountry)} data-testid="button-country-switch">
          {pendingCountry ? tf('Clear picks and show {other}', { other: t(countryName(pendingCountry as Country)) }) : t('Clear picks and show every country')}</button>
        <button type="button" className={quiet} onClick={() => onPendingCountry(null)} data-testid="button-country-keep">{tf('Keep {country}', { country: t(countryName(fixedCountry as Country)) })}</button>
      </div>
    </div>}
    <Problem text={error} onRetry={onRetry} />
    {!screens ? (error ? null : <RowBones />)
      : !all.length ? <Empty kind={THINGS.screen} title={t('No screens open yet')} line={t('New screens show here as soon as their owners open them for booking.')} />
      : !shown.length ? (savedOnly && matching.length
        ? <div role="status"><Empty kind={THINGS.screen} title={t('None of your saved screens match')}><button type="button" className={quiet} onClick={() => setSavedOnly(false)}>{t('Show every screen')}</button></Empty></div>
        : <NoResults items={items} state={filters} onChange={change} ctx={ctx} total={all.length} />)
      : mode === 'map' ? <div className="sfl is-phone-map is-docked" data-testid="pick-map">
        <div className="sfl-map">
          <Suspense fallback={<div className="sfl-off">{t('Loading the map')}</div>}>
            <ScreenResultsMap sites={shown.map((s) => ({ id: s.id, name: placeName(s.name, s.nameAr), latitude: s.latitude, longitude: s.longitude, colour: picked.includes(s.id) ? '#6a4dff' : '#10b981' }))}
              selectedId={pinId} onSelect={setPinId} onArea={(box) => change({ ...filters, box })} fitKey={JSON.stringify({ ...filters, box: '', sort: '' })}
              label={t('Map of the screens')} dark={typeof document !== 'undefined' && document.documentElement.classList.contains('dark')} />
          </Suspense>
          {pin && <div className="sfl-mapcard" key={pin.id}>
            <CompactCard screenId={pin.id} name={placeName(pin.name, pin.nameAr)} active picked={picked.includes(pin.id)} flag={pin.sample ? t('Sample') : undefined}
              media={<PlacePhoto src={pin.photos?.[0]} venue={pin.venue} name={pin.name} className="" />}
              onDetails={() => setDetailId(pin.id)} detailsLabel={tf('See details of {name}', { name: placeName(pin.name, pin.nameAr) })}
              place={placeList([placeName(pin.area, pin.areaAr), t(pin.venue)])} facts={[]}
              price={<>{aed(pin.dailyAed, pin.currency)} <small>{t('a day')}</small></>}
              actions={<>
                <button type="button" className="sfc-pin" onClick={() => setPinId('')} aria-label={t('Close')} data-testid="button-close-map-screen"><X size={17} aria-hidden /></button>
                <button type="button" className={`sfc-book${picked.includes(pin.id) ? '' : ' is-quiet'}`} aria-pressed={picked.includes(pin.id)} onClick={() => onToggle(pin.id)} data-testid={`map-pick-${pin.id}`}>{picked.includes(pin.id) ? <><Check size={16} aria-hidden /> {t('Picked')}</> : <><Plus size={16} aria-hidden /> {t('Pick')}</>}</button>
              </>} />
          </div>}
        </div>
      </div>
      : <ul className={rowList} key={filterKey} data-testid="screen-picker">
        {shown.slice(0, showAll ? shown.length : FIRST_SHOWN).map((s) => <li key={s.id} className={`${rowBox} ${picked.includes(s.id) ? 'lg:!border-accent lg:ring-1 lg:ring-accent' : ''}`}><PickRow screen={s} on={picked.includes(s.id)} free={freeToday?.get(s.id)} onToggle={onToggle} onDetails={setDetailId} /></li>)}
      </ul>}
    {shown.length > 0 && <div className="flex flex-wrap items-center gap-x-4">
      {mode === 'list' && shown.length > FIRST_SHOWN && !showAll && <button type="button" className={`${quiet} max-sm:w-full`} onClick={() => setShowAll(true)}>{tf('Show all {n} screens', { n: shown.length })}</button>}
      {shown.length > 1 && countries.size === 1 && shown.some((s) => !picked.includes(s.id)) && <button type="button" className="inline-flex min-h-[44px] items-center text-[15px] font-semibold text-accent" onClick={() => onAdd(shown.map((s) => s.id), packageList.find((p) => p.id === filters.pkg))} data-testid="button-pick-all">{tf('Pick all {n} shown', { n: shown.length })}</button>}
      {picked.length > 0 && <button type="button" className="inline-flex min-h-[44px] items-center text-[15px] text-muted-foreground hover:text-foreground" onClick={onClear} data-testid="button-clear-picks">{t('Clear picks')}</button>}
    </div>}
    {open && <DetailDialog open onClose={() => setDetailId('')} title={placeName(open.name, open.nameAr)} testId="screen-detail"
      foot={<div className="ssh-foot-wrap">
        {isOfflineScreen(open) && <OfflineFootNote />}
        <div className="ssh-foot">
          <SaveScreen id={open.id} name={placeName(open.name, open.nameAr)} />
          {picked.includes(open.id) ? <>
            <button type="button" className="sf-quiet" onClick={() => onToggle(open.id)} data-testid="detail-unpick">{t('Remove from picks')}</button>
            <button type="button" className="sf-primary" onClick={() => setDetailId('')} data-testid="detail-done"><Check size={18} aria-hidden className="me-1.5" />{t('Picked, back to the list')}</button>
          </> : <button type="button" className="sf-primary" onClick={() => { onToggle(open.id); setDetailId(''); }} data-testid={`detail-pick-${open.id}`}><Plus size={18} aria-hidden className="me-1.5" />{t('Pick this screen')}</button>}
        </div>
      </div>}>
      <BrandScreenSheet screen={{ ...open, freeSlots: freeToday?.get(open.id) ?? null }} all={all} showPrice showFreeDays dates={dates} />
    </DetailDialog>}
  </section>;
}
