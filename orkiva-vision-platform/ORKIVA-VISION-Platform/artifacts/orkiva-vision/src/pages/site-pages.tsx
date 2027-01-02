import { JoinLink } from "@/components/join-link";
import { lh, t, tf } from "@/lib/site-lang";
import { heroPhoto } from "@/lib/photo";
import { useAppArabic } from "@/lib/use-app-arabic";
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
import { AmbientBackground, MotionToggle } from "@/components/motion";
import { AskForCompany, CompanyBlock, LegalValue, NotGovernment, useLegalDetails } from "@/components/legal-details";
import { HomePage } from "./site-home";
import { ControlRoom } from "./site-showcase";
import { PricingPage } from "./site-pricing";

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
      <img className="sx-hero-bg" {...heroPhoto(image)} alt={t(alt)} fetchPriority="high" />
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
            <JoinLink className="pg-button sx-btn" to={cta[1]} testId={cta[2]}>
              {t(cta[0])} <ArrowRight size={16} />
            </JoinLink>
            {second && (
              <Link className="sx-link" href={lh(second[1])} data-testid={second[2]}>
                {t(second[0])} <ArrowRight size={15} />
              </Link>
            )}
          </div>
        </div>
      </div>
      <MotionToggle className="is-hero" />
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
            [Sparkles, "Campaign planner", "Describe your ad. Get screens and a price."],
            [Map, "Screen map", "Every screen with size, street and price."],
            [CalendarDays, "Booking", "Pick days and hours. Four short steps."],
            [ShieldCheck, "Approval", "The reviewing authority checks every ad."],
            [Receipt, "Invoices", "Pay by bank transfer, or by card where it's available."],
            [BarChart3, "Results", "Plays and air time for every screen."],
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
        line={t("Say what you sell and where, and we suggest screens in the right places.")}
        cta={["Start advertising", "/create-account"]}
        second={["See the screens", "/marketplace"]}
        image={IMG.brand}
        alt={t("People walking past a large digital screen")}
      />
      <Section eyebrow={t("Why brands use it")} title={t("Simple from start to finish.")} center>
        <Features
          items={[
            [Target, "Pick the right places", "Malls, roads, offices, by type of place and city."],
            [Clock3, "Choose the hours", "Run only when your people are there."],
            [Wallet, "Pay when approved", "Nothing to pay if your ad is refused."],
            [BarChart3, "See the results", "Plays and air time for every screen."],
          ]}
          cols={4}
        />
      </Section>
      <Section eyebrow={t("How it works")} title={t("Three steps.")} tint center>
        <Steps
          items={[
            ["Describe your ad", "Product, places, city, budget."],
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
        line={t("Book screens for your clients from one login.")}
        cta={["Create an agency account", "/create-account?as=agency"]}
        second={["Talk to us", "/contact"]}
        image={IMG.agency}
        alt={t("An agency team planning a campaign")}
      />
      <Section eyebrow={t("Built for agencies")} title={t("Less admin per client.")} center>
        <Features
          items={[
            [Users, "Book screens for your clients from one login", "Start each ad's name with the client's name."],
            [CalendarDays, "All your bookings in one list", "Dates, screens and status for every ad."],
            [Sparkles, "Plans from a brief", "Describe the campaign and get screens and a price."],
            [FileCheck2, "Approvals tracked", "See what the reviewing authority said and why."],
            [Receipt, "A bill for each ad", "Fees and VAT shown, ready to pass on."],
            [BarChart3, "Results for every ad", "Plays and air time for each screen."],
          ]}
          cols={3}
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
            [TrendingUp, "Suggested prices", "By hour of the day, from similar screens."],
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
            [KeyRound, "Sign-in codes", "Staff and reviewers confirm with a code, by email or an authenticator app."],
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
      updated="January 2027"
    >
      <DocPart title={t("1. Who these terms are for")}>
        <p>{t("These terms apply to everyone with an ORKIVA VISION account: brands and agencies that book screens, screen owners that list them, and the people they invite. You must be at least 18 and able to act for the company you sign up for. If you sign up for a company, the company is bound by these terms.")}</p>
        <p>{t("A signed contract with ORKIVA, such as an enterprise or government agreement, wins where it says something different.")}</p>
        <p>{t("The company you agree with is the one that runs ORKIVA VISION:")}</p>
        <CompanyBlock empty={<AskForCompany />} />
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
          <li>{t("Every ad is checked before it runs, against the screen owner's rules and by the reviewing authority for the screen's country. The reviewing authority is the office that reviews ads for that country on ORKIVA VISION: a government office where one takes part, otherwise ORKIVA's own verification team. Decisions to approve, refuse or pull an ad are the reviewing authority's. If an ad is turned down, you can change it and send it again.")}</li>
          <li>{t("You pay before your ad starts. An ad that isn't paid doesn't run.")}</li>
          <li>{t("Screens can go dark for reasons nobody controls, such as power cuts or repairs. If a booked screen doesn't play, you can pause it or ask for a refund from Bills. We check that screen's play records and give a credit or refund for the time that didn't play.")}</li>
        </ul>
      </DocPart>
      <DocPart id="payments" title={t("4. Prices, fees and payment")}>
        <ul>
          <li>{t("Brands pay the screen price plus the ORKIVA service fee. The fee is shown as its own line before you book and on the bill.")}</li>
          <li>{t("Screen owners receive what brands paid for their screens, less the ORKIVA commission shown on the earnings page.")}</li>
          <li>{t("VAT and other taxes are added as the law of the screen's country asks.")}</li>
          <li>{t("Each booking keeps the prices and rates it was made with, even if they change later.")}</li>
          <li>{t("You pay by bank transfer, or by card where card payment is available. We never see or keep full card numbers.")}</li>
        </ul>
      </DocPart>
      <DocPart id="cancel" title={t("5. Cancelling and refunds")}>
        <ul>
          <li>{t("You can cancel a booking that isn't paid yet, before it starts, at no cost. The screens go back on sale.")}</li>
          <li>{t("To cancel a paid booking before it starts, ask for a refund from Bills. You get back everything you paid.")}</li>
          <li>{t("Once an ad has started, ask from Bills to stop it. You get back the whole days not played on each screen, with the service fee and VAT on them. Days that already played are not refunded.")}</li>
        </ul>
        <p>{t("The full rules are in the")} <a href={lh("/legal/refunds")}>{t("Refund & Cancellation Policy")}</a>.</p>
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
      <DocPart id="ai" title={t("8. Suggestions")}>
        <p>{t("The campaign planner and other smart features suggest screens, prices and ad versions. Today they use fixed rules and the platform's own data. They can be wrong. A person always decides: nothing is booked, approved or paid by them alone. Check a suggestion before you rely on it.")}</p>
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
        <p>{t("These terms follow the laws of the United Arab Emirates. Where the law of the country your screens or bookings are in (Saudi Arabia or Qatar) must apply, that law applies to them. If we can't settle a dispute by talking, it goes to the courts of Dubai, unless your contract with us or that law names another place.")}</p>
      </DocPart>
      <DocPart id="complaints" title={t("15. Complaints")}>
        <p>{t("If something went wrong, write to us from Help or the contact page. We reply within 3 working days. If you're not happy with the answer, ask for a review.")} <a href={lh("/legal/complaints")}>{t("How to complain")}</a>.</p>
      </DocPart>
      <DocPart title={t("16. Languages")}>
        <p>{t("These terms are published in English and Arabic. If the two differ, the Arabic version applies where the law of the screen's country requires it, and the English version applies otherwise.")}</p>
      </DocPart>
      <DocPart title={t("17. Contact")}>
        <p>{t("Questions about these terms: write to us from the")} <a href={lh("/contact")}>{t("contact page")}</a>. {t("All our policies are in")} <a href={lh("/legal")}>{t("one list")}</a>.</p>
      </DocPart>
    </DocPage>
  );
}

