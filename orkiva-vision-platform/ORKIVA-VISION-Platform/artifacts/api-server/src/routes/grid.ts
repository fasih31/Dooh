import { Router, type IRouter } from "express";
import { publicMarketScreens } from "../marketplace/commerce";
import { builtInAreaArabic, matchesPlace } from "../marketplace/place-names";
import {
  ApplyRecommendationParams,
  CreateCampaignBody,
  GetAssetParams,
  GetCampaignParams,
  ListAssetsQueryParams,
  PauseCampaignParams,
  GetGridOverviewResponse,
  ListCampaignsResponse,
  ListRecommendationsResponse,
  ListAssetsResponse,
  ListActivityResponse,
} from "@workspace/api-zod";
import {
  requireRoles,
  requireSession,
  type SessionClaims,
} from "../auth/session";
import { logger } from "../lib/logger";
import { databaseConfigured } from "@workspace/db";
import {
  createCampaign as createStoredCampaign,
  getCampaign as getStoredCampaign,
  getInventorySite,
  listCampaigns as listStoredCampaigns,
  listInventorySites,
  listLiveSites,
  listPublicSites,
  toggleCampaignPause,
  campaignJourney,
  transitionCampaign,
  type JourneyAction,
} from "../persistence/grid-repository";

type Campaign = typeof ListCampaignsResponse extends { _output: infer T }
  ? T extends Array<infer U>
    ? U
    : never
  : never;

type CampaignRecord = Campaign & {
  organizationId: string;
  agencyOrganizationId?: string;
  publisherOrganizationIds?: string[];
};

const campaigns: CampaignRecord[] = [
  {
    id: "cmp-marina",
    name: "Dubai Marina store visits",
    objective: "Store visits",
    status: "Live",
    budget: 30000,
    spent: 18420,
    progress: 61,
    market: "Dubai Marina / JLT",
    reach: 148200,
    startDate: "12 Aug 2026",
    endDate: "02 Sep 2026",
    assets: 24,
    evidence: "Verified",
    organizationId: "org-northstar",
    agencyOrganizationId: "org-atlas",
    publisherOrganizationIds: ["org-marina"],
  },
  {
    id: "cmp-launch",
    name: "Ramadan launch network",
    objective: "Reach",
    status: "Scheduled",
    budget: 48000,
    spent: 0,
    progress: 0,
    market: "Downtown Dubai",
    reach: 320000,
    startDate: "01 Sep 2026",
    endDate: "30 Sep 2026",
    assets: 42,
    evidence: "Pending",
    organizationId: "org-northstar",
    agencyOrganizationId: "org-atlas",
    publisherOrganizationIds: ["org-marina", "org-downtown"],
  },
  {
    id: "cmp-fitness",
    name: "Pulse fitness membership",
    objective: "Conversions",
    status: "Paused",
    budget: 12000,
    spent: 8900,
    progress: 74,
    market: "Business Bay",
    reach: 76400,
    startDate: "04 Aug 2026",
    endDate: "28 Aug 2026",
    assets: 12,
    evidence: "Delayed",
    organizationId: "org-northstar",
    agencyOrganizationId: "org-atlas",
    publisherOrganizationIds: ["org-towergrid"],
  },
  {
    id: "cmp-harbor-local",
    name: "Harbor Coffee neighborhood launch",
    objective: "Store visits",
    status: "Live",
    budget: 6800,
    spent: 2410,
    progress: 35,
    market: "Jumeirah / Al Wasl",
    reach: 38900,
    startDate: "20 Aug 2026",
    endDate: "10 Sep 2026",
    assets: 8,
    evidence: "Verified",
    organizationId: "org-harbor-coffee",
    agencyOrganizationId: "org-atlas",
    publisherOrganizationIds: ["org-assembly-house"],
  },
  {
    id: "cmp-meridian-airport",
    name: "Meridian regional arrivals",
    objective: "Reach",
    status: "Scheduled",
    budget: 92000,
    spent: 0,
    progress: 0,
    market: "DXB / Downtown",
    reach: 810000,
    startDate: "05 Sep 2026",
    endDate: "05 Oct 2026",
    assets: 64,
    evidence: "Pending",
    organizationId: "org-meridian",
    agencyOrganizationId: "org-atlas",
    publisherOrganizationIds: ["org-downtown"],
  },
  {
    id: "cmp-meridian-retail",
    name: "Meridian premium retail network",
    objective: "Awareness",
    status: "Draft",
    budget: 125000,
    spent: 0,
    progress: 0,
    market: "UAE national",
    reach: 1200000,
    startDate: "Not scheduled",
    endDate: "Not scheduled",
    assets: 0,
    evidence: "Pending",
    organizationId: "org-meridian",
    agencyOrganizationId: "org-atlas",
  },
];
const MAX_REFERENCE_CAMPAIGNS = 2_000;
const UNSAFE_CAMPAIGN_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

