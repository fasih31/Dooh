import { useEffect, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap, type Marker } from "maplibre-gl";
import { Search } from "lucide-react";
import { mapStyle } from "@/lib/map-style";
import { t, tf } from "@/lib/site-lang";
import "maplibre-gl/dist/maplibre-gl.css";
import "./screen-filters.css";

export type MapSite = { id: string; name: string; latitude?: number; longitude?: number; colour?: string };

/** Pins closer than this on screen share one pin, so no two pins sit on top of each other. */
const GROUP_PX = 40;

const mapWords = () => ({
  "Map.Title": t("Map"),
  "Marker.Title": t("Map marker"),
  "NavigationControl.ZoomIn": t("Zoom in"),
  "NavigationControl.ZoomOut": t("Zoom out"),
  "NavigationControl.ResetBearing": t("Reset the map to north"),
  "AttributionControl.ToggleAttribution": t("Show map credits"),
  "Popup.Close": t("Close"),
});

/**
 * The map beside the list of screens. It fits whatever the filters show, a pin
 * picked selects its screen (the list scrolls to it), a screen hovered or picked
 * in the list lights up its pin, and after the map is moved a "Search this area"
 * button narrows the list to what is in view. Screens too close to tell apart
 * share one pin with their count; picking it zooms in on them.
 */
