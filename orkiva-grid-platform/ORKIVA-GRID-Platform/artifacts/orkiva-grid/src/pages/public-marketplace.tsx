import { lazy, Suspense, useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarClock,
  Compass,
  Grid2X2,
  Map,
  MapPin,
  Maximize2,
  MonitorUp,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { ScreenScene } from "@/components/motion";
import { PublicFrame } from "@/pages/premium-public";
import { SiteClosing } from "@/pages/site-pages";
import { apiUrl } from "@/lib/api-url";
import { CITIES, cityOf } from "@/lib/cities";

type PublicMarketplaceSite = {
  id: string;
  name: string;
  venue: string;
  location: string;
  category: string;
  imageUrl: string;
  status: string;
  score: number;
  orientation: string;
  resolution: string;
  verified: boolean;
  capabilities: string[];
  availability: string;
  nextWindow: string;
  building?: string;
  street?: string;
  size?: string;
  dailyViews?: number;
  latitude?: number;
  longitude?: number;
  country?: string;
  format?: "digital" | "printed";
  minDays?: number;
};

type PublicMarketplaceResponse = {
  generatedAt: string;
  market: string;
  commercialAccess: string;
  sites: PublicMarketplaceSite[];
};

async function getPublicMarketplace(): Promise<PublicMarketplaceResponse> {
  const response = await fetch(apiUrl("/api/public/marketplace"));
  const body = (await response.json().catch(() => ({}))) as Partial<
    PublicMarketplaceResponse & { error: string }
  >;
  if (!response.ok || !Array.isArray(body.sites)) {
    throw new Error(body.error ?? "Marketplace preview is temporarily unavailable");
  }
  return body as PublicMarketplaceResponse;
}

const PublicScreenMap = lazy(() => import("@/components/public-screen-map"));

const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 1000).toLocaleString("en-GB")}k` : n.toLocaleString("en-GB"));
const slotsOf = (site: PublicMarketplaceSite) => {
  const m = /(\d+) of (\d+)/.exec(site.nextWindow);
  return m ? { free: Number(m[1]), total: Number(m[2]) } : null;
};
const isFull = (site: PublicMarketplaceSite) => /fully booked/i.test(site.availability);
const pixels = (r: string) => r.replace(/x/i, " × ");

/** Remember the screen they liked, so booking opens with it picked after they sign up or sign in. */
function rememberScreen(id: string) {
  try { localStorage.setItem("orkiva.screen", id); } catch { /* private mode */ }
}

function ScreenCard({ site, onMap }: { site: PublicMarketplaceSite; onMap: () => void }) {
  const [, navigate] = useLocation();
  const slots = slotsOf(site);
  const full = isFull(site);
  return (
    <article className="pm-card ox-card" data-testid={`public-site-${site.id}`}>
      <div className="ox-card-media">
        <ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} label={`${site.name}, ${site.venue} screen`} />
        <span className={`ox-chip ${full ? "is-muted" : ""}`}>
          {full ? "Fully booked" : <><i className="ox-live" aria-hidden /> Free to book</>}
        </span>
        {site.verified && <span className="ox-chip is-right"><ShieldCheck size={12} /> Permit checked</span>}
        <span className="ox-chip is-bottom"><MonitorUp size={12} /> {site.orientation}{/\d/.test(site.resolution) ? ` · ${pixels(site.resolution)}` : ""}</span>
      </div>
      <div className="ox-card-body">
        <h3>{site.name}</h3>
        <p className="ox-card-place"><MapPin size={13} /> {[site.building, site.location].filter(Boolean).join(", ")} · {site.venue}</p>
        <dl className="ox-facts">
          {site.dailyViews ? <div><dt><Users size={13} /> People a day</dt><dd>{compact(site.dailyViews)}</dd></div> : null}
          {site.size ? <div><dt><Maximize2 size={13} /> Size</dt><dd>{site.size}</dd></div> : null}
          {site.format === "printed" ? <div><dt><CalendarClock size={13} /> Shortest booking</dt><dd>{site.minDays ?? 7} days</dd></div>
          : <div><dt><CalendarClock size={13} /> Free slots</dt><dd>{slots ? `${slots.free} of ${slots.total}` : full ? "None" : "Ask"}</dd></div>}
        </dl>
        {slots && (
          <div className="ox-meter" role="img" aria-label={`${slots.free} of ${slots.total} slots free`}>
            <span style={{ width: `${slots.total ? (slots.free / slots.total) * 100 : 0}%` }} />
          </div>
        )}
        <div className="ox-card-actions">
          <button
            type="button"
            className="pg-button sx-btn ox-book"
            onClick={() => { rememberScreen(site.id); navigate("/create-account"); }}
            data-testid={`book-${site.id}`}
            disabled={full}
          >
            {full ? "Fully booked" : "Book this screen"} {!full && <ArrowRight size={14} />}
          </button>
          {site.latitude !== undefined && (
            <button type="button" className="ox-ghost" onClick={onMap} aria-label={`Show ${site.name} on the map`}>
              <Map size={15} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function PublicMarketplace() {
  const marketplace = useQuery({
    queryKey: ["public-marketplace"],
    queryFn: getPublicMarketplace,
    staleTime: 60_000,
  });
  const params = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const [query, setQuery] = useState(() => (params.get("q") ?? "").slice(0, 80));
  const [city, setCity] = useState(() => CITIES.find((c) => c.name === params.get("city"))?.name ?? "All");
  const [category, setCategory] = useState("All");
  const [view, setView] = useState<"cards" | "map">("cards");
  const [selectedId, setSelectedId] = useState("");
  const sites = marketplace.data?.sites ?? [];
  const categories = useMemo(() => ["All", ...Array.from(new Set(sites.map((site) => site.category)))], [sites]);
  const visibleSites = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return sites.filter((site) => {
      const categoryMatch = (category === "All" || site.category === category) && (city === "All" || cityOf(site) === city);
      const queryMatch = !normalized || [site.name, site.venue, site.location, site.category, site.building, site.street]
        .filter(Boolean).join(" ").toLowerCase().includes(normalized);
      return categoryMatch && queryMatch;
    });
  }, [sites, query, category, city]);
  const selected = visibleSites.find((site) => site.id === selectedId) ?? visibleSites[0];
  const people = sites.reduce((sum, s) => sum + (s.dailyViews ?? 0), 0);
  const cities = CITIES.map((c) => [c.name, sites.filter((s) => cityOf(s) === c.name).length] as const).filter(([, n]) => n > 0);
  const [, navigate] = useLocation();

  return (
    <PublicFrame page="marketplace">
      <section className="hm-hero is-short" aria-labelledby="marketplace-title">
        <img className="hm-hero-bg" src="/images/hfd-all-advertiser-v1.jpg" alt="" fetchPriority="high" />
        <div className="hm-hero-shade" aria-hidden />
        <div className="hm-hero-scan" aria-hidden />
        <div className="sx-wrap hm-short">
          <span className="hm-pill"><i className="hm-live" aria-hidden /> {sites.length ? `${sites.length} screens free to book` : "Screens you can book"}</span>
          <h1 id="marketplace-title"><span className="ox-words"><span className="sr-only">Find a screen. Book it in minutes.</span>{"Find a screen. Book it in minutes.".split(" ").map((w, i) => <span key={i} aria-hidden style={{ "--w": i } as CSSProperties}>{w}{"\u00a0"}</span>)}</span></h1>
          <p className="hm-hero-line ox-rise" style={{ "--d": "420ms" } as CSSProperties}>
            Every screen has a checked permit.{people ? ` Together they reach about ${compact(people)} people a day.` : ""}
          </p>
          <div className="hm-hero-actions ox-rise" style={{ "--d": "560ms" } as CSSProperties}>
            <a className="pg-button sx-btn hm-btn-light" href="#inventory">See the screens</a>
            <Link className="hm-btn-glass" href="/create-account">Create a free account</Link>
          </div>
        </div>
      </section>

      <section id="inventory" className="pm-marketplace" aria-labelledby="inventory-title">
        <div className="pm-section-heading">
          <div>
            <span className="sx-eyebrow">All screens</span>
            <h2 id="inventory-title">Browse the screens.</h2>
          </div>
          <div className="pm-view-switch ox-switch" aria-label="Marketplace view" data-view={view}>
            <span className="ox-switch-thumb" aria-hidden />
            <button type="button" className={view === "cards" ? "is-active" : ""} onClick={() => setView("cards")} aria-pressed={view === "cards"}>
              <Grid2X2 size={14} /> Cards
            </button>
            <button type="button" className={view === "map" ? "is-active" : ""} onClick={() => setView("map")} aria-pressed={view === "map"} data-testid="public-marketplace-map-toggle">
              <Map size={14} /> Map
            </button>
          </div>
        </div>

        <div className="pm-filterbar">
          <label className="pm-search">
            <Search size={16} />
            <span className="sr-only">Search screens</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search area, building or venue" data-testid="public-marketplace-search" />
          </label>
          {cities.length > 1 && (
            <div className="pm-categories is-cities" aria-label="Filter by city">
              {[["All", sites.length] as const, ...cities].map(([name, n]) => (
                <button type="button" key={name} className={city === name ? "is-active" : ""} onClick={() => setCity(name)} aria-pressed={city === name} data-testid={`public-marketplace-city-${name.toLowerCase().replace(/\s+/g, "-")}`}>
                  {name === "All" ? "All cities" : name}
                  <small>{n}</small>
                </button>
              ))}
            </div>
          )}
          <div className="pm-categories" aria-label="Filter by place">
            {categories.map((item) => (
              <button type="button" key={item} className={category === item ? "is-active" : ""} onClick={() => setCategory(item)} aria-pressed={category === item}>
                {item}
                <small>{item === "All" ? sites.length : sites.filter((s) => s.category === item).length}</small>
              </button>
            ))}
          </div>
        </div>

        {marketplace.isLoading && (
          <div className="pm-card-grid" role="status" aria-label="Loading screens">
            {[0, 1, 2, 3].map((i) => <div key={i} className="ox-skeleton" />)}
          </div>
        )}
        {marketplace.isError && (
          <div className="pm-error" role="alert">
            <ShieldCheck size={20} />
            <div>
              <strong>We couldn't load the screens just now.</strong>
              <span>{marketplace.error.message}</span>
            </div>
            <button type="button" onClick={() => marketplace.refetch()}>Try again</button>
          </div>
        )}

        {!marketplace.isLoading && !marketplace.isError && view === "cards" && visibleSites.length > 0 && (
          <>
            <p className="ox-count" aria-live="polite">{visibleSites.length} {visibleSites.length === 1 ? "screen" : "screens"}{category !== "All" ? ` in ${category.toLowerCase()}` : ""}{city !== "All" ? ` in ${city}` : ""}</p>
            <div className="pm-card-grid ox-grid" key={`${category}|${query}|${city}`}>
              {visibleSites.map((site, i) => (
                <div key={site.id} className="ox-grid-item" style={{ "--ox-i": Math.min(i, 8) } as CSSProperties}>
                  <ScreenCard site={site} onMap={() => { setSelectedId(site.id); setView("map"); }} />
                </div>
              ))}
            </div>
          </>
        )}

        {!marketplace.isLoading && !marketplace.isError && view === "map" && visibleSites.length > 0 && (
          <div className="ox-map-layout" data-testid="public-marketplace-map">
            <aside>
              <ul className="ox-map-list">
                {visibleSites.map((site) => (
                  <li key={site.id}>
                    <button type="button" className={selected?.id === site.id ? "is-active" : ""} onClick={() => setSelectedId(site.id)}>
                      <span className="ox-map-thumb"><ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} playing={selected?.id === site.id} /></span>
                      <span><b>{site.name}</b><small>{site.location} · {site.venue}</small></span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
            <div className="ox-map-wrap">
              <Suspense fallback={<div className="ox-map ox-skeleton" />}>
                <PublicScreenMap
                  sites={visibleSites.map((s) => ({ id: s.id, name: s.name, latitude: s.latitude, longitude: s.longitude, full: isFull(s) }))}
                  selectedId={selected?.id}
                  onSelect={setSelectedId}
                />
              </Suspense>
              {selected && (
                <div className="ox-map-card ox-fade" key={selected.id}>
                  <div className="ox-map-card-media"><ScreenScene id={selected.id} venue={selected.venue} resolution={selected.resolution} orientation={selected.orientation} /></div>
                  <div>
                    <b>{selected.name}</b>
                    <small>{[selected.building, selected.location].filter(Boolean).join(", ")}</small>
                    <small>{selected.dailyViews ? `${compact(selected.dailyViews)} people a day · ` : ""}{selected.nextWindow}</small>
                    <button type="button" className="pg-button sx-btn" onClick={() => { rememberScreen(selected.id); navigate("/create-account"); }} disabled={isFull(selected)}>
                      {isFull(selected) ? "Fully booked" : "Book this screen"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {!marketplace.isLoading && !marketplace.isError && visibleSites.length === 0 && (
          <div className="pm-empty">
            <Compass size={25} />
            <h3>{sites.length ? "No screens match that search." : "No screens are open for booking yet."}</h3>
            {sites.length > 0 && (
              <button type="button" onClick={() => { setQuery(""); setCategory("All"); }}>Clear filters</button>
            )}
          </div>
        )}

        <p className="ox-signin-note">
          Prices show once you're signed in. <Link href="/sign-in?returnTo=/send-ad">I have an account <ArrowRight size={13} /></Link>
        </p>
      </section>

      <SiteClosing />
    </PublicFrame>
  );
}
