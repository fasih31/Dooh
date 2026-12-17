import { lh, t, tf } from "@/lib/site-lang";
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
import { track } from "@/lib/analytics";
import { demoAvailable } from "@/lib/demo-link";
import { primeHumanCheck, takeHumanCheck } from "@/lib/human-check";
import { AmbientBackground } from "@/components/motion";
import { HomePage } from "./site-home";
import { ControlRoom } from "./site-showcase";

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
    <section className="sx-hero is-photo">
      <img className="sx-hero-bg" src={image} alt={t(alt)} fetchPriority="high" />
      <div className="sx-hero-shade" aria-hidden />
      <div className="hm-hero-scan" aria-hidden />
      <div className="sx-wrap sx-hero-grid">
        <div className="sx-hero-copy">
          <span className="sx-eyebrow">{t(eyebrow)}</span>
          <h1>
            {t(title)} {accent && <em>{t(accent)}</em>}
          </h1>
          <p className="sx-lead">{t(line)}</p>
          <div className="sx-actions">
            <Link className="pg-button sx-btn" href={lh(cta[1])} data-testid={cta[2]}>
              {t(cta[0])} <ArrowRight size={16} />
            </Link>
            {second && (
              <Link className="sx-link" href={lh(second[1])} data-testid={second[2]}>
                {t(second[0])} <ArrowRight size={15} />
              </Link>
            )}
          </div>
        </div>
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
          {eyebrow && <span className="sx-eyebrow">{t(eyebrow)}</span>}
          <h2>{t(title)}</h2>
          {line && <p>{t(line)}</p>}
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
          <h3>{t(title)}</h3>
          <p>{t(text)}</p>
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
          <h3>{t(title)}</h3>
          <p>{t(text)}</p>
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
        <h3>{t(title)}</h3>
        <ul className="sx-checks">
          {points.map((point) => (
            <li key={point}>
              <Check size={18} /> {t(point)}
            </li>
          ))}
        </ul>
        {cta && (
          <Link className="sx-link" href={lh(cta[1])}>
            {t(cta[0])} <ArrowRight size={15} />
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
          <summary>{t(q)}</summary>
          <p>{t(a)}</p>
        </details>
      ))}
    </div>
  );
}

/* ---------- other pages ---------- */

function ProductPage() {
  return (
    <>
      <Hero
        eyebrow={t("Product")}
        title={t("Everything in")}
        accent="one place."
        line={t("Plan, book, approve, pay and measure, without a single email.")}
        cta={["Start advertising", "/create-account"]}
        second={demoAvailable ? ["Try the demo", "/demo"] : ["Book a demo", "/contact?topic=demo"]}
        image={IMG.city}
        alt={t("Digital screens across a city at night")}
      />
      <Section eyebrow={t("What's inside")} title={t("Six tools, one login.")} center>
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
      <Section title={t("See it working.")} line={t(demoAvailable ? "Try each role with sample data." : "Our team walks you through each role.")} tint center>
        <div className="sx-center">
          <Link className="pg-button sx-btn" href={lh(demoAvailable ? "/demo" : "/contact?topic=demo")}>{t(demoAvailable ? "Open the demo" : "Book a demo")} <ArrowRight size={16} /></Link>
        </div>
      </Section>
    </>
  );
}

