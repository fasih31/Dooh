import { JoinLink, useStartBooking } from "@/components/join-link";
import { useJoinOpen } from "@/lib/signup-open";
import { lh, siteLang, t } from "@/lib/site-lang";
import { Photo } from "@/components/photo";
import { demoAvailable } from "@/lib/demo-link";
import { placeList, placeName, rememberPlacesIn, wherePlace } from "@/lib/place-names";
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  BarChart3,
  Building2,
  Check,
  Gamepad2,
  Landmark,
  MapPin,
  Maximize2,
  Plane,
  Route,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrainFront,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api-url";
import { CITIES, cityOf } from "@/lib/cities";
import { inSiteCountry, SITE_COUNTRY, siteCountryName, siteCurrency } from "@/lib/site-country";
import { MotionToggle, ScreenScene, useTypedPlaceholder } from "@/components/motion";
import { onTabKeys } from "@/lib/tab-keys";
import { countedScreens, countText, countWord } from "@/lib/site-count";
import { ControlRoom, HeroCards, NetworkMap, ProductShowcase } from "./site-showcase";

/**
 * The home page, built like a marketplace: a photo hero with the "describe your ad" box,
 * places and screens to browse, the network on a map, the product in four
 * steps, the two sides, and the government's part. Few words, many pictures.
 */

const IMG = {
  home: "/images/hfd-all-home-v1.jpg",
  city: "/images/orkiva-grid-city-network-v1.jpg",
  brand: "/images/hfd-all-advertiser-v1.jpg",
  owner: "/images/hfd-all-publisher-v1.jpg",
};

export type HomeSite = {
  id: string;
  name: string;
  venue: string;
  location: string;
  category?: string;
  dailyViews?: number;
  size?: string;
  resolution?: string;
  orientation?: string;
  availability?: string;
  latitude?: number;
  longitude?: number;
  country?: string;
  building?: string;
  nameAr?: string | null;
  venueAr?: string | null;
  locationAr?: string | null;
  addressAr?: string | null;
  /** A made-up screen that shows how booking works; every page marks it. */
  sample?: boolean;
};

/** The screens on offer, kept while the visitor moves between pages, so coming back to the home page shows them at once. */
let lastSites: HomeSite[] | null = null;
/** How long the page keeps the numbers' places empty before it shows its words without them. The server may be waking up. */
const WAIT_MS = 4_000;

/** `known` is false until the server has answered, so a number's place is held instead of showing words that then change. */
function usePublicSites(): { sites: HomeSite[]; known: boolean } {
  const [sites, setSites] = useState<HomeSite[]>(lastSites ?? []);
  const [known, setKnown] = useState(lastSites !== null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => setKnown(true), WAIT_MS);
    fetch(apiUrl("/api/public/marketplace"), { headers: { accept: "application/json" }, signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (Array.isArray(data?.sites)) rememberPlacesIn(data.sites); return data; })
      .then((data) => {
        if (!Array.isArray(data?.sites)) return;
        lastSites = (data.sites as HomeSite[]).filter((s) => inSiteCountry(s.country));
        setSites(lastSites);
      })
      .catch(() => undefined)
      .finally(() => { if (!controller.signal.aborted) setKnown(true); });
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);
  return { sites, known };
}


function Words({ text }: { text: string }) {
  return (
    <span className="ox-words">
      <span className="sr-only">{t(text)}</span>
      {text.split(" ").map((word, i) => (
        <span key={i} aria-hidden style={{ "--w": i } as CSSProperties}>
          {t(word)}
          {t(" ")}
        </span>
      ))}
    </span>
  );
}

const IDEAS = SITE_COUNTRY === "SA"
  ? ["A new family restaurant in Riyadh", "My café near offices, mornings", "A sale in Jeddah next week"]
  : SITE_COUNTRY === "AE"
    ? ["A sale in Dubai malls next week", "My café, near offices, mornings", "A new gym in Abu Dhabi"]
    : ["A new family restaurant in Riyadh", "My café, near offices, mornings", "A sale in Dubai malls next week"];
