import { drawsMaps } from '@/lib/draws-maps';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { Link } from 'wouter';
import { aed, audiencePackages, bookableScreens, freeDays, marketMap, NEARBY, views, type MapScreen } from '@/lib/market-client';
import { BrandScreenSheet, isOfflineScreen, OfflineFootNote } from '@/pages/screen-details';
import { Loading, Page, Problem, quiet, useLoad } from '@/components/app-ui';
import { t, tf } from '@/lib/site-lang';
import { placeList, placeName } from '@/lib/place-names';
import { NoResults, ScreenFilters, useScreenFilters } from '@/components/screen-filters';
import { CompactCard, CompactSkeleton, DetailDialog, ScreenResults, useSplit } from '@/components/screen-results';
import { SavedToggle, SaveScreen } from '@/components/booking/save-screen';
import { useSavedScreens } from '@/lib/saved-screens';
import { PlacePhoto } from '@/components/booking/place-photo';
import { Empty, mainButton } from '@/components/rows';
import { THINGS } from '@/lib/kinds';
import { applyFilters, cityFor, cityWords, faceArea, type FilterItem } from '@/lib/screen-filters';

import { useBusyOnDates } from '@/lib/screen-filter-dates';

const ScreenResultsMap = lazy(() => import('@/components/screen-results-map'));

/** Map or list, as last used on this device. */
const VIEW_KEY = 'orkiva.map-view';
const NEAR_WORDS: Record<string, string> = Object.fromEntries(NEARBY);

/** One screen as the shared filters see it. */
function filterItem(s: MapScreen, rank: number): FilterItem {
  const city = cityFor({ area: s.area, name: s.name, latitude: s.latitude, longitude: s.longitude });
  return {
    id: s.id, rank, name: placeName(s.name, s.nameAr), lat: s.latitude, lng: s.longitude, country: s.country ?? 'AE', city, area: s.area, areaAr: s.areaAr, type: s.venue || undefined,
    search: [s.name, s.nameAr, s.area, s.areaAr, s.venue, s.venueAr, s.owner, s.details?.building, s.details?.street, s.details?.addressAr, ...cityWords(city)],
    nearby: s.details?.nearby, price: s.dailyAed, currency: s.currency ?? 'AED', shape: s.details?.orientation ?? null, format: s.details?.format ?? 'digital',
    areaM2: faceArea(s.details?.widthM, s.details?.heightM), freeSlots: s.freeSlots, people: s.dailyViews,
  };
}

/**
 * Every real screen on one map. Brands see the screens they can book now,
 * with the price per day and free slots; owners see their own screens;
 * the government and the ORKIVA team see the whole network.
 */


function colour(screen: MapScreen) {
  if (!screen.online && screen.permitStatus === 'valid') return '#f59e0b';
  if (screen.permitStatus !== 'valid' || screen.paused) return '#ef4444';
  return screen.bookable ? '#10b981' : '#64748b';
}

const permitWords: Record<string, string> = { expired: 'Permit expired', missing: 'Permit missing', unchecked: 'Permit unchecked', refused: 'Permit refused' };

function stateText(screen: MapScreen) {
  if (screen.permitStatus !== 'valid') return t(permitWords[screen.permitStatus] ?? `Permit ${screen.permitStatus}`);
  if (screen.paused) return t('Not taking bookings');
  if (screen.dailyAed === null) return t('No price yet');
  if (!screen.freeSlots) return t('Full today');
  return tf('{free} of {total} slots free', { free: screen.freeSlots, total: String(screen.slots) });
}

