import { getWorkspaceRequestHeaders } from './workspace-context';
import { placeName, rememberPlacesIn } from './place-names';
import { apiUrl } from './api-url';
import { siteCurrency } from './site-country';
import { countries as placeCountries, countryNameEn, currencyOfCountry, onCountriesChange } from './countries';
import { fmtDateTime } from './dates';
import { siteLang, t, tf } from './site-lang';

/** Client for the simple marketplace API (/api/market/...). */

export type Space = 'brands' | 'owners' | 'government' | 'team';
export type AiTrace = { feature: string; mode: 'claude' | 'rules'; model: string | null; confidence: number; reason: string; generatedAt: string };

/** Mirrors the server: the regulator, then ORKIVA staff, then screen owners; everyone else is a brand. */
const OWNER_ROLES = new Set(['Publisher / Media Owner', 'Venue Owner / Partner', 'Publisher Operations User', 'Publisher Administrator', 'Publisher Operations', 'Publisher Finance User']);
type Who = { role: string; organizationId: string; perspectives?: Array<{ role: string; organizationId: string }> };
export function spaceOf(session: Who): Space {
  if (session.role === 'Regulator') return 'government';
  if (session.organizationId.startsWith('org-orkiva')) return 'team';
  if (OWNER_ROLES.has(session.role)) return 'owners';
  // A company owner's administration role says nothing about the company's type, so their other role there decides.
  if (session.role === 'Organization Owner' && session.perspectives?.some((p) => p.organizationId === session.organizationId && OWNER_ROLES.has(p.role))) return 'owners';
  return 'brands';
}

/** The owner of the company the person is signed in to, whichever of their roles there is in use. */
export const isCompanyOwner = (session: Who) => session.role === 'Organization Owner' || Boolean(session.perspectives?.some((p) => p.organizationId === session.organizationId && p.role === 'Organization Owner'));
/** Runs a brand, agency or screen owner company: its owner or an administrator there. Mirrors the server's managesCompany. */
export const managesCompany = (session: Who & { profile?: string }) => ['brands', 'owners'].includes(spaceOf(session)) && (isCompanyOwner(session) || session.profile === 'Owner' || session.profile === 'Administrator');

function friendlyError(status: number, message?: string): string {
  if (status === 401) return 'Your session has ended. Sign in again to carry on.';
  if (status === 429) return 'Too many requests in a short time. Wait a minute and try again.';
  if (status >= 500 && (!message || message === 'The request could not be completed')) return 'Something went wrong on our side. Try again in a moment.';
  return message ?? `The request failed (HTTP ${status}).`;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...getWorkspaceRequestHeaders(), ...(init?.headers as Record<string, string> | undefined) };
  let response: Response;
  try {
    response = await fetch(apiUrl(url), { ...init, headers });
  } catch {
    throw new Error("Couldn't reach ORKIVA. Check your connection and try again.");
  }
  const body = await response.json().catch(() => null);
  // The server's code and its figures go with its words, so a page can act on one answer without reading the sentence.
  if (!response.ok) throw Object.assign(new Error(friendlyError(response.status, body?.error)), { code: typeof body?.code === 'string' ? body.code as string : undefined, body });
  rememberPlacesIn(body);
  return body as T;
}
/** The server's code for a problem, such as VERSION_CHANGED, when it gave one. */
export const problemCode = (problem: unknown) => (problem as { code?: string } | null)?.code;
const post = <T>(url: string, body: unknown) => request<T>(url, { method: 'POST', body: JSON.stringify(body) });
const put = <T>(url: string, body: unknown) => request<T>(url, { method: 'PUT', body: JSON.stringify(body) });
// The server takes changes only as JSON, so a delete carries an empty JSON body too.
const remove = <T>(url: string) => request<T>(url, { method: 'DELETE', body: '{}' });

export type Stored<T> = { kind: string; id: string; organizationId: string; status: string; data: T; createdAt: string; updatedAt: string };

export type Finding = { ruleId: string; title: string; severity: string; detail: string; fix: string; matched: string[]; source: 'rules' | 'claude'; /** Ads like this usually need an ad permit. */ permit?: true };
/** When an ad plays, as saved with it: the conditions go back unchanged when a refused ad is fixed. */
export type SavedMoment = { action: 'show' | 'pause' | 'boost'; description: string; conditions?: Array<{ signal: string; op: string; value: number | string | boolean }> };
export type TargetAge = { min: number | null; max: number | null };
export type Submission = {
  title: string; creativeId: string; mime: string; sha256: string; screens: string[]; validFrom: string; validTo: string;
  /** Where it would show, for reviewers and the team: the first ten screens. */
  places?: Array<{ id: string; name: string; area: string; venue: string } & PlaceArabic>;
  dailyHours?: { start: string; end: string }; copy: string;
  moment?: SavedMoment;
  /** The ad permit's number, when the brand gave one. */
  adPermit?: string;
  /** The ages the AI plan was made for, when the ad was booked from a plan. */
  targetAge?: TargetAge;
  liveLine?: { template: string; position: 'top' | 'bottom' };
  check: { verdict: 'clear' | 'needs_changes' | 'likely_refused'; summary: string; findings: Finding[]; imageText: string | null; ai: AiTrace; fit?: FitFinding[]; media?: MediaFacts | null };
  submittedBy: { id: string; name: string; organization: string };
  bookingId?: string; invoiceId?: string; country?: Country; price?: { subtotalAed: number; serviceFeeAed?: number; vatAed: number; totalAed: number; days: number; currency?: string; vatRate?: number };
  decision?: { by: string; name: string; at: string; note: string; tid?: string };
  /** Who ended the ad: the brand, the ORKIVA team, the reviewer, or the system (unpaid: its last day passed with the bill unpaid). */
  cancelled?: { by: string; name: string; at: string; who?: 'brand' | 'team' | 'reviewer' | 'system'; unpaid?: boolean; expired?: boolean };
  /** The reviewer took the approved ad off the screens, and what happened to its bill. */
  pulled?: { at: string; name: string; reason: string; reviewer?: 'orkiva'; bill: 'none' | 'cancelled' | 'refund_requested' | 'nothing_left'; refundRequestId?: string };
  /** The brand's website. Each screen gets its own short link and QR code that forwards there once approved. */
  landingUrl?: string; qrOnScreen?: boolean; links?: Array<{ screenId: string; code: string }>;
  /** The same ad resized for screens of another shape. The reviewer approves every version. */
  versions?: AdVersion[];
  /** Set when the brand booked an earlier ad again. */
  repeatOf?: { id: string; title: string };
  /** Set when the brand fixed a refused ad and sent it again: the refusal note and what changed. */
  fixOf?: FixOf;
  /** On a refused ad: the new ad sent to fix it. */
  fixedBy?: { id: string; title: string; at: string };
  /** The reviewer asked for changes: the screens stay held while the brand edits the ad and sends it back. */
  changesAsked?: { by: string; name: string; at: string; note: string; reviewer?: 'orkiva' };
  changeRounds?: Array<{ by: string; name: string; at: string; note: string; sentAt?: string }>;
  /** Your own team's sign-off, and the ORKIVA team's check, before the regulator sees the ad. */
  signoff?: Signoff;
};
export type WordPart = { text: string; kind: 'same' | 'added' | 'removed' };
export type AdChange = { what: 'file' | 'name' | 'words' | 'screens' | 'dates' | 'hours' | 'website' | 'moment' | 'live' | 'permit'; label: string; before?: string; after?: string; parts?: WordPart[]; added?: string[]; removed?: string[] };
export type FixOf = { id: string; title: string; note: string; refusedBy: string; refusedAt: string; before: { creativeId: string; mime: string }; changes: AdChange[]; sameFile: boolean; brandNote?: string; asked?: boolean };
export type ApprovalTimes = {
  country: Country; countryName: string; decided: number; days: number; typicalHours: number | null; mostHours: number | null; approvedPercent: number | null;
  waiting: number; oldestWaitingHours: number | null; slowerThanUsual: boolean; suggestedStart: string; summary: string;
};
export const approvalTimes = (country?: string) => request<{ countries: ApprovalTimes[]; measuredAt: string }>(`/api/market/approval-times${country ? `?country=${encodeURIComponent(country)}` : ''}`);
export type AdVersion = { creativeId: string; sha256: string; mime: string; width: number; height: number; screens: string[]; fit: 'fill' | 'crop' };
export type ScreenDetails = {
  building: string; street: string; widthM: number | null; heightM: number | null; resolution: string;
  orientation: 'landscape' | 'portrait' | null; openHours: { start: string; end: string } | null; spotSeconds: number;
  nearby?: NearbyTag[];
  /** The owner's Arabic street address, shown on Arabic pages. */
  addressAr?: string | null;
  /** Measured average power in watts, when the owner knows it. */
  powerW?: number | null;
  /** A digital screen, or a printed (static) billboard that shows one poster all day. */
  format?: 'digital' | 'printed';
  /** Printed boards: one-off print and put-up charge, shortest booking in days, days needed to print and put up, lit at night. */
  printAed?: number; minDays?: number; leadDays?: number; lit?: boolean;
};
export const isPrinted = (d: Pick<ScreenDetails, 'format'> | null | undefined) => d?.format === 'printed';
/** Kinds of place a screen can be next to. The AI planner matches these to the audience a brand describes. */
export const NEARBY = [
  ['school', 'Schools or a school route'], ['university', 'University or college'], ['kids', 'Kids play area or family fun'], ['mall', 'Shopping mall'],
  ['cinema', 'Cinema or gaming'], ['gym', 'Gym or sports club'], ['metro', 'Metro, bus or tram stop'], ['airport', 'Airport'], ['office', 'Office towers'],
  ['hotel', 'Hotels or tourist spot'], ['beach', 'Beach or park'], ['hospital', 'Hospital or clinic'], ['dining', 'Restaurants and cafés'],
  ['homes', 'Homes and residential community'], ['road', 'Main road or highway'],
] as const;
export type NearbyTag = (typeof NEARBY)[number][0];
export type AudienceSource = 'counter' | 'owner' | 'estimate';
export type AudienceFields = { dailyViews: number; audienceSource: AudienceSource; cpmAed: number | null; pricedByViews: boolean };
/** Arabic for a screen's name, area and venue: the owner's own, else ORKIVA's built-in area and venue. */
export type PlaceArabic = { nameAr?: string | null; areaAr?: string | null; venueAr?: string | null };
/** What the owner typed themselves, so the edit form shows only their own words. */
export type OwnArabic = { nameAr: string | null; areaAr: string | null; venueAr: string | null };
export type BookableScreen = PlaceArabic & { /** A made-up screen that shows how booking works. */ sample?: boolean; /** Map position, for the map view while booking. */ latitude?: number; longitude?: number; id: string; name: string; area: string; venue: string; owner: string; dailyAed: number; slots: number; country?: Country; currency?: string; details: ScreenDetails; photos?: string[]; videoUrl?: string | null } & AudienceFields;
export const audienceWords: Record<AudienceSource, string> = { counter: 'from a people counter the owner fitted', owner: "owner's figure", estimate: 'ORKIVA estimate from the type of venue' };
export const views = (value: number) => value.toLocaleString('en-US');
/** One short line about where a screen is and what it is, leaving out what the owner hasn't filled in. */
export function describeScreen(d: ScreenDetails | undefined): string {
  if (!d) return '';
  // In the reader's language. Arabic pages show the owner's Arabic address, else the building and
  // street where ORKIVA knows their Arabic; a name with no Arabic is left out there, as on the cards.
  const arabic = siteLang() === 'ar';
  const place = arabic
    ? (d.addressAr?.trim() || [d.building, d.street].map((part) => (part ? placeName(part) : '')).filter((part) => /[\u0621-\u064A]/.test(part)).join('، '))
    : [d.building, d.street].filter(Boolean).join(', ');
  // Sizes keep their left to right order inside Arabic text, so 10 × 4 never reads as 4 × 10.
  const size = d.widthM && d.heightM ? tf('{w} × {h} m', { w: `\u2066${d.widthM}`, h: `${d.heightM}\u2069` }) : '';
  if (isPrinted(d)) return [
    place, size,
    t('printed billboard'), d.lit ? t('lit at night') : '',
    tf('{n}+ days', { n: d.minDays ?? 7 }), tf('{n} days to put up', { n: d.leadDays ?? 3 }),
  ].filter(Boolean).join(' · ');
  return [
    place, size,
    d.resolution ? `\u2066${d.resolution.replace('x', ' × ')} px\u2069` : '',
    d.orientation === 'portrait' ? t('portrait') : d.orientation === 'landscape' ? t('landscape') : '',
    d.openHours ? tf('on {start} to {end}', { start: d.openHours.start, end: d.openHours.end }) : t('on all day'),
    tf('{n}s per play', { n: d.spotSeconds }),
  ].filter(Boolean).join(' · ');
}