function normalizedCampaignText(value: string): string | null {
  if (UNSAFE_CAMPAIGN_TEXT.test(value)) return null;
  return value.normalize("NFKC").trim();
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** Plain words for a campaign's stored status, for messages people read. */
const CAMPAIGN_STATUS_WORDS: Record<string, string> = {
  draft: "a draft",
  pending_approval: "waiting for approval",
  approved: "approved",
  reserved: "scheduled",
  live: "live",
  paused: "paused",
  completed: "completed",
  cancelled: "cancelled",
};

const recommendations = [
  {
    id: "rec-daypart",
    title: "Shift 12% into evening footfall",
    description:
      "Marina screens are outperforming after 18:00. Reallocate budget to the highest-intent window.",
    impact: "+18% estimated store visits",
    confidence: 92,
    category: "Optimization",
    status: "Ready to apply",
    createdAt: "8 min ago",
  },
  {
    id: "rec-asset",
    title: "Add 3 verified venue screens",
    description:
      "A tighter radius around your priority locations adds coverage without increasing frequency.",
    impact: "+24.6k estimated reach",
    confidence: 87,
    category: "Inventory",
    status: "Ready to apply",
    createdAt: "32 min ago",
  },
  {
    id: "rec-creative",
    title: "Approve Arabic variant for rotation",
    description:
      "The bilingual creative cleared AI pre-check and is ready for publisher review.",
    impact: "Improves local relevance",
    confidence: 96,
    category: "Creative",
    status: "Needs approval",
    createdAt: "1 hr ago",
  },
];

const recommendationStatusByOrganization = new Map<
  string,
  Map<string, string>
>();

function isInternalSession(session: SessionClaims): boolean {
  return session.organizationId === "org-orkiva";
}

function canSeeCampaign(
  session: SessionClaims,
  campaign: CampaignRecord,
): boolean {
  if (isInternalSession(session)) return true;
  if (session.portal === "agency") {
    return (
      campaign.agencyOrganizationId === session.organizationId ||
      campaign.organizationId === session.organizationId
    );
  }
  if (session.portal === "publisher") {
    return (
      campaign.publisherOrganizationIds?.includes(session.organizationId) ??
      false
    );
  }
  return campaign.organizationId === session.organizationId;
}

function visibleCampaigns(session: SessionClaims): CampaignRecord[] {
  return campaigns.filter((campaign) => canSeeCampaign(session, campaign));
}

function publicCampaign(campaign: CampaignRecord): Campaign {
  const {
    organizationId: _organizationId,
    agencyOrganizationId: _agencyOrganizationId,
    publisherOrganizationIds: _publisherOrganizationIds,
    ...publicRecord
  } = campaign;
  return publicRecord;
}

function scopedRecommendations(
  session: SessionClaims,
  campaignScope: CampaignRecord[],
) {
  if (campaignScope.length === 0) return [];
  const primary = campaignScope[0]!;
  const statuses = recommendationStatusByOrganization.get(
    session.organizationId,
  );
  const scoped = [
    {
      ...recommendations[0]!,
      title: `Review pacing for ${primary.name}`,
      description: `${primary.name} is ${primary.progress}% through its current delivery plan in ${primary.market}. Review pacing before changing spend.`,
      impact: `${primary.progress}% delivered`,
    },
    {
      ...recommendations[1]!,
      title: `Strengthen verified coverage in ${primary.market}`,
      description: `${primary.assets} ${plural(primary.assets, "assigned screen is", "assigned screens are")} currently visible in this campaign scope. Any inventory change remains subject to fit and approval policy.`,
      impact: `${primary.assets} ${plural(primary.assets, "scoped screen", "scoped screens")}`,
    },
    {
      ...recommendations[2]!,
      title:
        primary.evidence === "Verified"
          ? "Protect the verified evidence chain"
          : "Close the campaign evidence gap",
      description: `${primary.name} currently reports evidence as ${primary.evidence}. Review its declared methodology before activation or optimization.`,
      impact: `${primary.evidence} evidence`,
    },
  ];
  return scoped.map((recommendation) => ({
    ...recommendation,
    status: statuses?.get(recommendation.id) ?? recommendation.status,
  }));
}

function scopedActivity(
  session: SessionClaims,
  campaignScope: CampaignRecord[],
) {
  if (campaignScope.length === 0) return [];
  const primary = campaignScope[0]!;
  return [
    {
      id: `act-evidence-${session.organizationId}`,
      type: "evidence",
      title: "Playback evidence reconciled",
      detail: `${primary.assets} ${plural(primary.assets, "screen", "screens")} · ${primary.name}`,
      time: "8 min ago",
      status: "success",
    },
    {
      id: `act-ai-${session.organizationId}`,
      type: "ai",
      title: "Optimization recommendation ready",
      detail: "Inventory and daypart signals are ready for review",
      time: "18 min ago",
      status: "ai",
    },
    {
      id: `act-booking-${session.organizationId}`,
      type: "booking",
      title: "Campaign workspace synchronized",
      detail: `${campaignScope.length} ${plural(campaignScope.length, "visible campaign", "visible campaigns")} in your organization scope`,
      time: "41 min ago",
      status: "success",
    },
  ];
}

const assets = [
  {
    id: "asset-001",
    name: "Marina Promenade — North",
    venue: "The Beach JBR",
    location: "Dubai Marina",
    category: "Retail / Outdoor",
    imageUrl: "/images/orkiva-grid-city-network-v1.jpg",
    status: "Live",
    score: 94,
    uptime: 99.8,
    footfall: 18400,
    cpm: 31,
    orientation: "Landscape",
    resolution: "1920 × 1080",
    verified: true,
    capabilities: ["Proof-of-play", "QR", "Audience", "Edge connected"],
  },
  {
    id: "asset-002",
    name: "Business Bay Tower 04",
    venue: "Executive Towers",
    location: "Business Bay",
    category: "Office / Indoor",
    imageUrl: "/images/orkiva-grid-city-network-v1.jpg",
    status: "Live",
    score: 89,
    uptime: 99.2,
    footfall: 12700,
    cpm: 24,
    orientation: "Portrait",
    resolution: "1080 × 1920",
    verified: true,
    capabilities: ["Proof-of-play", "NFC", "CMS connected"],
  },
  {
    id: "asset-003",
    name: "Downtown Arrival Loop",
    venue: "Dubai Mall — Cinema",
    location: "Downtown Dubai",
    category: "Entertainment",
    imageUrl: "/images/orkiva-grid-city-network-v1.jpg",
    status: "Available",
    score: 91,
    uptime: 98.9,
    footfall: 26300,
    cpm: 38,
    orientation: "Landscape",
    resolution: "3840 × 2160",
    verified: true,
    capabilities: ["Proof-of-play", "QR", "WebAR", "Premium"],
  },
  {
    id: "asset-004",
    name: "JLT Fitness Cluster",
    venue: "Warehouse Gym",
    location: "JLT",
    category: "Fitness",
    imageUrl: "/images/orkiva-grid-city-network-v1.jpg",
    status: "Available",
    score: 86,
    uptime: 99.6,
    footfall: 9100,
    cpm: 19,
    orientation: "Portrait",
    resolution: "1080 × 1920",
    verified: true,
    capabilities: ["Proof-of-play", "Audience"],
  },
];


const dubaiExpansion = [
  ["asset-005", "Al Wasl Boulevard Screen", "City Walk", "Al Wasl", "Retail / Outdoor"], ["asset-006", "Palm Gateway Totem", "Nakheel Mall", "Palm Jumeirah", "Luxury / Outdoor"], ["asset-007", "DIFC Gate Portrait", "Gate Avenue", "DIFC", "Office / Indoor"], ["asset-008", "Alserkal District Wall", "Alserkal Avenue", "Al Quoz", "Culture / Outdoor"], ["asset-009", "Dubai Hills Arrival", "Dubai Hills Mall", "Dubai Hills", "Retail / Outdoor"], ["asset-010", "Mirdif Community Loop", "City Centre Mirdif", "Mirdif", "Retail / Indoor"], ["asset-011", "Deira Creekside Board", "Al Seef", "Deira", "Hospitality / Outdoor"], ["asset-012", "Jumeirah Beach Club", "Kite Beach", "Jumeirah", "Lifestyle / Outdoor"], ["asset-013", "Dubai Silicon Oasis Hub", "Cedre Villas", "Silicon Oasis", "Community / Outdoor"], ["asset-014", "Expo City Mobility", "Expo City Dubai", "Expo City", "Transit / Outdoor"], ["asset-015", "Al Barsha Metro Link", "Mall of the Emirates", "Al Barsha", "Transit / Indoor"], ["asset-016", "Creek Harbour Horizon", "Dubai Creek Harbour", "Creek Harbour", "Residential / Outdoor"],
  ["asset-017", "Design District Canvas", "Dubai Design District", "Dubai Design District", "Culture / Outdoor"], ["asset-018", "City Walk Atrium Network", "City Walk", "City Walk", "Retail / Indoor"], ["asset-019", "JBR Beach Arrival", "The Walk JBR", "JBR", "Hospitality / Outdoor"], ["asset-020", "Dubai South Business Link", "Dubai South Business Park", "Dubai South", "Office / Indoor"], ["asset-021", "Bluewaters Promenade Pair", "Bluewaters Island", "Bluewaters", "Luxury / Outdoor"], ["asset-022", "Festival City Waterfront", "Dubai Festival City Mall", "Dubai Festival City", "Retail / Outdoor"], ["asset-023", "Internet City Campus Loop", "Dubai Internet City", "Dubai Internet City", "Office / Outdoor"], ["asset-024", "Media City Studio Spine", "Dubai Media City", "Dubai Media City", "Office / Indoor"], ["asset-025", "Motor City Community Board", "First Avenue Mall", "Motor City", "Community / Outdoor"], ["asset-026", "Arabian Ranches Clubhouse", "Arabian Ranches Golf Club", "Arabian Ranches", "Lifestyle / Indoor"], ["asset-027", "JVC Circle Gateway", "Circle Mall", "Jumeirah Village Circle", "Retail / Outdoor"], ["asset-028", "Creek Heritage Walk", "Al Seef Heritage District", "Dubai Creek", "Hospitality / Outdoor"], ["asset-029", "Airport Concourse Connector", "Dubai International Airport", "Dubai Airport", "Transit / Indoor"], ["asset-030", "World Trade Centre Link", "Dubai World Trade Centre", "World Trade Centre", "Events / Indoor"],
].forEach(([id, name, venue, location, category], index) => assets.push({ id, name, venue, location, category, imageUrl: "/images/orkiva-grid-city-network-v1.jpg", status: index % 3 === 0 ? "Live" : "Available", score: 82 + (index % 15), uptime: 98.4 + (index % 14) / 10, footfall: 6800 + index * 910, cpm: 18 + (index % 9), orientation: index % 2 ? "Portrait" : "Landscape", resolution: index % 2 ? "1080 × 1920" : "1920 × 1080", verified: true, capabilities: ["Proof-of-play", index % 2 ? "Audience" : "QR", "Edge connected"] }));

/** Arabic names for the demo reference screens, shown on Arabic pages. The area comes from ORKIVA's built-in Arabic. */
const REFERENCE_ARABIC: Record<string, [name: string, venue: string]> = {
  "asset-001": ["ممشى المرسى الشمالي", "ذا بيتش جي بي آر"], "asset-002": ["برج الخليج التجاري 04", "الأبراج التنفيذية"],
  "asset-003": ["مدخل وسط مدينة دبي", "دبي مول، السينما"], "asset-004": ["مجمع اللياقة في أبراج بحيرات جميرا", "نادي ويرهاوس الرياضي"],
  "asset-005": ["شاشة شارع الوصل", "سيتي ووك"], "asset-006": ["عمود بوابة النخلة", "نخيل مول"],
  "asset-007": ["شاشة بوابة مركز دبي المالي", "جيت أفينيو"], "asset-008": ["جدار حي السركال", "السركال أفنيو"],
  "asset-009": ["مدخل دبي هيلز", "دبي هيلز مول"], "asset-010": ["شاشات حي مردف", "سيتي سنتر مردف"],
  "asset-011": ["لوحة ضفة الخور في ديرة", "السيف"], "asset-012": ["نادي شاطئ جميرا", "كايت بيتش"],
  "asset-013": ["مركز واحة دبي للسيليكون", "فلل سيدر"], "asset-014": ["محطة التنقل في مدينة إكسبو", "مدينة إكسبو دبي"],
  "asset-015": ["ممر مترو البرشاء", "مول الإمارات"], "asset-016": ["أفق دبي كريك هاربر", "دبي كريك هاربر"],
  "asset-017": ["لوحة حي التصميم", "حي دبي للتصميم"], "asset-018": ["شاشات ردهة سيتي ووك", "سيتي ووك"],
  "asset-019": ["مدخل شاطئ جي بي آر", "ذا ووك جي بي آر"], "asset-020": ["ممر أعمال دبي الجنوب", "مجمع دبي الجنوب للأعمال"],
  "asset-021": ["شاشتا ممشى بلوواترز", "جزيرة بلوواترز"], "asset-022": ["الواجهة المائية في فستيفال سيتي", "دبي فستيفال سيتي مول"],
  "asset-023": ["شاشات حرم مدينة دبي للإنترنت", "مدينة دبي للإنترنت"], "asset-024": ["ممر استوديوهات مدينة دبي للإعلام", "مدينة دبي للإعلام"],
  "asset-025": ["لوحة مجتمع موتور سيتي", "فيرست أفينيو مول"], "asset-026": ["نادي المرابع العربية", "نادي المرابع العربية للغولف"],
  "asset-027": ["بوابة قرية جميرا الدائرية", "سيركل مول"], "asset-028": ["ممشى تراث الخور", "حي السيف التراثي"],
  "asset-029": ["ممر صالات مطار دبي", "مطار دبي الدولي"], "asset-030": ["ممر مركز دبي التجاري العالمي", "مركز دبي التجاري العالمي"],
};
const referenceArabic = (asset: { id: string; location: string }) => ({
  nameAr: REFERENCE_ARABIC[asset.id]?.[0] ?? null, venueAr: REFERENCE_ARABIC[asset.id]?.[1] ?? null, locationAr: builtInAreaArabic(asset.location),
});

/**
 * Arabic for screens from the inventory table (the demo inventory names them
 * "<Area> Digital Screen <n>" in "<Area> Commercial District"). The area comes
 * from ORKIVA's built-in Arabic; a name of any other shape keeps its English.
 */
const inventoryArabic = <T extends { name?: unknown; venue?: unknown; location?: unknown }>(row: T) => {
  const location = typeof row.location === "string" ? row.location : "";
  const locationAr = builtInAreaArabic(location);
  const screen = typeof row.name === "string" ? /^(.+) Digital Screen (\d+)$/.exec(row.name) : null;
  const district = typeof row.venue === "string" ? /^(.+) Commercial District$/.exec(row.venue) : null;
  return {
    ...row,
    nameAr: locationAr && screen?.[1] === location ? `شاشة ${locationAr} الرقمية ${screen[2]}` : null,
    venueAr: locationAr && district?.[1] === location ? `الحي التجاري في ${locationAr}` : null,
    locationAr,
  };
};

const siteCoordinates: Record<
  string,
  {
    latitude: number;
    longitude: number;
    availableSlots: number;
    nextWindow: string;
  }
> = {
  "asset-001": {
    latitude: 25.0795,
    longitude: 55.1372,
    availableSlots: 18,
    nextWindow: "Today · 18:00 GST",
  },
  "asset-002": {
    latitude: 25.1884,
    longitude: 55.2635,
    availableSlots: 12,
    nextWindow: "Tomorrow · 07:30 GST",
  },
  "asset-003": {
    latitude: 25.1972,
    longitude: 55.2796,
    availableSlots: 9,
    nextWindow: "Today · 19:00 GST",
  },
  "asset-004": {
    latitude: 25.0742,
    longitude: 55.1488,
    availableSlots: 24,
    nextWindow: "Today · 16:00 GST",
  },
};


const expansionCoordinates = [[25.2048,55.2708],[25.1124,55.1390],[25.2138,55.2820],[25.1467,55.2250],[25.1048,55.2450],[25.2167,55.4100],[25.2730,55.3050],[25.1860,55.2350],[25.1180,55.3770],[24.9600,55.1500],[25.1170,55.2000],[25.2070,55.3460],[25.1873,55.3007],[25.2090,55.2620],[25.0784,55.1347],[24.9180,55.1180],[25.1947,55.2324],[25.2210,55.3540],[25.0958,55.1582],[25.0924,55.1517],[25.0474,55.2401],[25.0309,55.2662],[25.0605,55.2087],[25.2686,55.3005],[25.2532,55.3657],[25.2235,55.2868]];
expansionCoordinates.forEach(([latitude, longitude], index) => { siteCoordinates[`asset-${String(index + 5).padStart(3, "0")}`] = { latitude, longitude, availableSlots: 8 + (index % 5) * 4, nextWindow: index % 2 ? "Tomorrow · 09:00 GST" : "Today · 18:30 GST" }; });

/** A website site's names in the shape the place search reads. */
const placeOfSite = (site: Record<string, unknown>) => {
  const text = (key: string) => (typeof site[key] === "string" ? (site[key] as string) : null);
  return { name: text("name"), area: text("location"), venue: text("venue"), nameAr: text("nameAr"), areaAr: text("locationAr"), venueAr: text("venueAr") };
};

const router: IRouter = Router();
const referenceBuild = process.env["ORKIVA_REFERENCE_BUILD"] === "true";

/**
 * The older campaign drafts, their pause and journey actions, and applying a
 * recommendation changed a separate store that nothing on the live site reads.
 * Brands send ads from the marketplace instead, so these writes only run in
 * the reference build. Reading still works.
 */
const RETIRED_GRID_WRITES = [/^\/grid\/campaigns(\/|$)/, /^\/grid\/recommendations\/[^/]+\/apply$/];
router.use((req, res, next) => {
  if (referenceBuild || req.method === "GET" || req.method === "HEAD") return next();
  if (!RETIRED_GRID_WRITES.some((pattern) => pattern.test(req.path))) return next();
  return res.status(410).json({ error: "Campaigns have moved. Use Send an ad instead. The regulator checks each ad, then you pay for it under Bills.", code: "MOVED_TO_MARKETPLACE" });
});

router.get("/public/marketplace", async (req, res, next) => {
  // A search matches a screen's name, area or venue in English or Arabic.
  const query = typeof req.query.q === "string" ? req.query.q.slice(0, 120) : "";
  // The reference inventory is strictly demo/sandbox data. Never publish it
  // from a commissioned production API where it could be mistaken for live
  // publisher supply. Production inventory will be populated by the provider
  // feed/database integration before this endpoint is enabled.
  if (databaseConfigured()) {
    try {
      // Screens owners list on the marketplace, then any published provider feed sites.
      const sites = [...(await publicMarketScreens()), ...(await listPublicSites()).map(inventoryArabic)].filter((site) => matchesPlace(query, placeOfSite(site as Record<string, unknown>)));
      res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
      return res.json({
        generatedAt: new Date().toISOString(),
        market: "Dubai, United Arab Emirates",
        commercialAccess: "Sign in to access commercial terms and planning tools.",
        status: sites.length ? "online" : "commissioning",
        ...(sites.length ? {} : { message: "No verified publisher inventory is currently published." }),
        sites,
      });
    } catch (error) { return next(error); }
  }
  if (!referenceBuild) {
    res.setHeader("Cache-Control", "no-store");
    return res.json({
      generatedAt: new Date().toISOString(),
      market: "Dubai, United Arab Emirates",
      commercialAccess: "Sign in to access commercial terms and planning tools.",
      status: "commissioning",
      message: "Live inventory is not published until a verified provider feed is commissioned.",
      sites: [],
    });
  }
  const publicSites = assets.map((asset) => {
    const availability = siteCoordinates[asset.id];
    return {
      id: asset.id,
      name: asset.name,
      venue: asset.venue,
      location: asset.location,
      ...referenceArabic(asset),
      category: asset.category,
      imageUrl: asset.imageUrl,
      status: asset.status,
      score: asset.score,
      orientation: asset.orientation,
      resolution: asset.resolution,
      verified: asset.verified,
      capabilities: asset.capabilities,
      availability:
        asset.status === "Live" ? "Free to book" : "Available for review",
      nextWindow: availability?.nextWindow.split(" ")[0] ?? "Check availability",
    };
  });

  res.setHeader("Cache-Control", "no-store");
  return res.json({
    generatedAt: new Date().toISOString(),
    market: "Dubai, United Arab Emirates",
    commercialAccess: "Sign in to access commercial terms and planning tools.",
    sites: publicSites.filter((site) => matchesPlace(query, placeOfSite(site))),
  });
});

router.use("/grid", (req, res, next) => {
  if (!requireSession(req, res)) return;
  next();
});

router.get("/grid/overview", async (req, res, next) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  let campaignScope: CampaignRecord[];
  try {
    campaignScope = databaseConfigured()
      ? (await listStoredCampaigns(session)) as CampaignRecord[]
      : visibleCampaigns(session);
  } catch (error) { return next(error); }
  const publicCampaigns = campaignScope.map(publicCampaign);
  const totalSpend = campaignScope.reduce(
    (sum, campaign) => sum + campaign.spent,
    0,
  );
  const totalReach = campaignScope.reduce(
    (sum, campaign) => sum + campaign.reach,
    0,
  );
  const evidenced = campaignScope.filter(
    (campaign) => campaign.evidence === "Verified",
  ).length;
  res.json(
    GetGridOverviewResponse.parse({
      greeting: `Good morning, ${session.name.split(/\s+/)[0] ?? session.name}`,
      dateLabel: "Tuesday, 25 August 2026",
      activeCampaigns: campaignScope.filter(
        (campaign) =>
          campaign.status === "Live" || campaign.status === "Scheduled",
      ).length,
      totalSpend,
      totalReach,
      evidenceRate: campaignScope.length
        ? Number(((evidenced / campaignScope.length) * 100).toFixed(1))
        : 0,
      liveScreens: campaignScope
        .filter((campaign) => campaign.status === "Live")
        .reduce((sum, campaign) => sum + campaign.assets, 0),
      spendChange: campaignScope.length ? 12.4 : 0,
      reachChange: campaignScope.length ? 18.7 : 0,
      campaigns: publicCampaigns,
      recommendations: scopedRecommendations(session, campaignScope),
      activity: scopedActivity(session, campaignScope),
    }),
  );
});

