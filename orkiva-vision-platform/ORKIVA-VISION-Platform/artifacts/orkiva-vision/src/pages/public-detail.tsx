import { lh, t, tf } from "@/lib/site-lang";
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronRight,
  CloudSun,
  CreditCard,
  FileCheck2,
  FileText,
  Gauge,
  KeyRound,
  Landmark,
  Layers3,
  ListChecks,
  Mail,
  Monitor,
  PenLine,
  Receipt,
  ScanText,
  ShieldCheck,
  Sparkles,
  Tag,
  TerminalSquare,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { BrandMark } from "@/components/brand-mark";

type PublicSurface = {
  code: string;
  category: string;
  title: string;
  description: string;
  outcomes: string[];
  /** The full text of a legal or methodology page: headed parts, each with paragraphs or a list. */
  sections?: Array<{ title: string; text?: string[]; items?: string[] }>;
  /** A product page: what is built today, one short card each. Only things that exist. */
  cards?: Array<{ icon: LucideIcon; title: string; text: string; href?: string }>;
  /** The main button, when it isn't Get started. */
  cta?: { label: string; href: string };
  /** A quiet line under the cards, with an optional link. */
  note?: string;
  noteLink?: { label: string; href: string };
};

const sharedProductOutcomes = [
  "Role-specific operating views",
  "AI suggests, a person decides",
  "Evidence-linked audit trail",
];
const sharedLegalOutcomes = [
  "Plain-language summary",
  "Version and effective date",
  "A copy you can download",
];