function AdvertisersPage() {
  return (
    <>
      <Hero
        eyebrow={t("For brands")}
        title={t("Reach the")}
        accent="right people."
        line={t("Say who you want to reach. AI finds the screens near them.")}
        cta={["Start advertising", "/create-account"]}
        second={["See the screens", "/marketplace"]}
        image={IMG.brand}
        alt={t("People walking past a large digital screen")}
      />
      <Section eyebrow={t("Why brands use it")} title={t("Simple from start to finish.")} center>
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
      <Section eyebrow={t("How it works")} title={t("Three steps.")} tint center>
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
        eyebrow={t("For agencies")}
        title={t("All your clients.")}
        accent="One login."
        line={t("Book screens for every client and track each one apart.")}
        cta={["Create an agency account", "/create-account?as=agency"]}
        second={["Talk to us", "/contact"]}
        image={IMG.agency}
        alt={t("An agency team planning a campaign")}
      />
      <Section eyebrow={t("Built for agencies")} title={t("Less admin per client.")} center>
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
        eyebrow={t("For screen owners")}
        title={t("Earn from")}
        accent="your screens."
        line={t("List a screen, set a daily price, and get paid after each booking.")}
        cta={["List your screens", "/create-account?as=publisher"]}
        second={["How payouts work", "/pricing"]}
        image={IMG.owner}
        alt={t("Technicians checking a large digital screen")}
      />
      <Section eyebrow={t("Why owners use it")} title={t("More bookings, less chasing.")} center>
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
      <Section eyebrow={t("How it works")} title={t("Three steps.")} tint center>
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
        eyebrow={t("Security")}
        title={t("Your data,")}
        accent="kept safe."
        line={t("Each company sees only its own work. Every action is recorded.")}
        cta={["Create an account", "/create-account"]}
        second={["Report a problem", "/legal/security-disclosure"]}
        image={IMG.city}
        alt={t("City screens at night")}
      />
      <Section eyebrow={t("How we protect you")} title={t("Safe by default.")} center>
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
          <h1>{t(title)}</h1>
          <p>{t(line)}</p>
          <p className="sx-doc-date">{t("Last updated")} {t(updated)}</p>
        </header>
        <div className="sx-doc">{children}</div>
      </div>
    </section>
  );
}

function DocPart({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="sx-doc-part">
      <h2>{t(title)}</h2>
      {children}
    </section>
  );
}