router.get("/grid/campaigns", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    const result = databaseConfigured() ? await listStoredCampaigns(session) : visibleCampaigns(session).map(publicCampaign);
    return res.json(ListCampaignsResponse.parse(result.map(publicCampaign)));
  } catch (error) { return next(error); }
});
router.post("/grid/campaigns", async (req, res, next) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  const input = CreateCampaignBody.parse(req.body);
  const name = normalizedCampaignText(input.name);
  const objective = normalizedCampaignText(input.objective);
  const market = normalizedCampaignText(input.market);
  if (
    !name ||
    !objective ||
    !market ||
    name.length < 2 ||
    objective.length < 2 ||
    market.length < 2
  )
    return res
      .status(400)
      .json({
        error: "Campaign text fields cannot be blank",
        code: "CAMPAIGN_INPUT_INVALID",
      });
  if (databaseConfigured()) {
    try {
      const campaign = await createStoredCampaign(session, { name, objective, market, budget: input.budget });
      logger.info({ event: "grid.campaign.created", requestId: req.id, actorId: session.sub, organizationId: session.organizationId, campaignId: campaign.id }, "Campaign draft persisted inside verified organization scope");
      return res.status(201).json(publicCampaign(campaign as CampaignRecord));
    } catch (error) { return next(error); }
  }
  const campaign: CampaignRecord = {
    id: `cmp-${Date.now()}`,
    name,
    objective,
    status: "Draft",
    budget: input.budget,
    spent: 0,
    progress: 0,
    market,
    reach: 0,
    startDate: "Not scheduled",
    endDate: "Not scheduled",
    assets: 0,
    evidence: "Pending",
    organizationId: session.organizationId,
    ...(session.portal === "agency"
      ? { agencyOrganizationId: session.organizationId }
      : {}),
  };
  campaigns.unshift(campaign);
  if (campaigns.length > MAX_REFERENCE_CAMPAIGNS)
    campaigns.splice(MAX_REFERENCE_CAMPAIGNS);
  logger.info(
    {
      event: "grid.campaign.created",
      requestId: req.id,
      actorId: session.sub,
      organizationId: session.organizationId,
      campaignId: campaign.id,
    },
    "Campaign draft created inside verified organization scope",
  );
  return res.status(201).json(publicCampaign(campaign));
});
router.get("/grid/campaigns/:id", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  const { id } = GetCampaignParams.parse(req.params);
  let campaign: CampaignRecord | null | undefined;
  try { campaign = databaseConfigured() ? (await getStoredCampaign(session, id)) as CampaignRecord | null : campaigns.find((item) => item.id === id && canSeeCampaign(session, item)); }
  catch (error) { return next(error); }
  if (!campaign) return res.status(404).json({ error: "Campaign not found" });
  return res.json(publicCampaign(campaign));
});
router.post("/grid/campaigns/:id/pause", async (req, res, next) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  const { id } = PauseCampaignParams.parse(req.params);
  if (databaseConfigured()) {
    try {
      const campaign = await toggleCampaignPause(session, id);
      if (!campaign) return res.status(404).json({ error: "Campaign not found" });
      logger.info({ event: "grid.campaign.status_changed", requestId: req.id, actorId: session.sub, organizationId: session.organizationId, campaignId: campaign.id, status: campaign.status }, "Campaign state persisted inside verified organization scope");
      return res.json(publicCampaign(campaign as CampaignRecord));
    } catch (error) { return next(error); }
  }
  const campaign = campaigns.find((item) => item.id === id && canSeeCampaign(session, item));
  if (!campaign) return res.status(404).json({ error: "Campaign not found" });
  campaign.status = campaign.status === "Paused" ? "Live" : "Paused";
  logger.info(
    {
      event: "grid.campaign.status_changed",
      requestId: req.id,
      actorId: session.sub,
      organizationId: session.organizationId,
      campaignId: campaign.id,
      status: campaign.status,
    },
    "Campaign state changed inside verified organization scope",
  );
  return res.json(publicCampaign(campaign));
});