export const publicSurfaces: Record<string, PublicSurface> = {
  "/product/marketplace": {
    code: "W-003",
    category: "Product",
    title: "Marketplace Overview",
    description:
      "Discover verified physical advertising inventory by location, audience, context, format, availability and evidence quality.",
    outcomes: [
      "Map and list discovery",
      "Asset passports and packages",
      "Transparent pricing and availability",
    ],
  },
  "/solutions/smb": {
    code: "W-005",
    category: "Solution",
    title: "DOOH for growing businesses",
    description:
      "Launch accountable local campaigns without needing a specialist media operations team.",
    outcomes: [
      "Objective-led planning",
      "Pre-built market packages",
      "Clear budget and outcome reporting",
    ],
  },
  "/solutions/brands": {
    code: "W-006",
    category: "Solution",
    title: "Brand campaign operating system",
    description:
      "Coordinate media, creative, approvals, evidence and outcome measurement across markets and teams.",
    outcomes: sharedProductOutcomes,
  },
  "/solutions/venue-owners": {
    code: "W-010",
    category: "Solution",
    title: "Turn venue attention into steady income",
    description:
      "List venue media, control availability and content, monitor delivery and reconcile revenue.",
    outcomes: [
      "Guided asset onboarding",
      "Venue content policy",
      "Evidence-linked settlement",
    ],
  },
  "/solutions/government": {
    code: "W-011",
    category: "Solution",
    title: "Public communication infrastructure",
    description:
      "Plan and operate trusted public-information campaigns with accessibility, policy and evidence built in.",
    outcomes: [
      "Priority communication workflows",
      "Jurisdictional approvals",
      "Public evidence and audit",
    ],
  },
  "/product/ai": {
    code: "W-012",
    category: "AI",
    title: "AI that suggests. People decide.",
    description:
      "AI runs on the platform, using its own data and what you type. An outside AI provider is optional and stays off unless the platform's operator switches it on.",
    outcomes: [],
    cards: [
      { icon: Sparkles, title: "Plan from a brief", text: "Describe your campaign in a sentence or two. You get three screen plans, most reach, best fit and lowest cost, with the spend on each screen." },
      { icon: PenLine, title: "Words for your ad", text: "Suggestions for the words on your ad, and a check that people can read them from where they stand." },
      { icon: ListChecks, title: "Content check", text: "Before you send, your ad is checked against the content rules of the screen's country, and you see what to fix." },
      { icon: ScanText, title: "Reads permits", text: "Reads the number and expiry date from a permit or licence, for a person to confirm." },
      { icon: Tag, title: "Price suggestions", text: "Suggests a daily price from similar checked screens, and prices by hour of the day. The owner sets the final price." },
      { icon: CloudSun, title: "Moments", text: "Turns a sentence like play when it's over 40 degrees into a rule, checked against the time, the weather and other readings." },
      { icon: ShieldCheck, title: "Checks on every answer", text: "What goes in and what comes out is checked. Each company can switch outside AI off, and each answer is kept with a note of how it was made." },
    ],
    note: "AI never books, approves, pays or publishes on its own. A person always decides.",
  },
  "/product/campaign-autopilot": {
    code: "W-013",
    category: "ORKIVA Intelligence",
    title: "Campaign Autopilot",
    description:
      "Continuously watch pacing, availability, evidence and outcomes, then recommend or execute within approved policy.",
    outcomes: [
      "Goal and budget guardrails",
      "Review-before-action modes",
      "Reversible optimization records",
    ],
  },
  "/product/publisher-autopilot": {
    code: "W-014",
    category: "ORKIVA Intelligence",
    title: "Publisher Revenue Autopilot",
    description:
      "Improve yield, packaging and fill while protecting floor prices, contracts and inventory commitments.",
    outcomes: [
      "Demand-aware floors",
      "Package generation",
      "Revenue impact explanations",
    ],
  },
  "/product/edge": {
    code: "W-016",
    category: "Infrastructure",
    title: "ORKIVA Edge",
    description:
      "Connect screens and CMS platforms for resilient playback, telemetry, remote operations and signed evidence.",
    outcomes: [
      "A device key for each screen",
      "CMS connector health",
      "Remote commands with authority",
    ],
  },
  "/product/asset-passport": {
    code: "W-017",
    category: "Infrastructure",
    title: "Asset Passport",
    description:
      "A verified, portable record of every screen’s identity, location, format, capability, policy and evidence quality.",
    outcomes: [
      "Structured verification",
      "Change and ownership history",
      "Marketplace trust score",
    ],
  },
  "/product/creative-intelligence": {
    code: "W-020",
    category: "Creative",
    title: "Creative Intelligence",
    description:
      "Generate, adapt, pre-check and improve physical-media creative while preserving brand, market and publisher rules.",
    outcomes: [
      "Format adaptation",
      "Compliance pre-check",
      "Localized variant workflows",
    ],
  },
  "/product/dynamic-pricing": {
    code: "W-022",
    category: "Publisher OS",
    title: "Dynamic Pricing",
    description:
      "Recommend or apply floors based on demand, context and availability within publisher-controlled boundaries.",
    outcomes: [
      "Floor and ceiling policy",
      "Impact preview",
      "Rollback and audit",
    ],
  },
  "/integrations": {
    code: "W-024",
    category: "Platform",
    title: "Integrations",
    description:
      "What ORKIVA VISION connects to today. Each connection is switched on by whoever runs the platform, and stays off until it is set up.",
    outcomes: [],
    cards: [
      { icon: Monitor, title: "Screens", text: "Each screen runs the ORKIVA VISION player in a web browser with its own device key. It gets approved ads, reports each play, and receives pulls and emergency messages over a live connection." },
      { icon: TerminalSquare, title: "Partner API", text: "Programmatic partners read the screens on offer and send orders with a key from the ORKIVA team.", href: "/developers" },
      { icon: CreditCard, title: "Payments", text: "Brands pay online through a payment provider where online payment is switched on, or by bank transfer that the ORKIVA team records." },
      { icon: Receipt, title: "E-invoices", text: "Every invoice is numbered, chained and kept as an XML file in ZATCA's format for Saudi Arabia and PINT AE for the UAE. Sending them on to ZATCA or a UAE service provider needs the business's own credentials." },
      { icon: Mail, title: "Email", text: "Sign-up, approval, bill and support emails go out through your own email server." },
      { icon: KeyRound, title: "Company sign-in", text: "People can sign in through Microsoft Entra ID or another OpenID Connect sign-in server, where it is set up." },
      { icon: CloudSun, title: "Weather for moments", text: "Moments can use live weather from Open-Meteo, or a weather service inside your own network. Other readings are entered by an operator." },
      { icon: Sparkles, title: "Outside AI", text: "AI runs on the platform by default. An outside AI provider can be added, and is off unless switched on.", href: "/product/ai" },
    ],
    cta: { label: "Talk to us", href: "/contact" },
  },
  "/developers": {
    code: "W-025",
    category: "Platform",
    title: "Partner API",
    description:
      "A small API for programmatic partners, such as DSPs and exchanges: read the screens on offer and send orders.",
    outcomes: [],
    cards: [
      { icon: KeyRound, title: "Your key", text: "The ORKIVA team gives each partner a key and can revoke it at any time. Only a fingerprint of the key is kept. Send it in the Authorization header, as Partner followed by your key." },
      { icon: Monitor, title: "Screen feed", text: "GET /api/partner/inventory lists the screens open for booking in an OpenRTB 2.6 style format, with OpenOOH venue types, location, format, hours, estimated daily views and a floor price per 1,000 views." },
      { icon: Zap, title: "Orders", text: "POST /api/partner/orders sends an ad with its screens, dates and your own order id. A bid under a screen's floor is refused, and the same order id never books twice." },
      { icon: FileCheck2, title: "Order status", text: "GET /api/partner/orders/{id} shows the content check, the decision, the price and the invoice." },
      { icon: ShieldCheck, title: "Same checks as everyone", text: "Every order becomes a normal ad. It goes through the content check and the reviewing authority, and plays only once it is approved and paid." },
      { icon: Gauge, title: "Limits", text: "Up to 60 requests a minute for each key, and ad files up to 8 MB." },
    ],
    cta: { label: "Ask for a key", href: "/contact" },
    note: "Using the API means agreeing to the API Terms.",
    noteLink: { label: "API Terms", href: "/legal/api-terms" },
  },
  "/book-demo": {
    code: "W-030",
    category: "Contact",
    title: "Book a product walkthrough",
    description:
      "Choose the advertiser, agency, publisher or platform workflow you want to explore with the ORKIVA team.",
    outcomes: [
      "Role-specific agenda",
      "Architecture and security track",
      "Implementation-readiness review",
    ],
  },
  "/partners": {
    code: "W-031",
    category: "Partners",
    title: "Work with ORKIVA VISION",
    description:
      "The ways to work with us today.",
    outcomes: [],
    cards: [
      { icon: TerminalSquare, title: "Programmatic partners", text: "DSPs and exchanges can sell screens through the partner API, with a key from the ORKIVA team.", href: "/developers" },
      { icon: Building2, title: "Screen owners", text: "List your screens, set a daily price and get paid after each booking.", href: "/solutions/publishers" },
      { icon: Users, title: "Agencies", text: "Book screens for all your clients from one login.", href: "/solutions/agencies" },
      { icon: Landmark, title: "Government offices", text: "See how screen permits and ads are reviewed, and ask us for a briefing.", href: "/government" },
    ],
    cta: { label: "Talk to us", href: "/contact" },
  },
  "/become-a-publisher": {
    code: "W-032",
    category: "Publisher",
    title: "Become a publisher",
    description:
      "Create a media-owner workspace, verify your organization and prepare inventory for brands to book.",
    outcomes: [
      "KYB and contract readiness",
      "Asset onboarding plan",
      "Revenue operations setup",
    ],
  },
  "/list-assets": {
    code: "W-033",
    category: "Publisher",
    title: "List advertising assets",
    description:
      "Start an Asset Passport for screens, networks, venue media and other addressable physical inventory.",
    outcomes: [
      "Bulk and guided onboarding",
      "Verification checklist",
      "Inventory and floor setup",
    ],
  },
  "/resources": {
    code: "W-034",
    category: "Resources",
    title: "Resources",
    description:
      "Product guides, market explainers, measurement methods and operating playbooks for intelligent physical advertising.",
    outcomes: [
      "Guides and templates",
      "Methodology library",
      "Release and platform notes",
    ],
  },
  "/blog": {
    code: "W-035",
    category: "Resources",
    title: "ORKIVA VISION Journal",
    description:
      "Perspectives on physical advertising infrastructure, careful AI, media operations and measurable outcomes.",
    outcomes: ["Product thinking", "Market analysis", "Engineering and trust"],
  },
  "/help": {
    code: "W-037",
    category: "Support",
    title: "Help Center",
    description:
      "Role-aware guidance for onboarding, campaigns, assets, integrations, billing, evidence and account security.",
    outcomes: [
      "Guided product help",
      "Known incidents and recovery",
      "Contact and escalation paths",
    ],
  },
  "/about": {
    code: "W-038",
    category: "Company",
    title: "About ORKIVA VISION",
    description:
      "We are building the operating system for intelligent physical advertising.",
    outcomes: [
      "Mission and principles",
      "Platform and market perspective",
      "Trust commitments",
    ],
  },
  "/contact-us": {
    code: "W-040",
    category: "Company",
    title: "Contact ORKIVA VISION",
    description:
      "Reach product, sales, publisher partnerships, support, security or privacy through the correct channel.",
    outcomes: [
      "Purpose-based routing",
      "Response expectations",
      "No sensitive data in first contact",
    ],
  },
  "/legal/terms": {
    code: "W-044",
    category: "Legal",
    title: "Terms of Service",
    description:
      "The primary terms governing access to and use of ORKIVA VISION.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/privacy": {
    code: "W-045",
    category: "Legal",
    title: "Privacy Policy",
    description:
      "How ORKIVA VISION handles personal data, operational data, rights requests and international processing.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/cookies": {
    code: "W-046",
    category: "Legal",
    title: "Cookie Policy",
    description:
      "The cookies and similar technologies used across public and authenticated ORKIVA surfaces.",
    outcomes: sharedLegalOutcomes,
  },
  "/legal/advertiser-terms": {
    code: "W-047",
    category: "Legal",
    title: "Advertiser Terms",
    description:
      "What brands and agencies agree to when they book screens on ORKIVA VISION.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "Who these are for", text: [
        "These terms add to the Terms of Service for brands and agencies that book screens. Where they differ, a signed contract with ORKIVA comes first, then these terms, then the Terms of Service.",
      ] },
      { title: "Your ads", text: [
        "You must own or have permission for everything in your ad, and it must follow the Advertising Content Policy and the law of the screen's country. You're responsible for what your ad says.",
      ] },
      { title: "Review before it plays", text: [
        "Every ad is checked against the content rules of the screen's country and the screen owner's rules, then reviewed by the reviewing authority for that country. Only approved ads play. The reviewing authority may refuse an ad, or pull it later, and gives a reason you can read.",
      ] },
      { title: "Booking and paying", text: [
        "The price, the ORKIVA service fee and VAT are shown before you send an ad. An invoice is made when the ad is approved, and it must be paid before the ad starts. An unpaid ad doesn't play. If your ad is refused, you pay nothing.",
      ] },
      { title: "Results", text: [
        "Results show the plays and air time each screen reported. View figures are estimates from the type of venue, not counts of people. The Measurement Methodology explains how they are worked out.",
      ] },
      { title: "Agencies", text: [
        "An agency books for its clients. It is responsible for having their permission and for paying, unless a signed contract says otherwise.",
      ] },
    ],
  },
  "/legal/publisher-terms": {
    code: "W-048",
    category: "Legal",
    title: "Publisher Terms",
    description:
      "What screen owners agree to when they list screens on ORKIVA VISION.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "Who these are for", text: [
        "These terms add to the Terms of Service for screen owners who list screens on ORKIVA VISION.",
      ] },
      { title: "Your screens", text: [
        "List only screens you own or may sell, with their true location, size, hours and photos. Each screen needs a valid permit from the authority that issues it. A screen can't be booked until its permit has been checked.",
      ] },
      { title: "Playing ads", text: [
        "Run the ORKIVA VISION player on each screen with its own device key. The player plays only ads approved for that screen and reports each play. Keep the screen powered and online, and tell us quickly if it stops working. Don't block a pulled ad from stopping or an emergency message from showing.",
      ] },
      { title: "Your rules", text: [
        "You can set rules for the ads your screens accept, and pause a screen. Your rules don't replace the review by the reviewing authority.",
      ] },
      { title: "Earnings and payouts", text: [
        "You earn what brands pay for your screens, less the ORKIVA commission shown on your Earnings page. Before your first payout, the ORKIVA team checks your trade licence or commercial registration once. You ask for a payout from Earnings, and the team sends it or tells you why it can't.",
      ] },
      { title: "Screens that don't play", text: [
        "If a booked screen doesn't play, the brand may pause it or ask for a refund. Days that didn't play come out of your earnings.",
      ] },
    ],
  },
  "/legal/marketplace-terms": {
    code: "W-049",
    category: "Legal",
    title: "Marketplace Terms",
    description:
      "How booking, approval and disputes work between brands, screen owners and ORKIVA.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "How the marketplace works", text: [
        "ORKIVA VISION lists screens that owners offer and lets brands and agencies book them. ORKIVA runs the platform, collects payment from brands and pays screen owners their share.",
      ] },
      { title: "Listings", text: [
        "Owners are responsible for their listings. ORKIVA checks each screen's permit before it can be booked. ORKIVA doesn't guarantee how many people see a screen: view figures are estimates.",
      ] },
      { title: "Bookings", text: [
        "A booking holds named screens for the chosen dates and daily hours while the ad is reviewed. Each booking stays inside one country, in that country's currency and VAT. On each screen, your ad takes turns with the other ads booked there.",
      ] },
      { title: "Approval", text: [
        "The reviewing authority for the screen's country approves, refuses or pulls ads. ORKIVA and the screen owner carry out its decisions.",
      ] },
      { title: "Disputes", text: [
        "If something goes wrong with a booking, ask from Help or Bills. The ORKIVA team looks at the play records and the booking and decides on any credit or refund. The Terms of Service section on law and disputes applies.",
      ] },
    ],
  },
  "/legal/ai-usage": {
    code: "W-050",
    category: "Legal",
    title: "AI Usage Terms",
    description:
      "What the AI features do, where they run, and who decides.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "What the AI does", text: [
        "AI features suggest screens, prices, ad wording and fixes, and answer questions from the guides. They can be wrong.",
      ] },
      { title: "A person decides", text: [
        "Nothing is booked, approved, paid or published by the AI alone. Check a suggestion before you use it.",
      ] },
      { title: "Where it runs", text: [
        "By default, AI features run on ORKIVA's own engine, using the platform's data and what you type. An outside AI service is used only if ORKIVA switches it on. Then email addresses and phone numbers are removed before a brief is sent, and every answer is checked before it is used.",
      ] },
      { title: "What you may not do", text: [
        "Don't use the AI to make content that breaks the Advertising Content Policy, to get at other companies' data, or to get around the platform's checks.",
      ] },
      { title: "Records", text: [
        "Each AI answer is kept with a note of which feature made it and how, so it can be checked later.",
      ] },
    ],
  },
  "/legal/acceptable-use": {
    code: "W-051",
    category: "Legal",
    title: "Acceptable Use Policy",
    description:
      "What isn't allowed on ORKIVA VISION, and what we do about it.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "Don't", items: [
        "Try to get into accounts, companies or data that aren't yours.",
        "Overload the service, copy it with automated tools, or test its security except as the security disclosure page allows.",
        "Send ads or messages that break the Advertising Content Policy or the law.",
        "Give false company, permit or screen details, or list a screen you may not sell.",
        "Interfere with a screen, its player or its play reports.",
      ] },
      { title: "What we may do", text: [
        "If an account breaks this policy, we may remove content, pause screens or ads, or pause the account. We tell you why, unless the law stops us.",
      ] },
    ],
  },
  "/legal/dpa": {
    code: "W-052",
    category: "Legal",
    title: "Data Processing Addendum",
    description:
      "How ORKIVA handles personal data that your company puts into ORKIVA VISION.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "When it applies", text: [
        "This addendum applies when your company puts personal data into ORKIVA VISION, such as the names and emails of your team or people shown in your ads. For that data, your company decides why it is used and ORKIVA processes it for you. For account and sign-in data, ORKIVA is responsible, as the Privacy Notice explains.",
      ] },
      { title: "The laws", text: [
        "We follow the UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data, the Saudi Personal Data Protection Law and Qatar's Law No. 13 of 2016, as they apply to you.",
      ] },
      { title: "What ORKIVA does", items: [
        "Uses the data only to run the service for you and as the law requires.",
        "Keeps it confidential and limits access to the people who need it.",
        "Protects it with hashed passwords, sign-in codes, company walls, roles and an activity log.",
        "Helps you answer requests from people about their data.",
        "Tells you without undue delay if a breach affects it.",
      ] },
      { title: "Providers", text: [
        "We use a hosting provider, an email delivery provider, a payment provider when you pay online, Google Analytics only with consent, and an outside AI provider only if switched on. Each is bound by contract.",
      ] },
      { title: "Where it's kept", text: [
        "In the hosting region chosen when ORKIVA VISION is installed. The version ORKIVA hosts currently runs in Frankfurt, Germany, in the European Union.",
      ] },
      { title: "At the end", text: [
        "When your company's account ends, we delete its personal data within 30 days of a request, except records the law tells us to keep.",
      ] },
    ],
  },
  "/methodology/measurement": {
    code: "W-053",
    category: "Methodology",
    title: "Measurement Methodology",
    description:
      "What ORKIVA VISION measures, what it estimates, and how.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "What is measured", text: [
        "Each screen's player reports every play: which ad, when, and for how long. These reports are the only measured figures on ORKIVA VISION.",
      ] },
      { title: "What is estimated", text: [
        "ORKIVA VISION has no cameras or sensors and doesn't count people. Views are estimates: an average daily audience for the type of venue, such as a mall, a road or a metro station, or a figure the screen owner gives, spread over the screen's hours by usual busy-hour patterns. They are always labelled as estimates.",
      ] },
      { title: "How results are worked out", text: [
        "An ad's estimated views are the screen's estimated audience for the time the ad was on screen. Pacing compares the air time each screen has played with the air time booked.",
      ] },
      { title: "What it is not", text: [
        "View figures are not audited audience measurements. ORKIVA VISION doesn't measure store visits, sales or other outcomes.",
      ] },
    ],
  },
  "/methodology/proof-of-play": {
    code: "W-054",
    category: "Methodology",
    title: "Proof-of-Play Methodology",
    description:
      "How each play is reported and kept, so the record can be checked.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "How plays are reported", text: [
        "Each screen signs in with its own device key and reports each play: which ad, the file's fingerprint, when it played and for how long. A play without a valid approval is recorded as a violation.",
      ] },
      { title: "How the record is kept", text: [
        "Each entry carries a fingerprint (hash) of the entry before it, so changing, removing or reordering a past entry breaks the chain, and the record check shows where.",
      ] },
      { title: "What it is used for", text: [
        "The record shows what each screen reported. It is the basis for results, pacing and refund checks.",
      ] },
    ],
  },
  "/legal/attribution-disclaimer": {
    code: "W-055",
    category: "Methodology",
    title: "Attribution Disclaimer",
    description:
      "What ORKIVA VISION's figures can and can't tell you about outcomes.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "No attribution", text: [
        "ORKIVA VISION reports where and when ads played, and estimated views. It doesn't measure whether people who saw an ad later visited a store, bought something or acted on it.",
      ] },
      { title: "QR codes and links", text: [
        "Where a brand adds a website, scans of each screen's QR code or short link are counted per screen, each phone once every 30 minutes, without personal data. A scan shows interest; it doesn't prove that a sale came from the ad.",
      ] },
      { title: "Using the figures", text: [
        "Treat view figures as estimates, and any outcome you link to a campaign as your own analysis.",
      ] },
    ],
  },
  "/legal/content-policy": {
    code: "W-056",
    category: "Policy",
    title: "Advertising Content Policy",
    description:
      "What ads on ORKIVA VISION may and may not show, and how they are checked.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "The rules that apply", text: [
        "Every ad must follow the law and media rules of the country where the screen is, and the screen owner's own rules.",
      ] },
      { title: "Not allowed", items: [
        "Ads that break the law, or the rules on alcohol, tobacco, vaping, gambling, medicine or finance.",
        "Ads that target children with products that aren't suitable for them.",
        "Ads that offend religion, public morals or the national identity of the country.",
        "Ads that mislead, copy someone else's brand or work without permission, or show someone's image without their consent.",
      ] },
      { title: "How ads are checked", text: [
        "Before an ad is sent, ORKIVA's content check looks for common problems against the country's rules and shows what to fix. The reviewing authority then approves or refuses it. A website behind a QR code on the ad is reviewed with it.",
      ] },
      { title: "After approval", text: [
        "The reviewing authority can pull an approved ad at any time. Connected screens stop it within seconds; others when they reconnect.",
      ] },
    ],
  },
  "/legal/refunds": {
    code: "W-057",
    category: "Legal",
    title: "Refund & Cancellation Policy",
    description:
      "When you can cancel, and how refunds and credits work.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "Before you pay", text: [
        "You can cancel an ad that isn't paid yet, before it starts, at no cost. The screens go back on sale. If your ad is refused, you pay nothing.",
      ] },
      { title: "Paid, not yet started", text: [
        "To cancel a paid ad before it starts, ask for a refund from Bills. The amount still to refund is suggested, and the ORKIVA team approves it.",
      ] },
      { title: "Already running", text: [
        "Once an ad has started, you can ask to stop it. The whole days left on each screen still playing are refunded, with the service fee and VAT on them. Time that already played is not refunded.",
      ] },
      { title: "When a screen didn't play", text: [
        "Ask from Bills and say what went wrong. The team checks that screen's play records: a whole day with no plays is suggested back in full, and a day with under half the usual plays at half. The team decides the amount. You can also pause a weak screen yourself for the rest of the run.",
      ] },
      { title: "Printed billboards", text: [
        "A printed billboard stays up until the end of the booking, so it can't be paused. Ask the ORKIVA team if the poster needs to come down.",
      ] },
      { title: "How refunds are given", text: [
        "An approved refund is issued as a credit note on your invoice, and the ORKIVA team pays it back.",
      ] },
    ],
  },
  "/legal/payments": {
    code: "W-058",
    category: "Legal",
    title: "Payment & Settlement Terms",
    description:
      "How brands pay, how taxes are added, and how screen owners are paid.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "Brands", text: [
        "Each booking is priced in the currency of the screen's country, with the ORKIVA service fee and VAT shown as their own lines. The invoice is made when the ad is approved and must be paid before the ad starts. You pay online through our payment provider where online payment is switched on, or by bank transfer, which the ORKIVA team records.",
      ] },
      { title: "Taxes", text: [
        "VAT is charged as the screen's country requires: 5% in the UAE, 15% in Saudi Arabia, and none in Qatar today.",
      ] },
      { title: "Screen owners", text: [
        "Owners earn the screen price of each paid booking, less the ORKIVA commission shown on the Earnings page, and are paid in the currency their screens earned. Before the first payout, the ORKIVA team checks the company's trade licence or commercial registration once.",
      ] },
      { title: "Payouts", text: [
        "Ask for a payout from Earnings, up to the amount available. The ORKIVA team sends it or tells you why it can't. When a brand gets a refund for days that didn't play, those days come out of the owner's earnings.",
      ] },
      { title: "Cards", text: [
        "We never see or keep full card numbers.",
      ] },
    ],
  },
  "/legal/api-terms": {
    code: "W-059",
    category: "Legal",
    title: "API Terms",
    description:
      "The rules for partners that connect to ORKIVA VISION with an API key.",
    outcomes: sharedLegalOutcomes,
    sections: [
      { title: "Who gets access", text: [
        "API access is for partners that the ORKIVA team gives a key to. Keep your key secret: you're responsible for what is done with it.",
      ] },
      { title: "What it covers", text: [
        "Partners can read the screens on offer and send orders. Every order becomes a normal ad: it goes through the content check and waits for the reviewing authority like any other.",
      ] },
      { title: "Fair use", text: [
        "Don't overload the API, try to reach data that isn't yours, or resell access. We may revoke a key that puts the service or other customers at risk.",
      ] },
    ],
  },
  "/legal/security-disclosure": {
    code: "W-060",
    category: "Security",
    title: "Security Disclosure Policy",
    description:
      "How researchers can report potential vulnerabilities safely and responsibly.",
    outcomes: [
      "Authorized testing scope",
      "Secure reporting channel",
      "Response and safe-harbor principles",
    ],
  },
};