export type MediaFacts = { kind: 'image' | 'video' | 'unknown'; width: number | null; height: number | null; seconds: number | null; bytes: number };
export type FitFinding = { id: string; level: 'blocked' | 'fix' | 'tip'; from: 'owner' | 'screen' | 'country'; title: string; detail: string; screens: Array<{ id: string; name: string; nameAr?: string | null }>; matched?: string[] };
export type AdCheck = { blockedScreens: Array<{ id: string; name: string; owner: string; reasons: string[] }>; findings: FitFinding[]; media: MediaFacts | null; summary: string;
  /** The words are for something that can't run on public screens here, so the ad can't be sent. */
  banned?: { nouns: string[]; matched: string[]; message: string };
  /** Ads like this usually need an ad permit: its number is asked for. */
  permitNeeded?: boolean };
export const checkAd = (input: { screens: string[]; title: string; copy: string; media: { kind: 'image' | 'video'; width: number; height: number; seconds?: number } | null; versions?: Array<{ width: number; height: number; screens: string[] }> }) => post<AdCheck>('/api/market/ad-check', input);
export type TopicId = 'alcohol' | 'gambling' | 'tobacco' | 'pork' | 'revealing' | 'dating' | 'politics-religion' | 'energy-drinks' | 'fast-food' | 'weight-loss' | 'crypto' | 'weapons';
export type BrandRules = { topics: TopicId[]; words: string[]; protectKids: boolean; updatedBy?: { name: string; at: string } };
export type BrandRulesView = { rules: BrandRules; topics: Array<{ id: TopicId; label: string; kids: boolean }> };
export const getBrandRules = () => request<BrandRulesView>('/api/market/brand-rules');
export const saveBrandRules = (rules: Pick<BrandRules, 'topics' | 'words' | 'protectKids'>) => put<BrandRulesView>('/api/market/brand-rules', rules);
export const bookableScreens = () => request<{ screens: BookableScreen[] }>('/api/market/screens');
export const listSubmissions = (status?: string) => request<{ submissions: Array<Stored<Submission>> }>(`/api/market/submissions${status ? `?status=${status}` : ''}`);
export type AudiencePackage = { id: string; name: string; description: string; hours: { start: string; end: string } | null; screens: string[]; areas: string[]; dailyViews: number; dailyAed: number };
export const audiencePackages = () => request<{ packages: AudiencePackage[] }>('/api/market/packages').then((r) => r.packages);
export const sendAd = (input: { title: string; copy: string; dataUrl?: string; fixes?: string; fixNote?: string; screens: string[]; validFrom: string; validTo: string; dailyHours?: { start: string; end: string }; moment?: { action: 'show' | 'pause' | 'boost'; text: string; conditions?: SavedMoment['conditions'] }; adPermit?: string; targetAge?: TargetAge; liveLine?: { template: string; position: 'top' | 'bottom' }; landingUrl?: string; qrOnScreen?: boolean; versions?: Array<{ creativeId: string; screens: string[]; fit: 'fill' | 'crop' }>;
  /** The total the brand saw when they pressed Send. The server answers 409 PRICE_CHANGED when it is no longer right. */ seenTotalAed?: number; currency?: string }) =>
  post<Stored<Submission>>('/api/market/submissions', input);
/** Uploads one resized version of a picture ad, before the ad is sent. */
export const uploadAdVersion = (input: { title: string; dataUrl: string }) => post<{ id: string; sha256: string; width: number | null; height: number | null }>('/api/market/ad-versions', input);
export const repeatAd = (id: string, input: { validFrom: string; validTo: string }) =>
  post<{ submission: Stored<Submission>; leftOut: Array<{ id: string; name: string }> }>(`/api/market/submissions/${encodeURIComponent(id)}/repeat`, input);
export const cancelAd = (id: string) => post<Stored<Submission>>(`/api/market/submissions/${encodeURIComponent(id)}/cancel`, {});
/** The brand sends a changed ad back to the same review: same screens and dates, new file, name, words, website or live text. */
export const sendChanges = (id: string, input: { title?: string; copy?: string; dataUrl?: string; landingUrl?: string; liveLine?: { template: string; position: 'top' | 'bottom' }; adPermit?: string; fixNote?: string }) =>
  post<Stored<Submission>>(`/api/market/submissions/${encodeURIComponent(id)}/changes`, input);
/** `seen` is the version the reviewer looked at, so a decision never lands on an ad that changed in the meantime. */
export const decide = (id: string, decision: 'approve' | 'refuse' | 'changes', note: string, seen?: { sha256: string; updatedAt: string }) =>
  post<Stored<Submission>>(`/api/market/submissions/${encodeURIComponent(id)}/decision`, { decision, note, ...(seen ? { seen } : {}) });
export const creativeFileUrl = (id: string) => `/api/market/creatives/${encodeURIComponent(id)}/file`;
export async function creativeBlobUrl(id: string): Promise<string> {
  const response = await fetch(apiUrl(creativeFileUrl(id)), { headers: getWorkspaceRequestHeaders() });
  if (!response.ok) throw new Error('The file could not be loaded');
  return URL.createObjectURL(await response.blob());
}

export type AlertClaims = {
  aid: string; kind: 'alert'; severity: 'emergency' | 'warning' | 'information'; headline: string; message: string; headlineAr?: string; messageAr?: string;
  areas: string[]; screens: string[]; validFrom: string; validTo: string; issuedBy: { name: string; organization: string }; issuedAt: string;
};
export type AlertRecord = { token: string; claims: AlertClaims; endedBy?: { name: string; at: string }; reachedNow?: number };
export const listAlerts = () => request<{ alerts: Array<Stored<AlertRecord>> }>('/api/market/alerts');
export const sendAlert = (input: { headline: string; message: string; headlineAr: string; messageAr: string; severity: string; minutes: number; areas: string[]; everyScreen: boolean }) => post<Stored<AlertRecord>>('/api/market/alerts', input);
export const endAlert = (id: string) => post<Stored<AlertRecord>>(`/api/market/alerts/${encodeURIComponent(id)}/end`, {});

