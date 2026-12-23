import { useEffect, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap, type Marker } from "maplibre-gl";
import { mapStyle } from "@/lib/map-style";
import { t, tf } from "@/lib/site-lang";
import "maplibre-gl/dist/maplibre-gl.css";


export type MapSite = { id: string; name: string; latitude?: number; longitude?: number; full?: boolean };

/** The map's own buttons and hints, in the reader's language. */
const mapWords = () => ({
  "Map.Title": t("Map"),
  "Marker.Title": t("Map marker"),
  "NavigationControl.ZoomIn": t("Zoom in"),
  "NavigationControl.ZoomOut": t("Zoom out"),
  "NavigationControl.ResetBearing": t("Reset the map to north"),
  "AttributionControl.ToggleAttribution": t("Show map credits"),
  "Popup.Close": t("Close"),
  "CooperativeGesturesHandler.WindowsHelpText": t("Use Ctrl and scroll to zoom the map"),
  "CooperativeGesturesHandler.MacHelpText": t("Use ⌘ and scroll to zoom the map"),
  "CooperativeGesturesHandler.MobileHelpText": t("Use two fingers to move the map"),
});

/** Pins closer than this on screen share one pin, so no two pins sit on top of each other. */
const GROUP_PX = 46;

/**
 * A real map of the public screens. Pins pulse, the map fits whatever the
 * filters show, and picking a pin (or a card) selects that screen. Screens too
 * close to tell apart at the current zoom share one pin with their count; picking
 * it zooms in on them. The base map comes from VITE_MAP_STYLE_URL, so an
 * on-premises install can point it at its own tile server.
 */
export default function PublicScreenMap({ sites, selectedId, onSelect }: { sites: MapSite[]; selectedId?: string; onSelect: (id: string) => void }) {
  const node = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markers = useRef<Map<string, { marker: Marker; el: HTMLButtonElement; site: MapSite }>>(new Map());
  const groups = useRef<Map<string, MapSite[]>>(new Map());
  const select = useRef(onSelect);
  select.current = onSelect;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const [problem, setProblem] = useState("");
  const [broken, setBroken] = useState(false);
  const placed = sites.filter((s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude));

  // Which pins show at this zoom: the first pin of each close group stands for the group.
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
    markers.current.forEach(({ el, site }, id) => {
      const group = groups.current.get(id);
      el.hidden = !group;
      if (!group) return;
      const many = group.length > 1;
      el.classList.toggle("is-group", many);
      el.dataset.count = many ? String(group.length) : "";
      el.setAttribute("aria-label", many ? tf("{n} screens here. Zoom in to see them", { n: group.length }) : tf("Show {name}", { name: site.name }));
      el.classList.toggle("is-selected", group.some((s) => s.id === selectedRef.current));
    });
  };

  useEffect(() => {
    if (!node.current || mapRef.current) return;
    // The base map's credit line, in the reader's language.
    const style = mapStyle();
    if (typeof style !== "string" && style.sources.land && "attribution" in style.sources.land) {
      style.sources.land = { ...style.sources.land, attribution: t("Made with Natural Earth") } as typeof style.sources.land;
    }
    // Some phones and browsers can't draw maps (no WebGL, or it is switched off).
    // Then the map says so plainly and the list beside it still works.
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: node.current,
        style,
        center: [52, 24.8],
        zoom: 4.6,
        attributionControl: false,
        cooperativeGestures: true,
        locale: mapWords(),
      });
    } catch {
      setBroken(true);
      return;
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    // The credits sit at the top so they never cover the picked screen's card at the bottom.
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "top-left");
    // Start with the credits folded to their small button; a tap opens them.
    map.once("load", () => {
      const credits = node.current?.querySelector(".maplibregl-ctrl-attrib");
      credits?.classList.remove("maplibregl-compact-show");
      credits?.removeAttribute("open");
    });
    // Only a failed base map is worth a note: the pins work without it.
    map.on("error", (event) => {
      const source = (event as { sourceId?: string }).sourceId;
      if (!source || source === "land") setProblem("The base map didn't load. The pins still show where each screen is.");
    });
    map.on("moveend", regroup);
    mapRef.current = map;
    return () => { markers.current.forEach(({ marker }) => marker.remove()); markers.current.clear(); map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pins for what the filters show; fit the map to them.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const keep = new Set(placed.map((s) => s.id));
    markers.current.forEach(({ marker }, id) => { if (!keep.has(id)) { marker.remove(); markers.current.delete(id); } });
    placed.forEach((site, i) => {
      if (markers.current.has(site.id)) return;
      const el = document.createElement("button");
      el.type = "button";
      el.className = `ox-pin${site.full ? " is-full" : ""}`;
      el.style.setProperty("--ox-i", String(i % 8));
      el.setAttribute("aria-label", tf("Show {name}", { name: site.name }));
      el.innerHTML = '<span class="ox-pin-ring"></span><span class="ox-pin-dot"></span>';
      el.addEventListener("click", () => {
        const group = groups.current.get(site.id) ?? [site];
        if (group.length > 1) {
          const bounds = new maplibregl.LngLatBounds();
          group.forEach((s) => bounds.extend([s.longitude!, s.latitude!]));
          map.fitBounds(bounds, { padding: 80, maxZoom: 15, duration: 700 });
        } else select.current(site.id);
      });
      const marker = new maplibregl.Marker({ element: el }).setLngLat([site.longitude!, site.latitude!]).addTo(map);
      markers.current.set(site.id, { marker, el, site });
    });
    if (placed.length) {
      const bounds = new maplibregl.LngLatBounds();
      placed.forEach((s) => bounds.extend([s.longitude!, s.latitude!]));
      map.fitBounds(bounds, { padding: 70, maxZoom: 12.5, duration: 900 });
    }
    regroup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed.map((s) => s.id).join(",")]);

  // Highlight the picked screen and fly to it, close enough to tell it from its neighbours.
  useEffect(() => {
    const map = mapRef.current;
    const site = placed.find((s) => s.id === selectedId);
    if (site && map) map.easeTo({ center: [site.longitude!, site.latitude!], zoom: Math.max(map.getZoom(), 11), duration: 700 });
    regroup();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  if (broken) {
    return (
      <div className="ox-map ox-map-off" role="status">
        <p>{t("This browser can't show the map. Pick a screen from the list to see it.")}</p>
      </div>
    );
  }

  return (
    <div className="ox-map">
      <div ref={node} className="ox-map-canvas" role="region" aria-label={t("Map of screens you can book")} />
      {problem && <div className="ox-map-note" role="status">{t(problem)}</div>}
      {!placed.length && <div className="ox-map-note">{t("These screens have no map position yet.")}</div>}
    </div>
  );
}
