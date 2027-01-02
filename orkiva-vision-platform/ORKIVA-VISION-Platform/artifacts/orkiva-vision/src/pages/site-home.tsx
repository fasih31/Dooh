import { useStartBooking } from "@/components/join-link";
import { lh, t } from "@/lib/site-lang";
import { Photo } from "@/components/photo";
import { NumberTile, Row, Rows, Tile } from "@/components/rows";
import type { Kind } from "@/lib/kinds";
import { placeList, placeName, rememberPlacesIn, wherePlace } from "@/lib/place-names";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUp, Building2, ChevronRight, Gamepad2, Plane, Route, ShoppingBag, TrainFront } from "lucide-react";
import { Link } from "wouter";
import { apiUrl } from "@/lib/api-url";
import { inSiteCountry, SITE_COUNTRY, siteCountryName } from "@/lib/site-country";
import { MotionToggle, ScreenScene } from "@/components/motion";
import { countedScreens, countText } from "@/lib/site-count";
import "@/site-home.css";

/**
 * The home page answers five questions, one part each: what is this, where can my ad play, how does it work, is it
 * for me, and what should I know before I start. The first phone screen has one line, one button and a real screen.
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
  /** The owner's own photos of the screen. */
  photos?: string[];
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


const IDEAS = SITE_COUNTRY === "SA"
  ? ["A new family restaurant in Riyadh", "My café near offices, mornings", "A sale in Jeddah next week"]
  : SITE_COUNTRY === "AE"
    ? ["A sale in Dubai malls next week", "My café, near offices, mornings", "A new gym in Abu Dhabi"]
    : ["A new family restaurant in Riyadh", "My café, near offices, mornings", "A sale in Dubai malls next week"];
/* ---------- what this is ---------- */

const isFull = (site: HomeSite) => /fully booked/i.test(site.availability ?? "") && !site.sample;
/** Opens the screens page with this screen's details already open. */
const screenHref = (site: HomeSite) => lh(`/marketplace?screen=${encodeURIComponent(site.id)}`);

/** The screen's own photo, or a drawing of it in its kind of place when the owner gave none. */
function ScreenPicture({ site, playing = false }: { site: HomeSite; playing?: boolean }) {
  const [broken, setBroken] = useState(false);
  const photo = broken ? undefined : site.photos?.[0];
  return photo ? <img src={apiUrl(photo)} alt="" decoding="async" onError={() => setBroken(true)} /> : <ScreenScene id={site.id} venue={site.venue} resolution={site.resolution} orientation={site.orientation} playing={playing} label={placeName(site.name, site.nameAr)} />;
}

function Hero({ sites, known }: { sites: HomeSite[]; known: boolean }) {
  // One with its own photo first, and one that can be booked.
  const open = sites.filter((site) => !isFull(site));
  const shown = open.find((site) => site.photos?.length) ?? open[0] ?? sites[0];
  return (
    <section className="hm-hero hp-hero" aria-labelledby="home-heading">
      <Photo className="hm-hero-bg" src={IMG.city} alt="" fetchPriority="high" />
      <div className="hm-hero-shade" aria-hidden />
      <div className="sx-wrap hp-hero-grid">
        <div className="hp-copy">
          <h1 id="home-heading">{t("Your ad on city screens.")}</h1>
          <p>{t(`Pick a screen in ${siteCountryName}, choose your days and book online.`)}</p>
          <div className="hp-actions">
            <Link className="hp-main" href={lh("/marketplace")} data-testid="home-see-screens">{t("See the screens")} <ArrowRight size={18} aria-hidden /></Link>
            <a className="hp-quiet" href="#how-it-works">{t("How it works")}</a>
          </div>
        </div>
        {shown ? (
          <div className="hp-feature">
            <Link href={screenHref(shown)} className="hp-feature-card" data-testid="home-feature-screen">
              <span className="hp-feature-media">
                <ScreenPicture site={shown} playing />
                {(shown.sample || isFull(shown)) && <span className="hm-tag">{t(shown.sample ? "Sample" : "Fully booked")}</span>}
              </span>
              <span className="hp-feature-text">
                <span><b>{placeName(shown.name, shown.nameAr)}</b><small>{placeList([placeName(shown.venue, shown.venueAr), wherePlace(shown)].filter(Boolean))}</small></span>
                <ChevronRight size={20} aria-hidden />
              </span>
            </Link>
            {!shown.photos?.length && <MotionToggle className="is-card" />}
          </div>
        ) : !known && <div className="hp-feature is-empty" aria-hidden />}
      </div>
    </section>
  );
}