function CookiesPage() {
  return (
    <DocPage
      title={t("Cookies")}
      line={t("What ORKIVA VISION stores on your device, and why. No advertising cookies.")}
      updated="January 2027"
    >
      <DocPart title={t("What we store")}>
        <ul>
          <li><b>{t("Your sign-in.")}</b> {t("Kept for this browser tab only, and gone when you close it or sign out. Needed to use your account.")}</li>
          <li><b>{t("Your choices.")}</b> {t("Light or dark look, language, whether the side menu is open, and whether you closed the guide or this notice. Kept on your device so you don't have to choose again.")}</li>
          <li><b>{t("Single sign-on.")}</b> {t("When you sign in through your organisation, a short-lived cookie protects the sign-in from being hijacked. It's removed after 10 minutes.")}</li>
        </ul>
      </DocPart>
      <DocPart title={t("Google Analytics")}>
        <p>{t("We load Google Analytics only after you accept it in the cookie banner. If you decline, nothing is loaded from Google and its cookies are removed. We use no advertising cookies. You can change your choice any time with Cookie settings in the footer.")}</p>
      </DocPart>
      <DocPart title={t("Removing them")}>
        <p>{t("You can clear them in your browser's settings at any time. You'll be signed out and your choices reset.")}</p>
      </DocPart>
    </DocPage>
  );
}