function TermsPage() {
  return (
    <DocPage
      title={t("Terms of Service")}
      line={t("The agreement between you and ORKIVA when you use ORKIVA VISION to book screens or list them.")}
      updated="December 2026"
    >
      <DocPart title={t("1. Who these terms are for")}>
        <p>{t("These terms apply to everyone with an ORKIVA VISION account: brands and agencies that book screens, screen owners that list them, and the people they invite. You must be at least 18 and able to act for the company you sign up for. If you sign up for a company, the company is bound by these terms.")}</p>
        <p>{t("A signed contract with ORKIVA, such as an enterprise or government agreement, wins where it says something different.")}</p>
      </DocPart>
      <DocPart id="account" title={t("2. Your account")}>
        <ul>
          <li>{t("Give true details and keep them current.")}</li>
          <li>{t("Keep your password to yourself. Use sign-in codes if you can. Tell us at once if you think someone else got in.")}</li>
          <li>{t("You're responsible for what happens in your account, including what people you invite do.")}</li>
          <li>{t("We may pause an account that puts others at risk, breaks the law or breaks these terms. We tell you why, unless the law stops us.")}</li>
        </ul>
      </DocPart>
      <DocPart id="booking" title={t("3. Booking screens")}>
        <ul>
          <li>{t("A booking is a request for named screens, dates and hours at the price shown when you book.")}</li>
          <li>{t("Every ad is checked before it runs: by the screen owner and, where the law asks, by a government reviewer. Either can turn an ad down. If it's turned down, you can change it and send it again.")}</li>
          <li>{t("You pay before your ad starts. An ad that isn't paid doesn't run.")}</li>
          <li>{t("Screens can go dark for reasons nobody controls, such as power cuts or repairs. When a booked slot doesn't play, you get a credit or a refund for that slot, as shown in your results.")}</li>
        </ul>
      </DocPart>
      <DocPart id="payments" title={t("4. Prices, fees and payment")}>
        <ul>
          <li>{t("Brands pay the screen price plus the ORKIVA service fee. The fee is shown as its own line before you book and on the bill.")}</li>
          <li>{t("Screen owners receive what brands paid for their screens, less the ORKIVA commission shown on the earnings page.")}</li>
          <li>{t("VAT and other taxes are added as the law of the screen's country asks.")}</li>
          <li>{t("Each booking keeps the prices and rates it was made with, even if they change later.")}</li>
          <li>{t("Payments go through our payment provider. We never see or keep full card numbers.")}</li>
        </ul>
      </DocPart>
      <DocPart id="cancel" title={t("5. Cancelling and refunds")}>
        <ul>
          <li>{t("You can cancel a booking that isn't paid yet, before it starts, at no cost. The screens go back on sale.")}</li>
          <li>{t("To cancel a paid booking before it starts, ask us from Help. We cancel it and refund what you paid, less any amount the screen owner's terms keep and that you saw before booking.")}</li>
          <li>{t("Once an ad has started, the hours that already played are not refunded.")}</li>
        </ul>
      </DocPart>
      <DocPart id="content" title={t("6. What ads may show")}>
        <p>{t("Your ads must follow the law of the country where the screen is and the media rules of its authorities. You may not show ads that:")}</p>
        <ul>
          <li>{t("break the law, or the rules on alcohol, tobacco, vaping, gambling, medicine or finance;")}</li>
          <li>{t("target children with products that aren't suitable for them;")}</li>
          <li>{t("offend religion, public morals or the national identity of the country;")}</li>
          <li>{t("mislead people, copy someone else's brand or work without permission, or contain someone's image without their consent.")}</li>
        </ul>
        <p>{t("You must own or have permission for everything in your ad. You're responsible for its content.")}</p>
      </DocPart>
      <DocPart id="owners" title={t("7. Listing screens")}>
        <ul>
          <li>{t("List only screens you own or may sell, with true locations, sizes, photos and hours.")}</li>
          <li>{t("Play approved ads as booked. Tell us quickly if a screen stops working.")}</li>
          <li>{t("Keep the permits your screens need.")}</li>
        </ul>
      </DocPart>
      <DocPart id="ai" title={t("8. AI suggestions")}>
        <p>{t("The AI planner and other AI features suggest screens, prices and ad versions. They can be wrong. A person always decides: nothing is booked, approved or paid by the AI alone. Check a suggestion before you rely on it.")}</p>
      </DocPart>
      <DocPart title={t("9. Your data and ours")}>
        <p>{t("Your ads, bookings and results belong to your company. You let us use them to run the service. How we handle personal data is in our")} <a href={lh("/legal/privacy")}>{t("Privacy Notice")}</a>{t(". The ORKIVA VISION software, design and brand belong to ORKIVA.")}</p>
      </DocPart>
      <DocPart title={t("10. Using the platform fairly")}>
        <p>{t("Don't try to get into accounts or data that aren't yours, test our security without following our")} <a href={lh("/legal/security-disclosure")}>{t("disclosure rules")}</a>{t(", overload the service, copy it with automated tools, or resell access without our written agreement.")}</p>
      </DocPart>
      <DocPart title={t("11. Our responsibility")}>
        <p>{t("We work hard to keep ORKIVA VISION available and correct, but we can't promise it will never fail. As far as the law allows, we're not liable for indirect losses such as lost profit, and our total liability for a claim is limited to what you paid us in the 12 months before it. Nothing here limits liability the law doesn't let us limit.")}</p>
      </DocPart>
      <DocPart title={t("12. Ending your account")}>
        <p>{t("You can delete your account any time in Settings. Bookings already paid still run unless you cancel them. We may end accounts as section 2 says. Sections on payment, content, data and responsibility still apply after an account ends.")}</p>
      </DocPart>
      <DocPart title={t("13. Changes to these terms")}>
        <p>{t("We may change these terms. We tell you before a change that matters takes effect, and we ask you to agree again when you next sign in. Bookings keep the terms they were made under.")}</p>
      </DocPart>
      <DocPart title={t("14. Law and disputes")}>
        <p>{t("These terms follow the laws of the United Arab Emirates. If we can't settle a dispute by talking, it goes to the courts of Dubai, unless your contract with us names another place.")}</p>
      </DocPart>
      <DocPart title={t("15. Contact")}>
        <p>{t("Questions about these terms: write to us from the")} <a href={lh("/contact")}>{t("contact page")}</a>.</p>
      </DocPart>
    </DocPage>
  );
}