export type Written = { summary: string; tips: string[]; ai: AiTrace };
export type AreaRow = {
  area: string; screens: number; online: number; permits: { valid: number; expiringSoon: number; expired: number; missing: number };
  approvalsIssued: number; approvalsPulled: number; plays: number; violations: number; playHours: number; alerts: number;
};
export type GovernmentReport = Written & {
  period: { from: string; to: string; days: number };
  totals: { screens: number; online: number; permitsValid: number; permitsExpiringSoon: number; permitsExpired: number; permitsMissing: number; approvalsIssued: number; approvalsPulled: number; plays: number; violations: number; playHours: number; alerts: number };
  areas: AreaRow[]; fees: { perApprovalAed: number; totalAed: number } | null;
  countries?: string[];
  revenue?: RevenueRow[];
};
export type RevenueRow = {
  country: string; countryName: string; currency: string; bookingsPaid: number; screenTimeAed: number; toOwnersAed: number;
  platformFeesAed: number; governmentAed: number; vatAed: number; dueAed: number; governmentPercent: number; ownersKeepPercent: number;
};
export const governmentReport = (days: number) => request<GovernmentReport>(`/api/market/reports?days=${days}`);

export type AdResult = {
  tid: string; title: string; state: 'running' | 'scheduled' | 'finished' | 'pulled' | 'cancelled'; validFrom: string; validTo: string;
  /** Approved, but its bill is still to pay, so it doesn't play yet. */
  awaitingPayment?: boolean;
  /** Running, but off every screen's list right now because its moment isn't on. */
  waitingForMoment?: boolean;
  screensBooked: number; screensPlayed: number; plays: number; hours: number; lastPlayedAt: string | null; pullReason: string | null;
  views: number;
  /** The ad's share of all play time on its screens in the period, 0 to 1. Null before anything played. */
  shareOfScreenTime?: number | null;
  /** Energy and CO2 for the seconds the ad played, estimated from each screen's power and its country's grid. */
  carbon?: { kWh: number; kgCo2e: number; gramsPerThousandViews: number | null } | null;
  posters?: { boards: number; up: number; daysOnDisplay: number } | null;
  /** Plays on each day of the period, when the server sends them. */
  daily?: Array<{ date: string; plays: number }>;
  topScreens: Array<PlaceArabic & { screenId: string; name: string; area: string; plays: number; hours: number; views: number }>;
};
export type BrandResults = Written & { period: { from: string; to: string; days: number }; totals: { ads: number; running: number; plays: number; views: number; hours: number }; ads: AdResult[] };
export const brandResults = (days: number) => request<BrandResults>(`/api/market/results?days=${days}`);

export type HealthRow = PlaceArabic & { id: string; name: string; area: string; owner: string; format?: 'digital' | 'printed'; state: 'good' | 'attention' | 'problem'; reasons: Array<{ code: string; level: string; text: string; fix: string }>; lastSeenAt: string | null; playsThisWeek: number };
export type Health = Written & { counts: { good: number; attention: number; problem: number }; screens: HealthRow[] };
export const screenHealth = () => request<Health>('/api/market/health');

export type HourPrice = { hour: number; busy: number; cpm: number; band: 'peak' | 'normal' | 'quiet' };
export type Pricing = {
  country?: string; currency?: string; weekendDays?: number[];
  venueType: string; floor: { suggestedCpm: number; rangeLow: number; rangeHigh: number; adjustments: string[]; basis: string; comparables: Array<{ id: string; name: string; location: string; cpm: number; footfall: number }> };
  weekday: HourPrice[]; weekend: HourPrice[]; adjustPercent: { peak: number; normal: number; quiet: number }; explanation: string; note: string; ai: AiTrace;
  /** With a screenId: what the screen's bookings say about its daily price. A suggestion only. */
  priceHint?: PriceHint | null;
};
export const hourlyPricing = (input: { category: string; location: string; footfall: number; resolution?: string; screenId?: string; country?: string }) => post<Pricing>('/api/market/pricing', input);

// ------------------------------------------------------------------ what the AI learned from bookings and plays

export type Confidence = 'none' | 'low' | 'medium' | 'high';
export type PriceHint = { kind: 'raise' | 'lower' | 'keep' | 'wait'; low: number | null; high: number | null; currency: string; text: string };
export type LearnedScreen = PlaceArabic & {
  id: string; name: string; area: string; days: number; bookings: number; brands: number; rebookers: number; rebookRate: number | null;
  bookedDays: number; bookedShare: number | null; playedBookings: number; expectedPlays: number; deliveredPlays: number; deliveryDays: number;
  deliveryRate: number | null; violations: number; audienceRatio: number | null; countedDays: number;
  confidence: Confidence; deliveryConfidence: Confidence; score: number;
  dailyPrice: number | null; currency: string; lessons: string[]; priceHint: PriceHint | null;
};
export type LearnedPlatform = {
  screens: number; byConfidence: Record<Confidence, number>; enoughData: number; averageDelivery: number | null;
  counters: { screens: number; ratio: number | null }; busy: number; quiet: number; violations: number;
};
type LearningBase = { windowDays: number; updatedAt: string; howUsed: string[]; note: string; summary: string };
export type AiLearning =
  | (LearningBase & { space: 'owners' | 'team'; screens: LearnedScreen[]; platform?: undefined; lessons?: undefined })
  | (LearningBase & { space: 'brands'; lessons: string[]; screens: Array<PlaceArabic & { id: string; name: string; area: string; confidence: Confidence; points: number; line: string }>; platform: { screens: number; enoughData: number; averageDelivery: number | null } })
  | (LearningBase & { space: 'team' | 'government'; platform: LearnedPlatform; lessons: string[]; screens?: undefined });
/** What ORKIVA's own AI learned from the last 90 days of bookings and plays. Owners see their screens; the team and regulators a summary. */
export const aiLearning = (screenId?: string) => request<AiLearning>(`/api/ai/learning${screenId ? `?screenId=${encodeURIComponent(screenId)}` : ''}`);

/** found: false when the server had no answer, only a page that may fit. translate: an English help article with an Arabic version on the website. */
export type AskAnswer = { space: Space; answer: string; found: boolean; translate: boolean; actions: Array<{ id: string; label: string; path: string }>; ai: AiTrace };
export const askOrkiva = (question: string) => post<AskAnswer>('/api/market/ask', { question });

export type HelpArticle = { id: string; question: string; answer: string };
export type SupportAnswer = { answer: string; answered: boolean; articles: HelpArticle[]; ai: AiTrace };
export type TicketStatus = 'open' | 'in_progress' | 'answered' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TicketCategory = 'booking' | 'approval' | 'payment' | 'screens' | 'payout' | 'account' | 'other';
export type TicketContext = { page?: string; ref?: string };
export type Ticket = {
  subject: string; space: Space; organizationName: string; createdBy: { id: string; name: string; email?: string }; messages: Array<{ from: 'customer' | 'team'; name: string; at: string; text: string }>;
  category?: TicketCategory; priority?: TicketPriority; assignee?: { id: string; name: string } | null; context?: TicketContext;
  guest?: { name: string; email: string; organization: string; contactRequestId: string };
  history?: Array<{ at: string; by: string; from: 'team' | 'customer'; field: 'status' | 'priority' | 'assignee'; to: string }>;
  /** The help chat sent with "Talk to a person". */
  chat?: Array<{ from: 'person' | 'assistant'; text: string }>;
};
export const helpArticles = () => request<{ articles: HelpArticle[] }>('/api/market/help');
export const askSupport = (question: string) => post<SupportAnswer>('/api/market/support/ask', { question });
export type TicketFilter = { q?: string; priority?: string; assignee?: string; category?: string };
export const listTickets = (status?: string, filter: TicketFilter = {}) => {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  for (const [name, value] of Object.entries(filter)) if (value) query.set(name, value);
  const text = query.toString();
  return request<{ tickets: Array<Stored<Ticket>> }>(`/api/market/tickets${text ? `?${text}` : ''}`);
};
export const openTicket = (subject: string, message: string, extra: { category?: TicketCategory; context?: TicketContext; chat?: Ticket['chat'] } = {}) => post<Stored<Ticket>>('/api/market/tickets', { subject, message, ...extra });
export const updateTicket = (id: string, change: { status?: TicketStatus; priority?: TicketPriority; assignee?: string }) =>
  request<Stored<Ticket>>(`/api/market/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(change) });
export const supportAgents = () => request<{ agents: Array<{ id: string; name: string }> }>('/api/market/support/agents');
export type ContactRequest = {
  id: string; name: string; email: string; organization: string; role: string | null; market: string | null; message: string;
  status: string; source: string; createdAt: string; handledAt: string | null; handledBy: string | null; note: string | null; ticketId: string | null;
};
export const listContactRequests = (status?: string, q?: string) => {
  const query = new URLSearchParams();
  if (status) query.set('status', status);
  if (q) query.set('q', q);
  const text = query.toString();
  return request<{ available: boolean; requests: ContactRequest[] }>(`/api/market/contact-requests${text ? `?${text}` : ''}`);
};
export const updateContactRequest = (id: string, change: { status?: 'new' | 'handled'; note?: string }) =>
  request<ContactRequest>(`/api/market/contact-requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(change) });
