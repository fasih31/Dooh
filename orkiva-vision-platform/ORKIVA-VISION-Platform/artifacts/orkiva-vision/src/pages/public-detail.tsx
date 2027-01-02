import { JoinLink } from "@/components/join-link";
import { basePath, lh, t, tf } from "@/lib/site-lang";
import {
  ArrowRight,
  Building2,
  ChevronRight,
  CloudSun,
  CreditCard,
  FileCheck2,
  Gauge,
  KeyRound,
  Landmark,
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
import { Link, Redirect, useLocation } from "wouter";
import { CompanyBlock } from "@/components/legal-details";
import { SITE_COUNTRY } from "@/lib/site-country";
import { PublicFrame } from "@/pages/premium-public";

type PublicSurface = {
  category: string;
  title: string;
  description: string;
  /** The full text of a legal or methodology page: headed parts, each with paragraphs or a list. */
  sections?: Array<{ title: string; text?: string[]; items?: string[]; link?: { label: string; href: string } }>;
  /** A product page: what is built today, one short card each. Only things that exist. */
  cards?: Array<{ icon: LucideIcon; title: string; text: string; href?: string }>;
  /** The main button, when it isn't Get started. */
  cta?: { label: string; href: string };
  /** A quiet line under the cards, with an optional link. */
  note?: string;
  noteLink?: { label: string; href: string };
};

export const publicSurfaces: Record<string, PublicSurface> = {
  "/product/ai": {
    category: "Product",
    title: "Smart help. People decide.",
    description:
      "ORKIVA VISION suggests screens, prices and fixes, and a person decides. Today these features use fixed rules and the platform's own data. No outside AI service is switched on.",
    cards: [
      { icon: Sparkles, title: "Campaign planner", text: "Describe your ad in a sentence or two. You get three screen plans, most reach, best fit and lowest cost, with the spend on each screen." },
      { icon: PenLine, title: "Words for your ad", text: "Suggested words for your ad, and a check that people can read them from where they stand." },
      { icon: ListChecks, title: "Content check", text: "Before you send, your ad is checked against the content rules of the screen's country, and you see what to fix." },
      { icon: ScanText, title: "Reads permits", text: "Reads the number and expiry date from a permit or licence, for a person to confirm." },
      { icon: Tag, title: "Suggested prices", text: "Suggests a daily price from similar checked screens, and prices by hour of the day. The owner sets the final price." },
      { icon: CloudSun, title: "Moments", text: "Turns a sentence like \"play at iftar\" into a rule the screen follows. Prayer and iftar times are worked out for each city. Weather and match rules are offered only where live data is connected." },
      { icon: ShieldCheck, title: "A record of every answer", text: "Each suggestion is kept with a note of how it was made. If an outside AI service is ever offered, each company can keep it off." },
    ],
    note: "Nothing is booked, approved, paid or published on its own. A person always decides.",
    noteLink: { label: "Terms for smart features", href: "/legal/ai-usage" },
  },
  "/integrations": {
    category: "Platform",
    title: "Integrations",
    description:
      "What ORKIVA VISION connects to today. Each connection is switched on by whoever runs the platform, and stays off until it is set up.",
    cards: [
      { icon: Monitor, title: "Screens", text: "Each screen runs the ORKIVA VISION player in a web browser with its own device key. It gets approved ads, reports each play, and receives pulls and emergency messages over a live connection." },
      { icon: TerminalSquare, title: "Partner API", text: "Programmatic partners read the screens on offer and send orders with a key from the ORKIVA team.", href: "/developers" },
      { icon: CreditCard, title: "Payments", text: "Brands pay by bank transfer, which the ORKIVA team records, and by card where card payment is available." },
      { icon: Receipt, title: "E-invoices", text: "Every invoice is numbered, chained and kept as an XML file in ZATCA's format for Saudi Arabia and PINT AE for the UAE. Sending them on to ZATCA or a UAE service provider needs the business's own credentials." },
      { icon: Mail, title: "Email", text: "Sign-up, approval, bill and support emails go out through your own email server." },
      { icon: KeyRound, title: "Company sign-in", text: "People can sign in through Microsoft Entra ID or another OpenID Connect sign-in server, where it is set up." },
      { icon: CloudSun, title: "Weather for moments", text: "Moments can use live weather from Open-Meteo, or a weather service inside your own network. Other readings are entered by an operator." },
      { icon: Sparkles, title: "Smart features", text: "Planning, checks and price suggestions run on the platform with fixed rules. No outside AI service is connected today.", href: "/product/ai" },
    ],
    cta: { label: "Talk to us", href: "/contact" },
  },
  "/developers": {
    category: "Platform",
    title: "Partner API",
    description:
      "A small API for programmatic partners, such as DSPs and exchanges: read the screens on offer and send orders.",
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
  "/partners": {
    category: "Partners",
    title: "Work with ORKIVA VISION",
    description:
      "The ways to work with us today.",
    cards: [
      { icon: TerminalSquare, title: "Programmatic partners", text: "DSPs and exchanges can sell screens through the partner API, with a key from the ORKIVA team.", href: "/developers" },
      { icon: Building2, title: "Screen owners", text: "List your screens, set a daily price and get paid after each booking.", href: "/solutions/publishers" },
      { icon: Users, title: "Agencies", text: "Book screens for all your clients from one login.", href: "/solutions/agencies" },
      { icon: Landmark, title: "Government offices", text: "See how an authority could check screen permits and ads, and ask us for a briefing.", href: "/government" },
    ],
    cta: { label: "Talk to us", href: "/contact" },
  },
  "/legal/advertiser-terms": {
    category: "Legal",
    title: "Advertiser Terms",
    description:
      "What brands and agencies agree to when they book screens on ORKIVA VISION.",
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
        "Results show the plays and air time each screen reported. View figures are estimates, unless the screen owner sends counts from its own people counter. The Measurement Methodology explains how they are worked out.",
      ] },
      { title: "Agencies", text: [
        "An agency books for its clients. It is responsible for having their permission and for paying, unless a signed contract says otherwise.",
      ] },
    ],
  },
  "/legal/publisher-terms": {
    category: "Legal",
    title: "Publisher Terms",
    description:
      "What screen owners agree to when they list screens on ORKIVA VISION.",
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
    category: "Legal",
    title: "Marketplace Terms",
    description:
      "How booking, approval and disputes work between brands, screen owners and ORKIVA.",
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
        "If something goes wrong with a booking, ask for a refund from Bills, or write to us from Help. The ORKIVA team looks at the play records and the booking and decides on any credit or refund. The Terms of Service section on law and disputes applies.",
      ] },
    ],
  },
  "/legal/payments": {
    category: "Legal",
    title: "Payment & Settlement Terms",
    description:
      "How brands pay, how taxes are added, and how screen owners are paid.",
    sections: [
      { title: "Brands", text: [
        "Each booking is priced in the currency of the screen's country, with the ORKIVA service fee and VAT shown as their own lines. The invoice is made when the ad is approved and must be paid before the ad starts. You pay by bank transfer, which the ORKIVA team records, or by card where card payment is available.",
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
  "/legal/refunds": {
    category: "Legal",
    title: "Refund & Cancellation Policy",
    description:
      "When you can cancel, and how refunds and credits work.",
    sections: [
      { title: "Before you pay", text: [
        "You can cancel an ad that isn't paid yet, before it starts, at no cost. The screens go back on sale. If your ad is refused, you pay nothing.",
      ] },
      { title: "Paid, not yet started", text: [
        "To cancel a paid ad before it starts, ask for a refund from Bills. You get back everything you paid, once the ORKIVA team approves it.",
      ] },
      { title: "Already running", text: [
        "Once an ad has started, ask from Bills to stop it. You get back the whole days not played on each screen, with the service fee and VAT on them. Days that already played are not refunded.",
      ] },
      { title: "When a screen didn't play", text: [
        "Ask from Bills and say what went wrong. The team checks that screen's play records: a whole day with no plays is suggested back in full, and a day with under half the usual plays at half. The team decides the amount. You can also pause a weak screen yourself for the rest of the run.",
      ] },
      { title: "Printed billboards", text: [
        "A printed billboard stays up until the end of the booking, so it can't be paused. Ask the ORKIVA team if the poster needs to come down.",
      ] },
      { link: { label: "How to complain", href: "/legal/complaints" }, title: "How refunds are given", text: [
        "An approved refund is issued as a credit note on your invoice, and the ORKIVA team pays it back the way you paid.",
        "Not happy with the answer? See how to complain.",
      ] },
    ],
  },
  "/legal/complaints": {
    category: "Legal",
    title: "How to complain",
    description:
      "Tell us when something went wrong. We answer within 3 working days.",
    sections: [
      { title: "1. Tell us", text: [
        "If you have an account, open Help and write what happened, with the ad, screen or bill it is about. Without an account, use the contact page and choose Complaint.",
      ], link: { label: "Contact page", href: "/contact?topic=complaint" } },
      { title: "2. We reply within 3 working days", text: [
        "A person on the ORKIVA team looks into it and replies within 3 working days with an answer, or with what we still need to check and when you will hear from us.",
      ] },
      { title: "3. If you are not happy with the answer", text: [
        "Reply and ask for a review. A senior member of the ORKIVA team looks at it again and sends you our final answer in writing.",
      ] },
      { title: "4. Outside ORKIVA", text: [
        "You can also take a complaint to the consumer protection or data protection authority in your country. Nothing here limits your rights under the law.",
      ] },
    ],
  },
  "/legal/content-policy": {
    category: "Policy",
    title: "Advertising Content Policy",
    description:
      "What ads on ORKIVA VISION may and may not show, and how they are checked.",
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
  "/legal/acceptable-use": {
    category: "Legal",
    title: "Acceptable Use Policy",
    description:
      "What isn't allowed on ORKIVA VISION, and what we do about it.",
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
  "/legal/ai-usage": {
    category: "Legal",
    title: "Terms for smart features and AI",
    description:
      "What the planner, checks and suggestions do, how they work, and who decides.",
    sections: [
      { title: "What they do", text: [
        "These features suggest screens, prices, ad wording and fixes, and answer questions from the guides. They can be wrong.",
      ] },
      { title: "A person decides", text: [
        "Nothing is booked, approved, paid or published by them alone. Check a suggestion before you use it.",
      ] },
      { title: "Where it runs", text: [
        "Today these features use fixed rules and the platform's own data. No outside AI service is switched on. If ORKIVA switches one on later, we say so here, and email addresses and phone numbers are removed before a brief is sent, and every answer is checked before it is used.",
      ] },
      { title: "What you may not do", text: [
        "Don't use these features to make content that breaks the Advertising Content Policy, to get at other companies' data, or to get around the platform's checks.",
      ] },
      { title: "Records", text: [
        "Each answer is kept with a note of which feature made it and how, so it can be checked later.",
      ] },
    ],
  },
  "/legal/api-terms": {
    category: "Legal",
    title: "API Terms",
    description:
      "The rules for partners that connect to ORKIVA VISION with an API key.",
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
  "/legal/dpa": {
    category: "Legal",
    title: "Data Processing Addendum",
    description:
      "How ORKIVA handles personal data that your company puts into ORKIVA VISION.",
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
        "We use a hosting provider. We also use an email delivery provider once our emails are switched on, a payment provider where card payment is available, Google Analytics only with consent, and an outside AI provider only if ORKIVA switches one on. Each may use the data only to provide that service, under its agreement with us.",
      ] },
      { title: "Where it's kept", text: [
        "In the hosting region chosen when ORKIVA VISION is installed. For the version ORKIVA hosts, the Privacy Notice says where its data is kept.",
      ] },
      { title: "At the end", text: [
        "When your company's account ends, we delete its personal data within 30 days of a request, except records the law tells us to keep.",
      ] },
    ],
  },
  "/methodology/measurement": {
    category: "Methodology",
    title: "Measurement Methodology",
    description:
      "What ORKIVA VISION measures, what it estimates, and how.",
    sections: [
      { title: "What is measured", text: [
        "Each screen's player reports every play: which ad, when, and for how long. These reports, and people counts from a screen owner's own counter, are the only measured figures on ORKIVA VISION.",
      ] },
      { title: "What is estimated", text: [
        "ORKIVA supplies no cameras. A screen owner may send daily people counts from its own counter: totals only, no images or personal data. Without such a count, views are estimates: an average daily audience for the type of venue, such as a mall, a road or a metro station, or a figure the screen owner gives, spread over the screen's hours by usual busy-hour patterns. Each figure says where it comes from: an estimate, the owner's own figure or the owner's people counter.",
      ] },
      { title: "How results are worked out", text: [
        "An ad's estimated views are the screen's daily audience figure for the time the ad was on screen. Pacing compares the air time each screen has played with the air time booked.",
      ] },
      { title: "What it is not", text: [
        "View figures are not audited audience measurements. ORKIVA VISION doesn't measure store visits, sales or other outcomes.",
      ] },
    ],
  },
  "/methodology/proof-of-play": {
    category: "Methodology",
    title: "Proof-of-Play Methodology",
    description:
      "How each play is reported and kept, so the record can be checked.",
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
    category: "Methodology",
    title: "Attribution Disclaimer",
    description:
      "What ORKIVA VISION's figures can and can't tell you about outcomes.",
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
  "/accessibility": {
    category: "Help",
    title: "Accessibility",
    description:
      "We want everyone to be able to use ORKIVA VISION. This page says what helps today and how to tell us when something gets in your way.",
    sections: [
      { title: "What helps today", items: [
        "The website and the app work in English and Arabic, on a phone and on a computer.",
        "You can use the keyboard, and the part you are on shows a clear outline.",
        "Pause motion stops the moving pictures on the website. If your device asks for less motion, they don't move at all.",
        "Light and dark looks, and text that can be made larger in the browser.",
        "Form fields have labels, and problems are said in words, not only in colour.",
      ] },
      { title: "What we are still working on", text: [
        "We aim for the Web Content Accessibility Guidelines (WCAG) 2.2, level AA. We check the pages ourselves and have not had an outside audit yet. Maps and some older tables can be hard to use with a screen reader: the same screens are also shown as a list.",
      ] },
      { title: "Tell us", text: [
        "If something is hard to use, or you need information in another form, write to us and say which page it is. We reply within 3 working days.",
      ], link: { label: "Contact us about accessibility", href: "/contact?topic=accessibility" } },
    ],
  },
};

/** Every policy and method page, in the order people look for them. Each address is one in App.tsx or above. */
const POLICY_GROUPS: Array<{ title: string; pages: Array<[label: string, href: string, line: string]> }> = [
  { title: "Using ORKIVA VISION", pages: [
    ["Terms of Service", "/legal/terms", "The agreement for everyone with an account."],
    ["Advertiser Terms", "/legal/advertiser-terms", "For brands and agencies that book screens."],
    ["Publisher Terms", "/legal/publisher-terms", "For screen owners that list screens."],
    ["Marketplace Terms", "/legal/marketplace-terms", "How booking, approval and disputes work."],
    ["Acceptable Use Policy", "/legal/acceptable-use", "What isn't allowed, and what we do about it."],
    ["API Terms", "/legal/api-terms", "For partners that connect with a key."],
  ] },
  { title: "Ads, money and complaints", pages: [
    ["Advertising Content Policy", "/legal/content-policy", "What ads may and may not show."],
    ["Payment & Settlement Terms", "/legal/payments", "How brands pay and screen owners are paid."],
    ["Refund & Cancellation Policy", "/legal/refunds", "When you can cancel and what you get back."],
    ["How to complain", "/legal/complaints", "Who to tell, and when we answer."],
  ] },
  { title: "Your data and security", pages: [
    ["Privacy Notice", "/legal/privacy", "What we keep, why, and your rights."],
    ["Cookies", "/legal/cookies", "What we store on your device."],
    ["Data Processing Addendum", "/legal/dpa", "Personal data your company puts in."],
    ["Terms for smart features and AI", "/legal/ai-usage", "What suggestions do and who decides."],
    ["Report a security problem", "/legal/security-disclosure", "How to report a weakness safely."],
  ] },
  { title: "How we measure", pages: [
    ["Measurement Methodology", "/methodology/measurement", "What is measured and what is estimated."],
    ["Proof-of-Play Methodology", "/methodology/proof-of-play", "How each play is reported and kept."],
    ["Attribution Disclaimer", "/legal/attribution-disclaimer", "What the figures can't tell you."],
  ] },
  { title: "Access", pages: [
    ["Accessibility", "/accessibility", "What helps today and how to tell us."],
  ] },
];

/** Addresses of pages that no longer exist, and the page that answers the same need today. */
const MOVED: Record<string, string> = {
  "/product/marketplace": "/marketplace",
  "/product/asset-passport": "/marketplace",
  "/product/campaign-autopilot": "/product/ai",
  "/product/publisher-autopilot": "/product/ai",
  "/product/creative-intelligence": "/product/ai",
  "/product/dynamic-pricing": "/solutions/publishers",
  "/product/edge": "/integrations",
  "/solutions": "/product",
  "/solutions/smb": "/solutions/advertisers",
  "/solutions/brands": "/solutions/advertisers",
  "/solutions/venue-owners": "/solutions/publishers",
  "/solutions/government": SITE_COUNTRY === "SA" ? "/government/saudi" : "/government/uae",
  "/book-demo": "/contact?topic=demo",
  "/become-a-publisher": "/create-account?as=publisher",
  "/list-assets": "/solutions/publishers",
  "/resources": "/guides",
  "/blog": "/guides",
  "/help": "/support",
  "/about": "/product",
  "/contact-us": "/contact",
  "/policies": "/legal",
};

/** Whether a path (without /ar) is one of the public pages in this file, for the page title and search engines. */
export function isCataloguePath(path: string): boolean {
  return path === "/legal" || Object.prototype.hasOwnProperty.call(publicSurfaces, path);
}

export function PublicCatalogueRoute() {
  const [location] = useLocation();
  // /ar/legal/refunds is the Arabic version of /legal/refunds.
  const path = basePath(location.split("?")[0].replace(/\/$/, "") || "/");
  const moved = Object.prototype.hasOwnProperty.call(MOVED, path) ? MOVED[path] : undefined;
  if (moved) return <Redirect to={lh(moved)} replace />;
  if (path === "/legal") return <PoliciesPage />;
  const surface = isCataloguePath(path) ? publicSurfaces[path] : undefined;
  if (!surface) return <PublicNotFound />;
  const isLegal = ["Legal", "Policy", "Methodology"].includes(
    surface.category,
  );
  return (
    <CalmFrame page={path === "/accessibility" ? "accessibility" : undefined} seo={{ title: surface.title, description: surface.description }}>
      <article className="mx-auto max-w-[720px] px-5 py-16 sm:py-24">
        <p className="text-[13px] text-muted-foreground">{t(surface.category)}</p>
        <h1 className="mt-2 text-[32px] font-semibold leading-tight tracking-[-.02em] text-foreground sm:text-[42px]">
          {t(surface.title)}
        </h1>
        <p className="mt-4 text-[16px] leading-7 text-muted-foreground">
          {t(surface.description)}
        </p>
        {surface.sections ? (
          <div className="mt-10 space-y-8" data-testid="legal-text">
            {surface.sections.map((part) => (
              <section key={part.title}>
                <h2 className="text-[20px] font-semibold tracking-[-.01em] text-foreground">{t(part.title)}</h2>
                {part.text?.map((line) => <p key={line} className="mt-2 text-[15px] leading-7 text-muted-foreground">{t(line)}</p>)}
                {part.items && <ul className="mt-2 list-disc space-y-1.5 ps-5 text-[15px] leading-7 text-muted-foreground">{part.items.map((item) => <li key={item}>{t(item)}</li>)}</ul>}
                {part.link && <p className="mt-1"><Link href={lh(part.link.href)} className="inline-flex min-h-11 items-center gap-1 text-[15px] font-medium text-primary underline underline-offset-4">{t(part.link.label)}</Link></p>}
              </section>
            ))}
            <p className="text-[14px] text-muted-foreground">{t("Last updated")} {t("January 2027")}</p>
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
                    <Link href={lh(href)} className="mt-1 inline-flex min-h-11 items-center gap-1 text-[14px] font-medium text-primary">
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
        ) : null}
        <div className="mt-10 flex flex-wrap gap-3">
          <JoinLink
            to={surface.cta?.href ?? (isLegal ? "/contact" : "/create-account")}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-[14px] font-medium text-primary-foreground"
          >
            {t(surface.cta?.label ?? (isLegal ? "Ask a question" : "Get started"))}{t(" ")}
            <ArrowRight size={15} />
          </JoinLink>
          <Link
            href={lh("/")}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-5 py-2.5 text-[14px] font-medium text-foreground"
          >
            {t("Back to home")}
          </Link>
          {isLegal && (
            <Link href={lh("/legal")} className="inline-flex min-h-11 items-center px-2 text-[14px] font-medium text-foreground underline underline-offset-4">
              {t("All policies")}
            </Link>
          )}
        </div>
      </article>
    </CalmFrame>
  );
}

/** /legal: every policy in one list. */
function PoliciesPage() {
  return (
    <CalmFrame page="policies" seo={{ title: "All policies", description: "Every ORKIVA VISION policy in one place." }}>
      <article className="mx-auto max-w-[820px] px-5 py-16 sm:py-24">
        <h1 className="text-[32px] font-semibold leading-tight tracking-[-.02em] text-foreground sm:text-[42px]">{t("All policies")}</h1>
        <p className="mt-4 text-[16px] leading-7 text-muted-foreground">{t("Every policy in one place, in plain words.")}</p>
        {POLICY_GROUPS.map((group) => (
          <section key={group.title} className="mt-10">
            <h2 className="text-[20px] font-semibold tracking-[-.01em] text-foreground">{t(group.title)}</h2>
            <ul className="mt-3 grid gap-x-8 sm:grid-cols-2">
              {group.pages.map(([label, href, line]) => (
                <li key={href} className="border-b border-border">
                  <Link href={lh(href)} className="flex min-h-[64px] flex-col justify-center py-3">
                    <span className="text-[16px] font-medium text-foreground underline underline-offset-4">{t(label)}</span>
                    <span className="mt-1 text-[14px] leading-5 text-muted-foreground">{t(line)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="mt-10 text-[14px] leading-6 text-muted-foreground">{t("These policies are published in English and Arabic. If the two differ, the Arabic version applies where the law of the screen's country requires it, and the English version applies otherwise.")}</p>
        <CompanyBlock className="mt-6" />
      </article>
    </CalmFrame>
  );
}

/** The catalogue pages and "not found" use the same header, footer, cookie note and help chat as the rest of the website. */
function CalmFrame({ children, seo, page }: { children: React.ReactNode; seo: { title: string; description: string }; page?: "policies" | "accessibility" }) {
  return (
    <PublicFrame page={page ?? "home"} seo={page ? undefined : seo}>
      <div className="pd-calm">{children}</div>
    </PublicFrame>
  );
}

function PublicNotFound() {
  return (
    <CalmFrame seo={{ title: "Page not found", description: "The link may be old or mistyped." }}>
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
            className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-[14px] font-medium text-primary-foreground"
          >
            {t("Go to home")}
          </Link>
          <Link
            href={lh("/sign-in")}
            className="inline-flex min-h-11 items-center rounded-full border border-border px-5 text-[14px] font-medium text-foreground"
          >
            {t("Sign in")}
          </Link>
        </div>
      </div>
    </CalmFrame>
  );
}