/* ---------- where an ad can play ---------- */

// The same pictures and colours as lib/kinds.ts, which isn't read here: it would bring every other kind's picture along.
const PLACES: Array<[string, Kind, string]> = [
  ["Malls", { icon: ShoppingBag, color: "#6941d9" }, "Mall"],
  ["Roadside", { icon: Route, color: "#1d4ed8" }, "Roadside"],
  ["Airports", { icon: Plane, color: "#3730a3" }, "Airport"],
  ["Metro", { icon: TrainFront, color: "#0f766e" }, "Metro"],
  ["Family and play", { icon: Gamepad2, color: "#be2a72" }, "Kids play area"],
  ["Offices", { icon: Building2, color: "#475569" }, "Office tower"],
];

// A tile counts the screens of its type, and its link opens the screens page with that type picked,
// so the number on the tile is the number that page shows.
const ofType = (site: HomeSite, type: string) => (site.category ?? site.venue ?? "").toLowerCase() === type.toLowerCase();

function ScreenRow({ site }: { site: HomeSite }) {
  return <Row href={screenHref(site)} testId={`home-screen-${site.id}`}
    lead={<span className="hp-thumb"><ScreenPicture site={site} /></span>}
    title={placeName(site.name, site.nameAr)} line={placeList([placeName(site.venue, site.venueAr), wherePlace(site)].filter(Boolean))}
    end={isFull(site) ? <span className="text-muted-foreground">{t("Fully booked")}</span> : undefined} />;
}

function Screens({ sites, known }: { sites: HomeSite[]; known: boolean }) {
  const { counted, samplesOnly } = countedScreens(sites);
  // Real screens first; the made-up ones only where there is nothing else to show.
  const shown = counted.slice(0, 8);
  const half = Math.ceil(shown.length / 2);
  return (
    <section className="hm-section" aria-labelledby="places-heading">
      <div className="sx-wrap">
        <div className="hp-head">
          <h2 id="places-heading">{t("Where should your ad play?")}</h2>
          {sites.length > 0 && <p data-testid="home-count">{countText(counted.length, samplesOnly ? "sampleScreen" : "screenOpenForBooking")}</p>}
        </div>
        <div className="hp-places">
          {PLACES.map(([label, kind, venue]) => {
            const count = counted.filter((site) => ofType(site, venue)).length;
            return (
              <Link key={label} href={lh(`/marketplace?type=${encodeURIComponent(venue)}`)} className="hp-place">
                <Tile kind={kind} />
                <span><b>{t(label)}</b>{count > 0 && <small>{countText(count, samplesOnly ? "sampleScreen" : "screen")}</small>}</span>
              </Link>
            );
          })}
        </div>
        {/* Room for the rows while the screens are on their way, so the page below doesn't jump. */}
        {!known && <div className="hp-rows is-empty" aria-hidden />}
        {shown.length > 0 && <>
          <div className="hp-rows">
            <Rows label={t("Screens")}>{shown.slice(0, half).map((site) => <ScreenRow key={site.id} site={site} />)}</Rows>
            {shown.length > half && <div className="hp-rows-more"><Rows label={t("More screens")}>{shown.slice(half).map((site) => <ScreenRow key={site.id} site={site} />)}</Rows></div>}
          </div>
          {samplesOnly && <p className="hp-note">{t("These are sample screens that show how booking works. A real screen needs a checked permit first.")}</p>}
          <Link className="hp-more" href={lh("/marketplace")}>{t("See every screen")} <ArrowRight size={17} aria-hidden /></Link>
        </>}
      </div>
    </section>
  );
}

/* ---------- how it works, and a first step ---------- */

const HOW: Array<[string, string]> = [
  ["Pick screens and days", "See each screen and the full price."],
  ["Send your ad", "The reviewing authority checks it."],
  ["Pay, and it plays", "You pay only once it is approved."],
];