export default function ScreenResultsMap({ sites, selectedId, hoverId, onSelect, onArea, fitKey, label, dark = false }: {
  sites: MapSite[]; selectedId?: string; hoverId?: string; onSelect: (id: string) => void; onArea?: (box: string) => void; fitKey: string; label: string; dark?: boolean;
}) {
  const node = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markers = useRef<Map<string, { marker: Marker; el: HTMLButtonElement; site: MapSite }>>(new Map());
  const groups = useRef<Map<string, MapSite[]>>(new Map());
  const select = useRef(onSelect);
  select.current = onSelect;
  const hot = useRef({ selectedId, hoverId });
  hot.current = { selectedId, hoverId };
  const [broken, setBroken] = useState(false);
  const [problem, setProblem] = useState("");
  const [moved, setMoved] = useState(false);
  const fitting = useRef(false);
  const touched = useRef(false);
  const fitRef = useRef<() => void>(() => undefined);
  const placed = sites.filter((s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude));

  const paint = () => {
    markers.current.forEach(({ el, site }, id) => {
      const group = groups.current.get(id);
      el.hidden = !group;
      if (!group) return;
      const many = group.length > 1;
      el.classList.toggle("is-group", many);
      const dot = el.firstElementChild as HTMLElement;
      dot.textContent = many ? String(group.length) : "";
      el.setAttribute("aria-label", many ? tf("{n} screens here. Zoom in to see them", { n: group.length }) : tf("Show {name}", { name: site.name }));
      el.classList.toggle("is-selected", group.some((s) => s.id === hot.current.selectedId));
      el.classList.toggle("is-hot", group.some((s) => s.id === hot.current.hoverId));
      el.style.zIndex = group.some((s) => s.id === hot.current.hoverId || s.id === hot.current.selectedId) ? "5" : "";
    });
  };
  const regroup = () => {
    const map = mapRef.current;
    if (!map) return;
    const leaders: Array<{ id: string; x: number; y: number }> = [];
    groups.current = new Map();
    markers.current.forEach(({ site }, id) => {
      const p = map.project([site.longitude!, site.latitude!]);
      const near = leaders.find((l) => Math.hypot(l.x - p.x, l.y - p.y) < GROUP_PX);
      if (near) groups.current.get(near.id)!.push(site);
      else { leaders.push({ id, x: p.x, y: p.y }); groups.current.set(id, [site]); }
    });
    paint();
  };

  useEffect(() => {
    if (!node.current || mapRef.current) return;
    let map: MapLibreMap;
    try {
      const style = mapStyle(dark);
      if (typeof style === "object") for (const source of Object.values(style.sources)) if ("attribution" in source && source.attribution) source.attribution = t(source.attribution);
      map = new maplibregl.Map({ container: node.current, style, center: [50, 24.5], zoom: 4.4, attributionControl: false, locale: mapWords(), dragRotate: false, pitchWithRotate: false });
    } catch {
      // Some phones and browsers can't draw maps (no WebGL). The list still works.
      setBroken(true);
      return;
    }
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
    map.once("load", () => { const credits = node.current?.querySelector(".maplibregl-ctrl-attrib"); credits?.classList.remove("maplibregl-compact-show"); credits?.removeAttribute("open"); });
    map.on("error", (event) => {
      const source = (event as { sourceId?: string }).sourceId;
      if (!source || source === "land") setProblem(t("The base map didn't load. The pins still show where each screen is."));
    });
    map.on("moveend", regroup);
    // A move the person made (not one the filters made) offers "Search this area".
    map.on("movestart", (event) => { if ((event as { originalEvent?: unknown }).originalEvent && !fitting.current) { touched.current = true; setMoved(true); } });
    map.once("load", () => fitRef.current());
    mapRef.current = map;
    // A map that changes size (the window, or the phone's Map button) fits the screens again, unless the person has moved it.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => { map.resize(); if (!touched.current) fitRef.current(); });
    observer?.observe(node.current);
    return () => { observer?.disconnect(); markers.current.forEach(({ marker }) => marker.remove()); markers.current.clear(); map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pins for what the filters show.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const keep = new Map(placed.map((s) => [s.id, s]));
    markers.current.forEach(({ marker }, id) => { if (!keep.has(id)) { marker.remove(); markers.current.delete(id); } });
    for (const site of placed) {
      const existing = markers.current.get(site.id);
      if (existing) { existing.site = site; existing.el.style.setProperty("--pin", site.colour ?? "#6a4dff"); continue; }
      const el = document.createElement("button");
      el.type = "button";
      el.className = "sfm-pin";
      el.style.setProperty("--pin", site.colour ?? "#6a4dff");
      el.innerHTML = '<span class="sfm-dot"></span>';
      el.addEventListener("click", (event) => {
        event.stopPropagation();
        const group = groups.current.get(site.id) ?? [site];
        if (group.length > 1) {
          const bounds = new maplibregl.LngLatBounds();
          group.forEach((s) => bounds.extend([s.longitude!, s.latitude!]));
          map.fitBounds(bounds, { padding: 80, maxZoom: Math.max(map.getZoom() + 2, 15), duration: 600 });
        } else select.current(site.id);
      });
      const marker = new maplibregl.Marker({ element: el }).setLngLat([site.longitude!, site.latitude!]).addTo(map);
      markers.current.set(site.id, { marker, el, site });
    }
    regroup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed.map((s) => `${s.id}:${s.colour ?? ""}`).join(",")]);

  // Fit the map to the screens shown whenever the filters change (not when only the map area was searched).
  fitRef.current = () => {
    const map = mapRef.current;
    if (!map || !placed.length) return;
    const box = map.getContainer().getBoundingClientRect();
    if (box.width < 50 || box.height < 50) return;
    const bounds = new maplibregl.LngLatBounds();
    placed.forEach((s) => bounds.extend([s.longitude!, s.latitude!]));
    const pad = Math.min(60, Math.round(Math.min(box.width, box.height) / 6));
    fitting.current = true;
    map.fitBounds(bounds, { padding: pad, maxZoom: 12.5, duration: 0 });
    fitting.current = false;
  };
  useEffect(() => {
    touched.current = false;
    fitRef.current();
    setMoved(false);
  }, [fitKey]);
  // Screens that arrive later (the list loading, or the free-days check) are fitted too, unless the person has moved the map.
  const ids = placed.map((s) => s.id).join(",");
  useEffect(() => { if (!touched.current) fitRef.current(); }, [ids]);

  // Light up the hovered or picked screen; bring a picked one into view.
  useEffect(() => {
    paint();
    const map = mapRef.current;
    const site = placed.find((s) => s.id === selectedId);
    if (site && map && !map.getBounds().contains([site.longitude!, site.latitude!])) {
      fitting.current = true;
      map.easeTo({ center: [site.longitude!, site.latitude!], duration: 500 });
      window.setTimeout(() => { fitting.current = false; }, 700);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, hoverId]);

  if (broken) return <div className="sfl-off" role="status">{t("This browser can't show the map. The list has every screen.")}</div>;

  const searchArea = () => {
    const map = mapRef.current;
    if (!map || !onArea) return;
    const b = map.getBounds();
    const r = (n: number) => Math.round(n * 1000) / 1000;
    onArea([r(b.getSouth()), r(b.getWest()), r(b.getNorth()), r(b.getEast())].join(","));
    setMoved(false);
  };

  return (
    <>
      <div ref={node} className="sfl-canvas" style={{ position: "absolute", inset: 0 }} role="region" aria-label={label} />
      {moved && onArea && <button type="button" className="sfl-area" onClick={searchArea} data-testid="button-search-area"><Search size={15} aria-hidden /> {t("Search this area")}</button>}
      {problem && <div className="sfl-mapnote" role="status">{problem}</div>}
      {!placed.length && sites.length > 0 && <div className="sfl-mapnote">{t("These screens have no map position yet.")}</div>}
    </>
  );
}