const IDEAS_LONG = SITE_COUNTRY === "SA"
  ? ["A new family restaurant in Riyadh, weekends, 20,000 SAR", "My café near offices in Riyadh, weekday mornings", "Weekend sale on the Jeddah waterfront, families, 30,000 SAR"]
  : SITE_COUNTRY === "AE"
    ? ["Winter sale in Dubai malls next week, families, 15,000 AED", "My café in Business Bay, office workers, weekday mornings", "A new gym in Abu Dhabi for office workers, 12,000 AED"]
    : ["A new family restaurant in Riyadh, weekends, 20,000 SAR", "My café in Business Bay, office workers, weekday mornings", "Winter sale in Dubai malls next week, families, 15,000 AED"];

/* ---------- hero ---------- */

function Hero({ sites, known }: { sites: HomeSite[]; known: boolean }) {
  const { counted, samplesOnly } = countedScreens(sites);
  const booking = useStartBooking();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const ideasLong = useMemo(() => IDEAS_LONG.map((idea) => t(idea)), []);
  const typed = useTypedPlaceholder(ideasLong, !text && !focused, t("What are you advertising, who for, and your budget?"));
  // Their words go along: to the booking page after sign-up, or to the demo's while accounts are closed.
  const go = (words: string) => { if (words.trim()) booking.start({ words }); };
  return (
    <section className="hm-hero" aria-labelledby="home-heading">
      <Photo className="hm-hero-bg" src={IMG.city} alt="" fetchPriority="high" />
      <div className="hm-hero-shade" aria-hidden />
      <div className="hm-hero-scan" aria-hidden />
      <div className="sx-wrap hm-hero-grid">
        <div className="hm-hero-copy">
          <span className={`hm-pill ${known ? "" : "is-waiting"}`}>
            <i className="hm-live" aria-hidden />
            {sites.length ? countText(counted.length, samplesOnly ? "sampleScreen" : "screenOpenForBooking") : t(`Screens across ${siteCountryName}`)}
          </span>
          <h1 id="home-heading"><Words text={t("Your ad on city screens.")} /></h1>
          <p className="hm-hero-line ox-rise" style={{ "--d": "380ms" } as CSSProperties}>{t(`Digital billboard advertising in ${siteCountryName}. Tell us what you sell, where, and your budget, and we suggest screens in malls, on roads, in metros and at airports.`)}</p>
          <form className="hm-ask ox-rise" style={{ "--d": "520ms" } as CSSProperties} onSubmit={(e) => { e.preventDefault(); go(text); }}>
            <Sparkles size={18} className="hm-ask-icon" aria-hidden />
            <textarea
              rows={2}
              value={text}
              maxLength={2000}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(text); } }}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={typed}
              aria-label={t("What you want to advertise")}
            />
            <button type="submit" aria-label={t("Plan it")} disabled={!text.trim()}><ArrowUp size={18} /></button>
          </form>
          <div className="hm-chips ox-rise" style={{ "--d": "640ms" } as CSSProperties}>
            {IDEAS.map((idea) => <button key={idea} type="button" onClick={() => setText(t(idea))}>{t(idea)}</button>)}
          </div>
          <div className="hm-hero-actions ox-rise" style={{ "--d": "740ms" } as CSSProperties}>
            <JoinLink className="pg-button sx-btn hm-btn-light" to="/create-account" testId="home-start-advertising">{t("Start advertising")} <ArrowRight size={16} /></JoinLink>
            <JoinLink className="hm-btn-glass" to="/create-account?as=publisher" closed={demoAvailable ? "contact" : "hide"} testId="home-list-screens">{t("List your screens")}</JoinLink>
          </div>
        </div>
        <HeroCards />
      </div>
      <MotionToggle className="is-hero" />
    </section>
  );
}

/* ---------- numbers under the hero ---------- */

const Count = ({ value, testId }: { value: number; testId: string }) => <span className="tabular-nums" data-testid={testId} data-value={value}>{value.toLocaleString("en-GB")}</span>;