function HowItWorks() {
  const booking = useStartBooking();
  const [text, setText] = useState("");
  // Their words go along: to the booking page after sign-up, or to the demo's while accounts are closed.
  const go = () => { if (text.trim()) booking.start({ words: text }); };
  return (
    <section className="hm-section is-tint" id="how-it-works" aria-labelledby="how-heading">
      <div className="sx-wrap hp-how">
        <div>
          <div className="hp-head"><h2 id="how-heading">{t("How it works")}</h2></div>
          <ol className="hp-steps">
            {HOW.map(([title, line], i) => <li key={title}><NumberTile n={i + 1} /><span><b>{t(title)}</b><small>{t(line)}</small></span></li>)}
          </ol>
        </div>
        <form className="hp-ask" onSubmit={(event) => { event.preventDefault(); go(); }}>
          <label htmlFor="home-ask">{t("Not sure which screen?")}</label>
          <p id="home-ask-line">{t("Say what you sell, where and your budget. We suggest screens.")}</p>
          <div className="hp-ask-box">
            <textarea id="home-ask" rows={2} value={text} maxLength={2000} aria-describedby="home-ask-line" placeholder={t("What are you advertising, who for, and your budget?")}
              onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); go(); } }} />
            <button type="submit" disabled={!text.trim()}>{t("Suggest screens")} <ArrowUp size={17} aria-hidden /></button>
          </div>
          <div className="hp-ideas" role="group" aria-label={t("Examples")}>
            {IDEAS.map((idea) => <button key={idea} type="button" onClick={() => setText(t(idea))}>{t(idea)}</button>)}
          </div>
        </form>
      </div>
    </section>
  );
}

/* ---------- who it is for ---------- */

const WHO: Array<[string, string, string, string, string?]> = [
  ["Brands and agencies", "Book screens and see every play.", IMG.brand, "/solutions/advertisers"],
  ["Screen owners", "List a screen and get paid for each booking.", IMG.owner, "/solutions/publishers"],
  ["Government", "Approve every ad before it plays.", IMG.home, SITE_COUNTRY === "SA" ? "/government/saudi" : "/government/uae", SITE_COUNTRY === "SA" ? "home-government-saudi" : "home-government-uae"],
];

function Who() {
  return (
    <section className="hm-section" aria-labelledby="who-heading">
      <div className="sx-wrap">
        <div className="hp-head"><h2 id="who-heading">{t("Which one are you?")}</h2></div>
        <div className="hp-who">
          {WHO.map(([name, line, photo, href, testId]) => (
            <Link key={name} href={lh(href)} className="hp-who-card" data-testid={testId}>
              <span className="hp-who-photo"><Photo src={photo} sizes="(max-width: 700px) 112px, 360px" alt="" loading="lazy" decoding="async" /></span>
              <span className="hp-who-text"><b>{t(name)}</b><small>{t(line)}</small></span>
              <ChevronRight size={18} aria-hidden />
            </Link>
          ))}
        </div>
        <p className="hp-note">
          {t("Until an authority takes part, ORKIVA's own team reviews ads.")}
          {!SITE_COUNTRY && <> <Link href={lh("/government/saudi")} data-testid="home-government-saudi">{t("For Saudi authorities")}</Link></>}
        </p>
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
    <section className="hm-section is-tint" id="questions" aria-labelledby="faq-heading">
      <div className="sx-wrap hp-faq">
        <div className="hp-head"><h2 id="faq-heading">{t("Good to know")}</h2></div>
        <div>
          <div className="sx-qa">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{t(q)}</summary>
                <p>{t(a)}</p>
              </details>
            ))}
          </div>
          <p className="hp-links">
            <Link className="hp-more" href={lh("/pricing")}>{t("What it costs")} <ArrowRight size={17} aria-hidden /></Link>
            <Link className="hp-more" href={lh("/guides")}>{t("More answers")} <ArrowRight size={17} aria-hidden /></Link>
          </p>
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
      <Screens sites={sites} known={known} />
      <HowItWorks />
      <Who />
      <Questions />
    </div>
  );
}
