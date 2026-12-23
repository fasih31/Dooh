import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import { mapStyle } from '@/lib/map-style';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapPin, X } from 'lucide-react';
import { Link } from 'wouter';
import { aed, audiencePackages, audienceWords, describeScreen, marketMap, NEARBY, views, type MapScreen } from '@/lib/market-client';
import { card, Loading, Page, Problem, primary, quiet, useLoad } from '@/pages/market';
import { t, tf } from '@/lib/site-lang';
import { placeLine, placeName } from '@/lib/place-names';
import { ScreenFilters, useScreenFilters } from '@/components/screen-filters';
import { applyFilters, cityFor, cityWords, EMPTY_FILTERS, faceArea, type FilterItem } from '@/lib/screen-filters';
import { useBusyOnDates } from '@/lib/screen-filter-dates';

const NEAR_WORDS: Record<string, string> = Object.fromEntries(NEARBY);

/** One screen as the shared filters see it. */
function filterItem(s: MapScreen, rank: number): FilterItem {
  const city = cityFor({ area: s.area, name: s.name, latitude: s.latitude, longitude: s.longitude });
  return {
    id: s.id, rank, country: s.country ?? 'AE', city, area: s.area, areaAr: s.areaAr, type: s.venue || undefined,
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
  const packages = useLoad(() => (brand ? audiencePackages() : Promise.resolve([])), [brand]);
  const [filters, setFilters] = useScreenFilters();
  const [selectedId, setSelectedId] = useState('');
  const listRef = useRef<HTMLElement | null>(null);
  const [mapError, setMapError] = useState('');
  const node = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markers = useRef<Marker[]>([]);

  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelectedId(''); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);
  const all = useMemo(() => data.data?.screens ?? [], [data.data]);
  // Recommended: for brands the screens with the most free slots and people first; for everyone else their own screens first.
  const items = useMemo(() => {
    const order = [...all].sort((a, b) => (brand ? (b.freeSlots ?? 0) - (a.freeSlots ?? 0) || b.dailyViews - a.dailyViews : Number(b.mine) - Number(a.mine)) || a.area.localeCompare(b.area) || a.name.localeCompare(b.name));
    const rank = new Map(order.map((s, i) => [s.id, i]));
    return all.map((s) => filterItem(s, rank.get(s.id) ?? 0));
  }, [all, brand]);
  const dates = useBusyOnDates(useMemo(() => all.map((s) => ({ id: s.id, name: s.name, country: s.country ?? 'AE' })), [all]), filters.from, filters.to, brand);
  const packageList = useMemo(() => (packages.data ?? []).filter((p) => p.screens.some((id) => all.some((s) => s.id === id))), [packages.data, all]);
  const packageMap = useMemo(() => new Map(packageList.map((p) => [p.id, p.screens])), [packageList]);
  const screens = useMemo(() => {
    const byId = new Map(all.map((s) => [s.id, s]));
    return applyFilters(items, filters, { busy: dates.busy, packages: packageMap }).map((item) => byId.get(item.id)!);
  }, [all, items, filters, dates.busy, packageMap]);
  const selected = screens.find((s) => s.id === selectedId) ?? null;
  // A picked screen that the filters now hide is let go, so the map fits what is shown.
  useEffect(() => { if (selectedId && !screens.some((s) => s.id === selectedId)) setSelectedId(''); }, [screens, selectedId]);
  // A pin picked on a wide screen brings its card into view in the list beside the map.
  useEffect(() => {
    if (!selectedId || window.innerWidth < 1024) return;
    listRef.current?.querySelector(`[data-screen-id="${CSS.escape(selectedId)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedId]);

  useEffect(() => {
    if (!node.current || mapRef.current || !data.data) return;
    let map: MapLibreMap;
    try {
      // The page's own language for the map's buttons and credit line, and its colours in dark mode.
      const style = mapStyle(document.documentElement.classList.contains('dark'));
      if (typeof style === 'object') for (const source of Object.values(style.sources)) if ('attribution' in source && source.attribution) source.attribution = t(source.attribution);
      map = new maplibregl.Map({
        container: node.current,
        style,
        center: [55.27, 25.2], zoom: 9.5, attributionControl: false,
        locale: {
          'NavigationControl.ZoomIn': t('Zoom in'), 'NavigationControl.ZoomOut': t('Zoom out'),
          'AttributionControl.ToggleAttribution': t('Show map credits'), 'Map.Title': t('Map of the screens'),
        },
      });
    } catch {
      // Some browsers and older phones can't draw the map (no WebGL). The list beside it still works.
      setMapError(t("This browser can't draw the map, so pick a screen from the list."));
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    // Start with the credits folded to their small button; a tap opens them.
    map.once('load', () => { const credits = node.current?.querySelector('.maplibregl-ctrl-attrib'); credits?.classList.remove('maplibregl-compact-show'); credits?.removeAttribute('open'); });
    map.on('error', () => setMapError(t('The map pictures could not load right now. The list of screens still works.')));
    mapRef.current = map;
    return () => { markers.current.forEach((m) => m.remove()); markers.current = []; map.remove(); mapRef.current = null; };
  }, [data.data]);

  // Pins too close to tell apart at this zoom share one pin with their count; picking it zooms in on them.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const draw = () => {
      markers.current.forEach((m) => m.remove());
      const groups: Array<{ x: number; y: number; items: MapScreen[] }> = [];
      for (const screen of screens) {
        const point = map.project([screen.longitude, screen.latitude]);
        const near = map.getZoom() < 16 ? groups.find((g) => Math.hypot(g.x - point.x, g.y - point.y) < 34) : undefined;
        if (near) near.items.push(screen);
        else groups.push({ x: point.x, y: point.y, items: [screen] });
      }
      markers.current = groups.map(({ items }) => {
        const first = items[0]!;
        const many = items.length > 1;
        const picked = items.some((s) => s.id === selectedId);
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.setAttribute('aria-label', many ? tf('{n} screens here. Zoom in to see them', { n: items.length }) : placeName(first.name, first.nameAr));
        // A 46px tap area around the small coloured dot, so the pin is easy to hit on a phone.
        dot.style.cssText = 'width:46px;height:46px;display:grid;place-items:center;padding:0;border:0;background:transparent;cursor:pointer';
        const pin = document.createElement('span');
        if (many) {
          pin.textContent = String(items.length);
          pin.style.cssText = `min-width:${picked ? 32 : 28}px;height:${picked ? 32 : 28}px;padding:0 6px;display:grid;place-items:center;border-radius:999px;border:3px solid white;box-shadow:0 1px 6px rgba(0,0,0,.35);background:#0b0d18;color:white;font:700 13px/1 var(--app-font-sans, sans-serif)`;
        } else {
          const size = picked ? 22 : 16;
          pin.style.cssText = `width:${size}px;height:${size}px;border-radius:999px;border:3px solid white;box-shadow:0 1px 6px rgba(0,0,0,.35);background:${colour(first)}`;
        }
        dot.appendChild(pin);
        dot.addEventListener('click', () => {
          if (!many) { setSelectedId(first.id); return; }
          const bounds = new maplibregl.LngLatBounds();
          items.forEach((s) => bounds.extend([s.longitude, s.latitude]));
          map.fitBounds(bounds, { padding: 70, maxZoom: Math.max(map.getZoom() + 2, 16), duration: 600 });
        });
        const lng = items.reduce((sum, s) => sum + s.longitude, 0) / items.length;
        const lat = items.reduce((sum, s) => sum + s.latitude, 0) / items.length;
        return new maplibregl.Marker({ element: dot }).setLngLat(many ? [lng, lat] : [first.longitude, first.latitude]).addTo(map);
      });
    };
    if (screens.length && !selectedId) {
      const bounds = new maplibregl.LngLatBounds();
      screens.forEach((s) => bounds.extend([s.longitude, s.latitude]));
      map.fitBounds(bounds, { padding: 60, maxZoom: 13, duration: 0 });
    }
    draw();
    map.on('zoomend', draw);
    return () => { map.off('zoomend', draw); };
  }, [screens, selectedId]);

  const focus = (screen: MapScreen) => {
    setSelectedId(screen.id);
    mapRef.current?.flyTo({ center: [screen.longitude, screen.latitude], zoom: 14 });
    // On a phone the map sits above the list: bring it into view so the picked screen is seen.
    if (window.innerWidth < 1024) node.current?.parentElement?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return <Page testId="market-map" title={t('Screen map')} intro={brand ? t('Every screen you can book today, with its price per day and free slots. Pick one to send an ad to it.') : t('Every screen, where it is and how it is doing. Green is open for bookings, amber is offline, red has a permit or booking problem.')}>
    <Problem text={data.error} />
    {mapError && <p className="text-[14px] text-muted-foreground">{mapError}</p>}
    {data.data && all.length > 0 && <ScreenFilters items={items} state={filters} onChange={(next) => { setFilters(next); setSelectedId(''); }} resultCount={screens.length}
      features={{ price: true, free: 'today', dates: brand, near: true }} packages={packageList} nearWords={NEAR_WORDS} datesNote={dates.note} testIds={{ root: 'market-map-filters', country: 'select-country-map' }} />}
    {!data.data ? (data.error ? null : <Loading />) : <div className={`${card} grid gap-0 overflow-hidden p-0 lg:grid-cols-[340px_1fr]`}>
      <aside ref={listRef} className="order-2 space-y-2 lg:max-h-[620px] lg:overflow-y-auto border-t border-border p-4 lg:order-1 lg:border-e lg:border-t-0" aria-label={t('Screens on the map')} data-testid="market-map-list">
        {all.length === 0 && <p className="text-[14px] text-muted-foreground">{brand ? t('No screens are open for booking yet.') : t('No screens here yet.')}</p>}
        {all.length > 0 && screens.length === 0 && <div className="space-y-2 text-[14px] text-muted-foreground"><p>{t('No screens match these filters.')}</p>
          <button type="button" className={quiet} onClick={() => setFilters({ ...EMPTY_FILTERS, sort: filters.sort })}>{t('Clear filters')}</button></div>}
        {screens.map((s) => <button key={s.id} type="button" data-screen-id={s.id} aria-pressed={s.id === selectedId} onClick={() => focus(s)} className={`w-full rounded-lg border p-3 text-start text-[14px] ${s.id === selectedId ? 'border-primary/50 bg-primary/5' : 'border-border'}`}>
          <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colour(s) }} /><b className="min-w-0 break-words">{placeName(s.name, s.nameAr)}</b></div>
          <div className="mt-1 text-muted-foreground">{placeLine([s.area, s.areaAr], [s.venue, s.venueAr])}{s.mine ? ` · ${t('yours')}` : ''}</div>
          <div className="mt-1">{s.dailyAed !== null ? `${tf('{price} a day', { price: aed(s.dailyAed, s.currency) })} · ` : ''}{stateText(s)}</div>
          <div className="mt-1 text-muted-foreground">{tf('About {n} people a day (estimate)', { n: views(s.dailyViews) })}{s.cpmAed !== null ? ` · ${tf('{price} per 1000 views', { price: aed(s.cpmAed, s.currency) })}` : ''}</div>
        </button>)}
      </aside>
      {/* With no map (the browser can't draw one), the box shrinks to just the picked screen's card. */}
      <div className={mapError ? `order-1 scroll-mt-16 lg:order-2 ${selected ? 'p-4' : 'hidden lg:block'}` : 'relative order-1 h-[55vh] scroll-mt-16 min-h-[320px] lg:order-2 lg:h-auto lg:min-h-[560px]'}>
        <div ref={node} className={mapError ? 'hidden' : 'absolute inset-0'} style={mapError ? undefined : { position: 'absolute', inset: 0 }} />
        {selected && <div className={mapError ? 'rounded-xl border border-border bg-card p-4 text-[14px]' : 'absolute bottom-3 start-3 end-3 max-h-[70%] overflow-y-auto rounded-xl bg-card/95 p-4 text-[14px] shadow-lg backdrop-blur sm:end-auto sm:w-[320px]'}>
          <div className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 shrink-0 text-primary" /><div className="min-w-0 flex-1"><b className="text-[15px]">{placeName(selected.name, selected.nameAr)}</b><div className="text-muted-foreground">{placeLine([selected.area, selected.areaAr], [selected.venue, selected.venueAr], selected.owner)}</div></div>
            <button type="button" onClick={() => setSelectedId('')} className="-me-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('Close')} data-testid="button-close-map-screen"><X size={16} /></button></div>
          {describeScreen(selected.details) && <div className="mt-2 text-muted-foreground">{describeScreen(selected.details)}</div>}
          <div className="mt-2">{selected.dailyAed !== null ? `${tf('{price} a day.', { price: aed(selected.dailyAed, selected.currency) })} ` : ''}{stateText(selected)}. {selected.online ? t('Online now.') : t('Offline.')}</div>
          <div className="mt-1">{selected.cpmAed !== null
            ? tf('Estimated {n} views a day ({source}), so {price} per 1000 estimated views for one ad slot.', { n: views(selected.dailyViews), source: t(audienceWords[selected.audienceSource]), price: aed(selected.cpmAed, selected.currency) })
            : tf('Estimated {n} views a day ({source}).', { n: views(selected.dailyViews), source: t(audienceWords[selected.audienceSource]) })}</div>
          {!selected.pinned && <div className="mt-1 text-[13px] text-muted-foreground">{tf("Shown at the centre of {area}; the owner hasn't pinned the exact spot.", { area: placeName(selected.area, selected.areaAr) })}</div>}
          <div className="mt-3 flex flex-wrap gap-2">
            {brand && selected.bookable && <Link href={`/send-ad?screen=${encodeURIComponent(selected.id)}`} className={primary}>{t('Send an ad here')}</Link>}
            {selected.mine && <Link href="/listings" className={quiet}>{t('Edit price and slots')}</Link>}
          </div>
        </div>}
      </div>
    </div>}
  </Page>;
}