function Stats({ sites, known }: { sites: HomeSite[]; known: boolean }) {
  // Only places that resolve to a known city count. With screens in one city, the emergency line shows instead.
  // The numbers are the same list the hero pill, the city tabs and the network list count, shown as they are.
  const { counted, samplesOnly } = countedScreens(sites);
  const cities = new Set(counted.map((site) => cityOf(site)).filter(Boolean)).size;
  const cells: Array<[LucideIcon, ReactNode, string, string]> = sites.length
    ? [
        [Building2, <Count value={counted.length} testId="home-stat-screens" />, countWord(counted.length, samplesOnly ? "sampleScreen" : "screenOpenNow"), "violet"],
        [Building2, "1 day", "shortest booking", "teal"],
        cities > 1 ? [MapPin, <Count value={cities} testId="home-stat-cities" />, countWord(cities, "city"), "amber"] : [MapPin, "1 tap", "emergency message to connected screens", "amber"],
        [Wallet, `${siteCurrency} 0`, "to pay if refused", "pink"],
      ]
    : [
        [Sparkles, "2 min", "to plan and price", "violet"],
        [Building2, "1 day", "shortest booking", "teal"],
        SITE_COUNTRY ? [MapPin, "1 tap", "emergency message to connected screens", "amber"] : [MapPin, "3", "countries", "amber"],
        [Wallet, `${siteCurrency} 0`, "to pay if refused", "pink"],
      ];
  return (
    <div className="sx-wrap">
      <div className="hm-stats" data-testid={sites.length ? "home-stats" : undefined}>
        {cells.map(([Icon, value, label, tone]) => (
          // The first and third say a number once it is known; until then their place is held.
          <div key={tone} className={`is-${tone}${known || (tone !== "violet" && tone !== "amber") ? "" : " is-waiting"}`}>
            <span className="hm-stat-icon"><Icon size={18} /></span>
            <span><b>{typeof value === "string" ? t(value) : value}</b><small>{t(label)}</small></span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- browse by place ---------- */

const PLACES: Array<[string, string, LucideIcon, string]> = [
  ["Malls", "mall", ShoppingBag, "Mall"],
  ["Roadside", "road", Route, "Roadside"],
  ["Airports", "airport", Plane, "Airport"],
  ["Metro", "metro", TrainFront, "Metro"],
  ["Family and play", "play", Gamepad2, "Kids play area"],
  ["Offices", "office", Building2, "Office tower"],
];

// A tile counts the screens of its type, and its link opens the marketplace with that type picked,
// so the number on the tile is the number the marketplace shows.
const ofType = (site: HomeSite, type: string) => (site.category ?? site.venue ?? "").toLowerCase() === type.toLowerCase();

function Places({ sites }: { sites: HomeSite[] }) {
  const { counted, samplesOnly } = countedScreens(sites);
  return (
    <section className="hm-section" aria-labelledby="places-heading">
      <div className="sx-wrap">
        <div className="hm-head">
          <div>
            <span className="sx-eyebrow">{t("Browse by place")}</span>
            <h2 id="places-heading">{t("Where should your ad play?")}</h2>
          </div>
        </div>
        <div className="hm-places">
          {PLACES.map(([label, word, Icon, venue], i) => {
            const count = counted.filter((site) => ofType(site, venue)).length;
            return (
              <Link key={label} href={lh(`/marketplace?type=${encodeURIComponent(venue)}`)} className="hm-place ox-reveal" style={{ "--i": i } as CSSProperties}>
                <ScreenScene id={`place-${word}-7`} venue={venue} className="hm-place-scene" />
                <span className="hm-place-shade" aria-hidden />
                <span className="hm-place-icon"><Icon size={18} /></span>
                <span className="hm-place-text"><b>{t(label)}</b><small>{count ? countText(count, samplesOnly ? "sampleScreen" : "screen") : t("Browse")}</small></span>
                <ArrowRight size={16} className="hm-place-go" />
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ---------- popular screens ---------- */

const TABS = ["All", ...CITIES.filter((c) => c.country !== "QA" && inSiteCountry(c.country)).map((c) => c.name).slice(0, SITE_COUNTRY ? 3 : 5).filter((name) => SITE_COUNTRY || name !== "Sharjah")];

function ScreenCard({ site }: { site: HomeSite }) {
  const full = /fully booked/i.test(site.availability ?? "");
  const city = cityOf(site);
  return (
    <Link href={lh(`/marketplace?q=${encodeURIComponent(site.name)}`)} className="hm-card" data-testid={`home-screen-${site.id}`}>
      <span className="hm-card-media">
        <ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} label={placeList([placeName(site.name, site.nameAr), placeName(site.venue, site.venueAr)])} />
        <span className={`hm-tag ${full && !site.sample ? "is-muted" : ""}`}>{site.sample ? t("Sample") : full ? t("Fully booked") : <><i className="hm-live" aria-hidden /> {t("Free to book")}</>}</span>
        {city && <span className="hm-tag is-right">{t(city)}</span>}
      </span>
      <span className="hm-card-body">
        <b>{placeName(site.name, site.nameAr)}</b>
        <small><MapPin size={12} /> {wherePlace(site)}</small>
        <span className="hm-card-facts">
          <span><Building2 size={13} /> {placeName(site.venue, site.venueAr)}</span>
          {site.size && <span><Maximize2 size={13} /> {t(site.size)}</span>}
        </span>
        <span className="hm-card-cta">{t("See dates and price")} <ArrowRight size={14} /></span>
      </span>
    </Link>
  );
}

function PopularScreens({ sites, known }: { sites: HomeSite[]; known: boolean }) {
  const [tab, setTab] = useState("All");
  const shown = useMemo(
    () => sites
      .filter((site) => tab === "All" || cityOf(site) === tab)
      .slice(0, 8),
    [sites, tab],
  );
  // Room for one row while the screens are on their way, so the page below doesn't jump.
  if (!known) return <section className="hm-section is-tint" aria-busy="true"><div className="sx-wrap" style={{ minHeight: 420 }} /></section>;
  if (!sites.length) return null;
  const { samplesOnly } = countedScreens(sites);
  return (
    <section className="hm-section is-tint" aria-labelledby="popular-heading">
      <div className="sx-wrap">
        <div className="hm-head">
          <div>
            <span className="sx-eyebrow"><i className="hm-live" aria-hidden /> {t(samplesOnly ? "Sample screens" : "Open for booking")}</span>
            <h2 id="popular-heading">{t(samplesOnly ? "Browse the screens." : "Popular screens")}</h2>
          </div>
          <Link className="hm-more" href={lh("/marketplace")} data-testid="home-see-screens">{t("See every screen")} <ArrowRight size={15} /></Link>
        </div>
        <div className="hm-tabs-row" role="tablist" aria-label={t("City")} onKeyDown={onTabKeys}>
          {TABS.map((name) => {
            const count = name === "All" ? sites.length : sites.filter((s) => cityOf(s) === name).length;
            // A city with no screens yet gets no tab, so every tab does something.
            if (!count) return null;
            return (
              <button key={name} type="button" role="tab" id={`home-tab-${name.replace(/\W+/g, "-")}`} aria-selected={tab === name} aria-controls="home-screens" tabIndex={tab === name ? 0 : -1} className={tab === name ? "is-active" : ""} onClick={() => setTab(name)}>
                {t(name)} <small>{count}</small>
              </button>
            );
          })}
        </div>
        <div className="hm-cards" key={tab} id="home-screens" role="tabpanel" aria-labelledby={`home-tab-${tab.replace(/\W+/g, "-")}`}>
          {shown.map((site) => <ScreenCard key={site.id} site={site} />)}
        </div>
      </div>
    </section>
  );
}

/* ---------- the network on a map ---------- */

function Network({ sites }: { sites: HomeSite[] }) {
  const { samplesOnly } = countedScreens(sites);
  const pins = sites
    .filter((s) => typeof s.latitude === "number" && typeof s.longitude === "number")
    .map((s) => ({ lat: s.latitude!, lng: s.longitude!, state: /fully booked/i.test(s.availability ?? "") ? ("waiting" as const) : ("live" as const) }));
  const shownPins = pins.length ? pins : CITIES.filter((c) => inSiteCountry(c.country)).map((c) => ({ lat: c.lat, lng: c.lng }));
  const rows = CITIES.filter((city) => inSiteCountry(city.country)).map((city) => [city.name, sites.filter((s) => cityOf(s) === city.name).length, city.country] as const)
    .filter(([, n]) => n > 0 || !sites.length)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const top = Math.max(1, ...rows.map(([, n]) => n));
  return (
    <section className="hm-section hm-network" aria-labelledby="network-heading">
      <div className="sx-wrap hm-network-grid">
        <div className="hm-network-map ox-reveal">
          <NetworkMap pins={shownPins} view={SITE_COUNTRY ?? "all"} label={t("Map of the screens")} />
        </div>
        <div className="hm-network-side">
          <span className="sx-eyebrow">{t(samplesOnly ? "Sample screens" : "The network")}</span>
          <h2 id="network-heading">{t(SITE_COUNTRY === "SA" ? "Screens across Saudi Arabia." : SITE_COUNTRY === "AE" ? "Screens across the UAE." : "Screens across the UAE and Saudi Arabia.")}</h2>
          <ul className="hm-city-list">
            {rows.map(([name, n, country]) => (
              <li key={name}>
                <Link href={lh(`/marketplace?city=${encodeURIComponent(name)}`)} className={siteLang() === "ar" ? "is-noflag" : undefined}>
                  {/* The two-letter country code reads only in English; Arabic pages show the city alone. */}
                  {siteLang() !== "ar" && <span className="hm-flag">{country}</span>}
                  <b>{t(name)}</b>
                  <span className="hm-city-bar"><span style={{ width: `${sites.length ? (n / top) * 100 : 40}%` }} /></span>
                  <small>{sites.length ? n : ""}</small>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ---------- how it works ---------- */

const HOW: Array<[LucideIcon, string, string]> = [
  [Sparkles, "Say what you sell", "Where, and your budget."],
  [MapPin, "Pick screens and dates", "See each screen and the full price."],
  [BadgeCheck, "Approved, paid, playing", "Pay once the reviewing authority approves."],
];

function HowItWorks() {
  return (
    <section className="hm-section hm-dark" id="how-it-works" aria-labelledby="how-heading">
      <div className="hm-dark-glow" aria-hidden />
      <div className="sx-wrap">
        <div className="hm-head is-center">
          <div>
            <span className="sx-eyebrow">{t("How it works")}</span>
            <h2 id="how-heading">{t("From idea to on-screen.")}</h2>
          </div>
        </div>
        <ol className="hm-how">
          {HOW.map(([Icon, title, line], i) => (
            <li key={title}>
              <span className="hm-how-n">{i + 1}</span>
              <Icon size={18} />
              <span><b>{t(title)}</b><small>{t(line)}</small></span>
            </li>
          ))}
        </ol>
        <ProductShowcase />
      </div>
    </section>
  );
}

/* ---------- the two sides ---------- */

function Sides() {
  const { open } = useJoinOpen();
  return (
    <section className="hm-section" aria-labelledby="sides-heading">
      <div className="sx-wrap">
        <div className="hm-head">
          <div>
            <span className="sx-eyebrow">{t("Who it's for")}</span>
            <h2 id="sides-heading">{t("Two sides. One marketplace.")}</h2>
          </div>
        </div>
        <div className="hm-sides">
          <article className="hm-side">
            <figure>
              <Photo src={IMG.brand} sizes="(max-width: 900px) 100vw, 50vw" alt={t("People walking past a large advertising screen at night")} loading="lazy" decoding="async" />
              <div className="hm-side-chip" aria-hidden>
                <span className="hm-ok"><Check size={14} /></span>
                <span><b>{t("Booked")}</b><small>{t("3 screens · 7 days")}</small></span>
              </div>
            </figure>
            <div className="hm-side-body">
              <h3>{t("For brands and agencies")}</h3>
              <ul>
                <li><Sparkles size={15} /> {t("Describe your ad and we suggest screens")}</li>
                <li><Wallet size={15} /> {t("Pay only after approval")}</li>
                <li><BarChart3 size={15} /> {t("Results for every screen")}</li>
              </ul>
              {/* The owners' card beside it leads to the contact page while accounts are closed, so this one never does. */}
              {open || demoAvailable
                ? <JoinLink className="pg-button sx-btn" to="/create-account">{t("Start advertising")} <ArrowRight size={15} /></JoinLink>
                : <Link className="pg-button sx-btn" href={lh("/marketplace")}>{t("See the screens")} <ArrowRight size={15} /></Link>}
            </div>
          </article>
          <article className="hm-side">
            <figure>
              <Photo src={IMG.owner} sizes="(max-width: 900px) 100vw, 50vw" alt={t("Technicians setting up a digital screen at sunset")} loading="lazy" decoding="async" />
              <div className="hm-side-chip is-earn" aria-hidden>
                <span className="hm-earn-head"><span className="hm-earn-tag">{t("Example")}</span><small>{t("Earned this month")}</small><b>{t(`${siteCurrency} 42,300`)}</b><em><TrendingUp size={12} /> 18%</em></span>
                <span className="hm-earn-bars">{[40, 55, 48, 70, 62, 84, 92].map((h, i) => <i key={i} style={{ height: `${h}%` }} />)}</span>
              </div>
            </figure>
            <div className="hm-side-body">
              <h3>{t("For screen owners")}</h3>
              <ul>
                <li><Building2 size={15} /> {t("List a screen in minutes")}</li>
                <li><ShieldCheck size={15} /> {t("Brands pay before ads play")}</li>
                <li><Wallet size={15} /> {t("Keep 85% at the standard rate")}</li>
              </ul>
              <JoinLink className="pg-button sx-btn" to="/create-account?as=publisher" closed="contact">{t("List your screens")} <ArrowRight size={15} /></JoinLink>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

/* ---------- the government's part ---------- */

function Government({ sites }: { sites: HomeSite[] }) {
  const pins = sites
    .filter((s) => (s.country ?? "AE") === (SITE_COUNTRY ?? "AE") && typeof s.latitude === "number" && typeof s.longitude === "number")
    .map((s, i) => ({ lat: s.latitude!, lng: s.longitude!, state: i % 9 === 4 ? ("waiting" as const) : ("live" as const) }));
  return (
    <section className="hm-section hm-gov" aria-labelledby="gov-heading">
      <Photo className="hm-gov-bg" src={IMG.home} alt="" loading="lazy" decoding="async" />
      <div className="hm-gov-shade" aria-hidden />
      <div className="sx-wrap hm-gov-grid">
        <div>
          <span className="hm-pill"><Landmark size={14} /> {t("For governments")}</span>
          <h2 id="gov-heading">{t("Permits checked. Every ad approved.")}</h2>
          <ul className="hm-gov-points">
            <li><b>{t("1 tap")}</b><span>{t("to pull an ad or message connected screens")}</span></li>
            <li><b>100%</b><span>{t("of ads approved before they play")}</span></li>
            <li><b>1</b><span>{t("platform, with both fees in plain sight")}</span></li>
          </ul>
          <p className="hm-gov-note">{t("Until an authority takes part, ORKIVA's own team reviews ads.")}</p>
          <div className="hm-hero-actions">
            {SITE_COUNTRY !== "SA" && <Link className="pg-button sx-btn hm-btn-light" href={lh("/government/uae")} data-testid="home-government-uae">{t("For UAE authorities")} <ArrowRight size={15} /></Link>}
            {SITE_COUNTRY !== "AE" && <Link className={SITE_COUNTRY === "SA" ? "pg-button sx-btn hm-btn-light" : "hm-btn-glass"} href={lh("/government/saudi")} data-testid="home-government-saudi">{t("For Saudi authorities")}{SITE_COUNTRY === "SA" && <> <ArrowRight size={15} /></>}</Link>}
          </div>
        </div>
        <ControlRoom country={SITE_COUNTRY ?? "AE"} pins={pins} compact />
      </div>
    </section>
  );
}

/* ---------- questions ---------- */

const FAQ: Array<[string, string]> = [
  ["When do I pay?", "After the reviewing authority approves your ad, and before it starts."],
  ["What if my ad is refused?", "You pay nothing. You see why and can send a new version."],
  ["Which countries?", SITE_COUNTRY === "SA" ? "Saudi Arabia. The same platform also supports the UAE and Qatar. Each booking stays in one country." : SITE_COUNTRY === "AE" ? "The UAE. The same platform also supports Saudi Arabia and Qatar. Each booking stays in one country." : "The UAE, Saudi Arabia and Qatar. Each booking stays in one country."],
  ["How do screen owners get paid?", "After each booking, minus the ORKIVA commission."],
];

function Questions() {
  return (
    <section className="hm-section" id="questions" aria-labelledby="faq-heading">
      <div className="sx-wrap hm-faq">
        <div>
          <span className="sx-eyebrow">{t("Questions")}</span>
          <h2 id="faq-heading">{t("Good to know.")}</h2>
        </div>
        <div className="sx-qa">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{t(q)}</summary>
              <p>{t(a)}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  const { sites, known } = usePublicSites();
  return (
    <div className="hm-home">
      <Hero sites={sites} known={known} />
      <Stats sites={sites} known={known} />
      <Places sites={sites} />
      <PopularScreens sites={sites} known={known} />
      <Network sites={sites} />
      <HowItWorks />
      <Sides />
      <Government sites={sites} />
      <Questions />
    </div>
  );
}