function CookiesPage() {
  return (
    <DocPage
      title={t("Cookies")}
      line={t("What ORKIVA VISION stores on your device, and why. No advertising cookies.")}
      updated="December 2026"
    >
      <DocPart title={t("What we store")}>
        <ul>
          <li><b>{t("Your sign-in.")}</b> {t("Kept for this browser tab only, and gone when you close it or sign out. Needed to use your account.")}</li>
          <li><b>{t("Your choices.")}</b> {t("Light or dark look, language, whether the side menu is open, and whether you closed the guide or this notice. Kept on your device so you don't have to choose again.")}</li>
          <li><b>{t("Single sign-on.")}</b> {t("When you sign in through your organisation, a short-lived cookie protects the sign-in from being hijacked. It's removed after 10 minutes.")}</li>
        </ul>
      </DocPart>
      <DocPart title={t("Google Analytics")}>
        <p>{t("We use Google Analytics cookies only after you accept them in the cookie banner. We use no advertising cookies. You can change your choice any time with Cookie settings in the footer.")}</p>
      </DocPart>
      <DocPart title={t("Removing them")}>
        <p>{t("You can clear them in your browser's settings at any time. You'll be signed out and your choices reset.")}</p>
      </DocPart>
    </DocPage>
  );
}

function PrivacyPage() {
  return (
    <DocPage
      title={t("Privacy Notice")}
      line={t("What we keep about you, why, where, for how long, and how to use your rights.")}
      updated="December 2026"
    >
      <DocPart title={t("Who we are")}>
        <p>{t("ORKIVA VISION is a marketplace for booking city screens in the UAE and the Gulf. ORKIVA is responsible for the personal data described here. Write to us from the contact page, choosing Privacy request, for anything about your data.")}</p>
      </DocPart>
      <DocPart title={t("What we keep")}>
        <ul>
          <li>{t("Your name, work email and company, so you can sign in and work with your team.")}</li>
          <li>{t("A scrambled form of your password. We never keep the password itself.")}</li>
          <li>{t("A sign-in record: when you signed in, failed tries, and security changes. Network addresses are kept only as a one-way code.")}</li>
          <li>{t("Your ads, bookings, invoices and payouts, because your company needs them and the law asks us to keep invoices.")}</li>
        </ul>
        <p>{t("We don't sell personal data, and we don't use it for advertising profiles.")}</p>
      </DocPart>
      <DocPart title={t("Why we use it")}>
        <ul>
          <li>{t("To run the service you signed up for: your account, bookings, bills and payouts.")}</li>
          <li>{t("To meet legal duties, such as tax records and government approval of ads.")}</li>
          <li>{t("To keep accounts and the platform safe, such as the sign-in record.")}</li>
          <li>{t("To send news and offers by email, only if you said yes. You can stop them any time in Settings, and it doesn't affect your account.")}</li>
        </ul>
        <p>{t("When you create an account, you tick a box to agree to our")} <a href={lh("/legal/terms")}>{t("Terms")}</a> {t("and this notice, and we keep the date and version you agreed to. If we change them, we ask you again.")}</p>
      </DocPart>
      <DocPart title={t("AI")}>
        <p>{t("The AI planner reads your brief to suggest screens. Email addresses and phone numbers are removed before a brief reaches the AI, and the AI only suggests: you decide every booking and payment.")}</p>
      </DocPart>
      <DocPart title={t("Where it's kept and for how long")}>
        <p>{t("Your data is kept by our hosting and email providers under contract. Where data leaves the UAE, we use providers with safeguards the UAE data protection law accepts. The sign-in record is kept for one year. Account data is kept while you have an account, and removed within 30 days of a deletion request, except records the law tells us to keep.")}</p>
      </DocPart>
      <DocPart id="rights" title={t("Your rights")}>
        <p>{t("Under the UAE Personal Data Protection Law you can:")}</p>
        <ul>
          <li>{t("See and download your data: Settings, then Privacy and security, then Download.")}</li>
          <li>{t("Correct it: change it in Settings, or ask your company's owner.")}</li>
          <li>{t("Delete it: Settings, then Privacy and security, then Delete account.")}</li>
          <li>{t("Object to a decision made only by a computer. Nothing on ORKIVA is booked or charged by the AI alone.")}</li>
          <li>{t("Complain to the UAE Data Office if you're not happy with our answer.")}</li>
        </ul>
      </DocPart>
      <DocPart title={t("Cookies")}>
        <p>{t("We use Google Analytics cookies only after you accept them in the cookie banner, and no advertising cookies. You can change your choice any time with Cookie settings in the footer. See")} <a href={lh("/legal/cookies")}>{t("Cookies")}</a> {t("for what we store on your device.")}</p>
      </DocPart>
      <DocPart title={t("If something goes wrong")}>
        <p>{t("If a breach could put your data at risk, we tell you and the authorities as the law requires, and say what we're doing about it.")}</p>
      </DocPart>
    </DocPage>
  );
}

