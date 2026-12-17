import type { StyleSpecification } from "maplibre-gl";

/**
 * The base map under every map on the platform.
 *
 * By default it is our own: plain land and sea drawn from a small file served
 * by this website (public/maps/region-land.geojson, from Natural Earth, which
 * is in the public domain). Nothing is loaded from another company, so a
 * visitor's address never reaches a map provider. It has coastlines only, no
 * borders or place names.
 *
 * A contracted or on-premises tile server can replace it: set
 * VITE_MAP_STYLE_URL at build time, and its host is added to the site's
 * security headers by the build.
 */
export function mapStyle(dark = false): string | StyleSpecification {
  const configured = (import.meta.env.VITE_MAP_STYLE_URL as string | undefined)?.trim();
  if (configured) return configured;
  const base = (import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");
  return {
    version: 8,
    name: "ORKIVA base map",
    sources: {
      land: { type: "geojson", data: `${base}maps/region-land.geojson`, attribution: "Made with Natural Earth" },
    },
    layers: [
      { id: "sea", type: "background", paint: { "background-color": dark ? "#0f1724" : "#dbe7f3" } },
      { id: "land", type: "fill", source: "land", paint: { "fill-color": dark ? "#1c2535" : "#f6f4ef" } },
      { id: "coast", type: "line", source: "land", paint: { "line-color": dark ? "#2f3b52" : "#c9d3de", "line-width": 1 } },
    ],
  };
}
