/**
 * Reference data for the growth areas: local venues with listed screens, a live
 * Harbor Coffee order with signed proof-of-play receipts, and an AI-recommended
 * purchase that is waiting for a person to approve it. Fixed ids keep it idempotent.
 */
import { createHash, randomBytes } from "node:crypto";
import { evaluatePassport } from "./passport";
import { calculateFees, findPackage } from "./pricing";
import { RECEIPT_ALGORITHM, signReceipt } from "./proof-of-play";
import type { Creative, GrowthStore, ScreenRecord, VenueRecord, VenueType } from "./store";

type SeedVenue = {
  id: string; organizationId: string; name: string; nameAr: string; venueType: VenueType; area: string; address: string;
  latitude: number; longitude: number; weeklyVisitors: number; status: VenueRecord["status"]; createdBy: string;
  screens: Array<{ name: string; placement: string; orientation: "landscape" | "portrait"; sizeInches: number; dailyImpressions: number; tags: string[]; aed: number; player: boolean }>;
};

const VENUES: SeedVenue[] = [
  {
    id: "ven-assembly-house", organizationId: "org-assembly-house", name: "Assembly House", nameAr: "أسمبلي هاوس", venueType: "coworking", area: "Dubai Marina",
    address: "Marina Plaza, Level 2, Dubai Marina", latitude: 25.0806, longitude: 55.1403, weeklyVisitors: 2400, status: "approved", createdBy: "usr-venue-owner",
    screens: [
      { name: "Reception wall", placement: "Main reception, facing the entrance", orientation: "landscape", sizeInches: 55, dailyImpressions: 620, tags: ["professionals", "founders"], aed: 180, player: true },
      { name: "Coffee bar", placement: "Next to the coffee bar queue", orientation: "portrait", sizeInches: 43, dailyImpressions: 540, tags: ["professionals", "coffee"], aed: 150, player: true },
      { name: "Meeting floor lobby", placement: "Lift lobby on the meeting floor", orientation: "landscape", sizeInches: 50, dailyImpressions: 410, tags: ["professionals"], aed: 120, player: true },
    ],
  },
  {
    id: "ven-pulse-jlt", organizationId: "org-pulse-gym", name: "Pulse Fitness JLT", nameAr: "بلس فتنس أبراج بحيرات جميرا", venueType: "gym", area: "JLT",
    address: "Cluster D, Jumeirah Lake Towers", latitude: 25.0693, longitude: 55.1412, weeklyVisitors: 3100, status: "approved", createdBy: "usr-admin",
    screens: [
      { name: "Front desk", placement: "Check-in desk, eye level", orientation: "landscape", sizeInches: 55, dailyImpressions: 780, tags: ["fitness", "young adults"], aed: 200, player: true },
      { name: "Cardio zone", placement: "Above the treadmills", orientation: "landscape", sizeInches: 65, dailyImpressions: 690, tags: ["fitness"], aed: 220, player: true },
      { name: "Locker corridor", placement: "Corridor to the changing rooms", orientation: "portrait", sizeInches: 43, dailyImpressions: 640, tags: ["fitness", "wellness"], aed: 140, player: true },
    ],
  },
  {
    id: "ven-pulse-barsha", organizationId: "org-pulse-gym", name: "Pulse Fitness Al Barsha", nameAr: "بلس فتنس البرشاء", venueType: "gym", area: "Al Barsha",
    address: "Al Barsha 1, near Mall of the Emirates", latitude: 25.1122, longitude: 55.1986, weeklyVisitors: 2600, status: "approved", createdBy: "usr-admin",
    screens: [
      { name: "Entrance", placement: "Inside the main entrance", orientation: "landscape", sizeInches: 55, dailyImpressions: 650, tags: ["fitness", "families"], aed: 170, player: true },
      { name: "Juice bar", placement: "Behind the juice bar counter", orientation: "portrait", sizeInches: 43, dailyImpressions: 480, tags: ["fitness", "healthy food"], aed: 130, player: true },
    ],
  },
  {
    id: "ven-qahwa-marina", organizationId: "org-qahwa-house", name: "Qahwa House Marina Walk", nameAr: "بيت القهوة ممشى المارينا", venueType: "cafe", area: "Dubai Marina",
    address: "Marina Walk, Dubai Marina", latitude: 25.0779, longitude: 55.1388, weeklyVisitors: 4200, status: "approved", createdBy: "usr-admin",
    screens: [
      { name: "Order counter", placement: "Above the order counter", orientation: "landscape", sizeInches: 50, dailyImpressions: 900, tags: ["coffee", "tourists", "residents"], aed: 190, player: true },
      { name: "Terrace", placement: "Covered terrace, facing the seats", orientation: "landscape", sizeInches: 55, dailyImpressions: 720, tags: ["coffee", "tourists"], aed: 170, player: true },
      { name: "Pick-up shelf", placement: "Next to the mobile order pick-up shelf", orientation: "portrait", sizeInches: 32, dailyImpressions: 560, tags: ["coffee", "commuters"], aed: 110, player: true },
    ],
  },
  {
    id: "ven-qahwa-downtown", organizationId: "org-qahwa-house", name: "Qahwa House Downtown", nameAr: "بيت القهوة وسط المدينة", venueType: "cafe", area: "Downtown Dubai",
    address: "Boulevard Plaza, Downtown Dubai", latitude: 25.1972, longitude: 55.2744, weeklyVisitors: 5100, status: "approved", createdBy: "usr-admin",
    screens: [
      { name: "Queue screen", placement: "Facing the queue line", orientation: "portrait", sizeInches: 43, dailyImpressions: 1100, tags: ["coffee", "tourists", "professionals"], aed: 240, player: true },
      { name: "Window display", placement: "Inside the front window, facing the street", orientation: "landscape", sizeInches: 65, dailyImpressions: 1500, tags: ["tourists", "shoppers"], aed: 320, player: true },
      { name: "Seating area", placement: "Back wall of the seating area", orientation: "landscape", sizeInches: 55, dailyImpressions: 640, tags: ["coffee", "professionals"], aed: 160, player: true },
    ],
  },
  {
    id: "ven-wasl-jumeirah", organizationId: "org-wasl-clinic", name: "Wasl Family Clinic Jumeirah", nameAr: "عيادة وصل العائلية جميرا", venueType: "clinic", area: "Jumeirah",
    address: "Jumeirah Beach Road, Jumeirah 1", latitude: 25.2216, longitude: 55.2559, weeklyVisitors: 1800, status: "approved", createdBy: "usr-admin",
    screens: [
      { name: "Waiting room", placement: "Main waiting room, opposite the seats", orientation: "landscape", sizeInches: 55, dailyImpressions: 420, tags: ["families", "wellness"], aed: 150, player: true },
      { name: "Pharmacy counter", placement: "Above the pharmacy counter", orientation: "landscape", sizeInches: 43, dailyImpressions: 380, tags: ["families", "wellness"], aed: 130, player: true },
      { name: "Kids corner", placement: "Next to the children's play corner", orientation: "landscape", sizeInches: 43, dailyImpressions: 260, tags: ["families", "parents"], aed: 100, player: true },
    ],
  },
  {
    id: "ven-wasl-business-bay", organizationId: "org-wasl-clinic", name: "Wasl Clinic Business Bay", nameAr: "عيادة وصل الخليج التجاري", venueType: "clinic", area: "Business Bay",
    address: "Bay Square, Business Bay", latitude: 25.1867, longitude: 55.2797, weeklyVisitors: 1500, status: "approved", createdBy: "usr-admin",
    screens: [
      { name: "Reception", placement: "Behind reception", orientation: "landscape", sizeInches: 50, dailyImpressions: 360, tags: ["professionals", "wellness"], aed: 140, player: true },
      { name: "Waiting lounge", placement: "Waiting lounge, facing the sofas", orientation: "landscape", sizeInches: 55, dailyImpressions: 340, tags: ["professionals", "wellness"], aed: 130, player: true },
      { name: "Lift lobby", placement: "Clinic floor lift lobby", orientation: "portrait", sizeInches: 43, dailyImpressions: 300, tags: ["professionals"], aed: 100, player: true },
    ],
  },
  {
    id: "ven-nook-salon", organizationId: "org-assembly-house", name: "Nook Salon", nameAr: "صالون نوك", venueType: "salon", area: "Al Wasl",
    address: "Al Wasl Road, Al Safa 1", latitude: 25.1789, longitude: 55.2395, weeklyVisitors: 700, status: "pending_review", createdBy: "usr-venue-owner",
    screens: [
      { name: "Mirror station", placement: "Between the mirror stations", orientation: "portrait", sizeInches: 32, dailyImpressions: 140, tags: ["beauty", "women"], aed: 60, player: false },
    ],
  },
];