function DisclosurePage() {
  return (
    <DocPage
      title={t("Report a security problem")}
      line={t("Found a weakness in ORKIVA VISION? Tell us. We'll work with you to fix it.")}
      updated="December 2026"
    >
      <DocPart id="report" title={t("How to report")}>
        <p>{t("Use the")} <a href={lh("/contact")}>{t("contact page")}</a> {t("and choose Security report. Our")} <a href="/.well-known/security.txt">{t("security.txt")}</a> {t("file lists the same way in. Say what you found, how to see it again, and what it could affect. Please don't include other people's data.")}</p>
      </DocPart>
      <DocPart title={t("What we promise")}>
        <ul>
          <li>{t("We reply within 3 working days.")}</li>
          <li>{t("We keep you updated until it's fixed, and fix serious problems first.")}</li>
          <li>{t("We won't take legal action against good-faith research that follows this page.")}</li>
          <li>{t("With your permission, we thank you by name once it's fixed.")}</li>
        </ul>
      </DocPart>
      <DocPart title={t("Please don't")}>
        <ul>
          <li>{t("Read, change or delete data that isn't yours.")}</li>
          <li>{t("Slow the service down, send spam, or trick our staff.")}</li>
          <li>{t("Touch the screens in the street or their players.")}</li>
          <li>{t("Share the problem publicly before we've fixed it.")}</li>
        </ul>
      </DocPart>
    </DocPage>
  );
}

