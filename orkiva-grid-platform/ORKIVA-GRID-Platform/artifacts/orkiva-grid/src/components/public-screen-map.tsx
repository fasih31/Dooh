import { useEffect, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap, type Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

const DEFAULT_STYLE = "https://demotiles.maplibre.org/style.json";

export type MapSite = { id: string; name: string; latitude?: number; longitude?: number; full?: boolean };

/**
 * A real map of the public screens. Pins pulse, the map fits whatever the
 * filters show, and picking a pin (or a card) selects that screen.
 * The base map comes from VITE_MAP_STYLE_URL, so an on-premises install can
 * point it at its own tile server.
 */
export default function PublicScreenMap({ sites, selectedId, onSelect }: { sites: MapSite[]; selectedId?: string; onSelect: (id: string) => void }) {
  const node = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markers = useRef<Map<string, { marker: Marker; el: HTMLButtonElement }>>(new Map());
  const [problem, setProblem] = useState("");
  const placed = sites.filter((s) => Number.isFinite(s.latitude) && Number.isFinite(s.longitude));

  useEffect(() => {
    if (!node.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: node.current,
      style: (import.meta.env.VITE_MAP_STYLE_URL as string | undefined) || DEFAULT_STYLE,
      center: [52, 24.8],
      zoom: 4.6,
      attributionControl: false,
      cooperativeGestures: true,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    map.on("error", () => setProblem("The base map didn't load. The pins still show where each screen is."));
    mapRef.current = map;
    return () => { markers.current.forEach(({ marker }) => marker.remove()); markers.current.clear(); map.remove(); mapRef.current = null; };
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
      el.setAttribute("aria-label", `Show ${site.name}`);
      el.innerHTML = '<span class="ox-pin-ring"></span><span class="ox-pin-dot"></span>';
      el.addEventListener("click", () => onSelect(site.id));
      const marker = new maplibregl.Marker({ element: el }).setLngLat([site.longitude!, site.latitude!]).addTo(map);
      markers.current.set(site.id, { marker, el });
    });
    if (placed.length) {
      const bounds = new maplibregl.LngLatBounds();
      placed.forEach((s) => bounds.extend([s.longitude!, s.latitude!]));
      map.fitBounds(bounds, { padding: 70, maxZoom: 12.5, duration: 900 });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placed.map((s) => s.id).join(",")]);

  // Highlight the picked screen and fly to it.
  useEffect(() => {
    markers.current.forEach(({ el }, id) => el.classList.toggle("is-selected", id === selectedId));
    const site = placed.find((s) => s.id === selectedId);
    if (site && mapRef.current) mapRef.current.easeTo({ center: [site.longitude!, site.latitude!], duration: 700 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  return (
    <div className="ox-map">
      <div ref={node} className="ox-map-canvas" aria-label="Map of screens you can book" />
      {problem && <div className="ox-map-note" role="status">{problem}</div>}
      {!placed.length && <div className="ox-map-note">These screens have no map position yet.</div>}
    </div>
  );
}
