import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  BarChart3,
  Building2,
  CalendarDays,
  Database,
  Eye,
  Landmark,
  Server,
  Siren,
  Check,
  CircleCheck,
  Clock3,
  FileCheck2,
  KeyRound,
  Layers3,
  LockKeyhole,
  Map,
  Monitor,
  PauseCircle,
  Receipt,
  ScrollText,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { apiUrl } from "@/lib/api-url";
import { AmbientBackground, CountUp, ScreenTicker, useTypedPlaceholder, type TickerSite } from "@/components/motion";

/**
 * The public website, one design system:
 * - one headline (six words or so) and one line under it per block
 * - icons and photos instead of paragraphs
 * - an 8px spacing scale, a 1200px grid and one main button per page
 */

export type SitePage =
  | "home"
  | "product"
  | "advertisers"
  | "agencies"
  | "publishers"
  | "security"
  | "trust"
  | "pricing"
  | "contact"
  | "privacy"
  | "disclosure"
  | "terms"
  | "cookies"
  | "government-uae"
  | "government-saudi";

type Feature = [LucideIcon, string, string];

const IMG = {
  home: "/images/hfd-all-home-v1.jpg",
  city: "/images/orkiva-grid-city-network-v1.jpg",
  brand: "/images/hfd-all-advertiser-v1.jpg",
  agency: "/images/hfd-all-agency-v1.jpg",
  owner: "/images/hfd-all-publisher-v1.jpg",
  contact: "/images/hfd-all-contact-v1.jpg",
};

/* ---------- building blocks ---------- */

function Hero({
  eyebrow,
  title,
  accent,
  line,
  cta,
  second,
  image,
  alt,
}: {
  eyebrow: string;
  title: string;
  accent?: string;
  line: string;
  cta: [string, string, string?];
  second?: [string, string, string?];
  image: string;
  alt: string;
}) {
  return (
    <section className="sx-hero ox-ambient-host">
      <AmbientBackground />
      <div className="sx-wrap sx-hero-grid">
        <div className="sx-hero-copy">
          <span className="sx-eyebrow">{eyebrow}</span>
          <h1>
            {title} {accent && <em>{accent}</em>}
          </h1>
          <p className="sx-lead">{line}</p>
          <div className="sx-actions">
            <Link className="pg-button sx-btn" href={cta[1]} data-testid={cta[2]}>
              {cta[0]} <ArrowRight size={16} />
            </Link>
            {second && (
              <Link className="sx-link" href={second[1]} data-testid={second[2]}>
                {second[0]} <ArrowRight size={15} />
              </Link>
            )}
          </div>
        </div>
        <figure className="sx-hero-photo">
          <img src={image} alt={alt} fetchPriority="high" />
        </figure>
      </div>
    </section>
  );
}

function Section({
  eyebrow,
  title,
  line,
  children,
  tint = false,
  center = false,
  side = false,
  id,
}: {
  eyebrow?: string;
  title: string;
  line?: string;
  children?: ReactNode;
  tint?: boolean;
  center?: boolean;
  side?: boolean;
  id?: string;
}) {
  return (
    <section className={`sx-section ${tint ? "is-tint" : ""}`} id={id}>
      <div className={`sx-wrap ${side ? "sx-side" : ""}`}>
        <header className={`sx-head ${center ? "is-center" : ""}`}>
          {eyebrow && <span className="sx-eyebrow">{eyebrow}</span>}
          <h2>{title}</h2>
          {line && <p>{line}</p>}
        </header>
        {children}
      </div>
    </section>
  );
}

function Features({ items, cols = 3 }: { items: Feature[]; cols?: 2 | 3 | 4 }) {
  return (
    <ul className={`sx-features cols-${cols}`}>
      {items.map(([Icon, title, text]) => (
        <li key={title}>
          <span className="sx-icon">
            <Icon size={22} strokeWidth={1.8} />
          </span>
          <h3>{title}</h3>
          <p>{text}</p>
        </li>
      ))}
    </ul>
  );
}

function Steps({ items }: { items: Array<[string, string]> }) {
  return (
    <ol className="sx-steps">
      {items.map(([title, text], index) => (
        <li key={title}>
          <span className="sx-step-n">{index + 1}</span>
          <h3>{title}</h3>
          <p>{text}</p>
        </li>
      ))}
    </ol>
  );
}

function Split({
  image,
  title,
  points,
  cta,
  flip = false,
}: {
  image: string;
  title: string;
  points: string[];
  cta?: [string, string];
  flip?: boolean;
}) {
  return (
    <div className={`sx-split ${flip ? "is-flip" : ""}`}>
      <figure>
        <img src={image} alt="" decoding="async" />
      </figure>
      <div>
        <h3>{title}</h3>
        <ul className="sx-checks">
          {points.map((point) => (
            <li key={point}>
              <Check size={18} /> {point}
            </li>
          ))}
        </ul>
        {cta && (
          <Link className="sx-link" href={cta[1]}>
            {cta[0]} <ArrowRight size={15} />
          </Link>
        )}
      </div>
    </div>
  );
}