function TrustPage() {
  return (
    <>
      <Hero
        eyebrow={t("Trust")}
        title={t("Fair for")}
        accent="everyone."
        line={t("Clear prices, checked screens and government-approved ads.")}
        cta={["Start advertising", "/create-account"]}
        second={["Security", "/security"]}
        image={IMG.agency}
        alt={t("A team reviewing a campaign")}
      />
      <Section eyebrow={t("Our promises")} title={t("What you can count on.")} center>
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
          <span className="sx-eyebrow">{t("Pricing")}</span>
          <h1>{t("Free to join.")} <em>{t("Pay per booking.")}</em></h1>
          <p className="sx-lead">{t("You see the full price before you send anything.")}</p>
        </div>
      </section>
      <section className="sx-section is-tight" id="plans">
        <div className="sx-wrap sx-plans">
          {plans.map((plan) => (
            <article key={plan.who} className={plan.featured ? "is-featured" : ""}>
              <span className="sx-plan-who">{t(plan.who)}</span>
              <h3>{t(plan.price)}</h3>
              <p>{t(plan.note)}</p>
              <ul className="sx-checks">
                {plan.points.map((point) => (
                  <li key={point}><Check size={18} /> {t(point)}</li>
                ))}
              </ul>
              <Link className={plan.featured ? "pg-button sx-btn" : "sx-btn-quiet"} href={lh(plan.cta[1])}>
                {t(plan.cta[0])} <ArrowRight size={15} />
              </Link>
            </article>
          ))}
        </div>
      </section>
      <Section eyebrow={t("Questions")} title={t("Good to know")} tint side id="faq">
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

const DEMO_ROLE_OPTION: Record<string, string> = { advertiser: "Brand", agency: "Agency", publisher: "Screen owner", admin: "Other" };

function ContactPage() {
  const query = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const isDemo = query.get("topic") === "demo";
  const demoRole = DEMO_ROLE_OPTION[query.get("role") ?? ""] ?? "Brand";
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  // The human check runs in the background while the form is filled in.
  useEffect(() => { primeHumanCheck("contact"); }, []);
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
        body: JSON.stringify({ ...Object.fromEntries(form.entries()), humanCheck: await takeHumanCheck("contact") }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? "Your message could not be sent");
      track("generate_lead", { lead_type: isDemo ? "demo" : "contact", form_location: "contact_page" });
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
          <span className="sx-eyebrow">{t("Contact")}</span>
          {isDemo ? (
            <h1 id="contact-heading">{t("Book")} <em>{t("a demo.")}</em></h1>
          ) : (
            <h1 id="contact-heading">{t("Talk to")} <em>{t("a person.")}</em></h1>
          )}
          <p className="sx-lead">{t(isDemo ? "Tell us who you are and what you want to see. We reply by email to arrange a time." : "Tell us what you need. We reply by email.")}</p>
          <figure className="sx-contact-photo">
            <img src={IMG.contact} alt={t("A small team planning a campaign")} />
          </figure>
        </div>
        <form className="sx-form" onSubmit={submit}>
          <label><span>{t("Name")}</span><input required name="name" placeholder={t("Your name")} /></label>
          <label><span>{t("Email")}</span><input required name="email" type="email" placeholder={t("you@company.com")} /></label>
          <label><span>{t("Company")}</span><input required name="organization" placeholder={t("Company name")} /></label>
          <label>
            <span>{t("I am a")}</span>
            <select name="role" defaultValue={t(demoRole)}>
              <option>{t("Brand")}</option>
              <option>{t("Agency")}</option>
              <option>{t("Screen owner")}</option>
              <option>{t("Security report")}</option>
              <option>{t("Privacy request")}</option>
              <option>{t("Other")}</option>
            </select>
          </label>
          <label className="is-wide"><span>{t("Message")}</span><textarea required name="message" placeholder={t("How can we help?")} defaultValue={isDemo ? t("I would like a demo of Orkiva Vision.") : undefined} /></label>
          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
          <input type="hidden" name="source" value={isDemo ? "book-demo" : "premium-public"} />
          <button className="pg-button sx-btn is-wide" type="submit" disabled={pending}>
            {t(pending ? "Sending…" : "Send message")} <ArrowRight size={16} />
          </button>
          <p className="sx-form-fine is-wide">{t("Protected by ORKIVA's own security check. No outside service.")}</p>
          {sent && <div className="sx-note is-wide" role="status"><CircleCheck size={16} /> {t("Thanks. We'll reply by email.")}</div>}
          {error && <div className="sx-note is-bad is-wide" role="alert">{t(error)}</div>}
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
        <span>{t("A brand books")} {t(money(screenTime))} {t("of screen time and pays")} {t(money(total))} {t("in all.")}</span>
      </div>
      <div className="sx-money-bar" role="img" aria-label={t("How one booking is shared")}>
        {parts.map(([label, value, tone]) => <span key={label} className={tone} style={{ flexGrow: value }} />)}
      </div>
      <ul className="sx-money-legend">
        {parts.map(([label, value, tone]) => (
          <li key={label}><i className={tone} /> <b>{t(money(value))}</b> {t(label)}</li>
        ))}
      </ul>
      <p className="sx-money-note">
        {t("Government revenue on this one booking:")} {t(money(gov + vat))} ({t(money(gov))} {t("share plus")} {t(money(vat))} {t("VAT). The share comes out of ORKIVA's fees, so brands and owners pay nothing extra.")}
      </p>
    </div>
  );
}

function GovernmentPage({ country }: { country: keyof typeof PITCH }) {
  const p = PITCH[country];
  const gets: Array<[LucideIcon, string, string, string]> = [
    [Landmark, `${RATES.government}%`, "of ORKIVA's fees, paid to the government on every invoice", "violet"],
    [Receipt, `${p.vat}%`, "VAT on every booking, with a full record for the tax authority", "teal"],
    [ShieldCheck, "100%", "of ads approved by your reviewers before they play", "amber"],
    [BarChart3, "1", "dashboard for the whole market: screens, plays, spend and owners", "pink"],
  ];
  return (
    <>
      <section className="gv-hero" aria-labelledby="gov-page-heading">
        <img className="gv-hero-bg" src={IMG.city} alt="" fetchPriority="high" />
        <div className="gv-hero-shade" aria-hidden />
        <div className="sx-wrap gv-hero-grid">
          <div className="gv-hero-copy">
            <span className="hm-pill"><Landmark size={14} /> {t("For the government of")} {t(p.name)}</span>
            <h1 id="gov-page-heading">{t("Every city screen,")} <em>{t("licensed, approved and counted.")}</em></h1>
            <p>{t("Owners list licensed screens, brands book them directly, your reviewers approve every ad, and a share of every booking goes to the government.")}</p>
            <div className="hm-hero-actions">
              <Link className="pg-button sx-btn hm-btn-light" href={lh("/contact?topic=government")} data-testid="button-government-briefing">{t("Book a briefing")} <ArrowRight size={16} /></Link>
              <Link className="hm-btn-glass" href={lh(p.other[0])}>{tf("The {country} pitch", { country: t(p.other[1]) })}</Link>
            </div>
          </div>
          <ControlRoom country={country} />
        </div>
      </section>
      <section className="sx-section" aria-labelledby="gov-gets">
        <div className="sx-wrap">
          <header className="sx-head is-center">
            <span className="sx-eyebrow">{t("What the government gets")}</span>
            <h2 id="gov-gets">{t("New revenue, full control.")}</h2>
          </header>
          <ul className="gv-gets">
            {gets.map(([Icon, big, line, tone]) => (
              <li key={line} className={`is-${tone}`}>
                <span className="gv-gets-icon"><Icon size={20} /></span>
                <b>{t(big)}</b>
                <span>{t(line)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <Section eyebrow={t("Where the money goes")} title={t("One booking, shared fairly.")} line={t("At standard rates. Each government agrees its own share.")} tint>
        <MoneySplit country={country} />
      </Section>
      <Section eyebrow={t("Controls")} title={t("Nothing plays without your yes.")} center>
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
      <section className="sx-section is-tint" aria-labelledby="gov-chain">
        <div className="sx-wrap">
          <header className="sx-head is-center">
            <span className="sx-eyebrow">{t("Fair market")}</span>
            <h2 id="gov-chain">{t("Brands book owners directly.")}</h2>
          </header>
          <div className="gv-chains">
            <div className="gv-chain is-before">
              <small>{t("Today")}</small>
              <ol>
                <li><Target size={16} /> {t("Brand")}</li>
                <li className="is-cut"><Users size={16} /> {t("Agency")} <em>{t("margin")}</em></li>
                <li className="is-cut"><Layers3 size={16} /> {t("Reseller")} <em>{t("margin")}</em></li>
                <li className="is-cut"><Building2 size={16} /> {t("Media company")} <em>{t("margin")}</em></li>
                <li><Monitor size={16} /> {t("Screen owner")}</li>
              </ol>
            </div>
            <div className="gv-chain is-after">
              <small>{t("With ORKIVA")}</small>
              <ol>
                <li><Target size={16} /> {t("Brand")}</li>
                <li className="is-platform"><Sparkles size={16} /> {t("ORKIVA")} <em>{RATES.owner}% + {RATES.brand}{t("%, shown on the bill")}</em></li>
                <li><Monitor size={16} /> {t("Screen owner")} <em>{t("keeps")} {100 - RATES.owner}%</em></li>
              </ol>
            </div>
          </div>
        </div>
      </section>
      <Section eyebrow={t("Security")} title={t("Runs inside the country.")} center>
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
      <Section eyebrow={t("How we start")} title={t("Live in three steps.")} line={t(p.vision)} tint center>
        <Steps
          items={[
            [p.rollout[0], p.rollout[1]],
            ["Make listing the rule", "Licensed screens are booked and approved through the platform."],
            ["Nationwide", `Every city in ${p.name}, with monthly revenue and market reports.`],
          ]}
        />
      </Section>
      <Section eyebrow={t("Questions")} title={t("Good to know.")} side>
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
            <h2>{t("See it with your own screens.")}</h2>
            <p>{t("We set up a pilot with your city's licensed screens and real reports.")}</p>
          </div>
          <div className="sx-actions">
            <Link className="pg-button-light sx-btn" href={lh("/contact?topic=government")}>
              {t("Book a briefing")} <ArrowRight size={16} />
            </Link>
            <Link className="sx-link is-light" href={lh(demoAvailable ? "/demo" : "/contact?topic=demo")}>{t(demoAvailable ? "Try the demo" : "Book a demo")}</Link>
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
            <h2>{t("Ready when you are.")}</h2>
            <p>{t("Your first booking takes about two minutes.")}</p>
          </div>
          <div className="sx-actions">
            <Link className="pg-button-light sx-btn" href={lh("/create-account")}>
              {t("Start advertising")} <ArrowRight size={16} />
            </Link>
            <Link className="sx-link is-light" href={lh("/contact")}>{t("Talk to us")}</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
