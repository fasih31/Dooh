import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight,
  ArrowUp,
  BadgeCheck,
  BarChart3,
  Building2,
  CalendarDays,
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
  | "disclosure";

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
    <section className="sx-hero">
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

function useScreenCount() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(apiUrl("/api/public/marketplace"), { headers: { accept: "application/json" }, signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setCount(Array.isArray(data?.sites) ? data.sites.length : 0))
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return count;
}

const IDEAS = ["A new game for teens in Riyadh", "My café, near offices, mornings", "A sale in Dubai malls next week"];

function HomeHero() {
  const count = useScreenCount();
  const [, navigate] = useLocation();
  const [text, setText] = useState("");
  // Keep their words for after sign-up: the brand home opens with them in the box.
  const go = (words: string) => {
    try { if (words.trim()) localStorage.setItem("orkiva.ask", words.trim().slice(0, 2000)); } catch { /* private mode */ }
    navigate("/create-account");
  };
  return (
    <section className="sx-home2" aria-labelledby="home-heading">
      <div className="sx-wrap sx-home2-inner">
        <span className="sx-pill">
          <span className="sx-dot" aria-hidden />
          {count > 0 ? `${count} ${count === 1 ? "screen" : "screens"} open for booking` : "UAE and Saudi Arabia"}
        </span>
        <h1 id="home-heading">Your ad on city screens.</h1>
        <p className="sx-lead">Tell us who to reach. AI picks the screens.</p>
        <form className="sx-ask" onSubmit={(e) => { e.preventDefault(); go(text); }}>
          <textarea
            rows={2}
            value={text}
            maxLength={2000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); go(text); } }}
            placeholder="What are you advertising, who for, and your budget?"
            aria-label="What you want to advertise"
          />
          <button type="submit" aria-label="Plan it" disabled={!text.trim()}>
            <ArrowUp size={18} />
          </button>
        </form>
        <div className="sx-chips">
          {IDEAS.map((idea) => (
            <button key={idea} type="button" onClick={() => setText(idea)}>{idea}</button>
          ))}
        </div>
        <div className="sx-actions is-center">
          <Link className="pg-button sx-btn" href="/create-account" data-testid="home-start-advertising">
            Start advertising
          </Link>
          <Link className="sx-link" href="/create-account?as=publisher" data-testid="home-list-screens">
            List your screens <ArrowRight size={15} />
          </Link>
        </div>
      </div>
      <div className="sx-wrap">
        <figure className="sx-home2-photo">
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

function HomeBody() {
  return (
    <>
      <TrustStrip />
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
        <div className="sx-stats">
          <div><b>2 min</b><span>to plan and price</span></div>
          <div><b>1 day</b><span>shortest booking</span></div>
          <div><b>0</b><span>to pay if refused</span></div>
          <div><b>2</b><span>countries</span></div>
        </div>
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
        <p>To run the service you signed up for, to keep accounts safe, to send emails about your bookings, and to meet legal duties such as tax records and government approval of ads. When you create an account you agree to our Terms and this notice.</p>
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
      <section className="sx-hero is-plain">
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

export function SitePageContent({ page }: { page: SitePage }) {
  switch (page) {
    case "home":
      return <><HomeHero /><HomeBody /></>;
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
  }
}

export function SiteClosing() {
  return (
    <section className="sx-section is-tight">
      <div className="sx-wrap">
        <div className="sx-closing">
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