export function MarketMapPage() {
  const data = useLoad(() => marketMap());
  const brand = data.data?.space === 'brands';
  // Audience groups sit inside More filters, and the owner's other photos and video inside a screen's details
  // (the map sends one photo a screen), so each loads the first time it is opened.
  const [needGroups, setNeedGroups] = useState(false);
  const [needPhotos, setNeedPhotos] = useState(false);
  const packages = useLoad(() => (brand && needGroups ? audiencePackages() : Promise.resolve([])), [brand && needGroups]);
  const bookable = useLoad(() => (brand && needPhotos ? bookableScreens().then((r) => r.screens).catch(() => []) : Promise.resolve([])), [brand && needPhotos]);
  const media2 = useMemo(() => new Map((bookable.data ?? []).map((b) => [b.id, { photos: b.photos, videoUrl: b.videoUrl }] as const)), [bookable.data]);
  // Filters picked on the public marketplace or Book screens come along here.
  const [filters, setFilters] = useScreenFilters({ carry: true });
  const [selectedId, setSelectedId] = useState('');
  const [hoverId, setHoverId] = useState('');
  const [detailId, setDetailId] = useState('');
  useEffect(() => { if (detailId) setNeedPhotos(true); }, [detailId]);
  useEffect(() => { if (filters.pkg) setNeedGroups(true); }, [filters.pkg]);
  const saved = useSavedScreens();
  const [savedOnly, setSavedOnly] = useState(false);
  // The page is the map, so a phone opens on it; someone who last used the list gets the list.
  const [mode, pickMode] = useState<'list' | 'map'>(() => { try { return window.localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'map'; } catch { return 'map'; } });
  const setMode = (next: 'list' | 'map') => { pickMode(next); try { window.localStorage.setItem(VIEW_KEY, next); } catch { /* private mode */ } };
  const split = useSplit();
  const listRef = useRef<HTMLDivElement | null>(null);
  const all = useMemo(() => data.data?.screens ?? [], [data.data]);
  // Recommended: for brands the screens with the most free slots and people first; for everyone else their own screens first.
  const items = useMemo(() => {
    const order = [...all].sort((a, b) => (brand ? (b.freeSlots ?? 0) - (a.freeSlots ?? 0) || b.dailyViews - a.dailyViews : Number(b.mine) - Number(a.mine)) || a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
    const rank = new Map(order.map((s, i) => [s.id, i]));
    return all.map((s) => filterItem(s, rank.get(s.id) ?? 0));
  }, [all, brand]);
  const dates = useBusyOnDates(freeDays, 'brand', useMemo(() => all.map((s) => s.id), [all]), filters.from, filters.to, brand);
  const packageList = useMemo(() => (packages.data ?? []).filter((p) => p.screens.some((id) => all.some((s) => s.id === id))), [packages.data, all]);
  const packageMap = useMemo(() => (packages.data?.length ? new Map(packageList.map((p) => [p.id, p.screens])) : undefined), [packages.data, packageList]);
  const ctx = useMemo(() => ({ busy: dates.busy, packages: packageMap }), [dates.busy, packageMap]);
  // The screens every filter but the dates leaves, for the free days the date picker shades.
  const calendarIds = useMemo(() => applyFilters(items, { ...filters, from: '', to: '' }, { packages: packageMap }).map((item) => item.id), [items, filters, packageMap]);
  const screens = useMemo(() => {
    const byId = new Map(all.map((s) => [s.id, s]));
    return applyFilters(items, filters, ctx).map((item) => byId.get(item.id)!).filter((s) => !savedOnly || saved.includes(s.id));
  }, [all, items, filters, ctx, savedOnly, saved]);
  const selected = screens.find((s) => s.id === selectedId) ?? null;
  const detail = all.find((s) => s.id === detailId) ?? null;
  const fitKey = JSON.stringify({ ...filters, box: '', sort: '' }) + (dates.busy ? dates.busy.size : '');
  // A picked screen that the filters now hide is let go.
  useEffect(() => { if (selectedId && !screens.some((s) => s.id === selectedId)) setSelectedId(''); }, [screens, selectedId]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !detailId) setSelectedId(''); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [detailId]);
  // A pin picked beside the list brings its card into view.
  const pickPin = (id: string) => {
    setSelectedId(id);
    if (!split) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-screen-id="${CSS.escape(id)}"]`);
    if (!row) return;
    const stick = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sf-stick')) || 0;
    const box = row.getBoundingClientRect();
    if (box.top < stick + 8 || box.bottom > window.innerHeight - 8) window.scrollTo({ top: window.scrollY + box.top - stick - 16, behavior: 'smooth' });
  };
  // The owner's own photo, or the picture of the kind of place when there is none.
  const media = (s: MapScreen) => <PlacePhoto src={s.photo} venue={s.venue} name={s.name} className="" />;
  const actionsFor = (s: MapScreen) => <>
    {brand && s.bookable && <Link href={`/send-ad?screen=${encodeURIComponent(s.id)}`} className="sfc-book" data-testid={`map-book-${s.id}`}>{t('Book')}</Link>}
    {s.mine && <Link href={`/listings?edit=${encodeURIComponent(s.id)}`} className="sfc-book is-quiet">{t('Edit')}</Link>}
  </>;

  const list = (
    <div ref={listRef}>
      {!data.data && !data.error && <div className="sfl-list" aria-hidden>{[0, 1, 2].map((i) => <CompactSkeleton key={i} />)}</div>}
      {data.data && all.length === 0 && <Empty kind={THINGS.screen} title={brand ? t('No screens open yet') : t('No screens here yet')} line={brand ? t('New screens show here as soon as their owners open them for booking.') : undefined}>{data.data.space === 'owners' && <Link href="/listings" className={mainButton}>{t('Add a screen')}</Link>}</Empty>}
      {all.length > 0 && screens.length === 0 && savedOnly && <div role="status"><Empty kind={THINGS.screen} title={t('None of your saved screens match')}><button type="button" className={quiet} onClick={() => setSavedOnly(false)}>{t('Show every screen')}</button></Empty></div>}
      {all.length > 0 && screens.length === 0 && !savedOnly && <NoResults items={items} state={filters} onChange={setFilters} ctx={ctx} total={all.length} />}
      {screens.length > 0 && <ul className="sfl-list" aria-label={t('Screens on the map')} data-testid="market-map-list">
        {screens.map((s) => {
          const name = placeName(s.name, s.nameAr);
          return <li key={s.id}>
            <CompactCard screenId={s.id} testId={`map-screen-${s.id}`} name={name} active={s.id === selectedId || s.id === hoverId} onHover={(on) => setHoverId(on ? s.id : '')} onSelect={split ? () => setSelectedId(s.id) : undefined}
              onDetails={() => setDetailId(s.id)} detailsLabel={tf('See details of {name}', { name })} media={media(s)}
              flag={brand && s.bookable ? (s.sample ? t('Sample') : undefined) : <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: colour(s) }} aria-hidden />{s.mine ? t('yours') : stateShort(s)}</span>}
              place={placeList([placeName(s.area, s.areaAr), t(s.venue)])}
              facts={[
                <>{tf('About {n} people a day (estimate)', { n: views(s.dailyViews) })}</>,
                <b>{stateText(s)}</b>,
              ]}
              price={s.dailyAed !== null ? <>{aed(s.dailyAed, s.currency)} <small>{t('a day')}</small></> : undefined}
              actions={actionsFor(s)} />
          </li>;
        })}
      </ul>}
    </div>
  );

  const map = <>
    <Suspense fallback={<div className="sfl-off">{t('Loading the map')}</div>}>
      <ScreenResultsMap sites={screens.map((s) => ({ id: s.id, name: placeName(s.name, s.nameAr), latitude: s.latitude, longitude: s.longitude, colour: colour(s) }))}
        selectedId={selectedId} hoverId={hoverId} onSelect={pickPin} onArea={(box) => setFilters((now) => ({ ...now, box }))} fitKey={fitKey}
        label={t('Map of the screens')} dark={typeof document !== 'undefined' && document.documentElement.classList.contains('dark')} />
    </Suspense>
    {selected && <div className="sfl-mapcard" key={selected.id}>
      <CompactCard screenId={selected.id} name={placeName(selected.name, selected.nameAr)} active flag={selected.sample ? t('Sample') : undefined} media={media(selected)}
        onDetails={() => setDetailId(selected.id)} detailsLabel={tf('See details of {name}', { name: placeName(selected.name, selected.nameAr) })}
        place={placeList([placeName(selected.area, selected.areaAr), t(selected.venue)])} facts={[<b>{stateText(selected)}</b>]}
        price={selected.dailyAed !== null ? <>{aed(selected.dailyAed, selected.currency)} <small>{t('a day')}</small></> : undefined}
        actions={<>
          <button type="button" className="sfc-pin" onClick={() => setSelectedId('')} aria-label={t('Close')} data-testid="button-close-map-screen"><X size={17} aria-hidden /></button>
          {actionsFor(selected)}
        </>} />
    </div>}
  </>;

  return <Page testId="market-map" title={t('Screen map')} intro={brand ? undefined : t('Green takes bookings, amber is offline, red has a permit or booking problem.')}>
    <Problem text={data.error} onRetry={data.refresh} />
    {!data.data && !data.error && <Loading />}
    {data.data && all.length > 0 && <div>
      <ScreenFilters items={items} state={filters} onChange={(next) => { setFilters(next); setSelectedId(''); }} resultCount={screens.length}
        features={{ price: true, free: 'today', dates: brand ? 'check' : false }} packages={packageList} nearWords={NEAR_WORDS} datesNote={dates.note}
        freeDays={brand ? { load: freeDays, scope: 'brand', screens: calendarIds } : undefined}
        onPickScreen={(id) => { setSelectedId(id); setDetailId(id); }} testIds={{ root: 'market-map-filters' }} onPanel={(panel) => { if (panel === 'more') setNeedGroups(true); }}
        actions={brand ? <SavedToggle count={all.filter((s) => saved.includes(s.id)).length} on={savedOnly} onChange={setSavedOnly} /> : undefined} />
      <ScreenResults mode={mode} onMode={setMode} list={list} map={map} floatBottom={84} below={68} empty={screens.length === 0} testId="market-map-results" />
    </div>}
    {data.data && all.length === 0 && list}
    <DetailDialog open={Boolean(detail)} onClose={() => setDetailId('')} title={detail ? placeName(detail.name, detail.nameAr) : ''} testId="screen-detail"
      foot={detail ? <div className="ssh-foot-wrap">
        {brand && detail.bookable && isOfflineScreen(detail) && <OfflineFootNote />}
        <div className="ssh-foot">
        {brand && <SaveScreen id={detail.id} name={placeName(detail.name, detail.nameAr)} />}
        {drawsMaps() && <button type="button" className={brand && detail.bookable ? 'sf-quiet is-icon' : 'sf-quiet'} onClick={() => { setDetailId(''); setSelectedId(detail.id); if (!split) setMode('map'); }}
          aria-label={t('Show on the map')} data-testid="button-detail-map"><MapPin size={18} aria-hidden />{brand && detail.bookable ? null : <span className="ms-1.5">{t('Show on the map')}</span>}</button>}
        {brand && detail.bookable && <Link href={`/send-ad?screen=${encodeURIComponent(detail.id)}`} className="sf-primary" data-testid={`detail-book-${detail.id}`}>{t('Book this screen')}</Link>}
        {detail.mine && <Link href={`/listings?edit=${encodeURIComponent(detail.id)}`} className={brand ? 'sf-quiet' : 'sf-primary'}>{t('Edit price and slots')}</Link>}
      </div></div> : undefined}>
      {detail && <BrandScreenSheet screen={{ ...detail, ...(media2.get(detail.id) ?? {}) }} all={all} showPrice={brand} showFreeDays={brand && detail.bookable}
        dates={brand && filters.from && filters.to ? { from: filters.from, to: filters.to, kind: 'day' } : null} />}
    </DetailDialog>
  </Page>;
}

function stateShort(screen: MapScreen) {
  if (screen.permitStatus !== 'valid') return t('Permit problem');
  if (screen.paused) return t('Paused');
  if (!screen.online) return t('Offline');
  return screen.bookable ? t('Taking bookings') : t('Not taking bookings');
}