function PrivacyPage() {
  // Controller and hosting details come from the API server's settings; for an empty one the page offers a link to ask.
  const { details, loaded } = useLegalDetails();
  return (
    <DocPage
      title={t("Privacy Notice")}
      line={t("What we keep about you, why, where, for how long, and how to use your rights.")}
      updated="January 2027"
    >
      <DocPart title={t("Who we are")}>
        <p>{t("ORKIVA VISION is a marketplace for booking city screens in the UAE, Saudi Arabia and Qatar.")} {t("The company responsible for the personal data described here (the data controller) is:")}</p>
        <ul>
          <li>{t("Legal name:")} <LegalValue value={details?.controller.legalName} loaded={loaded} /></li>
          <li>{t("Registered address:")} <LegalValue value={details?.controller.address} loaded={loaded} /></li>
          {details?.company?.licence && <li>{t("Licence:")} <LegalValue value={details.company.licence} loaded={loaded} /></li>}
          {details?.company?.phone && <li>{t("Phone:")} <bdi dir="ltr">{details.company.phone}</bdi></li>}
          <li>{t("Privacy contact:")} <LegalValue value={details?.controller.privacyEmail} loaded={loaded} email /></li>
        </ul>
        <p>{t("For anything about your data, write to the privacy contact above, or use the")} <a href={lh("/contact")}>{t("contact page")}</a> {t("and choose Privacy request.")}</p>
      </DocPart>
      <DocPart title={t("The laws we follow")}>
        <p>{t("We handle personal data under the UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data, the Saudi Personal Data Protection Law (overseen by SDAIA), and Qatar's Law No. 13 of 2016 on the Protection of Personal Data Privacy, depending on where you are and where the screens you work with are.")}</p>
      </DocPart>
      <DocPart title={t("What we keep")}>
        <ul>
          <li>{t("Your account: name, work email, company and role, so you can sign in and work with your team.")}</li>
          <li>{t("A scrambled form of your password. We never keep the password itself.")}</li>
          <li>{t("A sign-in record: when you signed in, failed tries, and security changes. Network addresses are kept only as a one-way code.")}</li>
          <li>{t("Company documents: trade licences, commercial registrations and screen permits. The platform reads their text itself to fill in the details for you to check; nothing is sent to an outside service for this.")}</li>
          <li>{t("Your ads and their files, bookings, invoices, credit notes and payouts.")}</li>
          <li>{t("For screen owners, the bank account your payouts go to. It is stored encrypted, and the pages show only its last digits.")}</li>
          <li>{t("Play records: which ad each screen played and when. ORKIVA supplies no cameras. A screen owner may send daily people counts from its own counter: totals only, no images or personal data.")}</li>
          <li>{t("Support tickets, your chats with the help assistant when you send them to us, and messages from the contact form.")}</li>
        </ul>
        <p>{t("We don't sell personal data, and we don't use it for advertising profiles.")}</p>
      </DocPart>
      <DocPart title={t("Why we use it")}>
        <ul>
          <li>{t("To run the service you signed up for: your account, bookings, bills and payouts.")}</li>
          <li>{t("To meet legal duties, such as tax records and the review of ads before they play.")}</li>
          <li>{t("To keep accounts and the platform safe, such as the sign-in record.")}</li>
          <li>{t("To send news and offers by email, only if you said yes. You can stop them any time in Settings, and it doesn't affect your account.")}</li>
        </ul>
        <p>{t("When you create an account, you tick a box to agree to our")} <a href={lh("/legal/terms")}>{t("Terms")}</a> {t("and this notice, and we keep the date and version you agreed to. If we change them, we ask you again.")}</p>
      </DocPart>
      <DocPart title={t("Who handles it for us")}>
        <ul>
          <li>{t("Our hosting provider, which runs the servers and the database.")}</li>
          <li>{t("Our email delivery provider, which sends sign-in codes, bills and other messages once our emails are switched on.")}</li>
          <li>{t("A payment provider, where card payment is available. It handles your card; we never see the full number.")}</li>
          <li>{t("Google Analytics, only if you accept analytics cookies.")}</li>
          <li>{t("An outside AI provider, only if ORKIVA switches it on. It is off by default, and email addresses and phone numbers are removed before a brief is sent.")}</li>
        </ul>
        <p>{t("Each may use the data only to provide that service, under its agreement with us.")}</p>
      </DocPart>
      <DocPart title={t("Smart features and AI")}>
        <p>{t("The campaign planner reads your brief to suggest screens. Today it uses fixed rules and the platform's own data, and no outside AI service is switched on. It only suggests: you decide every booking and payment.")}</p>
      </DocPart>
      <DocPart title={t("Where it's kept")}>
        <p>{t("Where data is kept depends on where ORKIVA VISION is installed: it can be installed in a data centre in the customer's country or in a government cloud.")} {t("The version ORKIVA hosts, including this website, keeps its data in:")} <LegalValue value={details?.hostingLocation} loaded={loaded} />. {t("When data leaves your country, we rely on the transfer safeguards your country's data protection law allows, such as contracts with our providers.")}</p>
      </DocPart>
      <DocPart title={t("How long we keep it")}>
        <ul>
          <li>{t("The sign-in record: one year.")}</li>
          <li>{t("Invoices, credit notes and payment records: as long as the tax law of the screen's country requires.")}</li>
          <li>{t("Messages from the contact form and custom deal requests: 12 months.")}</li>
          <li>{t("Emails waiting to be sent: codes and links for 1 hour, everything else for 7 days.")}</li>
          <li>{t("Everything else: while your account is active, and after that only as long as the law requires.")}</li>
        </ul>
        <p>{t("When you ask us to delete your account, we finish within 30 days. Where our emails are switched on, we also tell you when it is done. Records the law tells us to keep stay, without your contact details where we can.")}</p>
      </DocPart>
      <DocPart id="rights" title={t("Your rights")}>
        <p>{t("Under these laws you can:")}</p>
        <ul>
          <li>{t("See and download your data: Settings, then Privacy and security, then Download.")}</li>
          <li>{t("Correct it: change it in Settings, or ask your company's owner.")}</li>
          <li>{t("Delete it: Settings, then Privacy and security, then Delete account.")}</li>
          <li>{t("Object to a decision made only by a computer. Nothing on ORKIVA is booked or charged by a suggestion alone.")}</li>
          <li>{t("Complain to the data protection authority in your country, such as the UAE Data Office or SDAIA in Saudi Arabia, if you're not happy with our answer.")}</li>
        </ul>
        <p>{t("This notice is published in English and Arabic. If the two differ, the Arabic version applies where the law of your country requires it.")}</p>
      </DocPart>
      <DocPart title={t("Cookies")}>
        <p>{t("We load Google Analytics only after you accept it in the cookie banner, and use no advertising cookies. You can change your choice any time with Cookie settings in the footer. See")} <a href={lh("/legal/cookies")}>{t("Cookies")}</a> {t("for what we store on your device.")}</p>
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
      updated="January 2027"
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
        line={t("Clear prices, checked screens and ads approved before they play.")}
        cta={["Start advertising", "/create-account"]}
        second={["Security", "/security"]}
        image={IMG.agency}
        alt={t("A team reviewing a campaign")}
      />
      <Section eyebrow={t("Our promises")} title={t("What you can count on.")} center>
        <Features
          items={[
            [ShieldCheck, "Every ad approved", "The reviewing authority checks each one."],
            [BadgeCheck, "Permits checked", "A screen needs a checked permit before real bookings."],
            [Receipt, "Full price up front", "Service fee and VAT shown first."],
            [Wallet, "Nothing if refused", "No charge when an ad is turned down."],
            [Layers3, "Owners paid fairly", "Payout after every booking."],
            [BarChart3, "Every play recorded", "Results you can check per screen."],
          ]}
        />
      </Section>
    </>
  );
}

