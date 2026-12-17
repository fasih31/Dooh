import { lh, siteLang, t, tf } from "@/lib/site-lang";
import { placeLine, placeList, placeMatches, placeName, rememberPlacesIn } from "@/lib/place-names";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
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
import { ScreenMediaView } from "@/components/screen-media";
import { PublicFrame } from "@/pages/premium-public";
import { SiteClosing } from "@/pages/site-pages";
import { apiUrl } from "@/lib/api-url";
import { track } from "@/lib/analytics";
import { CITIES, cityOf } from "@/lib/cities";
import { inSiteCountry } from "@/lib/site-country";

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
  /** The owner's own photos and video of the screen. */
  photos?: string[];
  videoUrl?: string | null;
  /** Arabic for the name, area, venue and street address, shown on Arabic pages. */
  nameAr?: string | null;
  locationAr?: string | null;
  venueAr?: string | null;
  addressAr?: string | null;
};

/** Where a screen is, in the reader's language: the owner's Arabic address, else the building and area. */
const whereIs = (site: PublicMarketplaceSite) =>
  siteLang() === "ar" && site.addressAr ? site.addressAr : placeList([site.building, placeName(site.location, site.locationAr)].filter((part): part is string => Boolean(part)));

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
  rememberPlacesIn(body.sites);
  return { ...(body as PublicMarketplaceResponse), sites: body.sites.filter((site) => inSiteCountry(site.country)) };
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
        <ScreenMediaView photos={site.photos} videoUrl={site.videoUrl} name={placeName(site.name, site.nameAr)}
          fallback={<ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} label={placeList([placeName(site.name, site.nameAr), placeName(site.venue, site.venueAr)])} />} />
        <span className={`ox-chip ${full ? "is-muted" : ""}`}>
          {full ? "Fully booked" : <><i className="ox-live" aria-hidden /> {t("Free to book")}</>}
        </span>
        {site.verified && <span className="ox-chip is-right"><ShieldCheck size={12} /> {t("Permit checked")}</span>}
        <span className="ox-chip is-bottom"><MonitorUp size={12} /> {t(site.orientation)}{t(/\d/.test(site.resolution) ? ` · ${pixels(site.resolution)}` : "")}</span>
      </div>
      <div className="ox-card-body">
        <h3>{placeName(site.name, site.nameAr)}</h3>
        <p className="ox-card-place"><MapPin size={13} /> {whereIs(site)} · {placeName(site.venue, site.venueAr)}</p>
        <dl className="ox-facts">
          {site.dailyViews ? <div><dt><Users size={13} /> {t("People a day")}</dt><dd>{t(compact(site.dailyViews))}</dd></div> : null}
          {site.size ? <div><dt><Maximize2 size={13} /> {t("Size")}</dt><dd>{t(site.size)}</dd></div> : null}
          {site.format === "printed" ? <div><dt><CalendarClock size={13} /> {t("Shortest booking")}</dt><dd>{site.minDays ?? 7} {t("days")}</dd></div>
          : <div><dt><CalendarClock size={13} /> {t("Free slots")}</dt><dd>{t(slots ? `${slots.free} of ${slots.total}` : full ? "None" : "Ask")}</dd></div>}
        </dl>
        {slots && (
          <div className="ox-meter" role="img" aria-label={tf("{free} of {total} slots free", { free: slots.free, total: slots.total })}>
            <span style={{ width: `${slots.total ? (slots.free / slots.total) * 100 : 0}%` }} />
          </div>
        )}
        <div className="ox-card-actions">
          <button
            type="button"
            className="pg-button sx-btn ox-book"
            onClick={() => { rememberScreen(site.id); navigate(lh("/create-account")); }}
            data-testid={`book-${site.id}`}
            disabled={full}
          >
            {t(full ? "Fully booked" : "Book this screen")} {!full && <ArrowRight size={14} />}
          </button>
          {site.latitude !== undefined && (
            <button type="button" className="ox-ghost" onClick={onMap} aria-label={tf("Show {name} on the map", { name: site.name })}>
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
  // Analytics hears only the city and screen type picked, never the words typed in the search box.
  const firstFilter = useRef(true);
  useEffect(() => {
    if (firstFilter.current && city === "All" && category === "All") { firstFilter.current = false; return; }
    firstFilter.current = false;
    track("search", { search_term: `${city} / ${category}`, city, screen_type: category });
  }, [city, category]);
  const [view, setView] = useState<"cards" | "map">("cards");
  const [selectedId, setSelectedId] = useState("");
  const sites = marketplace.data?.sites ?? [];
  const categories = useMemo(() => ["All", ...Array.from(new Set(sites.map((site) => site.category)))], [sites]);
  const visibleSites = useMemo(() => {
    const normalized = query.trim();
    return sites.filter((site) => {
      const categoryMatch = (category === "All" || site.category === category) && (city === "All" || cityOf(site) === city);
      const queryMatch = !normalized || placeMatches(normalized, [site.name, site.venue, site.location, site.category, site.building, site.street, site.nameAr, site.venueAr, site.locationAr, site.addressAr]);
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
          <span className="hm-pill"><i className="hm-live" aria-hidden /> {t(sites.length ? `${sites.length} screens free to book` : "Screens you can book")}</span>
          <h1 id="marketplace-title"><span className="ox-words"><span className="sr-only">{t("Find a screen. Book it in minutes.")}</span>{t("Find a screen. Book it in minutes.").split(" ").map((w, i) => <span key={i} aria-hidden style={{ "--w": i } as CSSProperties}>{w}{"\u00a0"}</span>)}</span></h1>
          <p className="hm-hero-line ox-rise" style={{ "--d": "420ms" } as CSSProperties}>
            {t("Every screen has a checked permit.")}{t(people ? ` Together they reach about ${compact(people)} people a day.` : "")}
          </p>
          <div className="hm-hero-actions ox-rise" style={{ "--d": "560ms" } as CSSProperties}>
            <a className="pg-button sx-btn hm-btn-light" href="#inventory">{t("See the screens")}</a>
            <Link className="hm-btn-glass" href={lh("/create-account")}>{t("Create a free account")}</Link>
          </div>
        </div>
      </section>

      <section id="inventory" className="pm-marketplace" aria-labelledby="inventory-title">
        <div className="pm-section-heading">
          <div>
            <span className="sx-eyebrow">{t("All screens")}</span>
            <h2 id="inventory-title">{t("Browse the screens.")}</h2>
          </div>
          <div className="pm-view-switch ox-switch" aria-label={t("Marketplace view")} data-view={view}>
            <span className="ox-switch-thumb" aria-hidden />
            <button type="button" className={view === "cards" ? "is-active" : ""} onClick={() => setView("cards")} aria-pressed={view === "cards"}>
              <Grid2X2 size={14} /> {t("Cards")}
            </button>
            <button type="button" className={view === "map" ? "is-active" : ""} onClick={() => setView("map")} aria-pressed={view === "map"} data-testid="public-marketplace-map-toggle">
              <Map size={14} /> {t("Map")}
            </button>
          </div>
        </div>

        <div className="pm-filterbar">
          <label className="pm-search">
            <Search size={16} />
            <span className="sr-only">{t("Search screens")}</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search area, building or venue")} data-testid="public-marketplace-search" />
          </label>
          {cities.length > 1 && (
            <div className="pm-categories is-cities" aria-label={t("Filter by city")}>
              {[["All", sites.length] as const, ...cities].map(([name, n]) => (
                <button type="button" key={name} className={city === name ? "is-active" : ""} onClick={() => setCity(name)} aria-pressed={city === name} data-testid={`public-marketplace-city-${name.toLowerCase().replace(/\s+/g, "-")}`}>
                  {t(name === "All" ? "All cities" : name)}
                  <small>{n}</small>
                </button>
              ))}
            </div>
          )}
          <div className="pm-categories" aria-label={t("Filter by place")}>
            {categories.map((item) => (
              <button type="button" key={item} className={category === item ? "is-active" : ""} onClick={() => setCategory(item)} aria-pressed={category === item}>
                {t(item)}
                <small>{item === "All" ? sites.length : sites.filter((s) => s.category === item).length}</small>
              </button>
            ))}
          </div>
        </div>

        {marketplace.isLoading && (
          <div className="pm-card-grid" role="status" aria-label={t("Loading screens")}>
            {[0, 1, 2, 3].map((i) => <div key={i} className="ox-skeleton" />)}
          </div>
        )}
        {marketplace.isError && (
          <div className="pm-error" role="alert">
            <ShieldCheck size={20} />
            <div>
              <strong>{t("We couldn't load the screens just now.")}</strong>
              <span>{t(marketplace.error.message)}</span>
            </div>
            <button type="button" onClick={() => marketplace.refetch()}>{t("Try again")}</button>
          </div>
        )}

        {!marketplace.isLoading && !marketplace.isError && view === "cards" && visibleSites.length > 0 && (
          <>
            <p className="ox-count" aria-live="polite">{visibleSites.length === 1 ? t("1 screen") : tf("{n} screens", { n: visibleSites.length })}{category !== "All" ? ` ${tf("in {place}", { place: t(category.toLowerCase()) })}` : ""}{city !== "All" ? ` ${tf("in {place}", { place: t(city) })}` : ""}</p>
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
                      <span className="ox-map-thumb">{site.photos?.[0] ? <img src={apiUrl(site.photos[0])} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} playing={selected?.id === site.id} />}</span>
                      <span><b>{placeName(site.name, site.nameAr)}</b><small>{placeLine([site.location, site.locationAr], [site.venue, site.venueAr])}</small></span>
                    </button>
                  </li>
                ))}
              </ul>
            </aside>
            <div className="ox-map-wrap">
              <Suspense fallback={<div className="ox-map ox-skeleton" />}>
                <PublicScreenMap
                  sites={visibleSites.map((s) => ({ id: s.id, name: placeName(s.name, s.nameAr), latitude: s.latitude, longitude: s.longitude, full: isFull(s) }))}
                  selectedId={selected?.id}
                  onSelect={setSelectedId}
                />
              </Suspense>
              {selected && (
                <div className="ox-map-card ox-fade" key={selected.id}>
                  <div className="ox-map-card-media"><ScreenMediaView photos={selected.photos} videoUrl={selected.videoUrl} name={placeName(selected.name, selected.nameAr)} compact fallback={<ScreenScene id={selected.id} venue={selected.venue} resolution={selected.resolution} orientation={selected.orientation} />} /></div>
                  <div>
                    <b>{placeName(selected.name, selected.nameAr)}</b>
                    <small>{whereIs(selected)}</small>
                    <small>{t(selected.dailyViews ? `${compact(selected.dailyViews)} people a day · ` : "")}{t(selected.nextWindow)}</small>
                    <button type="button" className="pg-button sx-btn" onClick={() => { rememberScreen(selected.id); navigate(lh("/create-account")); }} disabled={isFull(selected)}>
                      {t(isFull(selected) ? "Fully booked" : "Book this screen")}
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
            <h3>{t(sites.length ? "No screens match that search." : "No screens are open for booking yet.")}</h3>
            {sites.length > 0 && (
              <button type="button" onClick={() => { setQuery(""); setCategory("All"); setCity("All"); }}>{t("Clear filters")}</button>
            )}
          </div>
        )}

        <p className="ox-signin-note">
          {t("Prices show once you're signed in.")} <Link href={lh("/sign-in?returnTo=/send-ad")}>{t("I have an account")} <ArrowRight size={13} /></Link>
        </p>
      </section>

      <SiteClosing />
    </PublicFrame>
  );
}