export const contactRequestToTicket = (id: string) => post<Stored<Ticket>>(`/api/market/contact-requests/${encodeURIComponent(id)}/ticket`, {});
export const replyTicket = (id: string, message: string, close = false) => post<Stored<Ticket>>(`/api/market/tickets/${encodeURIComponent(id)}/reply`, { message, close });

export const when = (iso: string | null) => (iso ? fmtDateTime(iso, { timeZone: 'Asia/Dubai', dateStyle: 'medium', timeStyle: 'short' }, 'en-GB') : '—');
export const aiLabel = (ai: AiTrace) => (ai.mode === 'claude' ? 'Outside AI, rules checked' : 'Automatic suggestion');

// ------------------------------------------------------------------ listings, bookings, money

export type Listing = {
  screenId: string; screenName: string; area: string; venue: string; screenNameAr?: string | null; ownerOrganizationId: string; ownerName: string;
  dailyAed: number; slots: number; latitude: number | null; longitude: number | null; country?: Country; paused: boolean; pausedNote?: string; details?: ScreenDetails;
  audience?: { dailyViews: number | null; cpmAed: number | null }; updatedBy: { name: string; at: string };
};
export type ListingRow = PlaceArabic & {
  /** The owner's own Arabic, for the edit form. */
  ownArabic?: OwnArabic;
  screenId: string; name: string; area: string; venue: string; owner: string; permitStatus: string; listing: Listing | null; bookedNow: number;
  permitRef: string | null; permitExpiresOn: string | null; permitReviewNote: string | null;
  /** A new permit is being checked; the screen can still be booked up to acceptedUntil. */
  renewalWaiting?: boolean; renewalRefused?: boolean; acceptedUntil?: string | null;
  country?: Country; permitFile?: { name: string; mime: string; size: number; uploadedAt: string } | null;
  latitude: number; longitude: number; pinned: boolean;
  reach: { dailyViews: number; source: AudienceSource; countedDays?: number };
  /** The owner's photos of the screen, and its video. */
  photos?: string[]; videoUrl?: string | null;
  /** When the screen's player last checked in; null when it never connected. */
  lastSeenAt?: string | null;
};
export const listListings = () => request<{ screens: ListingRow[] }>('/api/market/listings');
export type ScreenMediaResult = { photos: string[]; videoUrl: string | null };
/** Adds a photo or the video of a screen. The file goes as a data URL, checked on the server. */
/** The owner's own Arabic for a screen's name, area and address. An empty value clears it. */
export const saveScreenNames = (screenId: string, input: { nameAr: string; areaAr: string; venueAr: string }) =>
  put<{ screenId: string; ownArabic: OwnArabic } & PlaceArabic>(`/api/market/screens/${encodeURIComponent(screenId)}/names`, input);
export const addScreenMedia = (screenId: string, input: { kind: 'photo' | 'video'; name: string; dataUrl: string }) =>
  post<ScreenMediaResult>(`/api/market/listings/${encodeURIComponent(screenId)}/media`, input);
export const removeScreenMedia = (screenId: string, url: string) =>
  remove<ScreenMediaResult>(`/api/market/listings/${encodeURIComponent(screenId)}/media/${encodeURIComponent(url.split('/').pop() ?? '')}`);
export type DetailsInput = { building?: string; street?: string; widthM?: number | null; heightM?: number | null; resolution?: string; orientation?: 'landscape' | 'portrait' | null; openFrom?: string; openTo?: string; spotSeconds?: number; nearby?: NearbyTag[]; format?: 'digital' | 'printed'; printAed?: number; minDays?: number; leadDays?: number; lit?: boolean; powerW?: number | null };
export const saveListing = (screenId: string, input: Partial<Pick<Listing, 'dailyAed' | 'slots' | 'latitude' | 'longitude' | 'country' | 'paused' | 'pausedNote'>> & DetailsInput & { nameAr?: string; areaAr?: string; venueAr?: string; dailyViews?: number | null; cpmAed?: number | null }) =>
  put<Stored<Listing>>(`/api/market/listings/${encodeURIComponent(screenId)}`, input);

export type BookingLine = { screenId: string; screenName: string; area: string; screenNameAr?: string | null; areaAr?: string | null; ownerOrganizationId: string; ownerName: string; dailyAed: number; days: number; amountAed: number; ownerFeeRate?: number; views?: number; audienceSource?: AudienceSource; format?: 'digital' | 'printed'; printAed?: number; leadDays?: number };
export type Quote = { from: string; to: string; days: number; dayShare: number; lines: BookingLine[]; subtotalAed: number; serviceFeeAed: number; brandFeeRate: number; vatAed: number; totalAed: number; views: number; cpmAed: number | null; cpmAllInAed?: number | null; country?: Country; currency?: string; vatRate?: number };
export type PlannerAsk = {
  product: string; ageMin: number | null; ageMax: number | null; interests: string[]; places: NearbyTag[]; country: Country;
  budget: number | null; days: number; startOn: string; hours: { start: string; end: string } | null; cities: string[]; blocked: string | null; notes: string[];
};
export type PlannedScreen = PlaceArabic & { id: string; name: string; area: string; venue: string; owner: string; places: string[]; why: string; dailyViews: number | null; dailyPrice: number; currency: string; score: number; /** What past bookings and plays said about this screen, when they moved its rank. */ learned?: string };
export type CampaignPlan = { id: 'best' | 'reach' | 'starter'; name: string; summary: string; screens: PlannedScreen[]; quote: Quote };
export type PlanResult = { ask: PlannerAsk; trace: AiTrace; placeLabels: Record<string, string>; plans: CampaignPlan[]; considered: number; message: string | null };
/** The AI planner: a brand describes the product, audience, budget and country in plain words, and gets screens across the country that fit. */
export const planCampaign = (input: { brief: string; country?: Country; budget?: number; days?: number; startOn?: string }) => post<PlanResult>('/api/market/plan', input);
export const quote = (input: { screens: string[]; validFrom: string; validTo: string; dailyHours?: { start: string; end: string } }) => post<Quote>('/api/market/quote', input);

export type ForecastScreen = PlaceArabic & {
  id: string; name: string; area: string; format: 'digital' | 'printed'; source: 'counter' | 'owner' | 'estimate';
  peopleInHours: number; share: number; shareIfNoMoreBook: number; otherAds: number; slots: number;
  playsPerDay: number | null; spotSeconds: number | null; viewsPerDay: number; views: number;
  watts: number; powerBasis: 'owner' | 'size' | 'typical' | 'unlit'; kWh: number; kgCo2e: number;
  /** Share of booked plays the screen played before, when the forecast used it. */
  pastDelivery?: number | null;
};
export type Forecast = {
  days: number; country: string; currency: string;
  views: { expected: number; low: number; high: number; ifNoMoreBook: number };
  cpmAed: number | null;
  /** All in, with the ORKIVA fee and VAT: the basis the booking's total uses. */
  cpmAllInAed?: number | null;
  daily: Array<{ date: string; views: number; weekend: boolean }>;
  busiestHours: { start: string; end: string } | null;
  screens: ForecastScreen[];
  carbon: { kWh: number; kgCo2e: number; gramsPerThousandViews: number | null; gridKgPerKwh: number; gridSource: 'set' | 'default' };
  notes: string[];
};
export const forecast = (input: { screens: string[]; validFrom: string; validTo: string; dailyHours?: { start: string; end: string } }) => post<Forecast>('/api/market/forecast', input);
export type Booking = { submissionId: string | null; title: string; brandName: string; from: string; to: string; days: number; dayShare: number; lines: BookingLine[]; subtotalAed: number; invoiceId?: string; country?: Country; currency?: string;
  /** The reviewer took the ad off the screens: when, why, and the day it had been booked to. */
  pulled?: { at: string; reason: string; bookedTo: string } };
/** A booking that has ended: its last day has passed. One waiting for approval hasn't run yet, so it never counts as ended. */
export const bookingEnded = (b: { status: string; data: { to: string } }, now = Date.now()) => b.status !== 'held' && Date.parse(b.data.to) < now;
/** Bookings running now or still to come: waiting for approval or booked, not released and not ended. The one count every bookings figure uses. */
export const currentBookings = <B extends { status: string; data: { to: string } }>(list: B[], now = Date.now()) => list.filter((b) => b.status !== 'released' && !bookingEnded(b, now));
export const listBookings = () => request<{ bookings: Array<Stored<Booking>> }>('/api/market/bookings');