const DEMO_ROLE_OPTION: Record<string, string> = { advertiser: "Brand", agency: "Agency", publisher: "Screen owner", compliance: "Government", admin: "Other" };

function ContactPage() {
  useAppArabic();
  const query = typeof window === "undefined" ? new URLSearchParams() : new URLSearchParams(window.location.search);
  const isDemo = query.get("topic") === "demo";
  const isGovernment = query.get("topic") === "government";
  const isComplaint = query.get("topic") === "complaint";
  const demoRole = isGovernment ? "Government" : isComplaint ? "Complaint" : query.get("topic") === "accessibility" ? "Other" : DEMO_ROLE_OPTION[query.get("role") ?? ""] ?? "Brand";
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
      track("generate_lead", { lead_type: isDemo ? "demo" : isGovernment ? "government" : "contact", form_location: "contact_page" });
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
          ) : isGovernment ? (
            <h1 id="contact-heading">{t("Book")} <em>{t("a briefing.")}</em></h1>
          ) : (
            <h1 id="contact-heading">{t("Talk to")} <em>{t("a person.")}</em></h1>
          )}
          <p className="sx-lead">{t(isDemo ? "Tell us who you are and what you want to see. We reply by email to arrange a time." : isGovernment ? "Tell us your office and what you would like to see. We reply by email to arrange a time." : isComplaint ? "Tell us what went wrong. We reply within 3 working days." : "Tell us what you need. We reply by email.")}</p>
          <CompanyBlock className="sx-contact-company" />
          <figure className="sx-contact-photo">
            <img src={IMG.contact} alt={t("A small team planning a campaign")} />
          </figure>
        </div>
        <form className="sx-form" onSubmit={submit}>
          <label><span>{t("Name")}</span><input required name="name" autoComplete="name" placeholder={t("Your name")} /></label>
          <label><span>{t("Email")}</span><input required name="email" type="email" autoComplete="email" placeholder={t("you@company.com")} /></label>
          <label><span>{t("Company")}</span><input required name="organization" autoComplete="organization" placeholder={t("Company name")} /></label>
          <label>
            <span>{t("I am a")}</span>
            <select name="role" defaultValue={t(demoRole)}>
              <option>{t("Government")}</option>
              <option>{t("Brand")}</option>
              <option>{t("Agency")}</option>
              <option>{t("Screen owner")}</option>
              <option>{t("Complaint")}</option>
              <option>{t("Security report")}</option>
              <option>{t("Privacy request")}</option>
              <option>{t("Other")}</option>
            </select>
          </label>
          <label className="is-wide"><span>{t("Message")}</span><textarea required name="message" placeholder={t("How can we help?")} defaultValue={isDemo ? t("I would like a demo of Orkiva Vision.") : isGovernment ? t("I would like a briefing on Orkiva Vision for our office.") : undefined} /></label>
          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
          <input type="hidden" name="source" value={isDemo ? "book-demo" : isGovernment ? "government-briefing" : "premium-public"} />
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
    name: "the UAE", title: "How a UAE authority could check permits and approve ads", people: "UAE", currency: "AED", vat: 5, other: ["/government/saudi", "Saudi Arabia"],
    cities: "Dubai, Abu Dhabi, Sharjah and the Northern Emirates",
    security: "Two-step sign-in for every reviewer and ORKIVA staff account, separate access for each organisation, and a security record of sign-ins and account changes",
    data: "Can be installed in a UAE data centre or your government cloud",
    vision: "One licence check, one approval and one payment trail, all online.",
    rollout: ["Pilot in one emirate", "About 90 days with one authority, its licensed screens and two or three malls."],
  },
  SA: {
    name: "Saudi Arabia", title: "How a Saudi authority could check permits and approve ads", people: "Saudi", currency: "SAR", vat: 15, other: ["/government/uae", "the UAE"],
    cities: "Riyadh, Jeddah, Dammam and Al Khobar",
    security: "Two-step sign-in for every reviewer and ORKIVA staff account, separate access for each organisation, and a security record of sign-ins and account changes",
    data: "Can be installed in a Saudi data centre or your government cloud",
    vision: "One licence check, one approval and one payment trail, all online.",
    rollout: ["Pilot in one city", "About 90 days with one authority, its licensed roadside screens and two or three malls."],
  },
} as const;