const HARBOR_ORDER = "ord-harbor-coffee-launch";
const HARBOR_PROPOSAL = "aip-harbor-coffee-reach";
const ORKIVA_REVIEW = { type: "human" as const, id: "usr-admin", label: "ORKIVA venue review (ORKIVA)" };

function mondayOf(date: Date): string {
  const day = date.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + offset)).toISOString().slice(0, 10);
}
const addWeeks = (week: string, count: number) => new Date(new Date(`${week}T00:00:00.000Z`).getTime() + count * 7 * 86_400_000).toISOString().slice(0, 10);

export async function seedGrowthReference(store: GrowthStore): Promise<void> {
  if (await store.getVenue("ven-assembly-house")) return;
  const now = new Date();
  const seededAt = new Date(now.getTime() - 21 * 86_400_000).toISOString();
  const listed: ScreenRecord[] = [];

  for (const venue of VENUES) {
    await store.createVenue({
      id: venue.id, organizationId: venue.organizationId, name: venue.name, nameAr: venue.nameAr, venueType: venue.venueType, area: venue.area,
      address: venue.address, contactName: "Venue manager", contactPhone: `+97150000${venue.id.length.toString().padStart(4, "0")}`, contactEmail: null,
      preferredLanguage: venue.venueType === "clinic" ? "ar" : "en", weeklyVisitors: venue.weeklyVisitors, status: venue.status, reviewNote: null,
      createdBy: venue.createdBy, reviewedBy: venue.status === "approved" ? "usr-admin" : null, reviewedAt: venue.status === "approved" ? seededAt : null,
      createdAt: seededAt, updatedAt: seededAt,
    });
    await store.appendAudit({ id: `aud-seed-${venue.id}-submitted`, organizationId: venue.organizationId, actorType: "human", actorId: venue.createdBy, actorLabel: `Venue sign-up (${venue.name})`, action: "venue.submitted", resourceType: "venue", resourceId: venue.id, details: { venueType: venue.venueType, area: venue.area }, occurredAt: seededAt });
    if (venue.status === "approved") {
      await store.appendAudit({ id: `aud-seed-${venue.id}-approved`, organizationId: venue.organizationId, actorType: ORKIVA_REVIEW.type, actorId: ORKIVA_REVIEW.id, actorLabel: ORKIVA_REVIEW.label, action: "venue.approved", resourceType: "venue", resourceId: venue.id, details: {}, occurredAt: seededAt });
    }
    for (const [index, screen] of venue.screens.entries()) {
      // Random hashes: no one knows these tokens, so a demo player must be issued a fresh one.
      const playerTokenHash = screen.player ? createHash("sha256").update(randomBytes(32)).digest("hex") : null;
      const latitude = Number((venue.latitude + index * 0.0002).toFixed(6));
      const longitude = Number((venue.longitude + index * 0.0002).toFixed(6));
      const base = {
        name: screen.name, placement: screen.placement, orientation: screen.orientation, resolution: screen.orientation === "portrait" ? "1080x1920" : "1920x1080",
        sizeInches: screen.sizeInches, dailyImpressions: screen.dailyImpressions, operatingHours: venue.venueType === "gym" ? "05:30-23:00 daily" : "07:00-22:00 daily",
        audienceTags: screen.tags, latitude, longitude, photoUrl: null,
      };
      const passport = evaluatePassport({ ...base, playerConnected: screen.player, venueApproved: venue.status === "approved" });
      const record = await store.createScreen({
        id: `scr-${venue.id.slice(4)}-${index + 1}`, venueId: venue.id, organizationId: venue.organizationId, ...base, hasAudio: false,
        weeklyPriceFils: screen.aed * 100, passport, status: passport.listable ? "listed" : "draft", playerTokenHash,
        listedAt: passport.listable ? seededAt : null, createdAt: seededAt, updatedAt: seededAt,
      });
      if (record.status === "listed") listed.push(record);
    }
  }

  // A blocked week, so the availability calendar shows both states.
  await store.setAvailability("scr-qahwa-downtown-2", addWeeks(mondayOf(now), 3), "blocked");

  // Harbor Coffee's live order on three Dubai Marina screens, approved by the owner from a link.
  const harborScreens = ["scr-assembly-house-2", "scr-qahwa-marina-1", "scr-qahwa-marina-3"];
  const startWeek = mondayOf(now);
  const starter = findPackage("starter")!;
  const fees = calculateFees(starter.mediaFils);
  const creative: Creative = {
    languages: ["en", "ar"], headlineEn: "Harbor Coffee is now in Dubai Marina", headlineAr: "هاربر كوفي الآن في دبي مارينا",
    bodyEn: "Fresh single-origin coffee, two minutes from Marina Walk.", bodyAr: "قهوة مختصة طازجة على بعد دقيقتين من ممشى المارينا.",
    callToActionEn: "First cup 50% off", callToActionAr: "خصم ٥٠٪ على أول كوب",
  };
  const approvedAt = new Date(now.getTime() - 3 * 86_400_000).toISOString();
  await store.createOrder({
    id: HARBOR_ORDER, organizationId: "org-harbor-coffee", createdBy: "usr-advertiser-smb", source: "self_serve", packageId: starter.id, screenIds: harborScreens,
    startWeek, weeks: starter.weeks, creative, fees, totalFils: fees.totalFils, currency: "AED", status: "confirmed",
    approvedByLabel: "Rami Aziz (approval link to +971 ••• •• 214)", approvedVia: "approval_link", approvedAt, confirmedAt: approvedAt,
    createdAt: new Date(now.getTime() - 4 * 86_400_000).toISOString(), updatedAt: approvedAt,
  });
  await store.bookWeeks(harborScreens, [startWeek], HARBOR_ORDER);
  const harborAudit = [
    ["human", "usr-advertiser-smb", "Rami Aziz (Harbor Coffee)", "order.quoted"],
    ["human", "usr-advertiser-smb", "Rami Aziz (Harbor Coffee)", "order.approval_requested"],
    ["approval_link", "apl-seed-harbor", "Rami Aziz (approval link to +971 ••• •• 214)", "order.approved"],
    ["human", "usr-advertiser-smb", "Rami Aziz (Harbor Coffee)", "order.confirmed"],
  ] as const;
  for (const [index, [actorType, actorId, actorLabel, action]] of harborAudit.entries()) {
    await store.appendAudit({ id: `aud-seed-harbor-${index}`, organizationId: "org-harbor-coffee", actorType, actorId, actorLabel, action, resourceType: "buy_order", resourceId: HARBOR_ORDER, details: action === "order.quoted" ? { packageId: starter.id, totalFils: fees.totalFils, screens: 3 } : {}, occurredAt: new Date(now.getTime() - (4 - index * 0.3) * 86_400_000).toISOString() });
  }

  // Signed plays so far this week (flights run on Dubai time, UTC+4).
  const flightStart = new Date(`${startWeek}T00:00:00.000Z`).getTime() - 4 * 3_600_000;
  const lastPlay = Math.min(now.getTime() - 60_000, flightStart + 7 * 86_400_000 - 60_000);
  const playsPerScreen = 6;
  for (const screenId of harborScreens) {
    const screen = listed.find((item) => item.id === screenId)!;
    for (let index = 0; index < playsPerScreen; index += 1) {
      const playedAt = new Date(flightStart + ((lastPlay - flightStart) * (index + 1)) / (playsPerScreen + 1)).toISOString();
      await store.appendReceipt(screenId, (previousSignature) => {
        const signed = signReceipt({
          receiptId: `rcpt-seed-${screenId}-${index + 1}`, screenId, orderId: HARBOR_ORDER, creativeId: `${HARBOR_ORDER}:creative`, playerId: `player-${screenId}`,
          playedAt, durationMs: 15_000, nonce: `seed-${screenId}-${index + 1}`, previousSignature,
        });
        return {
          id: signed.receiptId, screenId, orderId: HARBOR_ORDER, organizationId: "org-harbor-coffee", publisherOrganizationId: screen.organizationId,
          creativeId: signed.creativeId, playerId: signed.playerId, playedAt, durationMs: signed.durationMs, nonce: signed.nonce,
          previousSignature: signed.previousSignature, keyId: signed.keyId, algorithm: RECEIPT_ALGORITHM, signature: signed.signature, receivedAt: playedAt,
        };
      });
    }
  }

  // An AI-recommended purchase that a person still has to approve.
  const localReach = findPackage("local-reach")!;
  const proposalWeek = addWeeks(startWeek, 2);
  const proposalScreens = listed.filter((screen) => !harborScreens.includes(screen.id)).sort((left, right) => right.dailyImpressions - left.dailyImpressions).slice(0, localReach.screens);
  const proposalFees = calculateFees(localReach.mediaFils);
  await store.createProposal({
    id: HARBOR_PROPOSAL, organizationId: "org-harbor-coffee", requestedBy: "Rami Aziz (Advertiser — Individual / SMB)", recommender: "orkiva-local-recommender-v1",
    brief: { objective: "More morning customers for the new Marina branch", area: "Dubai Marina", budgetAed: 1200, startWeek: proposalWeek, languages: ["en", "ar"] },
    recommendation: {
      packageId: localReach.id, screenIds: proposalScreens.map((screen) => screen.id), startWeek: proposalWeek, weeks: localReach.weeks, fees: proposalFees,
      rationale: [
        `Local Reach is the largest package that fits the budget of AED 1,200 (total AED ${(proposalFees.totalFils / 100).toFixed(2)} with every fee and VAT).`,
        "8 screens with the strongest Screen Passport scores that are free from that week.",
        "Not enough screens were free in Dubai Marina, so nearby areas were added.",
        "This is a proposal only. Nothing is bought until a person approves it and then places it.",
      ],
      creative: { ...creative, callToActionEn: "Visit today", callToActionAr: "زورونا اليوم" },
    },
    totalFils: proposalFees.totalFils, status: "awaiting_human_approval", decidedBy: null, decidedAt: null, decisionNote: null, executedOrderId: null, executedAt: null,
    createdAt: new Date(now.getTime() - 3_600_000).toISOString(), updatedAt: new Date(now.getTime() - 3_600_000).toISOString(),
  });
  await store.appendAudit({ id: "aud-seed-harbor-proposal", organizationId: "org-harbor-coffee", actorType: "ai", actorId: "orkiva-local-recommender-v1", actorLabel: "AI recommender orkiva-local-recommender-v1", action: "ai.purchase_proposed", resourceType: "ai_proposal", resourceId: HARBOR_PROPOSAL, details: { packageId: localReach.id, totalFils: proposalFees.totalFils }, occurredAt: new Date(now.getTime() - 3_600_000).toISOString() });
}