export type Invoice = {
  bookingId: string; submissionId: string | null; title: string; brandName: string; from: string; to: string; lines: BookingLine[];
  subtotalAed: number; serviceFeeAed?: number; brandFeeRate?: number; vatAed: number; totalAed: number; feeRate: number; issuedAt: string; dueOn: string;
  country?: Country; currency?: string; vatRate?: number;
  payment?: { provider: string; reference: string; live: boolean; at: string; by: string };
  einvoice?: EInvoiceStamp;
  /** The buyer's tax details, when the brand had saved them before the invoice was issued. */
  buyerVatNumber?: string; buyerLegalName?: string;
  /** Screens paused part-way, with the money for the unused days to go back to the brand. */
  paused?: Record<string, PausedScreen>;
  /** Credit notes issued on this invoice. */
  credits?: Array<{ id: string; number: string; totalAed: number; at: string; screenId?: string }>;
};
/** E-invoice details given when the invoice was issued: number, counter, hash chain and, in Saudi Arabia, ZATCA's QR. */
export type EInvoiceStamp = {
  number: string; uuid: string; icv: number; previousHash: string; hash: string;
  profile: 'zatca' | 'pint-ae' | 'basic'; type: 'simplified' | 'standard'; qr?: string; sampleSeller: boolean;
  /** False on a plain bill, made while ORKIVA's tax details aren't set up. */
  taxDocument?: false;
  /** The seller as it was when the bill was issued. The VAT number and address are empty on a plain bill. */
  seller?: { name: string; nameAr: string; vatNumber: string; street: string; city: string; postalCode: string };
  clearance: { status: 'not_sent' | 'sent' | 'accepted' | 'rejected'; at?: string; reference?: string };
};
export type InvoiceRow = Stored<Invoice> & { overdue: boolean };
/** A short, readable form of an invoice's internal id, for an invoice from before e-invoices: "INV-741C7887". */
export const shortInvoiceId = (id: string) => `INV-${(id.replace(/^inv-(\d{4}-)?/i, '').replace(/[^a-z0-9]/gi, '') || id).slice(0, 8).toUpperCase()}`;
/** The number people see on a bill: its e-invoice number ("AE-2026-000012"), or the short form for an old one. */
export const invoiceNumber = (row: { id: string; data: { einvoice?: { number?: string } | null } }) => row.data.einvoice?.number || shortInvoiceId(row.id);

// ------------------------------------------------------------------ budget pacing

export type PausedScreen = { at: string; by: string; auto: boolean; unusedDays: number; unusedAed: number; refundAed: number; reason: string; ticketId?: string;
  /** Already given back, or part of the refund request opened when the reviewer took the ad off. */
  refunded?: boolean; refundRequestId?: string };
export type ScreenPace = {
  screenId: string; name: string; area: string; plays: number; expectedViews: number; deliveredViews: number;
  index: number | null; status: 'waiting' | 'strong' | 'on_pace' | 'behind' | 'weak' | 'paused' | 'printed'; paused?: PausedScreen;
};
export type Pacing = {
  submissionId: string; state: 'not_running' | 'scheduled' | 'running' | 'finished'; note?: string; screens: ScreenPace[];
  invoiceId?: string; title?: string; currency?: string; from?: string; to?: string; totalDays?: number; elapsedDays?: number; remainingDays?: number;
  budgetAed?: number; plannedSpendAed?: number; dailySpendAed?: number; refundedAed?: number; expectedViews?: number; deliveredViews?: number;
  index?: number | null; status?: string; autoPause?: boolean; tips?: string[];
};
export const pacingFor = (submissionId: string) => request<Pacing>(`/api/market/submissions/${encodeURIComponent(submissionId)}/pacing`);
export const setAutoPause = (submissionId: string, autoPause: boolean) => put<{ autoPause: boolean }>(`/api/market/submissions/${encodeURIComponent(submissionId)}/pacing`, { autoPause });
export const pauseScreen = (submissionId: string, screenId: string, reason?: string) =>
  post<PausedScreen & { screenId: string; currency: string }>(`/api/market/submissions/${encodeURIComponent(submissionId)}/screens/${encodeURIComponent(screenId)}/pause`, { reason });
export const listInvoices = () => request<{ invoices: InvoiceRow[]; paymentReady?: boolean; /** ORKIVA's bank details per country with an unpaid bill; null when none are set yet. */ bankDetails?: Record<string, string[] | null> }>('/api/market/invoices');
export const payInvoice = (id: string) => post<InvoiceRow>(`/api/market/invoices/${encodeURIComponent(id)}/pay`, {});
export const markInvoicePaid = (id: string, reference: string) => post<InvoiceRow>(`/api/market/invoices/${encodeURIComponent(id)}/mark-paid`, { reference });

// ------------------------------------------------------------------ tax details and credit notes

export type TaxAddress = { building?: string; street: string; district?: string; city: string; postalCode: string };
export type TaxDetails = { legalName: string; registrations: Partial<Record<Country, { vatNumber: string; address: TaxAddress }>>; updatedBy?: { name: string; at: string } };
export type TaxDetailsView = { details: TaxDetails; countries: Array<{ country: Country; name: string; vatNumber: string; address: string; /** False until ORKIVA's own VAT number is set there. */ taxInvoices?: boolean }> };
export const getTaxDetails = () => request<TaxDetailsView>('/api/market/tax-details');
export const saveTaxDetails = (details: Pick<TaxDetails, 'legalName' | 'registrations'>) => put<TaxDetailsView>('/api/market/tax-details', details);

export type CreditNote = {
  invoiceId: string; title: string; brandName: string; buyerVatNumber?: string; buyerLegalName?: string; screenId?: string;
  credit: { invoiceNumber: string; invoiceIssuedAt: string; reason: string; itemName: string };
  subtotalAed: number; vatAed: number; totalAed: number; currency?: string; vatRate?: number; country?: Country; issuedAt: string; issuedBy: string;
  einvoice?: EInvoiceStamp;
};
export const listCreditNotes = () => request<{ creditNotes: Array<Stored<CreditNote>> }>('/api/market/credit-notes');
export const issueCreditNote = (invoiceId: string, input: { screenId: string } | { totalAed: number; reason: string }) =>
  post<Stored<CreditNote>>(`/api/market/invoices/${encodeURIComponent(invoiceId)}/credit-notes`, input);

export type Payout = {
  ownerOrganizationId: string; ownerName: string; amountAed: number; currency?: string; requestedBy: string; requestedAt: string;
  decision?: { by: string; at: string; note: string; provider?: string; reference?: string; live?: boolean };
};
/** availableAed is ready to ask for; onTheWayAed gets ready as the booked days run; paidAheadAed comes off the next bookings. */
export type EarningsTotals = { grossAed: number; feeAed: number; earnedAed: number; paidOutAed: number; availableAed: number; onTheWayAed: number; paidAheadAed: number };
/** The owner's bank account for payouts, with the IBAN masked. ready is false while ORKIVA can't store accounts safely. */
export type PayoutAccountView = { ready: boolean; /** Only the company's owner and administrators change it. */ canChange?: boolean; account: { accountName: string; bankName: string; iban: string; updatedBy: string; updatedAt: string } | null };
export const getPayoutAccount = () => request<PayoutAccountView>('/api/market/payout-account');
export const savePayoutAccount = (input: { accountName: string; bankName: string; iban: string; password?: string }) => put<PayoutAccountView>('/api/market/payout-account', input);
/** Finance only, in full, and logged on the server each time. */
export type FullPayoutAccount = { accountName: string; bankName: string; iban: string; updatedBy: string; updatedAt: string; changedSinceAsked: boolean };
export const payoutAccountFor = (payoutId: string) => request<FullPayoutAccount>(`/api/market/payouts/${encodeURIComponent(payoutId)}/account`);
export type Earnings = {
  currency?: string;
  totals: EarningsTotals;
  byCurrency?: Record<string, EarningsTotals>;
  feePercent: number;
  earnings: Array<{ invoiceId: string; title: string; brandName: string; screenName: string; screenNameAr?: string | null; from: string; to: string; paidAt: string; currency?: string; grossAed: number; feeAed: number; netAed: number; readyAed: number; onTheWayAed: number }>;
  payouts: Array<Stored<Payout>>;
};
export const ownerEarnings = () => request<Earnings>('/api/market/earnings');
export const requestPayout = (amountAed?: number, currency?: string) => post<Stored<Payout>>('/api/market/payouts', { ...(amountAed === undefined ? {} : { amountAed }), ...(currency ? { currency } : {}) });
export const decidePayout = (id: string, decision: 'send' | 'reject' | 'paid-by-transfer', note = '', reference = '', accountChecked = false) =>
  post<Stored<Payout>>(`/api/market/payouts/${encodeURIComponent(id)}/decision`, { decision, note, ...(reference ? { reference } : {}), ...(accountChecked ? { accountChecked } : {}) });

export type MapScreen = PlaceArabic & {
  id: string; name: string; area: string; venue: string; owner: string; mine: boolean; sample?: boolean; dailyAed: number | null; slots: number | null; freeSlots: number | null;
  online: boolean; permitStatus: string; paused: boolean; bookable: boolean; latitude: number; longitude: number; pinned: boolean; details?: ScreenDetails; country?: Country; currency?: string;
  /** The owner's first photo of the screen, the same picture the public marketplace shows; null when there is none. */
  photo?: string | null;
} & AudienceFields;
export const marketMap = () => request<{ space: Space; screens: MapScreen[] }>('/api/market/map');

export type AdminOverview = {
  totals: {
    screens: number; online: number; listed: number; paused: number; unlisted: number; bookingsHeld: number; bookingsConfirmed: number; adsWaiting: number;
    invoicesDue: number; dueAed: number; invoicesOverdue: number; paidAed: number; feesAed: number; ownerFeesAed: number; brandFeesAed: number;
    waitingPermit?: number; payoutsRequested: number; payoutsRequestedAed: number; payoutsPaidAed: number; openTickets: number; feePercent: number; ownerPercent: number; brandPercent: number;
    governmentShareAed?: number; orkivaNetAed?: number; refundedAed?: number; governmentPercent?: Record<string, number>;
  };
  otherCurrencies?: Record<string, { paid: number; due: number; fees: number; government?: number; net?: number; refunded?: number }>;
  payouts: Array<Stored<Payout> & { accountNow?: { tail: string; savedAt: string } | null; accountChanged?: boolean }>;
  invoices: InvoiceRow[];
  organizations: Array<{ id: string; name: string; kind: 'owner' | 'brand'; screens: number; bookings: number; spentAed: number }>;
};
export const adminOverview = () => request<AdminOverview>('/api/market/admin');

