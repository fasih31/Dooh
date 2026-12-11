/**
 * Screen Passport: a checklist that tells buyers what is known about a venue
 * screen before they spend. A screen can be listed for sale only when its venue
 * is approved, a player is connected (so plays get signed receipts) and the
 * passport score reaches LISTING_THRESHOLD.
 */

export const LISTING_THRESHOLD = 80;

export type PassportInput = {
  name: string;
  placement: string;
  orientation: string;
  resolution: string;
  sizeInches: number;
  dailyImpressions: number;
  operatingHours: string;
  audienceTags: string[];
  latitude: number | null;
  longitude: number | null;
  photoUrl: string | null;
  playerConnected: boolean;
  venueApproved: boolean;
};

export type PassportCheck = { key: string; label: { en: string; ar: string }; passed: boolean; weight: number; requiredForListing: boolean };
export type Passport = { score: number; checks: PassportCheck[]; listable: boolean; blockers: string[] };

function resolutionPixels(resolution: string): number {
  const match = /^(\d{3,5})\s*[x×]\s*(\d{3,5})$/i.exec(resolution.trim());
  return match ? Number(match[1]) * Number(match[2]) : 0;
}

export function insideUae(latitude: number | null, longitude: number | null): boolean {
  return latitude !== null && longitude !== null && latitude >= 22.5 && latitude <= 26.5 && longitude >= 51 && longitude <= 56.5;
}

export function evaluatePassport(input: PassportInput): Passport {
  const checks: PassportCheck[] = [
    { key: "venue_approved", label: { en: "Venue approved by ORKIVA", ar: "تمت الموافقة على المكان من أوركيفا" }, passed: input.venueApproved, weight: 20, requiredForListing: true },
    { key: "player_connected", label: { en: "Player connected for signed proof-of-play", ar: "المشغل متصل لتوثيق العرض" }, passed: input.playerConnected, weight: 20, requiredForListing: true },
    { key: "resolution", label: { en: "HD resolution or better", ar: "دقة عالية أو أفضل" }, passed: resolutionPixels(input.resolution) >= 1280 * 720, weight: 10, requiredForListing: false },
    { key: "size", label: { en: "Screen size 24 inches or larger", ar: "حجم الشاشة ٢٤ بوصة أو أكبر" }, passed: input.sizeInches >= 24, weight: 10, requiredForListing: false },
    { key: "location", label: { en: "Map location inside the UAE", ar: "الموقع على الخريطة داخل الإمارات" }, passed: insideUae(input.latitude, input.longitude), weight: 10, requiredForListing: false },
    { key: "audience", label: { en: "Audience described", ar: "وصف الجمهور" }, passed: input.audienceTags.length > 0 && input.dailyImpressions > 0, weight: 10, requiredForListing: false },
    { key: "hours", label: { en: "Operating hours published", ar: "ساعات التشغيل منشورة" }, passed: input.operatingHours.trim().length >= 3, weight: 10, requiredForListing: false },
    { key: "photo", label: { en: "Photo of the screen in place", ar: "صورة للشاشة في مكانها" }, passed: Boolean(input.photoUrl), weight: 10, requiredForListing: false },
  ];
  const score = checks.reduce((sum, check) => sum + (check.passed ? check.weight : 0), 0);
  const blockers = checks.filter((check) => check.requiredForListing && !check.passed).map((check) => check.label.en);
  if (score < LISTING_THRESHOLD) blockers.push(`Passport score must be at least ${LISTING_THRESHOLD}`);
  return { score, checks, listable: blockers.length === 0, blockers };
}
