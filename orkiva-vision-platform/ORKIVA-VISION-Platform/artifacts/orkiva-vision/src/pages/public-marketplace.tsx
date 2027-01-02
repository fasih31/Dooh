// First, so the website's styles load before the screen list's own and never override them.
import { PublicFrame } from "@/pages/premium-public";
import "@/site-home.css";
import { JoinLink, useStartBooking } from "@/components/join-link";
import { lh, t, tf } from "@/lib/site-lang";
import { heroPhoto } from "@/lib/photo";
import { placeList, placeName, rememberPlacesIn, wherePlace } from "@/lib/place-names";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { NoResults, ScreenFilters, useScreenFilters } from "@/components/screen-filters";
import { CompactCard, CompactSkeleton, DetailDialog, ScreenResults, useSplit } from "@/components/screen-results";
import { ScreenSheet, SheetSection, type SheetChip, type SheetFact } from "@/components/screen-sheet";
import { applyFilters, cityFor, cityWords, faceArea, type FilterItem } from "@/lib/screen-filters";
import { publicFreeDays, useBusyOnDates } from "@/lib/screen-filter-dates";
import { useQuery } from "@tanstack/react-query";
import { Queries } from "@/lib/query-client";
import {
  ArrowRight,
  CalendarClock,
  Image as ImageIcon,
  Map,
  MapPin,
  Maximize2,
  MonitorUp,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { Link } from "wouter";
import { ScreenScene } from "@/components/motion";
import { ScreenMediaView } from "@/components/screen-media";
import { SiteClosing } from "@/pages/site-closing";
import { apiUrl } from "@/lib/api-url";
import { track } from "@/lib/analytics";
import { inSiteCountry } from "@/lib/site-country";
import { countedScreens, countText } from "@/lib/site-count";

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
  /** A made-up screen that shows how booking works; every page marks it. */
  sample?: boolean;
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
const whereIs = (site: PublicMarketplaceSite) => wherePlace(site);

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

const ScreenResultsMap = lazy(() => import("@/components/screen-results-map"));

const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 1000).toLocaleString("en-GB")}k` : n.toLocaleString("en-GB"));
const slotsOf = (site: PublicMarketplaceSite) => {
  const m = /(\d+) of (\d+)/.exec(site.nextWindow);
  return m ? { free: Number(m[1]), total: Number(m[2]) } : null;
};
const isFull = (site: PublicMarketplaceSite) => /fully booked/i.test(site.availability);
const pixels = (r: string) => r.replace(/x/i, " × ");

/** One screen as the shared filters see it. The public site has no prices: they show after sign-in. */
function siteItem(site: PublicMarketplaceSite, rank: number): FilterItem {
  const city = cityFor({ area: site.location, name: site.name, latitude: site.latitude, longitude: site.longitude });
  const slots = slotsOf(site);
  return {
    id: site.id, rank, name: placeName(site.name, site.nameAr), lat: site.latitude, lng: site.longitude,
    country: site.country ?? "AE", city, area: site.location, areaAr: site.locationAr, type: site.category || undefined,
    search: [site.name, site.venue, site.location, site.category, site.building, site.street, site.nameAr, site.venueAr, site.locationAr, site.addressAr, ...cityWords(city)],
    shape: /portrait/i.test(site.orientation) ? "portrait" : /landscape/i.test(site.orientation) ? "landscape" : null,
    format: site.format ?? "digital", areaM2: faceArea(null, null, site.size),
    freeSlots: isFull(site) ? 0 : slots ? slots.free : null, people: site.dailyViews,
  };
}

/** A screen's details for someone not signed in: picture, where, key facts, when it's free. Prices show after sign-in. */
function PublicDetails({ site, freeOnDates, joinOpen }: { site: PublicMarketplaceSite; freeOnDates: boolean; joinOpen: boolean }) {
  const slots = slotsOf(site);
  const full = isFull(site) && !freeOnDates;
  const printed = site.format === "printed";
  const name = placeName(site.name, site.nameAr);
  const chips: SheetChip[] = [
    ...(site.sample ? [{ text: t("Sample screen"), tone: "warn" as const, testId: "public-sheet-sample" }] : site.verified ? [{ icon: ShieldCheck, text: t("Permit checked"), tone: "good" as const }] : []),
    ...(site.sample ? [] : [full ? { text: t("Fully booked"), tone: "warn" as const } : { icon: CalendarClock, text: t(freeOnDates ? "Free on your dates" : "Free to book"), tone: "good" as const }]),
    { icon: printed ? ImageIcon : MonitorUp, text: t(printed ? "Printed billboard" : "Digital screen") },
  ];
  const facts: SheetFact[] = [
    ...(site.dailyViews ? [{ icon: Users, label: t("People a day (estimate)"), value: t(compact(site.dailyViews)), title: t("Estimated from the type of venue, not counted") }] : []),
    ...(site.size ? [{ icon: Maximize2, label: t("Size"), value: <bdi>{t(site.size)}</bdi> }] : []),
    ...(!printed ? [{ icon: MonitorUp, label: t("Screen"), value: <>{t(site.orientation)}{/\d/.test(site.resolution) ? <> · <bdi dir="ltr">{pixels(site.resolution)}</bdi></> : null}</> }] : []),
    ...(site.category ? [{ icon: MapPin, label: t("Type of place"), value: t(site.category) }] : []),
    printed ? { icon: CalendarClock, label: t("Shortest booking"), value: countText(site.minDays ?? 7, "day") }
      : { icon: CalendarClock, label: t("Ad slots free today"), value: t(slots ? `${slots.free} of ${slots.total}` : full ? "None" : "Ask") },
  ];
  return (
    <ScreenSheet testId="public-screen-sheet"
      media={<ScreenMediaView photos={site.photos} videoUrl={site.videoUrl} name={name}
        fallback={<ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} label={placeList([name, placeName(site.venue, site.venueAr)])} />} />}
      place={placeList([whereIs(site), placeName(site.venue, site.venueAr)].filter(Boolean))}
      chips={chips} facts={facts} notice={site.sample ? t("This is a sample that shows how booking works. It isn't a real screen.") : undefined}
      price={
        <SheetSection title={t("Price")} tone="price" testId="public-sheet-price">
          <p className="ssh-note">{t("Prices show once you're signed in.")}{joinOpen && <> {t("Creating an account is free.")}</>}</p>
          <Link className="ssh-link" href={lh("/sign-in?returnTo=/send-ad")}>{t("I have an account")} <ArrowRight size={14} className="pm-arrow" aria-hidden /></Link>
        </SheetSection>}
      sections={[
        <SheetSection key="free" title={t("When it's free")} testId="public-sheet-free">
          {slots && !printed ? <>
            <p className="ssh-note">{freeOnDates ? t("Free on every day you picked.") : tf("{free} of {total} slots free", { free: slots.free, total: slots.total })}</p>
            <div className="ox-meter" role="img" aria-label={tf("{free} of {total} slots free", { free: slots.free, total: slots.total })}><span style={{ width: `${slots.total ? (slots.free / slots.total) * 100 : 0}%` }} /></div>
          </> : <p className="ssh-note">{printed ? tf("Shows your poster all day, for at least {days}.", { days: countText(site.minDays ?? 7, "day") }) : t(site.availability)}</p>}
          {!freeOnDates && <p className="ssh-note">{t("Pick dates in the filters to check your days.")}</p>}
        </SheetSection>,
      ]} />
  );
}

export function PublicMarketplace() {
  return <Queries><Marketplace /></Queries>;
}

function Marketplace() {
  const marketplace = useQuery({
    queryKey: ["public-marketplace"],
    queryFn: getPublicMarketplace,
    staleTime: 60_000,
  });
  // Search, place, type of place, dates and the rest live in the address (?q=, ?city=Dubai, ?type=Mall from the home page tiles),
  // and come along through sign-in to Book screens.
  const [filters, setFilters] = useScreenFilters({ carry: true });
  const city = filters.city || "All";
  const category = filters.types.join(", ") || "All";
  // Analytics hears only the city and screen type picked, never the words typed in the search box.
  const firstFilter = useRef(true);
  useEffect(() => {
    if (firstFilter.current && city === "All" && category === "All") { firstFilter.current = false; return; }
    firstFilter.current = false;
    track("search", { search_term: `${city} / ${category}`, city, screen_type: category });
  }, [city, category]);
  const [mode, setMode] = useState<"list" | "map">("list");
  const [selectedId, setSelectedId] = useState("");
  const [hoverId, setHoverId] = useState("");
  const [detailId, setDetailId] = useState("");
  const split = useSplit();
  const sites = useMemo(() => marketplace.data?.sites ?? [], [marketplace.data]);
  const { counted, samplesOnly, hasSamples } = useMemo(() => countedScreens(sites), [sites]);
  const items = useMemo(() => sites.map((site, i) => siteItem(site, i)), [sites]);
  // Picked dates are checked with the public free-days count: only screens with a free slot on every one of those days stay.
  const dates = useBusyOnDates(publicFreeDays, "public", useMemo(() => sites.map((site) => site.id), [sites]), filters.from, filters.to, true);
  const ctx = useMemo(() => ({ busy: dates.busy }), [dates.busy]);
  const datesChecked = Boolean(filters.from && filters.to && dates.busy);
  const visibleSites = useMemo(() => {
    const byId = new globalThis.Map(sites.map((site) => [site.id, site] as const));
    return applyFilters(items, filters, ctx).map((item) => byId.get(item.id)!);
  }, [sites, items, filters, ctx]);
  // The screens every filter but the dates leaves, for the free days the date picker shades.
  const calendarIds = useMemo(() => applyFilters(items, { ...filters, from: "", to: "" }).map((item) => item.id), [items, filters]);
  const fitKey = JSON.stringify({ ...filters, box: "", sort: "" }) + (dates.busy ? dates.busy.size : "");
  const selected = visibleSites.find((site) => site.id === selectedId);
  const detail = sites.find((site) => site.id === detailId);
  useEffect(() => { if (selectedId && !visibleSites.some((s) => s.id === selectedId)) setSelectedId(""); }, [visibleSites, selectedId]);
  // A pin picked on the map brings its card into view in the list beside it.
  const listRef = useRef<HTMLDivElement | null>(null);
  const pickPin = (id: string) => {
    setSelectedId(id);
    if (!split) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[data-screen-id="${CSS.escape(id)}"]`);
    if (!row) return;
    const stick = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--sf-stick")) || 0;
    const box = row.getBoundingClientRect();
    if (box.top < stick + 8 || box.bottom > window.innerHeight - 8) window.scrollTo({ top: window.scrollY + box.top - stick - 16, behavior: "smooth" });
  };
  // The screen goes along: into booking after they sign up, or into the message while accounts are closed.
  const booking = useStartBooking();
  const book = (site: PublicMarketplaceSite) => booking.start({ screen: { id: site.id, name: placeName(site.name, site.nameAr) } });
  const bookWords = (site: PublicMarketplaceSite, whole = false) => t(
    booking.leadsTo === "demo" ? "Try in the demo" : booking.leadsTo === "contact" ? "Ask to book" : whole ? (site.sample ? "Try booking" : "Book this screen") : site.sample ? "Try it" : "Book");

  const list = (
    <div ref={listRef} className="pm-results-list">
      {marketplace.isLoading && <div className="sfl-list" role="status" aria-label={t("Loading screens")}>{[0, 1, 2, 3].map((i) => <CompactSkeleton key={i} />)}</div>}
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
      {!marketplace.isLoading && !marketplace.isError && visibleSites.length === 0 && <NoResults items={items} state={filters} onChange={setFilters} ctx={ctx} total={sites.length} />}
      {visibleSites.length > 0 && (
        <ul className="sfl-list" data-testid="public-marketplace-list">
          {visibleSites.map((site) => {
            const slots = slotsOf(site);
            // Full today, but free on every picked day: it can be booked for those days.
            const full = isFull(site) && !datesChecked;
            const name = placeName(site.name, site.nameAr);
            return (
              <li key={site.id}>
                <CompactCard testId={`public-site-${site.id}`} screenId={site.id} name={name} active={site.id === selectedId || site.id === hoverId}
                  onHover={(on) => setHoverId(on ? site.id : "")} onSelect={split ? () => setSelectedId(site.id) : undefined} onDetails={() => setDetailId(site.id)} detailsLabel={tf("See details of {name}", { name })}
                  media={site.photos?.[0] ? <img src={apiUrl(site.photos[0])} alt="" loading="lazy" decoding="async" /> : <ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} playing={false} />}
                  flag={site.sample ? t("Sample") : full ? t("Fully booked") : undefined}
                  place={placeList([placeName(site.location, site.locationAr), t(site.category)].filter(Boolean))}
                  facts={[
                    site.dailyViews ? <><Users size={13} aria-hidden /> {tf("{n} a day (estimate)", { n: t(compact(site.dailyViews)) })}</> : null,
                    site.size ? <><Maximize2 size={13} aria-hidden /> <bdi>{t(site.size)}</bdi></> : null,
                  ].filter(Boolean)}
                  price={datesChecked ? <small className="sfc-slots" data-testid={`free-on-dates-${site.id}`}><CalendarClock size={13} aria-hidden className="inline" /> <b>{t("Free on your dates")}</b></small>
                    : site.format === "printed" ? <small><CalendarClock size={13} aria-hidden className="inline" /> {tf("At least {days}", { days: countText(site.minDays ?? 7, "day") })}</small>
                    : slots ? <small className="sfc-slots"><CalendarClock size={13} aria-hidden className="inline" /> <b>{tf("{free} of {total} ad slots free", { free: slots.free, total: slots.total })}</b></small> : undefined}
                  actions={<>
                    <button type="button" className="sfc-book" onClick={() => book(site)} disabled={full} data-testid={`book-${site.id}`}>{full ? t("Fully booked") : bookWords(site)}{!full && <ArrowRight size={14} aria-hidden className="pm-arrow" />}</button>
                  </>} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const map = (
    <>
      <Suspense fallback={<div className="sfl-off">{t("Loading the map")}</div>}>
        <ScreenResultsMap sites={visibleSites.map((s) => ({ id: s.id, name: placeName(s.name, s.nameAr), latitude: s.latitude, longitude: s.longitude, colour: isFull(s) ? "#94a3b8" : "#6a4dff" }))}
          selectedId={selectedId} hoverId={hoverId} onSelect={pickPin} onArea={(box) => setFilters((now) => ({ ...now, box }))} fitKey={fitKey} label={t("Map of screens you can book")} />
      </Suspense>
      {selected && (
        <div className="sfl-mapcard" key={selected.id}>
          <CompactCard screenId={selected.id} name={placeName(selected.name, selected.nameAr)} active flag={selected.sample ? t("Sample") : undefined}
            onDetails={() => setDetailId(selected.id)} detailsLabel={tf("See details of {name}", { name: placeName(selected.name, selected.nameAr) })}
            media={selected.photos?.[0] ? <img src={apiUrl(selected.photos[0])} alt="" loading="lazy" /> : <ScreenScene id={selected.id} venue={selected.venue} resolution={selected.resolution} orientation={selected.orientation} />}
            place={whereIs(selected)} facts={[t(selected.nextWindow)]}
            actions={<>
              <button type="button" className="sfc-pin" onClick={() => setSelectedId("")} aria-label={t("Close")} data-testid="button-close-map-screen"><X size={17} aria-hidden /></button>
              <button type="button" className="sfc-book" onClick={() => book(selected)} disabled={isFull(selected)}>{isFull(selected) ? t("Fully booked") : bookWords(selected)}</button>
            </>} />
        </div>
      )}
    </>
  );

  return (
    <PublicFrame page="marketplace">
      <section className="hm-hero is-short" aria-labelledby="marketplace-title">
        <img className="hm-hero-bg" {...heroPhoto("/images/hfd-all-advertiser-v1.jpg")} alt="" fetchPriority="high" />
        <div className="hm-hero-shade" aria-hidden />
        <div className="hm-hero-scan" aria-hidden />
        <div className="sx-wrap hm-short">
          <span className="hm-pill"><i className="hm-live" aria-hidden /> {sites.length ? countText(counted.length, samplesOnly ? "sampleScreen" : "screenOpenForBooking") : t("Screens you can book")}</span>
          <h1 id="marketplace-title"><span className="ox-words"><span className="sr-only">{t("Find a screen. Book it in minutes.")}</span>{t("Find a screen. Book it in minutes.").split(" ").map((w, i) => <span key={i} aria-hidden style={{ "--w": i } as CSSProperties}>{w}{"\u00a0"}</span>)}</span></h1>
          <p className="hm-hero-line ox-rise" style={{ "--d": "420ms" } as CSSProperties}>
            {t(samplesOnly ? "These are sample screens that show how booking works. A real screen needs a checked permit first."
              : hasSamples ? "Screens marked Sample only show how booking works. Every other screen has a checked permit."
              : "A screen needs a checked permit before it can be booked.")}
          </p>
          <div className="hm-hero-actions ox-rise" style={{ "--d": "560ms" } as CSSProperties}>
            <a className="pg-button sx-btn hm-btn-light" href="#inventory">{t("See the screens")}</a>
            <JoinLink className="hm-btn-glass" to="/create-account">{t("Create a free account")}</JoinLink>
          </div>
        </div>
      </section>

      <section id="inventory" className="pm-marketplace" aria-labelledby="inventory-title">
        <div className="pm-section-heading">
          <div>
            <span className="sx-eyebrow">{t("All screens")}</span>
            <h2 id="inventory-title">{t("Browse the screens.")}</h2>
          </div>
        </div>

        <ScreenFilters items={items} state={filters} onChange={setFilters} resultCount={visibleSites.length} features={{ free: "now", dates: "check", sorts: ["recommended", "people", "free"] }} datesNote={dates.note}
          freeDays={{ load: publicFreeDays, scope: "public", screens: calendarIds }}
          onPickScreen={(id) => { setSelectedId(id); setDetailId(id); }}
          testIds={{ root: "public-marketplace-filters", search: "public-marketplace-search" }} />

        {/* Said before the list, so nobody scrolls 13 cards wondering where the prices are. */}
        <p className="ox-signin-note is-top" data-testid="public-prices-note">
          {t("Prices show once you're signed in.")} <Link href={lh("/sign-in?returnTo=/send-ad")}>{t("I have an account")} <ArrowRight size={13} /></Link>
        </p>
        <ScreenResults mode={mode} onMode={setMode} list={list} map={map} empty={!marketplace.isLoading && visibleSites.length === 0} testId="public-marketplace-results" />

      </section>

      <DetailDialog open={Boolean(detail)} onClose={() => setDetailId("")} title={detail ? placeName(detail.name, detail.nameAr) : ""} testId="screen-detail"
        foot={detail ? <div className="ssh-foot">
          {detail.latitude !== undefined && <button type="button" className="sf-quiet is-icon" onClick={() => { setDetailId(""); setSelectedId(detail.id); if (!split) setMode("map"); }} aria-label={tf("Show {name} on the map", { name: placeName(detail.name, detail.nameAr) })} data-testid="button-detail-map"><Map size={18} aria-hidden /></button>}
          <button type="button" className="sf-primary" onClick={() => book(detail)} disabled={isFull(detail) && !datesChecked} data-testid={`detail-book-${detail.id}`}>
            {isFull(detail) && !datesChecked ? t("Fully booked") : bookWords(detail, true)}{!(isFull(detail) && !datesChecked) && <ArrowRight size={16} className="pm-arrow" aria-hidden />}
          </button>
        </div> : undefined}>
        {detail && <PublicDetails site={detail} freeOnDates={datesChecked} joinOpen={!booking.closed} />}
      </DetailDialog>

      <SiteClosing />
    </PublicFrame>
  );
}