export type CommissionDeal = { organizationId: string; name: string; kind: 'owner' | 'brand'; percent: number; note: string; setBy: string; setAt: string };
export type CommissionSettings = { ownerPercent: number; brandPercent: number; deals: CommissionDeal[]; governmentPercent?: Record<string, number>; updatedBy: { name: string; at: string } | null;
  /** The team's view only: whether this person may change the rates and deals (the server's own rule). */
  canChange?: boolean };
export const commissionSettings = () => request<CommissionSettings>('/api/market/commission');
export const myCommission = () => request<{ ownerPercent?: number; brandPercent?: number; governmentPercent?: Record<string, number>; ownDeal?: boolean }>('/api/market/commission');
export const saveCommission = (input: { ownerPercent?: number; brandPercent?: number; governmentPercent?: Record<string, number> }) => put<CommissionSettings>('/api/market/commission', input);
export const saveCommissionDeal = (organizationId: string, input: { kind: 'owner' | 'brand'; percent: number; name: string; note?: string }) =>
  put<CommissionSettings>(`/api/market/commission/deals/${encodeURIComponent(organizationId)}`, input);
export const removeCommissionDeal = (kind: 'owner' | 'brand', organizationId: string) =>
  remove<CommissionSettings>(`/api/market/commission/deals/${kind}/${encodeURIComponent(organizationId)}`);
const percentText = (rate: number) => `${Math.round(rate * 10_000) / 100}%`;
export { percentText };

export type PartnerRow = { id: string; name: string; contactEmail: string; keyPrefix: string; status: 'active' | 'revoked'; createdAt: string; revokedAt: string | null; lastUsedAt: string | null };
/** canCreate: whether this person may issue a partner key (the server's own rule); any team member may turn one off. */
export const listPartners = () => request<{ partners: PartnerRow[]; canCreate?: boolean }>('/api/market/partners');
export const createPartner = (input: { name: string; contactEmail: string }) => post<{ partner: PartnerRow; key: string }>('/api/market/partners', input);
export const revokePartner = (id: string) => post<{ partner: PartnerRow }>(`/api/market/partners/${encodeURIComponent(id)}/revoke`, {});

/**
 * Money in the currency it was charged in: AED in the UAE, SAR in Saudi Arabia, QAR in Qatar.
 * Zero (or a missing amount) keeps its currency, "AED 0", so it never reads as a bare 0 or a dash,
 * and uses the same whole units as the amounts beside it.
 * Arabic pages show the same text: the site writes amounts with the currency code in both languages.
 */
export const aed = (value: number | null | undefined, currency: string | null | undefined = 'AED') => {
  const code = currency && /^[A-Z]{3}$/.test(currency) ? currency : 'AED';
  const amount = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  const rounded = Math.round(amount * 100) / 100;
  // A no-break space keeps the currency and the amount on one line.
  if (rounded === 0) return `${code}\u00a00`;
  const cents = Math.round(amount * 100) % 100 !== 0;
  return `${code}\u00a0${rounded.toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })}`;
};
/**
 * A total over rows that may be in different currencies, e.g. "AED 1,000 + SAR 2,415".
 * With nothing to add up it is zero in `currency` ("AED 0"), never a bare 0, so an
 * empty total reads like every other amount.
 */
export function moneyTotal(rows: Array<{ amount: number; currency?: string }>, currency: string = siteCurrency): string {
  const sums = new Map<string, number>();
  for (const row of rows) sums.set(row.currency ?? 'AED', (sums.get(row.currency ?? 'AED') ?? 0) + row.amount);
  if (!sums.size) return aed(0, currency);
  return [...sums].map(([currency, amount]) => aed(Math.round(amount * 100) / 100, currency)).join(' + ');
}
export const vatLabel = (rate: number | undefined) => `VAT ${Math.round((rate ?? 0.05) * 1000) / 10}%`;

/** A country code: AE, SA, QA, or one the ORKIVA Super Admin onboarded later (lib/countries). */
export type Country = string;
/**
 * The countries forms offer, in order: the live ones, and pilot ones for the ORKIVA team. Kept in
 * step with lib/countries (filled in place when the server's list arrives), so a select built from
 * it offers only countries open today.
 */
export const COUNTRIES: Array<{ code: Country; name: string; currency: string }> = [];
const fillCountries = () => { COUNTRIES.splice(0, COUNTRIES.length, ...placeCountries().map((c) => ({ code: c.code, name: c.nameEn, currency: c.currency }))); };
fillCountries();
onCountriesChange(fillCountries);
export const currencyOf = (country: Country | undefined) => currencyOfCountry(country);
export const countryName = (country: Country | undefined) => (country ? countryNameEn(country) : 'United Arab Emirates');
export type RegulatorOffice = { organizationId: string; name: string; countries: Country[] };
export const listRegulators = () => request<{ countries: Array<{ code: Country; name: string; currency: string; vatPercent: number }>; offices: RegulatorOffice[]; canChange?: boolean }>('/api/market/regulators');
export const saveRegulatorCountries = (organizationId: string, countries: Country[]) => put<{ offices: RegulatorOffice[] }>(`/api/market/regulators/${encodeURIComponent(organizationId)}`, { countries });


export type Study = {
  submissionId: string; title: string; places: string; note: string; requestedBy: { id: string; name: string; organization: string };
  result?: { summary: string; visitsExposed: number | null; visitsControl: number | null; liftPercent: number | null; provider: string; by: string; at: string };
};
export const listStudies = () => request<{ studies: Stored<Study>[] }>('/api/market/studies').then((r) => r.studies);
export const requestStudy = (input: { submissionId: string; places: string; note?: string }) => post<{ study: Stored<Study> }>('/api/market/studies', input).then((r) => r.study);
export const updateStudy = (id: string, input: { status: 'requested' | 'running' | 'done' | 'declined'; summary?: string; visitsExposed?: number | null; visitsControl?: number | null; provider?: string }) =>
  put<{ study: Stored<Study> }>(`/api/market/studies/${encodeURIComponent(id)}`, input).then((r) => r.study);

