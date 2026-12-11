import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  Compass,
  Grid2X2,
  LockKeyhole,
  Map,
  MapPin,
  MonitorUp,
  Search,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Link } from "wouter";
import { PublicFrame } from "@/pages/premium-public";
import { apiUrl } from "@/lib/api-url";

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

const mapPositions = [
  { left: "21%", top: "62%" },
  { left: "57%", top: "38%" },
  { left: "73%", top: "25%" },
  { left: "34%", top: "31%" },
];

export function PublicMarketplace() {
  const marketplace = useQuery({
    queryKey: ["public-marketplace"],
    queryFn: getPublicMarketplace,
    staleTime: 60_000,
  });
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All formats");
  const [view, setView] = useState<"cards" | "map">("cards");
  const [selectedId, setSelectedId] = useState("");
  const sites = marketplace.data?.sites ?? [];
  const categories = useMemo(
    () => [
      "All formats",
      ...Array.from(new Set(sites.map((site) => site.category))),
    ],
    [sites],
  );
  const visibleSites = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return sites.filter((site) => {
      const categoryMatch =
        category === "All formats" || site.category === category;
      const queryMatch =
        !normalized ||
        [site.name, site.venue, site.location, site.category]
          .join(" ")
          .toLowerCase()
          .includes(normalized);
      return categoryMatch && queryMatch;
    });
  }, [sites, query, category]);
  const selected =
    visibleSites.find((site) => site.id === selectedId) ?? visibleSites[0];
  const signInHref = `/sign-in?returnTo=${encodeURIComponent("/marketplace")}`;

  return (
    <PublicFrame page="marketplace">
      <section className="pm-hero" aria-labelledby="marketplace-title">
        <img
          className="pm-hero-image"
          src="/images/hfd-all-advertiser-v1.jpg"
          alt="Connected premium outdoor media screens across a modern city district"
        />
        <div className="pm-hero-shade" />
        <div className="pm-hero-content">
          <span className="pg-eyebrow pg-live">PUBLIC INVENTORY PREVIEW</span>
          <h1 id="marketplace-title" className="pg-display">
            Explore the city.
            <br />
            <em>Plan after sign-in.</em>
          </h1>
          <p>
            Discover verified physical media by district, venue and format.
            Commercial terms, exact planning controls and checkout remain
            protected inside an authorized workspace.
          </p>
          <div className="pm-hero-actions">
            <a className="pg-button" href="#inventory">
              Explore inventory <Compass size={15} />
            </a>
            <Link className="pg-button-ghost" href={signInHref}>
              Sign in to plan <ArrowRight size={15} />
            </Link>
          </div>
          <div className="pm-trust-strip" aria-label="Marketplace boundaries">
            <span>
              <ShieldCheck size={14} /> Verified inventory only
            </span>
            <span>
              <LockKeyhole size={14} /> Commercial terms protected
            </span>
            <span>
              <Sparkles size={14} /> AI planning after sign-in
            </span>
          </div>
        </div>
      </section>

      <section id="inventory" className="pm-marketplace" aria-labelledby="inventory-title">
        <div className="pm-section-heading">
          <div>
            <span className="pg-eyebrow">DUBAI INVENTORY INDEX</span>
            <h2 id="inventory-title">Find the right physical context.</h2>
            <p>
              Basic site information is public. Pricing, detailed audience
              evidence, availability holds and plan building require sign-in.
            </p>
          </div>
          <div className="pm-view-switch" aria-label="Marketplace view">
            <button
              type="button"
              className={view === "cards" ? "is-active" : ""}
              onClick={() => setView("cards")}
            >
              <Grid2X2 size={14} /> Cards
            </button>
            <button
              type="button"
              className={view === "map" ? "is-active" : ""}
              onClick={() => setView("map")}
              data-testid="public-marketplace-map-toggle"
            >
              <Map size={14} /> District map
            </button>
          </div>
        </div>

        <div className="pm-filterbar">
          <label className="pm-search">
            <Search size={16} />
            <span className="sr-only">Search public marketplace</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search district, venue or format"
              data-testid="public-marketplace-search"
            />
          </label>
          <div className="pm-categories" aria-label="Filter by format">
            {categories.map((item) => (
              <button
                type="button"
                key={item}
                className={category === item ? "is-active" : ""}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        {marketplace.isLoading && (
          <div className="pm-loading" role="status">
            Loading verified public inventory…
          </div>
        )}
        {marketplace.isError && (
          <div className="pm-error" role="alert">
            <ShieldCheck size={20} />
            <div>
              <strong>Verified inventory is not available right now.</strong>
              <span>{marketplace.error.message}</span>
            </div>
            <button type="button" onClick={() => marketplace.refetch()}>
              Retry
            </button>
          </div>
        )}

        {!marketplace.isLoading && !marketplace.isError && view === "cards" && (
          <div className="pm-card-grid">
            {visibleSites.map((site) => (
              <article className="pm-card" key={site.id} data-testid={`public-site-${site.id}`}>
                <div className="pm-card-media">
                  <img src={site.imageUrl} alt={`${site.name} media environment`} />
                  <span className="pm-card-status">{site.availability}</span>
                  {site.verified && (
                    <span className="pm-card-verified">
                      <ShieldCheck size={12} /> Verified
                    </span>
                  )}
                </div>
                <div className="pm-card-body">
                  <div className="pm-card-title">
                    <div>
                      <h3>{site.name}</h3>
                      <span>
                        <MapPin size={11} /> {site.location} · {site.venue}
                      </span>
                    </div>
                    {site.score > 0 && <strong>{site.score}</strong>}
                  </div>
                  <div className="pm-card-specs">
                    <span>
                      <MonitorUp size={13} /> {site.orientation}
                    </span>
                    <span>{site.resolution}</span>
                    <span>
                      <Clock3 size={13} /> {site.nextWindow}
                    </span>
                  </div>
                  <div className="pm-capabilities">
                    {site.capabilities.slice(0, 3).map((capability) => (
                      <span key={capability}>{capability}</span>
                    ))}
                  </div>
                  <div className="pm-card-action">
                    <span>
                      <LockKeyhole size={13} /> Commercial details hidden
                    </span>
                    <Link href={signInHref}>
                      Sign in to view and plan <ArrowRight size={13} />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {!marketplace.isLoading && !marketplace.isError && view === "map" && (
          <div className="pm-map-layout" data-testid="public-marketplace-map">
            <aside>
              <span className="pg-eyebrow">APPROXIMATE DISTRICT VIEW</span>
              <h3>{selected?.name ?? "Select a verified site"}</h3>
              {selected && (
                <>
                  <p>
                    {selected.location} · {selected.venue}
                  </p>
                  <dl>
                    <div>
                      <dt>Format</dt>
                      <dd>{selected.category}</dd>
                    </div>
                    <div>
                      <dt>Screen</dt>
                      <dd>{selected.orientation}</dd>
                    </div>
                    <div>
                      <dt>Readiness</dt>
                      <dd>{selected.availability}</dd>
                    </div>
                  </dl>
                  <Link className="pg-button" href={signInHref}>
                    Sign in for exact planning <ArrowRight size={14} />
                  </Link>
                </>
              )}
            </aside>
            <div className="pm-map-canvas" aria-label="Approximate public inventory map">
              <span className="pm-road pm-road-one" />
              <span className="pm-road pm-road-two" />
              <span className="pm-road pm-road-three" />
              <span className="pm-water" />
              <span className="pm-district pm-district-one">MARINA</span>
              <span className="pm-district pm-district-two">BUSINESS BAY</span>
              <span className="pm-district pm-district-three">DOWNTOWN</span>
              {visibleSites.map((site, index) => (
                <button
                  type="button"
                  key={site.id}
                  className={`pm-map-pin ${selected?.id === site.id ? "is-active" : ""}`}
                  style={mapPositions[index % mapPositions.length]}
                  onClick={() => setSelectedId(site.id)}
                  aria-label={`View basic details for ${site.name}`}
                >
                  <MapPin size={18} />
                </button>
              ))}
              <div className="pm-map-boundary">
                Approximate public view · exact placement available after sign-in
              </div>
            </div>
          </div>
        )}

        {!marketplace.isLoading && !marketplace.isError && visibleSites.length === 0 && (
          <div className="pm-empty">
            <Compass size={25} />
            <h3>No public sites match that search.</h3>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCategory("All formats");
              }}
            >
              Clear filters
            </button>
          </div>
        )}
      </section>

      <section id="how-it-works" className="pm-how" aria-labelledby="marketplace-how-title">
        <div className="pm-section-heading">
          <div>
            <span className="pg-eyebrow">FROM DISCOVERY TO EVIDENCE</span>
            <h2 id="marketplace-how-title">Public to protected, by design.</h2>
          </div>
        </div>
        <div className="pm-how-grid">
          {[
            [Compass, "1", "Explore", "Browse verified location, venue and format information without exposing commercial terms."],
            [Sparkles, "2", "Sign in and plan", "Unlock authorized pricing, governed AI recommendations and availability comparison."],
            [CheckCircle2, "3", "Approve and prove", "Move through approvals, activation and evidence inside your role-scoped workspace."],
          ].map(([Icon, number, title, detail]) => {
            const StepIcon = Icon as typeof Compass;
            return (
              <article key={String(number)}>
                <span>
                  <StepIcon size={18} /> {String(number)}
                </span>
                <h3>{String(title)}</h3>
                <p>{String(detail)}</p>
              </article>
            );
          })}
        </div>
      </section>

      <section className="pm-final">
        <div>
          <span className="pg-eyebrow">READY TO BUILD A REAL PLAN?</span>
          <h2>Move from public discovery to a governed workspace.</h2>
          <p>
            Sign in to see commercial terms, compare availability and begin a
            role-authorized campaign plan.
          </p>
        </div>
        <Link className="pg-button-light" href={signInHref}>
          Sign in to ORKIVA GRID <ArrowRight size={15} />
        </Link>
      </section>
    </PublicFrame>
  );
}