export function PublicCatalogueRoute() {
  const [location] = useLocation();
  const path = location.split("?")[0].replace(/\/$/, "") || "/";
  const surface = publicSurfaces[path];
  if (!surface) return <PublicNotFound />;
  const isLegal = ["Legal", "Policy", "Methodology", "Security"].includes(
    surface.category,
  );
  const VisualIcon = isLegal
    ? FileText
    : surface.category === "Platform"
      ? TerminalSquare
      : surface.category === "Resources"
        ? BookOpen
        : Layers3;
  return (
    <CalmFrame>
      <article className="mx-auto max-w-[720px] px-5 py-16 sm:py-24">
        <p className="text-[13px] text-muted-foreground">{t(surface.category)}</p>
        <h1 className="mt-2 text-[34px] font-semibold leading-tight tracking-[-.02em] text-foreground sm:text-[42px]">
          {t(surface.title)}
        </h1>
        <p className="mt-4 text-[16px] leading-7 text-muted-foreground">
          {t(surface.description)}
        </p>
        {surface.sections ? (
          <div className="mt-10 space-y-8" data-testid="legal-text">
            {surface.sections.map((part) => (
              <section key={part.title}>
                <h2 className="text-[19px] font-semibold tracking-[-.01em] text-foreground">{t(part.title)}</h2>
                {part.text?.map((line) => <p key={line} className="mt-2 text-[15px] leading-7 text-muted-foreground">{t(line)}</p>)}
                {part.items && <ul className="mt-2 list-disc space-y-1.5 ps-5 text-[15px] leading-7 text-muted-foreground">{part.items.map((item) => <li key={item}>{t(item)}</li>)}</ul>}
              </section>
            ))}
            <p className="text-[14px] text-muted-foreground">{t("Last updated")} {t("December 2026")}</p>
          </div>
        ) : surface.cards ? (
          <div className="mt-10" data-testid="product-cards">
            <ul className="grid gap-3 sm:grid-cols-2">
              {surface.cards.map(({ icon: Icon, title, text, href }) => (
                <li key={title} className="rounded-2xl border border-border p-5">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon size={18} aria-hidden />
                  </span>
                  <h2 className="mt-3 text-[16px] font-semibold tracking-[-.01em] text-foreground">{t(title)}</h2>
                  <p className="mt-1 text-[14px] leading-6 text-muted-foreground">{t(text)}</p>
                  {href && (
                    <Link href={lh(href)} className="mt-2 inline-flex items-center gap-1 text-[14px] font-medium text-primary">
                      {t("Learn more")} <ChevronRight size={14} aria-hidden />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
            {surface.note && (
              <p className="mt-6 text-[14px] text-muted-foreground">
                {t(surface.note)}
                {surface.noteLink && <>{t(" ")}<Link href={lh(surface.noteLink.href)} className="font-medium text-primary">{t(surface.noteLink.label)}</Link></>}
              </p>
            )}
          </div>
        ) : (
          <ul className="mt-8 space-y-3">
            {surface.outcomes.map((outcome) => (
              <li
                key={outcome}
                className="flex items-start gap-3 text-[15px] text-foreground"
              >
                <CheckCircle2
                  size={18}
                  className="mt-0.5 shrink-0 text-muted-foreground"
                />
                {t(outcome)}
              </li>
            ))}
          </ul>
        )}
        <div className="mt-10 flex flex-wrap gap-3">
          <Link
            href={lh(surface.cta?.href ?? (isLegal ? "/contact" : "/create-account"))}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-[14px] font-medium text-primary-foreground"
          >
            {t(surface.cta?.label ?? (isLegal ? "Ask a question" : "Get started"))}{t(" ")}
            <ArrowRight size={15} />
          </Link>
          <Link
            href={lh("/")}
            className="inline-flex items-center gap-2 rounded-full border border-border px-5 py-2.5 text-[14px] font-medium text-foreground"
          >
            {t("Back to home")}
          </Link>
        </div>
      </article>
    </CalmFrame>
  );
}

function CalmFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-[1100px] items-center justify-between px-5">
          <Link href={lh("/")} aria-label={t("ORKIVA VISION home")}>
            <BrandMark />
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href={lh("/sign-in")}
              className="rounded-full px-3 py-2 text-[14px] text-muted-foreground hover:text-foreground"
            >
              {t("Sign in")}
            </Link>
            <Link
              href={lh("/create-account")}
              className="rounded-full bg-primary px-4 py-2 text-[14px] font-medium text-primary-foreground"
            >
              {t("Get started")}
            </Link>
          </div>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-[1100px] flex-wrap gap-5 px-5 py-6 text-[13px] text-muted-foreground">
          <Link href={lh("/legal/privacy")}>{t("Privacy")}</Link>
          <Link href={lh("/legal/terms")}>{t("Terms")}</Link>
          <Link href={lh("/legal/security-disclosure")}>{t("Report a problem")}</Link>
          <Link href={lh("/contact")}>{t("Contact")}</Link>
        </div>
      </footer>
    </div>
  );
}

function PublicNotFound() {
  return (
    <CalmFrame>
      <div className="mx-auto max-w-[560px] px-5 py-24 text-center sm:py-32">
        <p className="text-[13px] text-muted-foreground">{t("Page not found")}</p>
        <h1 className="mt-2 text-[32px] font-semibold tracking-[-.02em] text-foreground">
          {t("We couldn't find that page.")}
        </h1>
        <p className="mt-3 text-[16px] leading-7 text-muted-foreground">
          {t("The link may be old or mistyped.")}
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link
            href={lh("/")}
            className="rounded-full bg-primary px-5 py-2.5 text-[14px] font-medium text-primary-foreground"
          >
            {t("Go to home")}
          </Link>
          <Link
            href={lh("/sign-in")}
            className="rounded-full border border-border px-5 py-2.5 text-[14px] font-medium text-foreground"
          >
            {t("Sign in")}
          </Link>
        </div>
      </div>
    </CalmFrame>
  );
}
