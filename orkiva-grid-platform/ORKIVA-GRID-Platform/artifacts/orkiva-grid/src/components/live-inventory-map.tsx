import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import maplibregl, { type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Crosshair, ExternalLink, Layers3, Loader2, MapPin, RefreshCw, ShieldCheck, Signal, TriangleAlert } from 'lucide-react';
import { Link } from 'wouter';
import { getLiveSites, type LiveSite } from '@/lib/live-sites';

const DEFAULT_STYLE = 'https://demotiles.maplibre.org/style.json';

function popupContent(site: LiveSite) {
  const root = document.createElement('div');
  root.className = 'orkiva-map-popup';
  const title = document.createElement('strong');
  title.textContent = site.name;
  const detail = document.createElement('span');
  detail.textContent = `${site.availableSlots} openings · AED ${site.cpm.toFixed(0)} CPM`;
  root.append(title, detail);
  return root;
}

export function LiveInventoryMap() {
  const mapNode = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [mapError, setMapError] = useState('');
  const [locationState, setLocationState] = useState('');
  const sitesQuery = useQuery({ queryKey: ['live-sites'], queryFn: getLiveSites, staleTime: 45_000, refetchInterval: 60_000 });
  const sites = sitesQuery.data?.sites ?? [];
  const selected = sites.find(site => site.id === selectedId) ?? sites[0];

  useEffect(() => {
    if (!mapNode.current || mapRef.current || !sites.length) return;
    const map = new maplibregl.Map({
      container: mapNode.current,
      style: (import.meta.env.VITE_MAP_STYLE_URL as string | undefined) || DEFAULT_STYLE,
      center: [55.214, 25.135],
      zoom: 10.7,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.on('error', event => setMapError(event.error?.message || 'Basemap connection unavailable. Inventory list remains current.'));
    return () => { markersRef.current.forEach(marker => marker.remove()); markersRef.current = []; map.remove(); mapRef.current = null; };
  }, [sites.length]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sites.length) return;
    markersRef.current.forEach(marker => marker.remove());
    markersRef.current = sites.map(site => {
      const markerButton = document.createElement('button');
      markerButton.type = 'button';
      markerButton.className = `orkiva-map-marker ${site.id === selected?.id ? 'is-selected' : ''}`;
      markerButton.setAttribute('aria-label', `View ${site.name}, ${site.availableSlots} available slots`);
      markerButton.addEventListener('click', () => setSelectedId(site.id));
      const popup = new maplibregl.Popup({ offset: 18, closeButton: false }).setDOMContent(popupContent(site));
      return new maplibregl.Marker({ element: markerButton }).setLngLat([site.longitude, site.latitude]).setPopup(popup).addTo(map);
    });
  }, [sites, selected?.id]);

  const focusSite = (site: LiveSite) => {
    setSelectedId(site.id);
    mapRef.current?.flyTo({ center: [site.longitude, site.latitude], zoom: 14, essential: true });
  };

  const locate = () => {
    if (!navigator.geolocation) { setLocationState('Location is not supported on this device.'); return; }
    setLocationState('Locating on this device…');
    navigator.geolocation.getCurrentPosition(position => {
      mapRef.current?.flyTo({ center: [position.coords.longitude, position.coords.latitude], zoom: 13, essential: true });
      setLocationState('Map centered on your approximate device location. Location was not sent to ORKIVA.');
    }, () => setLocationState('Location permission was not granted. Inventory browsing still works.'));
  };

  if (sitesQuery.isLoading) return <div className="flex min-h-[520px] items-center justify-center rounded-xl border border-card-border bg-card"><Loader2 className="animate-spin text-primary" /></div>;
  if (sitesQuery.isError) return <div className="flex min-h-[360px] flex-col items-center justify-center rounded-xl border border-destructive/20 bg-destructive/10 p-8 text-center"><TriangleAlert className="text-destructive" /><h2 className="mt-4 text-[16px] font-extrabold">Live site index is unavailable</h2><p className="mt-2 text-[10px] text-muted-foreground">{sitesQuery.error.message}</p><button onClick={() => sitesQuery.refetch()} className="mt-5 rounded-lg bg-primary px-4 py-2 text-[10px] font-bold text-primary-foreground">Retry securely</button></div>;

  return <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" data-testid="live-inventory-map">
    <div className="grid min-h-[610px] xl:grid-cols-[340px_1fr]"><aside className="order-2 border-t border-border p-4 xl:order-1 xl:border-r xl:border-t-0"><div className="flex items-start justify-between gap-3"><div><div className="flex items-center gap-2 font-mono text-[8px] uppercase tracking-[.15em] text-emerald-600"><Signal size={12} />LIVE AVAILABILITY INDEX</div><h2 className="mt-2 text-[18px] font-extrabold tracking-[-.035em]">Available sites</h2></div><button onClick={() => sitesQuery.refetch()} className="rounded-lg border border-border p-2 text-muted-foreground hover:text-foreground" aria-label="Refresh available sites"><RefreshCw size={14} className={sitesQuery.isFetching ? 'animate-spin' : ''} /></button></div><p className="mt-2 text-[9px] leading-4 text-muted-foreground">{sitesQuery.data?.freshness}. Availability must be confirmed before checkout.</p><div className="mt-4 max-h-[430px] space-y-2 overflow-y-auto pr-1">{sites.map(site => <button key={site.id} onClick={() => focusSite(site)} className={`w-full rounded-xl border p-3 text-left transition ${selected?.id === site.id ? 'border-primary/40 bg-accent/10' : 'border-border bg-background hover:bg-secondary/50'}`}><div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="truncate text-[10px] font-extrabold">{site.name}</div><div className="mt-1 flex items-center gap-1 text-[8px] text-muted-foreground"><MapPin size={10} />{site.location} · {site.venue}</div></div><span className="rounded-full bg-emerald-500/10 px-2 py-1 font-mono text-[7px] text-emerald-700 dark:text-emerald-300">{site.availableSlots} OPEN</span></div><div className="mt-3 grid grid-cols-2 gap-2 text-[8px]"><span className="rounded-md bg-secondary/60 px-2 py-1.5">AED {site.cpm.toFixed(0)} CPM</span><span className="rounded-md bg-secondary/60 px-2 py-1.5">Match {site.score}/100</span></div></button>)}</div></aside>
      <div className="relative order-1 min-h-[420px] bg-[#080b14] xl:order-2"><div ref={mapNode} className="absolute inset-0" style={{ position: 'absolute', inset: 0 }} aria-label="Interactive map of currently available ORKIVA GRID sites" />{mapError && <div className="absolute left-3 right-14 top-3 z-10 flex gap-2 rounded-lg border border-amber-500/30 bg-[#14110a]/95 p-3 text-[8px] leading-4 text-amber-100"><TriangleAlert size={13} className="shrink-0" />{mapError}</div>}<div className="absolute bottom-5 left-4 right-4 z-10 flex flex-col gap-3 sm:left-5 sm:right-auto sm:w-[330px]"><button onClick={locate} className="flex w-fit items-center gap-2 rounded-lg border border-white/10 bg-[#0b0d18]/95 px-3 py-2 text-[9px] font-bold text-white shadow-xl backdrop-blur"><Crosshair size={13} className="text-[#2dd4bf]" />Use my location privately</button>{selected && <div className="rounded-xl border border-white/10 bg-[#0b0d18]/95 p-4 text-white shadow-2xl backdrop-blur-xl"><div className="flex items-start justify-between gap-3"><div><div className="font-mono text-[7px] uppercase tracking-[.14em] text-[#2dd4bf]">{selected.availability}</div><h3 className="mt-1 text-[13px] font-extrabold">{selected.name}</h3></div>{selected.verified && <ShieldCheck size={15} className="text-[#2dd4bf]" />}</div><div className="mt-3 flex items-center justify-between text-[8px] text-white/45"><span>{selected.nextWindow}</span><span>{selected.availableSlots} openings</span></div><div className="mt-3 flex gap-2"><Link href={`/assets/${selected.id}`} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#7457ff] px-3 py-2 text-[9px] font-bold">Open passport <ExternalLink size={11} /></Link><button className="inline-flex items-center justify-center rounded-lg border border-white/10 px-3 text-white/65" aria-label="Add selected site to comparison"><Layers3 size={13} /></button></div></div>}{locationState && <div className="rounded-lg border border-white/10 bg-[#0b0d18]/95 p-2.5 text-[8px] leading-4 text-white/55">{locationState}</div>}</div></div>
    </div><div className="flex flex-col gap-2 border-t border-border bg-secondary/25 px-4 py-3 text-[8px] leading-4 text-muted-foreground sm:flex-row sm:items-center sm:justify-between"><span>{sitesQuery.data?.provider.engine} · {sitesQuery.data?.provider.style} · availability from {sitesQuery.data?.source}</span><span className="max-w-xl sm:text-right">{sitesQuery.data?.provider.productionBoundary}</span></div>
  </section>;
}