export type ExposureLog = { submissionId: string; truncated: boolean; rows: Array<{ screenId: string; hourStartUae: string; plays: number }> };
/** Where and when an ad played, per screen and hour. */
export const exposureLog = (submissionId: string) => request<ExposureLog>(`/api/market/submissions/${encodeURIComponent(submissionId)}/exposure`);
/** Downloads the ad's exposure log as a CSV file: when and where it played, per screen and hour, with no personal data. */
export async function downloadExposure(submissionId: string) {
  let response: Response;
  try {
    response = await fetch(apiUrl(`/api/market/submissions/${encodeURIComponent(submissionId)}/exposure?format=csv`), { headers: { ...getWorkspaceRequestHeaders() } });
  } catch {
    throw new Error("Couldn't reach ORKIVA. Check your connection and try again.");
  }
  if (!response.ok) throw new Error(friendlyError(response.status, (await response.json().catch(() => null))?.error));
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = `exposure-${submissionId}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ------------------------------------------------------------------ printed billboards and tracked links

export type InstallStatus = 'awaiting_payment' | 'to_print' | 'printed' | 'up' | 'down' | 'cancelled';
export type InstallStep = { step: InstallStatus; at: string; by: { id: string; name: string }; note?: string; photoId?: string; distanceM?: number | null };
export type Install = {
  submissionId: string; bookingId: string; screenId: string; screenName: string; area: string; country: Country; screenNameAr?: string | null; areaAr?: string | null;
  ownerOrganizationId: string; ownerName: string; brandOrganizationId: string; brandName: string; title: string;
  creativeId: string; mime: string; from: string; to: string; printAed: number; leadDays: number;
  link?: { code: string; url: string }; steps: InstallStep[]; late?: boolean;
};
export type InstallRow = Stored<Install> & { status: InstallStatus; printBy: string; daysOnDisplay: number; pulled: boolean; canTakeDown: boolean };
export const listInstalls = (submissionId?: string) => request<{ installs: InstallRow[] }>(`/api/market/installs${submissionId ? `?submission=${encodeURIComponent(submissionId)}` : ''}`).then((r) => r.installs);
export const advanceInstall = (id: string, input: { step: 'printed' | 'up' | 'down'; note?: string; photo?: string; latitude?: number; longitude?: number }) =>
  post<{ install: InstallRow & { far?: boolean } }>(`/api/market/installs/${encodeURIComponent(id)}/step`, input).then((r) => r.install);
export const installStepWords: Record<InstallStatus, string> = {
  awaiting_payment: 'Waiting for the brand to pay', to_print: 'Ready to print', printed: 'Printed', up: 'Poster up', down: 'Taken down', cancelled: 'Cancelled',
};

/** Fetches a file the API serves only to signed-in people, as a local URL for an <img> or a download. */
async function privateBlobUrl(path: string): Promise<string> {
  const response = await fetch(apiUrl(path), { headers: getWorkspaceRequestHeaders() });
  if (!response.ok) throw new Error(response.status === 404 ? 'That file is not available to you.' : 'The file could not be loaded');
  return URL.createObjectURL(await response.blob());
}
export const proofPhotoUrl = (photoId: string) => privateBlobUrl(`/api/market/proof-photos/${encodeURIComponent(photoId)}`);
export const artworkUrl = (installId: string) => privateBlobUrl(`/api/market/installs/${encodeURIComponent(installId)}/artwork`);
export const einvoiceQrUrl = (invoiceId: string) => privateBlobUrl(`/api/market/invoices/${encodeURIComponent(invoiceId)}/einvoice-qr.svg`);
export const einvoiceXmlUrl = (invoiceId: string) => privateBlobUrl(`/api/market/invoices/${encodeURIComponent(invoiceId)}/einvoice.xml`);
export const creditNoteQrUrl = (id: string) => privateBlobUrl(`/api/market/credit-notes/${encodeURIComponent(id)}/einvoice-qr.svg`);
export const creditNoteXmlUrl = (id: string) => privateBlobUrl(`/api/market/credit-notes/${encodeURIComponent(id)}/einvoice.xml`);
export const qrSvgUrl = (code: string) => privateBlobUrl(`/api/market/links/${encodeURIComponent(code)}/qr.svg`);

export type LinkRow = { screenId: string; screenName: string; area: string; screenNameAr?: string | null; areaAr?: string | null; code: string; link: string; scans: number; visitors: number; views: number; perThousandViews: number | null };
export type LinkResults = {
  submissionId: string; title: string; landingUrl: string | null; live: boolean; utm: Record<string, string>;
  screens: LinkRow[]; days: Array<{ day: string; scans: number }>; totalScans: number; totalViews: number;
};
export const linkResults = (submissionId: string) => request<LinkResults>(`/api/market/submissions/${encodeURIComponent(submissionId)}/links`);
export const linkResultsCsvUrl = (submissionId: string) => privateBlobUrl(`/api/market/submissions/${encodeURIComponent(submissionId)}/links?format=csv`);

/** Saves a local blob URL as a file, then frees it. */
export function saveBlob(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

// Company checks: the trade licence or commercial registration, checked once before ads or payouts.
export type CompanyCheckStatus = 'missing' | 'waiting' | 'verified' | 'refused' | 'expired';
export type CompanyCheck = {
  kind: 'brand' | 'owner'; organizationName: string; legalName: string; country: Country; number: string; taxNumber?: string; authority: string; expiresOn: string;
  file: { name: string; mimeType: string; size: number; uploadedAt: string };
  checks: Array<{ name: string; passed: boolean; blocking: boolean; detail: string }>;
  sentBy: { name: string; at: string }; decision?: { by: string; at: string; note: string };
};
export type CompanyDocuments = Record<Country, { document: string; numberHint: string; authorities: string[]; taxIdLabel?: string; taxIdHint?: string }>;
export type MyCompanyCheck = { status: CompanyCheckStatus; check: CompanyCheck | null; updatedAt: string | null; kind: 'brand' | 'owner'; required: boolean; documents: CompanyDocuments };
export type CompanyCheckRow = { organizationId: string; status: CompanyCheckStatus; check: CompanyCheck; updatedAt: string };
export type CompanyCheckSettings = { brandsBeforeAd: boolean; ownersBeforePayout: boolean; updatedBy?: { name: string; at: string } };
export const myCompanyCheck = () => request<MyCompanyCheck>('/api/market/company-check');
export const sendCompanyCheck = (input: { country: Country; legalName: string; number: string; taxNumber?: string; authority: string; expiresOn: string; file: { name: string; mimeType: string; dataBase64: string } }) =>
  put<{ status: CompanyCheckStatus; check: CompanyCheck }>('/api/market/company-check', input);
/** Suggests the number, expiry, name and issuer from a picked document, read on the platform. Nothing is saved. */
export const readCompanyDocument = (input: { country: Country; file: { name: string; mimeType: string; dataBase64: string } }) =>
  post<{ number: string | null; expiresOn: string | null; legalName: string | null; authority: string | null; readable: boolean; note: string }>('/api/market/company-check/read', input);
export const listCompanyChecks = () => request<{ checks: CompanyCheckRow[]; settings: CompanyCheckSettings; off: boolean; canChangeSettings?: boolean }>('/api/market/company-checks');
export const decideCompanyCheck = (organizationId: string, decision: 'verify' | 'refuse', note: string) =>
  post<{ status: CompanyCheckStatus }>(`/api/market/company-checks/${encodeURIComponent(organizationId)}/decision`, { decision, note });
export const saveCompanyCheckSettings = (input: Partial<Pick<CompanyCheckSettings, 'brandsBeforeAd' | 'ownersBeforePayout'>>) =>
  put<{ settings: CompanyCheckSettings }>('/api/market/company-checks/settings', input);
export async function companyCheckFileUrl(organizationId: string): Promise<string> {
  const response = await fetch(apiUrl(`/api/market/company-checks/${encodeURIComponent(organizationId)}/file`), { headers: getWorkspaceRequestHeaders() });
  if (!response.ok) throw new Error('The document could not be loaded');
  return URL.createObjectURL(await response.blob());
}

// Bulk screen upload: a CSV checked first, then every row added or none.
export type BulkRow = { row: number; name: string; area: string; problems: string[]; warnings: string[]; read?: string[] };
/** What the file reader understood: how it read the file, which row held the headers, and which column is which. */
export type BulkUnderstood = { readAs: string; headerRow: number; skippedRows: number; columns: Array<{ column: string; label: string; how: 'exact' | 'similar' }> };
export type BulkResult = { rows: BulkRow[]; ready: boolean; ignored: string | null; understood?: BulkUnderstood; added: Array<{ row: number; screenId: string; name: string; deviceKey: string }> };
/** A CSV's text, or any spreadsheet file (.xlsx, .csv, .tsv) as base64 with its name. */
export type BulkUpload = { csv: string } | { file: string; fileName: string };
export const bulkScreens = (upload: BulkUpload, dryRun: boolean) => post<BulkResult>('/api/market/screens/bulk', { ...upload, dryRun });
export const BULK_TEMPLATE = [
  'name,area,venue,country,building,street,latitude,longitude,price per day,slots,format,width m,height m,resolution,on from,off at,spot seconds,permit number,permit expiry',
  'Lift Lobby Screen,Dubai Marina,Marina Mall,UAE,Marina Mall,Al Marsa Street,25.0772,55.1403,800,6,digital,1.2,2.1,1080x1920,08:00,23:00,10,DM-12345,2027-06-30',
  'Olaya Tower Billboard,Olaya,Olaya Tower,Saudi Arabia,,King Fahd Road,24.6905,46.6851,1500,1,printed,12,4,,,,,,',
].join('\r\n');

// Owner calendar: closed days per screen, and how full each day is.
export type CalendarDay = { date: string; booked: number; full: boolean; past: boolean; closed: { id: string; note: string } | null };
export type ScreenCalendar = { screenId: string; name: string; country: Country; month: string; today: string; slots: number; listed: boolean; paused: boolean; days: CalendarDay[]; blocks: Array<{ id: string; from: string; to: string; note: string; by: string }> };
export const screenCalendar = (screenId: string, month?: string) => request<ScreenCalendar>(`/api/market/screens/${encodeURIComponent(screenId)}/calendar${month ? `?month=${encodeURIComponent(month)}` : ''}`);
export const closeDays = (screenId: string, input: { from: string; to: string; note?: string }) => post<Stored<{ screenId: string; from: string; to: string; note: string }>>(`/api/market/screens/${encodeURIComponent(screenId)}/closed-days`, input);
export const openDays = (screenId: string, blockId: string) => remove<{ opened: string }>(`/api/market/screens/${encodeURIComponent(screenId)}/closed-days/${encodeURIComponent(blockId)}`);

// Brand view: which days are free on the screens they picked.
export type FreeDay = { date: string; state: 'past' | 'free' | 'some' | 'full'; notFree: string[]; notFreeIds?: string[] };
/** Busy-day swaps: other dates and similar free screens when the picked ones are full or closed. */
export type SwapDate = { validFrom: string; validTo: string; shiftDays: number; totalAed: number; currency: string; views: number };
export type SwapScreen = PlaceArabic & { id: string; name: string; area: string; venue: string; dailyAed: number; currency: string; distanceKm: number; dailyViews: number; reasons: string[]; totalAed: number };
export type Swaps = { fits: boolean; problem: string | null; dates: SwapDate[]; swaps: Array<{ screenId: string; screenName: string; screenNameAr?: string | null; problem: string; code: string; options: SwapScreen[] }> };
export const swapsFor = (input: { screens: string[]; validFrom: string; validTo: string; dailyHours?: { start: string; end: string } }) => post<Swaps>('/api/market/swaps', input);
/** Brands: how many of these screens are free on each day of up to 62 days, and which are free on all of them (lib/screen-filter-dates). */
export const freeDays = (input: { from: string; to: string; screens?: string[] }) => post<import('@/lib/screen-filter-dates').FreeDaysReply>('/api/market/availability/days', input);
export const availability = (screens: string[], month?: string) => post<{ month: string; today: string; country: Country; days: FreeDay[] }>('/api/market/availability', { screens, month });

// Refund requests: the brand asks, the ORKIVA team decides, and a credit note pays it back.
export type RefundReason = 'cancel' | 'not_shown' | 'other' | 'pulled';
export const refundReasonWords: Record<RefundReason, string> = { cancel: 'Cancel the ad', not_shown: "The ad didn't play as booked", other: 'Something else', pulled: 'Taken off by the reviewer' };
export type RefundRequest = {
  invoiceId: string; invoiceNumber: string | null; submissionId: string | null; title: string; brandName: string; currency: string; from: string; to: string;
  /** What the whole unused days are worth today, when the server works it out again; suggestedAed is from the day it was asked. */
  amountNowAed?: number | null;
  reason: RefundReason; note: string; suggestedAed: number | null; beforeStart: boolean; requestedBy: string; requestedAt: string;
  decision?: { by: string; at: string; approved: boolean; amountAed?: number; note: string; creditNoteId?: string; creditNoteNumber?: string };
};
export type RefundEstimate = { invoiceId: string; currency: string; remaining: number; beforeStart: boolean; finished: boolean; suggestedAed: number; lines: Array<{ screenId: string; screenName: string; unusedDays: number; unusedAed: number; refundAed: number }> };
export const refundEstimate = (invoiceId: string) => request<RefundEstimate>(`/api/market/invoices/${encodeURIComponent(invoiceId)}/refund-estimate`);
export const requestRefund = (invoiceId: string, input: { reason: RefundReason; note?: string }) => post<Stored<RefundRequest>>(`/api/market/invoices/${encodeURIComponent(invoiceId)}/refund-request`, input);
/** The fresh figure sits on the request or in its data, or is missing on an older server. */
export type RefundRow = Stored<RefundRequest> & { amountNowAed?: number | null };
export const refundNow = (row: RefundRow): number | null => row.amountNowAed ?? row.data.amountNowAed ?? null;
export const listRefunds = () => request<{ requests: RefundRow[] }>('/api/market/refund-requests').then((r) => r.requests);
/** The refund checker: what the play records say about a refund request. ORKIVA team only. */
export type RefundScreenCheck = {
  screenId: string; screenName: string; screenNameAr?: string | null; printed: boolean; daysChecked: number; daysPlayed: number; plays: number; usualPlays: number | null;
  darkDays: string[]; shortDays: string[]; pausedOn: string | null; suggestedAed: number; note: string;
};
export type RefundCheck = {
  requestId: string; invoiceId: string; currency: string; checkedAt: string; checkedThrough: string | null;
  totalAed: number; creditedAed: number; remainingAed: number; suggestedAed: number; summary: string; screens: RefundScreenCheck[];
};
export const refundCheck = (id: string) => request<RefundCheck>(`/api/market/refund-requests/${encodeURIComponent(id)}/check`);
export const decideRefund = (id: string, input: { decision: 'approve' | 'refuse'; amountAed?: number; note?: string; /** More than the unused days are worth; the note then says why. */ override?: boolean }) => post<Stored<RefundRequest>>(`/api/market/refund-requests/${encodeURIComponent(id)}/decision`, input);

// ------------------------------------------------------------------ workflows

export type WorkflowSpace = 'brands' | 'owners' | 'team';
export type TriggerId = 'ad_sent' | 'ad_for_my_screens' | 'ad_approved' | 'ad_refused' | 'booking_paid' | 'booking_ending' | 'plays_behind' | 'company_check_sent';
export type ConditionKind = 'amount_over' | 'amount_under' | 'country_is' | 'screen_is' | 'area_is' | 'brand_trusted' | 'brand_new' | 'ai_clear' | 'topic_is' | 'has_moment' | 'starts_within' | 'ends_within';
export type WorkflowCurrency = 'AED' | 'SAR' | 'QAR';
export type WorkflowCondition =
  | { kind: 'amount_over' | 'amount_under'; amount: number; currency: WorkflowCurrency }
  | { kind: 'country_is'; countries: string[] }
  | { kind: 'screen_is'; screens: string[] }
  | { kind: 'area_is'; areas: string[] }
  | { kind: 'brand_trusted' | 'brand_new'; approved: number }
  | { kind: 'ai_clear' }
  | { kind: 'topic_is'; topics: string[] }
  | { kind: 'has_moment' }
  | { kind: 'starts_within' | 'ends_within'; days: number };
export type Recipient = { kind: 'member'; memberId: string } | { kind: 'role'; role: string } | { kind: 'managers' } | { kind: 'everyone' };
export type ActionKind = 'require_approval' | 'auto_approve' | 'notify';
export type WorkflowAction = { kind: 'require_approval'; steps: Recipient[] } | { kind: 'auto_approve' } | { kind: 'notify'; to: Recipient[]; email: boolean };
export type Workflow = {
  id: string; space: WorkflowSpace; name: string; enabled: boolean; trigger: TriggerId; conditions: WorkflowCondition[]; actions: WorkflowAction[];
  createdBy: { id: string; name: string }; updatedBy?: { id: string; name: string }; updatedAt: string; createdAt: string; version: number; template?: string;
};
export type WorkflowTemplate = { id: string; space: WorkflowSpace; name: string; description: string; trigger: TriggerId; conditions: WorkflowCondition[]; actions: WorkflowAction[] };
export type LockedRuleId = 'regulator_review' | 'payment_before_run' | 'valid_permits' | 'ad_check' | 'company_checks_brands' | 'company_checks_owners' | 'own_company_only';
export type WorkflowsView = {
  space: WorkflowSpace; canEdit: boolean; workflows: Workflow[]; locked: Array<{ id: LockedRuleId; on: boolean }>;
  catalogue: { space: WorkflowSpace; triggers: Array<{ id: TriggerId; conditions: ConditionKind[]; actions: ActionKind[] }>; currencies: WorkflowCurrency[]; limits: { workflows: number; conditions: number; actions: number; nameLength: number; steps: number; recipients: number; runsKept: number }; signoffHours: number };
  people: Array<{ id: string; name: string; roles: Array<{ role: string; label: string }>; manager: boolean }>;
  ownScreens: Array<{ id: string; name: string; area: string }>;
  topics: Array<{ id: string; label: string }>;
  countries: string[];
  templates: WorkflowTemplate[];
};
export type RunOutcome = 'skipped' | 'done' | 'waiting' | 'approved' | 'declined' | 'expired' | 'cancelled' | 'error';
export type WorkflowRun = {
  id: string; workflowId: string; workflowName: string; trigger: TriggerId; at: string;
  item: { kind: 'ad' | 'bill' | 'company'; id: string; title: string; brand?: string };
  conditions: Array<{ kind: ConditionKind; matched: boolean; unknown?: boolean }>;
  actions: Array<{ kind: ActionKind; outcome: 'done' | 'waiting' | 'skipped' | 'failed'; to?: string[]; emails?: number; reason?: string }>;
  outcome: RunOutcome; error?: string; forMe: boolean;
  signedOff?: Array<{ name: string; at: string; decision: 'approve' | 'decline'; note?: string }>;
};
export type SignoffItem = {
  id: string; submissionId: string; title: string; side: 'brands' | 'team'; brandName: string; workflowName: string;
  amount: number; currency: string; screens: number; validFrom: string; validTo: string; submittedBy: string; expiresAt: string;
  step: number; stepCount: number; stepLabel: string; decisions: Array<{ step: number; name: string; at: string; decision: 'approve' | 'decline'; note: string }>;
  canSign: boolean; reason: 'sent_it' | 'signed_before' | 'not_named' | null; problem: 'no_one' | 'check_failed' | null;
};
export type SignoffGate = { id: string; side: 'brands' | 'team'; workflowName?: string; state: 'queued' | 'waiting' | 'approved' | 'declined' | 'expired' | 'cancelled'; steps?: Array<{ label: string; by?: string; at?: string }>; note?: string; problem?: 'no_one' | 'check_failed' };
export type Signoff = { state: 'waiting' | 'cleared' | 'declined' | 'expired' | 'cancelled'; expiresAt: string; gates: SignoffGate[]; teamChecked: boolean; endedAt?: string; endedNote?: string; problem?: 'setup_failed' };
export type WorkflowInput = { name: string; trigger: TriggerId; conditions: WorkflowCondition[]; actions: WorkflowAction[]; enabled?: boolean; version?: number };

export const workflowsView = () => request<WorkflowsView>('/api/market/workflows');
export const workflowRuns = () => request<{ runs: WorkflowRun[]; notices: WorkflowRun[] }>('/api/market/workflows/runs');
export const mySignoffs = () => request<{ mine: SignoffItem[]; others: SignoffItem[] }>('/api/market/workflows/sign-offs');
export const createWorkflow = (input: WorkflowInput | { template: string }) => post<{ workflow: Workflow }>('/api/market/workflows', input).then((r) => r.workflow);
export const updateWorkflow = (id: string, input: WorkflowInput) => put<{ workflow: Workflow }>(`/api/market/workflows/${encodeURIComponent(id)}`, input).then((r) => r.workflow);
export const deleteWorkflow = (id: string) => remove<{ deleted: string }>(`/api/market/workflows/${encodeURIComponent(id)}`);
export const setWorkflowOn = (id: string, on: boolean) => post<{ workflow: Workflow }>(`/api/market/workflows/${encodeURIComponent(id)}/${on ? 'enable' : 'disable'}`, {}).then((r) => r.workflow);
export const decideSignoff = (id: string, decision: 'approve' | 'decline', note: string) => post<{ step: { id: string; status: string }; submission: { id: string; status: string } }>(`/api/market/workflows/sign-offs/${encodeURIComponent(id)}`, { decision, note });