function Questions({ items }: { items: Array<[string, string]> }) {
  return (
    <div className="sx-qa">
      {items.map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}

/* ---------- home ---------- */

type PublicSiteLite = TickerSite & { dailyViews?: number; country?: string };

/** The screens open for booking now, shared by the home page's parts. */
function usePublicSites() {
  const [sites, setSites] = useState<PublicSiteLite[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(apiUrl("/api/public/marketplace"), { headers: { accept: "application/json" }, signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setSites(Array.isArray(data?.sites) ? data.sites : []))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return sites;
}

function Words({ text }: { text: string }) {
  return (
    <span className="ox-words">
      <span className="sr-only">{text}</span>
      {text.split(" ").map((word, i) => (
        <span key={i} aria-hidden style={{ "--w": i } as CSSProperties}>
          {word}
          {"\u00a0"}
        </span>
      ))}
    </span>
  );
}

const IDEAS = ["A new game for teens in Riyadh", "My café, near offices, mornings", "A sale in Dubai malls next week"];
const IDEAS_LONG = [
  "A new mobile game for teens 12 to 17 in Riyadh, 20,000 SAR",
  "My café in Business Bay, office workers, weekday mornings",
  "Winter sale in Dubai malls next week, families, 15,000 AED",
];

function HomePage() {
  const sites = usePublicSites();
  return <><HomeHero sites={sites} /><HomeBody sites={sites} /></>;
}

function HomeHero({ sites }: { sites: PublicSiteLite[] }) {
  const count = sites.length;
  const [, navigate] = useLocation();
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);
  const typed = useTypedPlaceholder(IDEAS_LONG, !text && !focused, "What are you advertising, who for, and your budget?");
  // Keep their words for after sign-up: the brand home opens with them in the box.
  const go = (words: string) => {
    try { if (words.trim()) localStorage.setItem("orkiva.ask", words.trim().slice(0, 2000)); } catch { /* private mode */ }
    navigate("/create-account");
  };
  return (
    <section className="sx-home2 ox-ambient-host" aria-labelledby="home-heading">
      <AmbientBackground />
      <div className="sx-wrap sx-home2-inner">
        <span className="sx-pill">
          <span className="sx-dot" aria-hidden />
          {count > 0 ? `${count} ${count === 1 ? "screen" : "screens"} open for booking` : "UAE and Saudi Arabia"}
        </span>
        <h1 id="home-heading"><Words text="Your ad on city screens." /></h1>
        <p className="sx-lead ox-rise" style={{ "--d": "420ms" } as CSSProperties}>Tell us who to reach. AI picks the screens.</p>
        <form className="sx-ask ox-rise" style={{ "--d": "560ms" } as CSSProperties} onSubmit={(e) => { e.preventDefault(); go(text); }}>
          <textarea
            rows={2}
            value={text}
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(text); } }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={typed}
            aria-label="What you want to advertise"
          />
          <button type="submit" aria-label="Plan it" disabled={!text.trim()}>
            <ArrowUp size={18} />
          </button>
        </form>
        <div className="sx-chips ox-rise" style={{ "--d": "680ms" } as CSSProperties}>
          {IDEAS.map((idea) => (
            <button key={idea} type="button" onClick={() => setText(idea)}>{idea}</button>
          ))}
        </div>
        <div className="sx-actions is-center ox-rise" style={{ "--d": "780ms" } as CSSProperties}>
          <Link className="pg-button sx-btn" href="/create-account" data-testid="home-start-advertising">
            Start advertising
          </Link>
          <Link className="sx-link" href="/create-account?as=publisher" data-testid="home-list-screens">
            List your screens <ArrowRight size={15} />
          </Link>
        </div>
      </div>
      <div className="sx-wrap">
        <figure className="sx-home2-photo ox-rise" style={{ "--d": "900ms" } as CSSProperties}>
          <img src={IMG.home} alt="Digital advertising screens on buildings at night" fetchPriority="high" />
        </figure>
      </div>
    </section>
  );
}

function TrustStrip() {
  return (
    <div className="sx-strip">
      <div className="sx-wrap sx-strip-grid">
        <span><ShieldCheck size={18} /> Government approved</span>
        <span><Wallet size={18} /> Pay only when approved</span>
        <span><BarChart3 size={18} /> Every play counted</span>
      </div>
    </div>
  );
}

function LiveScreens({ sites }: { sites: PublicSiteLite[] }) {
  if (!sites.length) return null;
  return (
    <section className="ox-live-section" aria-labelledby="live-heading">
      <div className="sx-wrap ox-live-head ox-reveal">
        <div>
          <span className="sx-eyebrow"><i className="ox-live" aria-hidden /> Open for booking now</span>
          <h2 id="live-heading">Screens playing right now.</h2>
        </div>
        <Link href="/marketplace" data-testid="home-see-screens">See every screen <ArrowRight size={15} /></Link>
      </div>
      <ScreenTicker sites={sites} />
    </section>
  );
}

function HomeStats({ sites }: { sites: PublicSiteLite[] }) {
  const people = sites.reduce((sum, site) => sum + (site.dailyViews ?? 0), 0);
  const cities = new Set(sites.map((site) => site.location)).size;
  const compact = (n: number) => (n >= 1000 ? `${Math.round(n / 1000).toLocaleString("en-GB")}k` : Math.round(n).toString());
  if (!sites.length)
    return (
      <div className="sx-stats">
        <div><b>2 min</b><span>to plan and price</span></div>
        <div><b>1 day</b><span>shortest booking</span></div>
        <div><b>0</b><span>to pay if refused</span></div>
        <div><b>2</b><span>countries</span></div>
      </div>
    );
  return (
    <div className="sx-stats" data-testid="home-stats">
      <div><b><CountUp value={sites.length} /></b><span>screens open now</span></div>
      <div><b>{people ? <CountUp value={people} format={compact} /> : "2 min"}</b><span>{people ? "people pass them a day" : "to plan and price"}</span></div>
      <div><b><CountUp value={cities} /></b><span>{cities === 1 ? "area" : "areas"}</span></div>
      <div><b>0</b><span>to pay if refused</span></div>
    </div>
  );
}

function HomeBody({ sites }: { sites: PublicSiteLite[] }) {
  return (
    <>
      <TrustStrip />
      <LiveScreens sites={sites} />
      <Section eyebrow="How it works" title="Three steps. About two minutes." center id="how-it-works">
        <Steps
          items={[
            ["Say who to reach", "Age, city and budget."],
            ["Pick screens and dates", "See each screen and the full price."],
            ["Approved, paid, playing", "Pay once the government says yes."],
          ]}
        />
      </Section>
      <Section eyebrow="Who it's for" title="Two sides. One marketplace." tint id="who-its-for">
        <div className="sx-split-stack">
          <Split
            image={IMG.brand}
            title="For brands and agencies"
            points={["AI picks screens for your audience", "Book from one day", "Results for every screen"]}
            cta={["Start advertising", "/create-account"]}
          />
          <Split
            image={IMG.owner}
            title="For screen owners"
            points={["List a screen in minutes", "Brands pay before ads play", "Payouts after each booking"]}
            cta={["List your screens", "/create-account?as=publisher"]}
            flip
          />
        </div>
      </Section>
      <Section eyebrow="Where your ad plays" title="Real screens on real streets." id="where-ads-play">
        <div className="sx-gallery">
          <figure className="is-wide"><img src={IMG.city} alt="" decoding="async" /><figcaption>City centre towers</figcaption></figure>
          <figure><img src={IMG.brand} alt="" decoding="async" /><figcaption>Malls and shopping streets</figcaption></figure>
          <figure><img src={IMG.agency} alt="" decoding="async" /><figcaption>Planned with local teams</figcaption></figure>
        </div>
        <HomeStats sites={sites} />
      </Section>
      <Section eyebrow="Questions" title="Good to know" line="Short answers to what people ask first." tint side id="questions">
        <Questions
          items={[
            ["When do I pay?", "After the government approves your ad, and before it starts."],
            ["What if my ad is refused?", "You pay nothing. You see why and can send a new version."],
            ["Which countries?", "The UAE and Saudi Arabia."],
            ["How do screen owners get paid?", "After each booking, minus the ORKIVA commission."],
          ]}
        />
      </Section>
    </>
  );
}

/* ---------- other pages ---------- */

function ProductPage() {
  return (
    <>
      <Hero
        eyebrow="Product"
        title="Everything in"
        accent="one place."
        line="Plan, book, approve, pay and measure, without a single email."
        cta={["Start advertising", "/create-account"]}
        second={["Try the demo", "/demo"]}
        image={IMG.city}
        alt="Digital screens across a city at night"
      />
      <Section eyebrow="What's inside" title="Six tools, one login." center>
        <Features
          items={[
            [Sparkles, "AI planner", "Describe your audience. Get screens and a price."],
            [Map, "Screen map", "Every screen with size, street and price."],
            [CalendarDays, "Booking", "Pick days and hours. Four short steps."],
            [ShieldCheck, "Approval", "The government checks every ad."],
            [Receipt, "Invoices", "Pay online before your ad plays."],
            [BarChart3, "Results", "Plays and views for every screen."],
          ]}
        />
      </Section>
      <Section title="See it working." line="A two-minute tour of each role." tint center>
        <div className="sx-center">
          <Link className="pg-button sx-btn" href="/demo">Open the demo <ArrowRight size={16} /></Link>
        </div>
      </Section>
    </>
  );
}

function AdvertisersPage() {
  return (
    <>
      <Hero
        eyebrow="For brands"
        title="Reach the"
        accent="right people."
        line="Say who you want to reach. AI finds the screens near them."
        cta={["Start advertising", "/create-account"]}
        second={["See the screens", "/marketplace"]}
        image={IMG.brand}
        alt="People walking past a large digital screen"
      />
      <Section eyebrow="Why brands use it" title="Simple from start to finish." center>
        <Features
          items={[
            [Target, "Find your audience", "Schools, malls, roads, by age and city."],
            [Clock3, "Choose the hours", "Run only when your people are there."],
            [Wallet, "Pay when approved", "Nothing to pay if your ad is refused."],
            [BarChart3, "See the results", "Plays and views for every screen."],
          ]}
          cols={4}
        />
      </Section>
      <Section eyebrow="How it works" title="Three steps." tint center>
        <Steps
          items={[
            ["Describe your ad", "Product, age group, city, budget."],
            ["Check the plan", "Change screens, days or hours."],
            ["Send it", "Approved, paid, playing."],
          ]}
        />
      </Section>
    </>
  );
}

function AgenciesPage() {
  return (
    <>
      <Hero
        eyebrow="For agencies"
        title="All your clients."
        accent="One login."
        line="Book screens for every client and track each one apart."
        cta={["Create an agency account", "/create-account?as=agency"]}
        second={["Talk to us", "/contact"]}
        image={IMG.agency}
        alt="An agency team planning a campaign"
      />
      <Section eyebrow="Built for agencies" title="Less admin per client." center>
        <Features
          items={[
            [Users, "Every client in one list", "Switch clients in one tap."],
            [Sparkles, "AI plans in seconds", "One brief per client, one plan back."],
            [FileCheck2, "Approvals tracked", "See what the regulator said and why."],
            [BarChart3, "Results per client", "Plays and views for every booking."],
          ]}
          cols={4}
        />
      </Section>
    </>
  );
}

function PublishersPage() {
  return (
    <>
      <Hero
        eyebrow="For screen owners"
        title="Earn from"
        accent="your screens."
        line="List a screen, set a daily price, and get paid after each booking."
        cta={["List your screens", "/create-account?as=publisher"]}
        second={["How payouts work", "/pricing"]}
        image={IMG.owner}
        alt="Technicians checking a large digital screen"
      />
      <Section eyebrow="Why owners use it" title="More bookings, less chasing." center>
        <Features
          items={[
            [Monitor, "List in minutes", "Street, size, permit and daily price."],
            [Wallet, "Paid up front", "Brands pay before their ad plays."],
            [TrendingUp, "Smart prices", "AI suggests prices by hour of the day."],
            [PauseCircle, "Stay in control", "Pause any screen whenever you like."],
          ]}
          cols={4}
        />
      </Section>
      <Section eyebrow="How it works" title="Three steps." tint center>
        <Steps
          items={[
            ["Add your screen", "With its permit number."],
            ["Permit checked", "Then brands can book it."],
            ["Get paid", "After each booking."],
          ]}
        />
      </Section>
    </>
  );
}

function SecurityPage() {
  return (
    <>
      <Hero
        eyebrow="Security"
        title="Your data,"
        accent="kept safe."
        line="Each company sees only its own work. Every action is recorded."
        cta={["Create an account", "/create-account"]}
        second={["Report a problem", "/legal/security-disclosure"]}
        image={IMG.city}
        alt="City screens at night"
      />
      <Section eyebrow="How we protect you" title="Safe by default." center>
        <Features
          items={[
            [LockKeyhole, "Hashed passwords", "We never store your password itself."],
            [KeyRound, "Sign-in codes", "Admins and regulators confirm by email."],
            [Building2, "Company walls", "Your ads and bills stay yours."],
            [Users, "Roles", "People see only what their job needs."],
            [Clock3, "Short sessions", "You're signed out after two hours."],
            [ScrollText, "Activity log", "Every change is recorded."],
          ]}
        />
      </Section>
    </>
  );
}

/* ---------- legal pages ---------- */

function DocPage({ title, line, updated, children }: { title: string; line: string; updated: string; children: ReactNode }) {
  return (
    <section className="sx-section">
      <div className="sx-wrap">
        <header className="sx-head sx-doc-head">
          <h1>{title}</h1>
          <p>{line}</p>
          <p className="sx-doc-date">Last updated {updated}</p>
        </header>
        <div className="sx-doc">{children}</div>
      </div>
    </section>
  );
}

function DocPart({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="sx-doc-part">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function TermsPage() {
  return (
    <DocPage
      title="Terms of Service"
      line="The agreement between you and ORKIVA when you use ORKIVA GRID to book screens or list them."
      updated="December 2026"
    >
      <DocPart title="1. Who these terms are for">
        <p>These terms apply to everyone with an ORKIVA GRID account: brands and agencies that book screens, screen owners that list them, and the people they invite. You must be at least 18 and able to act for the company you sign up for. If you sign up for a company, the company is bound by these terms.</p>
        <p>A signed contract with ORKIVA, such as an enterprise or government agreement, wins where it says something different.</p>
      </DocPart>
      <DocPart id="account" title="2. Your account">
        <ul>
          <li>Give true details and keep them current.</li>
          <li>Keep your password to yourself. Use sign-in codes if you can. Tell us at once if you think someone else got in.</li>
          <li>You're responsible for what happens in your account, including what people you invite do.</li>
          <li>We may pause an account that puts others at risk, breaks the law or breaks these terms. We tell you why, unless the law stops us.</li>
        </ul>
      </DocPart>
      <DocPart id="booking" title="3. Booking screens">
        <ul>
          <li>A booking is a request for named screens, dates and hours at the price shown when you book.</li>
          <li>Every ad is checked before it runs: by the screen owner and, where the law asks, by a government reviewer. Either can turn an ad down. If it's turned down, you can change it and send it again.</li>
          <li>You pay before your ad starts. An ad that isn't paid doesn't run.</li>
          <li>Screens can go dark for reasons nobody controls, such as power cuts or repairs. When a booked slot doesn't play, you get a credit or a refund for that slot, as shown in your results.</li>
        </ul>
      </DocPart>
      <DocPart id="payments" title="4. Prices, fees and payment">
        <ul>
          <li>Brands pay the screen price plus the ORKIVA service fee. The fee is shown as its own line before you book and on the bill.</li>
          <li>Screen owners receive what brands paid for their screens, less the ORKIVA commission shown on the earnings page.</li>
          <li>VAT and other taxes are added as the law of the screen's country asks.</li>
          <li>Each booking keeps the prices and rates it was made with, even if they change later.</li>
          <li>Payments go through our payment provider. We never see or keep full card numbers.</li>
        </ul>
      </DocPart>
      <DocPart id="cancel" title="5. Cancelling and refunds">
        <ul>
          <li>You can cancel a booking that isn't paid yet, before it starts, at no cost. The screens go back on sale.</li>
          <li>To cancel a paid booking before it starts, ask us from Help. We cancel it and refund what you paid, less any amount the screen owner's terms keep and that you saw before booking.</li>
          <li>Once an ad has started, the hours that already played are not refunded.</li>
        </ul>
      </DocPart>
      <DocPart id="content" title="6. What ads may show">
        <p>Your ads must follow the law of the country where the screen is and the media rules of its authorities. You may not show ads that:</p>
        <ul>
          <li>break the law, or the rules on alcohol, tobacco, vaping, gambling, medicine or finance;</li>
          <li>target children with products that aren't suitable for them;</li>
          <li>offend religion, public morals or the national identity of the country;</li>
          <li>mislead people, copy someone else's brand or work without permission, or contain someone's image without their consent.</li>
        </ul>
        <p>You must own or have permission for everything in your ad. You're responsible for its content.</p>
      </DocPart>
      <DocPart id="owners" title="7. Listing screens">
        <ul>
          <li>List only screens you own or may sell, with true locations, sizes, photos and hours.</li>
          <li>Play approved ads as booked. Tell us quickly if a screen stops working.</li>
          <li>Keep the permits your screens need.</li>
        </ul>
      </DocPart>
      <DocPart id="ai" title="8. AI suggestions">
        <p>The AI planner and other AI features suggest screens, prices and ad versions. They can be wrong. A person always decides: nothing is booked, approved or paid by the AI alone. Check a suggestion before you rely on it.</p>
      </DocPart>
      <DocPart title="9. Your data and ours">
        <p>Your ads, bookings and results belong to your company. You let us use them to run the service. How we handle personal data is in our <a href="/legal/privacy">Privacy Notice</a>. The ORKIVA GRID software, design and brand belong to ORKIVA.</p>
      </DocPart>
      <DocPart title="10. Using the platform fairly">
        <p>Don't try to get into accounts or data that aren't yours, test our security without following our <a href="/legal/security-disclosure">disclosure rules</a>, overload the service, copy it with automated tools, or resell access without our written agreement.</p>
      </DocPart>
      <DocPart title="11. Our responsibility">
        <p>We work hard to keep ORKIVA GRID available and correct, but we can't promise it will never fail. As far as the law allows, we're not liable for indirect losses such as lost profit, and our total liability for a claim is limited to what you paid us in the 12 months before it. Nothing here limits liability the law doesn't let us limit.</p>
      </DocPart>
      <DocPart title="12. Ending your account">
        <p>You can delete your account any time in Settings. Bookings already paid still run unless you cancel them. We may end accounts as section 2 says. Sections on payment, content, data and responsibility still apply after an account ends.</p>
      </DocPart>
      <DocPart title="13. Changes to these terms">
        <p>We may change these terms. We tell you before a change that matters takes effect, and we ask you to agree again when you next sign in. Bookings keep the terms they were made under.</p>
      </DocPart>
      <DocPart title="14. Law and disputes">
        <p>These terms follow the laws of the United Arab Emirates. If we can't settle a dispute by talking, it goes to the courts of Dubai, unless your contract with us names another place.</p>
      </DocPart>
      <DocPart title="15. Contact">
        <p>Questions about these terms: write to us from the <a href="/contact">contact page</a>.</p>
      </DocPart>
    </DocPage>
  );
}

function CookiesPage() {
  return (
    <DocPage
      title="Cookies"
      line="What ORKIVA GRID stores on your device, and why. No tracking, no advertising cookies."
      updated="December 2026"
    >
      <DocPart title="What we store">
        <ul>
          <li><b>Your sign-in.</b> Kept for this browser tab only, and gone when you close it or sign out. Needed to use your account.</li>
          <li><b>Your choices.</b> Light or dark look, language, whether the side menu is open, and whether you closed the guide or this notice. Kept on your device so you don't have to choose again.</li>
          <li><b>Single sign-on.</b> When you sign in through your organisation, a short-lived cookie protects the sign-in from being hijacked. It's removed after 10 minutes.</li>
        </ul>
      </DocPart>
      <DocPart title="What we don't do">
        <p>We use no analytics, tracking or advertising cookies, and no third-party scripts that follow you to other sites. Because everything we store is needed for the site to work or to remember a choice you made, we don't ask for cookie consent. If we ever add anything else, we'll ask you first.</p>
      </DocPart>
      <DocPart title="Removing them">
        <p>You can clear them in your browser's settings at any time. You'll be signed out and your choices reset.</p>
      </DocPart>
    </DocPage>
  );
}

function PrivacyPage() {
  return (
    <DocPage
      title="Privacy Notice"
      line="What we keep about you, why, where, for how long, and how to use your rights."
      updated="December 2026"
    >
      <DocPart title="Who we are">
        <p>ORKIVA GRID is a marketplace for booking city screens in the UAE and the Gulf. ORKIVA is responsible for the personal data described here. Write to us from the contact page, choosing Privacy request, for anything about your data.</p>
      </DocPart>
      <DocPart title="What we keep">
        <ul>
          <li>Your name, work email and company, so you can sign in and work with your team.</li>
          <li>A scrambled form of your password. We never keep the password itself.</li>
          <li>A sign-in record: when you signed in, failed tries, and security changes. Network addresses are kept only as a one-way code.</li>
          <li>Your ads, bookings, invoices and payouts, because your company needs them and the law asks us to keep invoices.</li>
        </ul>
        <p>We don't sell personal data, and we don't use it for advertising profiles.</p>
      </DocPart>
      <DocPart title="Why we use it">
        <ul>
          <li>To run the service you signed up for: your account, bookings, bills and payouts.</li>
          <li>To meet legal duties, such as tax records and government approval of ads.</li>
          <li>To keep accounts and the platform safe, such as the sign-in record.</li>
          <li>To send news and offers by email, only if you said yes. You can stop them any time in Settings, and it doesn't affect your account.</li>
        </ul>
        <p>When you create an account, you tick a box to agree to our <a href="/legal/terms">Terms</a> and this notice, and we keep the date and version you agreed to. If we change them, we ask you again.</p>
      </DocPart>
      <DocPart title="AI">
        <p>The AI planner reads your brief to suggest screens. Email addresses and phone numbers are removed before a brief reaches the AI, and the AI only suggests: you decide every booking and payment.</p>
      </DocPart>
      <DocPart title="Where it's kept and for how long">
        <p>Your data is kept by our hosting and email providers under contract. Where data leaves the UAE, we use providers with safeguards the UAE data protection law accepts. The sign-in record is kept for one year. Account data is kept while you have an account, and removed within 30 days of a deletion request, except records the law tells us to keep.</p>
      </DocPart>
      <DocPart id="rights" title="Your rights">
        <p>Under the UAE Personal Data Protection Law you can:</p>
        <ul>
          <li>See and download your data: Settings, then Privacy and security, then Download.</li>
          <li>Correct it: change it in Settings, or ask your company's owner.</li>
          <li>Delete it: Settings, then Privacy and security, then Delete account.</li>
          <li>Object to a decision made only by a computer. Nothing on ORKIVA is booked or charged by the AI alone.</li>
          <li>Complain to the UAE Data Office if you're not happy with our answer.</li>
        </ul>
      </DocPart>
      <DocPart title="Cookies">
        <p>We use no tracking or advertising cookies. See <a href="/legal/cookies">Cookies</a> for the little we store on your device.</p>
      </DocPart>
      <DocPart title="If something goes wrong">
        <p>If a breach could put your data at risk, we tell you and the authorities as the law requires, and say what we're doing about it.</p>
      </DocPart>
    </DocPage>
  );
}

function DisclosurePage() {
  return (
    <DocPage
      title="Report a security problem"
      line="Found a weakness in ORKIVA GRID? Tell us. We'll work with you to fix it."
      updated="December 2026"
    >
      <DocPart id="report" title="How to report">
        <p>Use the <a href="/contact">contact page</a> and choose Security report. Our <a href="/.well-known/security.txt">security.txt</a> file lists the same way in. Say what you found, how to see it again, and what it could affect. Please don't include other people's data.</p>
      </DocPart>
      <DocPart title="What we promise">
        <ul>
          <li>We reply within 3 working days.</li>
          <li>We keep you updated until it's fixed, and fix serious problems first.</li>
          <li>We won't take legal action against good-faith research that follows this page.</li>
          <li>With your permission, we thank you by name once it's fixed.</li>
        </ul>
      </DocPart>
      <DocPart title="Please don't">
        <ul>
          <li>Read, change or delete data that isn't yours.</li>
          <li>Slow the service down, send spam, or trick our staff.</li>
          <li>Touch the screens in the street or their players.</li>
          <li>Share the problem publicly before we've fixed it.</li>
        </ul>
      </DocPart>
    </DocPage>
  );
}

function TrustPage() {
  return (
    <>
      <Hero
        eyebrow="Trust"
        title="Fair for"
        accent="everyone."
        line="Clear prices, checked screens and government-approved ads."
        cta={["Start advertising", "/create-account"]}
        second={["Security", "/security"]}
        image={IMG.agency}
        alt="A team reviewing a campaign"
      />
      <Section eyebrow="Our promises" title="What you can count on." center>
        <Features
          items={[
            [ShieldCheck, "Every ad approved", "The government checks each one."],
            [BadgeCheck, "Real permits", "Only screens with a checked permit."],
            [Receipt, "Full price up front", "Service fee and VAT shown first."],
            [Wallet, "Nothing if refused", "No charge when an ad is turned down."],
            [Layers3, "Owners paid fairly", "Payout after every booking."],
            [BarChart3, "Every play counted", "Results you can check per screen."],
          ]}
        />
      </Section>
    </>
  );
}

function PricingPage() {
  const plans: Array<{ who: string; price: string; note: string; points: string[]; cta: [string, string]; featured?: boolean }> = [
    {
      who: "Brands",
      price: "Free to join",
      note: "Pay per booking",
      points: ["Screen's daily price", "Small service fee", "VAT shown up front"],
      cta: ["Start advertising", "/create-account"],
      featured: true,
    },
    {
      who: "Agencies",
      price: "Free to join",
      note: "Pay per client booking",
      points: ["Same prices as brands", "All clients in one login", "Book for any client"],
      cta: ["Create an agency account", "/create-account?as=agency"],
    },
    {
      who: "Screen owners",
      price: "Free to list",
      note: "Commission per booking",
      points: ["You set the daily price", "Brands pay up front", "Payout after each booking"],
      cta: ["List your screens", "/create-account?as=publisher"],
    },
  ];
  return (
    <>
      <section className="sx-hero is-plain ox-ambient-host">
        <AmbientBackground />
        <div className="sx-wrap sx-head is-center">
          <span className="sx-eyebrow">Pricing</span>
          <h1>Free to join. <em>Pay per booking.</em></h1>
          <p className="sx-lead">You see the full price before you send anything.</p>
        </div>
      </section>
      <section className="sx-section is-tight" id="plans">
        <div className="sx-wrap sx-plans">
          {plans.map((plan) => (
            <article key={plan.who} className={plan.featured ? "is-featured" : ""}>
              <span className="sx-plan-who">{plan.who}</span>
              <h3>{plan.price}</h3>
              <p>{plan.note}</p>
              <ul className="sx-checks">
                {plan.points.map((point) => (
                  <li key={point}><Check size={18} /> {point}</li>
                ))}
              </ul>
              <Link className={plan.featured ? "pg-button sx-btn" : "sx-btn-quiet"} href={plan.cta[1]}>
                {plan.cta[0]} <ArrowRight size={15} />
              </Link>
            </article>
          ))}
        </div>
      </section>
      <Section eyebrow="Questions" title="Good to know" tint side id="faq">
        <Questions
          items={[
            ["What does a screen cost?", "Each owner sets a daily price. You see it on the map."],
            ["What if my ad is refused?", "You pay nothing."],
            ["When do I pay?", "After approval, before your start date."],
          ]}
        />
      </Section>
    </>
  );
}

function ContactPage() {
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    setPending(true);
    setError("");
    const form = new FormData(formElement);
    try {
      const response = await fetch(apiUrl("/api/public/contact"), {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify(Object.fromEntries(form.entries())),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? "Your message could not be sent");
      setSent(true);
      formElement.reset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your message could not be sent");
    } finally {
      setPending(false);
    }
  };
  return (
    <section className="sx-hero is-contact">
      <div className="sx-wrap sx-hero-grid">
        <div className="sx-hero-copy">
          <span className="sx-eyebrow">Contact</span>
          <h1 id="contact-heading">Talk to <em>a person.</em></h1>
          <p className="sx-lead">Tell us what you need. We reply by email.</p>
          <figure className="sx-contact-photo">
            <img src={IMG.contact} alt="A small team planning a campaign" />
          </figure>
        </div>
        <form className="sx-form" onSubmit={submit}>
          <label><span>Name</span><input required name="name" placeholder="Your name" /></label>
          <label><span>Email</span><input required name="email" type="email" placeholder="you@company.com" /></label>
          <label><span>Company</span><input required name="organization" placeholder="Company name" /></label>
          <label>
            <span>I am a</span>
            <select name="role">
              <option>Brand</option>
              <option>Agency</option>
              <option>Screen owner</option>
              <option>Security report</option>
              <option>Privacy request</option>
              <option>Other</option>
            </select>
          </label>
          <label className="is-wide"><span>Message</span><textarea required name="message" placeholder="How can we help?" /></label>
          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
          <input type="hidden" name="source" value="premium-public" />
          <button className="pg-button sx-btn is-wide" type="submit" disabled={pending}>
            {pending ? "Sending…" : "Send message"} <ArrowRight size={16} />
          </button>
          {sent && <div className="sx-note is-wide" role="status"><CircleCheck size={16} /> Thanks. We'll reply by email.</div>}
          {error && <div className="sx-note is-bad is-wide" role="alert">{error}</div>}
        </form>
      </div>
    </section>
  );
}

/* ---------- government pitches ---------- */

const PITCH = {
  AE: {
    name: "the UAE", people: "UAE", currency: "AED", vat: 5, other: ["/government/saudi", "Saudi Arabia"],
    cities: "Dubai, Abu Dhabi, Sharjah and the Northern Emirates",
    regulators: "the federal media regulator and each emirate's municipality",
    security: "Built to the UAE Information Assurance standards and the UAE Cyber Security Council's guidance",
    data: "Data stays in UAE data centres, or in your own government cloud",
    vision: "Fits the UAE's digital government agenda: one licence check, one approval and one payment trail online.",
    rollout: ["Pilot in one emirate", "90 days with the municipality, its licensed screens and two or three malls."],
  },
  SA: {
    name: "Saudi Arabia", people: "Saudi", currency: "SAR", vat: 15, other: ["/government/uae", "the UAE"],
    cities: "Riyadh, Jeddah, Dammam and Al Khobar",
    regulators: "the national media regulator and the municipalities",
    security: "Built to the NCA Essential Cybersecurity Controls and the Personal Data Protection Law",
    data: "Data stays inside the Kingdom, in a national data centre or your own cloud",
    vision: "Supports Vision 2030: a regulated digital advertising market that grows local media owners and non-oil revenue.",
    rollout: ["Pilot in Riyadh", "90 days with the municipality, licensed roadside screens and the main malls."],
  },
} as const;

// Standard rates, as set on the platform today. Each government agrees its own share.
const RATES = { owner: 15, brand: 5, government: 30 };

function MoneySplit({ country }: { country: keyof typeof PITCH }) {
  const p = PITCH[country];
  const screenTime = 10000;
  const ownerFee = (screenTime * RATES.owner) / 100;
  const brandFee = (screenTime * RATES.brand) / 100;
  const fees = ownerFee + brandFee;
  const gov = (fees * RATES.government) / 100;
  const vat = ((screenTime + brandFee) * p.vat) / 100;
  const owner = screenTime - ownerFee;
  const total = screenTime + brandFee + vat;
  const money = (n: number) => `${p.currency} ${Math.round(n).toLocaleString("en-US")}`;
  const parts: Array<[string, number, string]> = [
    ["Building owner", owner, "is-owner"],
    ["Government share", gov, "is-gov"],
    [`VAT (${p.vat}%)`, vat, "is-vat"],
    ["ORKIVA", fees - gov, "is-orkiva"],
  ];
  return (
    <div className="sx-money" data-testid="government-money-split">
      <div className="sx-money-head">
        <span>A brand books {money(screenTime)} of screen time and pays {money(total)} in all.</span>
      </div>
      <div className="sx-money-bar" role="img" aria-label="How one booking is shared">
        {parts.map(([label, value, tone]) => <span key={label} className={tone} style={{ flexGrow: value }} />)}
      </div>
      <ul className="sx-money-legend">
        {parts.map(([label, value, tone]) => (
          <li key={label}><i className={tone} /> <b>{money(value)}</b> {label}</li>
        ))}
      </ul>
      <p className="sx-money-note">
        Government revenue on this one booking: {money(gov + vat)} ({money(gov)} share plus {money(vat)} VAT). The share comes out of ORKIVA's fees, so brands and owners pay nothing extra.
      </p>
    </div>
  );
}

function GovernmentPage({ country }: { country: keyof typeof PITCH }) {
  const p = PITCH[country];
  return (
    <>
      <Hero
        eyebrow={`For the government of ${p.name}`}
        title="Every city screen,"
        accent="licensed, approved and counted."
        line={`One platform for ${p.cities}: owners list licensed screens, brands book them directly, the regulator approves every ad, and a share of every booking goes to the government.`}
        cta={["Book a briefing", "/contact?topic=government", "button-government-briefing"]}
        second={[`The ${p.other[1]} pitch`, p.other[0]]}
        image={IMG.city}
        alt="City screens at night"
      />
      <Section eyebrow="What the government gets" title="New revenue, full control." center>
        <Features
          items={[
            [Landmark, "A share of every booking", `${RATES.government}% of ORKIVA's fees goes to the government, paid per invoice.`],
            [Receipt, "VAT on every booking", `${p.vat}% VAT on every invoice, with a full record for the tax authority.`],
            [FileCheck2, "Licence fees, collected", "Permit and approval fees can be charged in the same flow."],
            [BarChart3, "The whole market, measured", "Screens, plays, spend and owners, by area, any day."],
          ]}
          cols={4}
        />
      </Section>
      <Section eyebrow="Where the money goes" title="One booking, shared fairly." line="At standard rates. Each government agrees its own share." tint>
        <MoneySplit country={country} />
      </Section>
      <Section eyebrow="Controls" title="Nothing plays without your yes." center>
        <Features
          items={[
            [BadgeCheck, "Licence before listing", "A screen can't be booked until its permit is checked."],
            [ShieldCheck, "Every ad approved", `Reviewers for ${p.regulators} approve each ad first.`],
            [PauseCircle, "Pull any ad in seconds", "Screens stop it at once and log that they did."],
            [Siren, "Emergency messages", "Send a public alert to every screen in an area."],
            [Eye, "Live view", "See what each screen is playing now, on a map."],
            [ScrollText, "Proof of every play", "Signed play logs, ready for audit."],
          ]}
        />
      </Section>
      <Section eyebrow="Fair market" title="Brands book owners directly." center>
        <Steps
          items={[
            ["Today", "A booking can pass through several resellers, each adding a margin."],
            ["With ORKIVA", `Owners keep ${100 - RATES.owner}% of every booking and see every price.`],
            ["For the market", "Small owners and local brands get the same access as large ones."],
          ]}
        />
      </Section>
      <Section eyebrow="Security" title="Runs inside the country." center>
        <Features
          items={[
            [Server, "On your premises", "Install it in a government data centre. No outside services needed."],
            [Database, "Data stays local", `${p.data}.`],
            [Sparkles, "AI without outside services", "Planning and content checks run on the platform, using only its own data."],
            [LockKeyhole, "Security standards", `${p.security}.`],
            [Users, "Roles and sign-in codes", "Each officer sees only their area. Every sign-in is confirmed."],
            [ScrollText, "Full audit trail", "Every approval, payment and change is recorded."],
          ]}
        />
      </Section>
      <Section eyebrow="How we start" title="Live in three steps." line={p.vision} tint center>
        <Steps
          items={[
            [p.rollout[0], p.rollout[1]],
            ["Make listing the rule", "Licensed screens are booked and approved through the platform."],
            ["Nationwide", `Every city in ${p.name}, with monthly revenue and market reports.`],
          ]}
        />
      </Section>
      <Section eyebrow="Questions" title="Good to know." side>
        <Questions
          items={[
            ["Who sets the government's share?", "The government. It is set per country on the platform and kept on every invoice, so a change never alters a bill already issued."],
            ["Do brands or owners pay more?", "No. The share comes out of ORKIVA's own fees."],
            ["Can it run without the internet?", "Yes. It installs on government servers, and screens keep playing approved ads offline, then report their plays."],
            ["What does the AI see?", "Only the platform's own data. It never sends ads, people or numbers to an outside AI service."],
            ["Can we see a demo?", "Yes. We set up a demo with sample screens in your cities, with a regulator account for your team."],
          ]}
        />
      </Section>
    </>
  );
}

export function SitePageContent({ page }: { page: SitePage }) {
  switch (page) {
    case "home":
      return <HomePage />;
    case "product":
      return <ProductPage />;
    case "advertisers":
      return <AdvertisersPage />;
    case "agencies":
      return <AgenciesPage />;
    case "publishers":
      return <PublishersPage />;
    case "security":
      return <SecurityPage />;
    case "trust":
      return <TrustPage />;
    case "pricing":
      return <PricingPage />;
    case "contact":
      return <ContactPage />;
    case "privacy":
      return <PrivacyPage />;
    case "disclosure":
      return <DisclosurePage />;
    case "terms":
      return <TermsPage />;
    case "cookies":
      return <CookiesPage />;
    case "government-uae":
      return <GovernmentPage country="AE" />;
    case "government-saudi":
      return <GovernmentPage country="SA" />;
  }
}

export function SiteClosing({ government = false }: { government?: boolean }) {
  if (government) return (
    <section className="sx-section is-tight">
      <div className="sx-wrap">
        <div className="sx-closing ox-ambient-host">
          <AmbientBackground variant="band" />
          <div>
            <h2>See it with your own screens.</h2>
            <p>We set up a pilot with your city's licensed screens and real reports.</p>
          </div>
          <div className="sx-actions">
            <Link className="pg-button-light sx-btn" href="/contact?topic=government">
              Book a briefing <ArrowRight size={16} />
            </Link>
            <Link className="sx-link is-light" href="/demo">Watch the demo</Link>
          </div>
        </div>
      </div>
    </section>
  );
  return (
    <section className="sx-section is-tight">
      <div className="sx-wrap">
        <div className="sx-closing ox-ambient-host">
          <AmbientBackground variant="band" />
          <div>
            <h2>Ready when you are.</h2>
            <p>Your first booking takes about two minutes.</p>
          </div>
          <div className="sx-actions">
            <Link className="pg-button-light sx-btn" href="/create-account">
              Start advertising <ArrowRight size={16} />
            </Link>
            <Link className="sx-link is-light" href="/contact">Talk to us</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