router.get("/grid/campaigns/:id/journey", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (!databaseConfigured()) return res.status(503).json({ error: "Durable campaign journeys require PostgreSQL", code: "DATABASE_REQUIRED" });
  try {
    const journey = await campaignJourney(session, String(req.params.id ?? ""));
    if (!journey) return res.status(404).json({ error: "Campaign not found" });
    return res.json(journey);
  } catch (error) { return next(error); }
});

router.post("/grid/campaigns/:id/actions", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  if (!databaseConfigured()) return res.status(503).json({ error: "Durable campaign journeys require PostgreSQL", code: "DATABASE_REQUIRED" });
  const action = typeof req.body?.action === "string" ? req.body.action : "";
  const supported: JourneyAction[] = ["submit", "approve", "reject", "reserve", "activate", "record_evidence", "complete"];
  if (!supported.includes(action as JourneyAction)) return res.status(400).json({ error: "Unsupported campaign journey action", code: "ACTION_INVALID" });
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 1000) : undefined;
  try {
    const result = await transitionCampaign(session, String(req.params.id ?? ""), action as JourneyAction, note);
    if (result.kind === "not_found") return res.status(404).json({ error: "Campaign not found" });
    if (result.kind === "forbidden") return res.status(403).json({ error: "Your active perspective cannot perform this campaign action", code: "ROLE_FORBIDDEN" });
    if (result.kind === "conflict") return res.status(409).json({ error: `This can't be done while the campaign is ${CAMPAIGN_STATUS_WORDS[result.status] ?? result.status.replace(/_/g, " ")}.`, code: "STATE_CONFLICT" });
    if (result.kind === "validation") return res.status(422).json({ error: result.message, code: "JOURNEY_PRECONDITION" });
    return res.json(result.journey);
  } catch (error) { return next(error); }
});

