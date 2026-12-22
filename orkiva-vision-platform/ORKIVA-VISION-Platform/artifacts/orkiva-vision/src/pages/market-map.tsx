import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import { mapStyle } from '@/lib/map-style';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MapPin } from 'lucide-react';
import { Link } from 'wouter';
import { aed, audienceWords, describeScreen, marketMap, views, type MapScreen } from '@/lib/market-client';
import { card, field, Loading, Page, Problem, primary, quiet, useLoad } from '@/pages/market';
import { t, tf } from '@/lib/site-lang';
import { placeLine, placeName } from '@/lib/place-names';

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
  const [area, setArea] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [mapError, setMapError] = useState('');
  const node = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markers = useRef<Marker[]>([]);

  const screens = useMemo(() => (data.data?.screens ?? []).filter((s) => !area || s.area === area), [data.data, area]);
  const areas = useMemo(() => [...new Set((data.data?.screens ?? []).map((s) => s.area))].sort(), [data.data]);
  const selected = screens.find((s) => s.id === selectedId) ?? null;
  const brand = data.data?.space === 'brands';

  useEffect(() => {
    if (!node.current || mapRef.current || !data.data) return;
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: node.current,
        style: mapStyle(),
        center: [55.27, 25.2], zoom: 9.5, attributionControl: false,
      });
    } catch {
      // Some browsers and older phones can't draw the map (no WebGL). The list beside it still works.
      setMapError(t("This browser can't draw the map, so pick a screen from the list."));
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.on('error', () => setMapError(t('The map pictures could not load right now. The list of screens still works.')));
    mapRef.current = map;
    return () => { markers.current.forEach((m) => m.remove()); markers.current = []; map.remove(); mapRef.current = null; };
  }, [data.data]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markers.current.forEach((m) => m.remove());
    markers.current = screens.map((screen) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.setAttribute('aria-label', placeName(screen.name, screen.nameAr));
      // A 36px invisible tap area around the small coloured dot, so the pin is easy to hit on a phone.
      dot.style.cssText = 'width:36px;height:36px;display:grid;place-items:center;padding:0;border:0;background:transparent;cursor:pointer';
      const pin = document.createElement('span');
      const size = screen.id === selectedId ? 22 : 16;
      pin.style.cssText = `width:${size}px;height:${size}px;border-radius:999px;border:3px solid white;box-shadow:0 1px 6px rgba(0,0,0,.35);background:${colour(screen)}`;
      dot.appendChild(pin);
      dot.addEventListener('click', () => setSelectedId(screen.id));
      return new maplibregl.Marker({ element: dot }).setLngLat([screen.longitude, screen.latitude]).addTo(map);
    });
    if (screens.length && !selectedId) {
      const bounds = new maplibregl.LngLatBounds();
      screens.forEach((s) => bounds.extend([s.longitude, s.latitude]));
      map.fitBounds(bounds, { padding: 60, maxZoom: 13, duration: 0 });
    }
  }, [screens, selectedId]);

  const focus = (screen: MapScreen) => {
    setSelectedId(screen.id);
    mapRef.current?.flyTo({ center: [screen.longitude, screen.latitude], zoom: 14 });
  };

  return <Page testId="market-map" title={t('Screen map')} intro={brand ? t('Every screen you can book today, with its price per day and free slots. Pick one to send an ad to it.') : t('Every screen, where it is and how it is doing. Green is open for bookings, amber is offline, red has a permit or booking problem.')}>
    <Problem text={data.error} />
    {mapError && <p className="text-[13px] text-muted-foreground">{mapError}</p>}
    {!data.data ? (data.error ? null : <Loading />) : <div className={`${card} grid gap-0 overflow-hidden p-0 lg:grid-cols-[340px_1fr]`}>
      <aside className="order-2 max-h-[45vh] space-y-2 overflow-y-auto lg:max-h-[620px] border-t border-border p-4 lg:order-1 lg:border-e lg:border-t-0">
        <select aria-label={t('Area')} className={field} value={area} onChange={(e) => { setArea(e.target.value); setSelectedId(''); }}>
          <option value="">{tf('All areas ({n})', { n: data.data.screens.length })}</option>
          {areas.map((a) => <option key={a} value={a}>{placeName(a)}</option>)}
        </select>
        {screens.length === 0 && <p className="text-[14px] text-muted-foreground">{brand ? t('No screens are open for booking yet.') : t('No screens here yet.')}</p>}
        {screens.map((s) => <button key={s.id} onClick={() => focus(s)} className={`w-full rounded-lg border p-3 text-start text-[14px] ${s.id === selectedId ? 'border-primary/50 bg-primary/5' : 'border-border'}`}>
          <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colour(s) }} /><b className="truncate">{placeName(s.name, s.nameAr)}</b></div>
          <div className="mt-1 text-muted-foreground">{placeLine([s.area, s.areaAr], [s.venue, s.venueAr])}{s.mine ? ` · ${t('yours')}` : ''}</div>
          <div className="mt-1">{s.dailyAed !== null ? `${tf('{price} a day', { price: aed(s.dailyAed, s.currency) })} · ` : ''}{stateText(s)}</div>
          <div className="mt-1 text-muted-foreground">{tf('About {n} people a day (estimate)', { n: views(s.dailyViews) })}{s.cpmAed !== null ? ` · ${tf('{price} per 1000 views', { price: aed(s.cpmAed, s.currency) })}` : ''}</div>
        </button>)}
      </aside>
      <div className="relative order-1 h-[55vh] min-h-[320px] lg:order-2 lg:h-auto lg:min-h-[560px]">
        <div ref={node} className="absolute inset-0" style={{ position: 'absolute', inset: 0 }} />
        {selected && <div className="absolute bottom-3 start-3 end-3 max-h-[70%] overflow-y-auto rounded-xl bg-card/95 p-4 text-[14px] shadow-lg backdrop-blur sm:end-auto sm:w-[320px]">
          <div className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 text-primary" /><div><b className="text-[14px]">{placeName(selected.name, selected.nameAr)}</b><div className="text-muted-foreground">{placeLine([selected.area, selected.areaAr], [selected.venue, selected.venueAr], selected.owner)}</div></div></div>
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