// Standard rates, as set on the platform today.
const RATES = { owner: 15, brand: 5 };

function GovernmentPage({ country }: { country: keyof typeof PITCH }) {
  const p = PITCH[country];
  const gets: Array<[LucideIcon, string, string, string]> = [
    [Landmark, "1", "permit check by your office before a screen can be booked", "violet"],
    [Receipt, `${p.vat}%`, "VAT shown on every booking, with a full record of each invoice", "teal"],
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
            <span className="hm-pill"><Landmark size={14} /> {t("For authorities in")} {t(p.name)}</span>
            <h1 id="gov-page-heading">{t(p.title)} <em>{t("with ORKIVA VISION.")}</em></h1>
            <p>{t("Owners list their screens, brands book them in one place, and your reviewers could approve every ad before it plays.")}</p>
            <p className="gv-hero-note">{t("Until an authority takes part, ORKIVA's own team reviews ads.")}</p>
            <NotGovernment className="gv-hero-note" />
            <div className="hm-hero-actions">
              <Link className="pg-button sx-btn hm-btn-light" href={lh("/contact?topic=government")} data-testid="button-government-briefing">{t("Book a briefing")} <ArrowRight size={16} /></Link>
              <Link className="hm-btn-glass" href={lh(p.other[0])}>{t(country === "AE" ? "For Saudi Arabia" : "For the UAE")}</Link>
            </div>
          </div>
          <ControlRoom country={country} />
        </div>
        <MotionToggle className="is-hero" />
      </section>
      <section className="sx-section" aria-labelledby="gov-gets">
        <div className="sx-wrap">
          <header className="sx-head is-center">
            <span className="sx-eyebrow">{t("What your office would get")}</span>
            <h2 id="gov-gets">{t("Full oversight of the market.")}</h2>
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
      <Section eyebrow={t("Controls")} title={t("Nothing plays without your yes.")} center>
        <Features
          items={[
            [BadgeCheck, "Licence before listing", "A screen can't be booked until its permit is checked."],
            [ShieldCheck, "Every ad approved", "Your reviewers approve each ad first."],
            [PauseCircle, "Pull any ad", "Connected screens stop within seconds; others when they reconnect."],
            [Siren, "Emergency messages", "Send a public message to the connected screens in an area."],
            [Eye, "Live view", "See what each screen is playing now, on a map."],
            [ScrollText, "Proof of every play", "Reported by each screen with its own key, kept in a tamper-evident record."],
          ]}
        />
      </Section>
      <section className="sx-section is-tint" aria-labelledby="gov-chain">
        <div className="sx-wrap">
          <header className="sx-head is-center">
            <span className="sx-eyebrow">{t("Fair market")}</span>
            <h2 id="gov-chain">{t("One platform, and both of its fees in plain sight.")}</h2>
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
                <li className="is-platform"><Sparkles size={16} /> {t("ORKIVA")} <em><bdi dir="ltr">{RATES.brand}%</bdi> {t("on the brand's bill")}, <bdi dir="ltr">{RATES.owner}%</bdi> {t("on the owner's statement")}</em></li>
                <li><Monitor size={16} /> {t("Screen owner")} <em>{t("keeps")} {100 - RATES.owner}%</em></li>
              </ol>
            </div>
          </div>
        </div>
      </section>
      <Section eyebrow={t("Security")} title={t("Can run inside the country.")} center>
        <Features
          items={[
            [Server, "On your premises", "Can be installed in a government data centre. It needs an email service to send messages; analytics is optional."],
            [Database, "Where data is kept", `${p.data}.`],
            [Sparkles, "Checks on the platform", "Planning and content checks run on the platform with fixed rules. No outside AI service is switched on."],
            [LockKeyhole, "Security", `${p.security}.`],
            [Users, "Roles and sign-in codes", "Each reviewer sees only their own country's work. Sign-ins are confirmed with a code, by email or an authenticator app."],
            [ScrollText, "Full audit trail", "Every approval, payment and change is recorded."],
          ]}
        />
      </Section>
      <Section eyebrow={t("How we start")} title={t("Three steps, at your pace.")} line={t(p.vision)} tint center>
        <Steps
          items={[
            [p.rollout[0], p.rollout[1]],
            ["Add more screens", "Licensed screens are booked and approved through the platform."],
            ["More cities", "Grow city by city, with reports for your office."],
          ]}
        />
      </Section>
      <Section eyebrow={t("Questions")} title={t("Good to know.")} side>
        <Questions
          items={[
            ["Can it run on government servers?", "Yes. It can be installed on government servers. Screens need a network connection to receive approved ads, stop pulled ones and report their plays."],
            ["Who reviews ads today?", "Until an authority takes part, ORKIVA's own team reviews ads. Once one does, its own reviewers decide for their country."],
            ["What do the smart features use?", "Fixed rules and the platform's own data. No outside AI service is switched on."],
            ["Can we see a demo?", "Yes. We set up a demo with sample screens, with a reviewer account for your team."],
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
            <p>{t("We can set up a pilot with your city's licensed screens and real reports.")}</p>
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
            <JoinLink className="pg-button-light sx-btn" to="/create-account">
              {t("Start advertising")} <ArrowRight size={16} />
            </JoinLink>
            <Link className="sx-link is-light" href={lh("/contact")}>{t("Talk to us")}</Link>
          </div>
        </div>
      </div>
    </section>
  );
}