router.get("/grid/recommendations", async (req, res, next) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  try {
    const scoped = databaseConfigured() ? (await listStoredCampaigns(session)) as CampaignRecord[] : visibleCampaigns(session);
    return res.json(ListRecommendationsResponse.parse(scopedRecommendations(session, scoped)));
  } catch (error) { return next(error); }
});
router.post("/grid/recommendations/:id/apply", (req, res) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  const { id } = ApplyRecommendationParams.parse(req.params);
  const recommendation = recommendations.find((item) => item.id === id);
  if (!recommendation)
    return res.status(404).json({ error: "Recommendation not found" });
  const statuses =
    recommendationStatusByOrganization.get(session.organizationId) ??
    new Map<string, string>();
  statuses.set(id, "Applied");
  recommendationStatusByOrganization.set(session.organizationId, statuses);
  logger.info(
    {
      event: "grid.recommendation.applied",
      requestId: req.id,
      actorId: session.sub,
      organizationId: session.organizationId,
      recommendationId: id,
    },
    "Recommendation applied inside verified organization scope",
  );
  return res.json({ ...recommendation, status: "Applied" });
});

router.get("/grid/assets", async (req, res, next) => {
  if (
    !requireRoles(req, res, [
      "Campaign Manager",
      "Agency Manager",
      "ORKIVA Admin",
    ])
  )
    return;
  const { query, category } = ListAssetsQueryParams.parse(req.query);
  if (databaseConfigured()) {
    try { return res.json(ListAssetsResponse.parse(await listInventorySites(query, category))); }
    catch (error) { return next(error); }
  }
  const result = assets.filter((asset) => {
    const matchesQuery =
      !query ||
      `${asset.name} ${asset.venue} ${asset.location}`
        .toLowerCase()
        .includes(query.toLowerCase());
    const matchesCategory = !category || asset.category === category;
    return matchesQuery && matchesCategory;
  });
  return res.json(ListAssetsResponse.parse(result));
});
router.get("/grid/assets/:id", async (req, res, next) => {
  if (
    !requireRoles(req, res, [
      "Campaign Manager",
      "Agency Manager",
      "ORKIVA Admin",
    ])
  )
    return;
  const { id } = GetAssetParams.parse(req.params);
  let asset;
  try { asset = databaseConfigured() ? await getInventorySite(id) : assets.find((item) => item.id === id); }
  catch (error) { return next(error); }
  if (!asset) return res.status(404).json({ error: "Asset not found" });
  return res.json(asset);
});
router.get("/grid/sites/live", async (req, res, next) => {
  const session = requireRoles(req, res, [
    "Campaign Manager",
    "Agency Manager",
    "ORKIVA Admin",
  ]);
  if (!session) return;
  if (databaseConfigured()) {
    try {
      return res.json({ generatedAt: new Date().toISOString(), source: "ORKIVA PostgreSQL availability index", freshness: "Database-backed publisher availability", provider: { engine: "MapLibre GL JS", style: "Client-configured provider style", productionBoundary: "Provider credentials remain restricted to the deployed frontend origin." }, sites: (await listLiveSites()).map(inventoryArabic) });
    } catch (error) { return next(error); }
  }
  return res.json({
    generatedAt: new Date().toISOString(),
    source: "ORKIVA availability index",
    freshness: "Reference signals refreshed within 90 seconds",
    provider: {
      engine: "MapLibre GL JS",
      style: "Client-configured style endpoint or MapLibre demonstration style",
      productionBoundary:
        "Set frontend VITE_MAP_STYLE_URL to a contracted tile provider and extend the deployed CSP allowlist, or commission Google Maps with a restricted key and billing account.",
    },
    sites: assets.map((asset) => ({
      id: asset.id,
      name: asset.name,
      venue: asset.venue,
      location: asset.location,
      ...referenceArabic(asset),
      category: asset.category,
      status: asset.status,
      verified: asset.verified,
      score: asset.score,
      cpm: asset.cpm,
      ...(siteCoordinates[asset.id] ?? {
        latitude: 25.2048,
        longitude: 55.2708,
        availableSlots: 0,
        nextWindow: "Contact publisher",
      }),
      availability:
        asset.status === "Available" ? "Bookable" : "Live with future openings",
      lastSignalAt: new Date().toISOString(),
    })),
  });
});
router.get("/grid/activity", async (req, res, next) => {
  const session = requireSession(req, res);
  if (!session) return;
  try {
    const scoped = databaseConfigured() ? (await listStoredCampaigns(session)) as CampaignRecord[] : visibleCampaigns(session);
    return res.json(ListActivityResponse.parse(scopedActivity(session, scoped)));
  } catch (error) { return next(error); }
});

/**
 * The reference screens with their map and availability fields, for the AI
 * planner when no database is configured. Demo data only.
 */
export function referenceInventory() {
  return assets.map((asset) => {
    const window = siteCoordinates[asset.id];
    return {
      ...asset,
      ...referenceArabic(asset),
      latitude: window?.latitude ?? null,
      longitude: window?.longitude ?? null,
      availableSlots: window?.availableSlots ?? 0,
      nextWindow: window?.nextWindow ?? null,
    };
  });
}

export default router;
