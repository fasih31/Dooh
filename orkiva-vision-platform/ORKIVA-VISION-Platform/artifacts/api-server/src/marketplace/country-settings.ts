import { databaseConfigured, getPool } from "@workspace/db";
import type { SessionClaims } from "../auth/session";
import { logger } from "../lib/logger";
import {
  PAYMENT_METHODS, SEED_AREAS, SEED_CITIES, SEED_COUNTRIES, slugOf,
  type AreaSettings, type CitySettings, type CountryApprovalMode, type CountrySettings, type CountryStatus, type EInvoiceScheme, type PaymentMethod, type PlaceStatus,
} from "./country-seed";
import { allAreas, allCities, allCountries, applyCountryState, areasIn, citiesIn, countrySettings, offsetMinutesOf } from "./country-registry";
import { recordStore, withLock } from "./records";

/**
 * Country and city onboarding for the ORKIVA Super Admin (Admin settings,
 * Countries). Each country carries its own currency, VAT, tax authority, tax
 * number rule, e-invoice scheme, who reviews ads, default fees and payment
 * methods; cities belong to a country and areas to a city.
 *
 * Stored in orkiva_countries, orkiva_cities and orkiva_areas (migration 0026)
 * when DATABASE_URL is set, otherwise in memory. Every change is checked on
 * the server, needs a Super Admin, and is written to the audit record.
 * Bookings and invoices keep the currency and VAT they were made with, so a
 * change here only reaches new quotes.
 */

// ------------------------------------------------------------------ storage

type Snapshot = { countries: CountrySettings[]; cities: CitySettings[]; areas: AreaSettings[] };

interface CountryRepo {
  load(): Promise<Snapshot>;
  saveCountry(country: CountrySettings): Promise<void>;
  saveCity(city: CitySettings): Promise<void>;
  saveArea(area: AreaSettings): Promise<void>;
}

function memoryRepo(): CountryRepo {
  const data: Snapshot = { countries: structuredClone(SEED_COUNTRIES), cities: structuredClone(SEED_CITIES), areas: structuredClone(SEED_AREAS) };
  const upsert = <T>(list: T[], item: T, same: (a: T) => boolean) => {
    const at = list.findIndex(same);
    if (at === -1) list.push(structuredClone(item)); else list[at] = structuredClone(item);
  };
  return {
    async load() { return structuredClone(data); },
    async saveCountry(c) { upsert(data.countries, c, (x) => x.code === c.code); },
    async saveCity(c) { upsert(data.cities, c, (x) => x.id === c.id); },
    async saveArea(a) { upsert(data.areas, a, (x) => x.id === a.id); },
  };
}

/** The columns lists filter on; everything else rides in settings. */
const COUNTRY_COLUMNS = ["code", "nameEn", "nameAr", "status", "currency", "timeZone", "vatRate", "createdAt", "updatedAt"] as const;
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value));
const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));

function postgresRepo(): CountryRepo {
  const writeCountry = async (c: CountrySettings, client: { query: (q: string, p: unknown[]) => Promise<unknown> } = getPool()) => {
    const settings: Record<string, unknown> = { ...c };
    for (const key of COUNTRY_COLUMNS) delete settings[key];
    await client.query(
      `insert into orkiva_countries(code,name_en,name_ar,status,currency,time_zone,vat_rate,settings,created_at,updated_at)
       values($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)
       on conflict (code) do update set name_en=excluded.name_en, name_ar=excluded.name_ar, status=excluded.status, currency=excluded.currency,
         time_zone=excluded.time_zone, vat_rate=excluded.vat_rate, settings=excluded.settings, updated_at=excluded.updated_at`,
      [c.code, c.nameEn, c.nameAr, c.status, c.currency, c.timeZone, c.vatRate, JSON.stringify(settings), c.createdAt, c.updatedAt],
    );
  };
  const writeCity = async (c: CitySettings, client: { query: (q: string, p: unknown[]) => Promise<unknown> } = getPool()) => {
    await client.query(
      `insert into orkiva_cities(id,country_code,name_en,name_ar,status,latitude,longitude,radius_km,other_names,sort_order,created_at,updated_at)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       on conflict (id) do update set name_en=excluded.name_en, name_ar=excluded.name_ar, status=excluded.status, latitude=excluded.latitude,
         longitude=excluded.longitude, radius_km=excluded.radius_km, other_names=excluded.other_names, sort_order=excluded.sort_order, updated_at=excluded.updated_at`,
      [c.id, c.country, c.nameEn, c.nameAr, c.status, c.latitude, c.longitude, c.radiusKm, c.otherNames, c.sort, c.createdAt, c.updatedAt],
    );
  };
  const writeArea = async (a: AreaSettings, client: { query: (q: string, p: unknown[]) => Promise<unknown> } = getPool()) => {
    await client.query(
      `insert into orkiva_areas(id,city_id,name_en,name_ar,status,created_at,updated_at) values($1,$2,$3,$4,$5,$6,$7)
       on conflict (id) do update set name_en=excluded.name_en, name_ar=excluded.name_ar, status=excluded.status, updated_at=excluded.updated_at`,
      [a.id, a.cityId, a.nameEn, a.nameAr, a.status, a.createdAt, a.updatedAt],
    );
  };
  let seeded = false;
  return {
    async load() {
      const pool = getPool();
      if (!seeded) {
        // The first start writes the built-in countries, cities and areas. After that the Super Admin's changes stand.
        await withLock("countries:seed", async () => {
          const { rows } = await pool.query<{ n: string }>("select count(*)::text n from orkiva_countries");
          if (Number(rows[0]?.n ?? 0) > 0) return;
          const client = await pool.connect();
          try {
            await client.query("begin");
            for (const c of SEED_COUNTRIES) await writeCountry(c, client);
            for (const c of SEED_CITIES) await writeCity(c, client);
            for (const a of SEED_AREAS) await writeArea(a, client);
            await client.query("commit");
          } catch (error) {
            await client.query("rollback").catch(() => undefined);
            throw error;
          } finally { client.release(); }
        });
        seeded = true;
      }
      const [countries, cities, areas] = await Promise.all([
        pool.query("select * from orkiva_countries"),
        pool.query("select * from orkiva_cities"),
        pool.query("select a.*, c.country_code from orkiva_areas a join orkiva_cities c on c.id = a.city_id"),
      ]);
      const seedOf = (code: string) => SEED_COUNTRIES.find((c) => c.code === code) ?? SEED_COUNTRIES[0]!;
      return {
        countries: countries.rows.map((row) => ({
          // Settings added in later releases start from the seed's value until the Super Admin sets them.
          ...structuredClone(seedOf(String(row.code))), ...(row.settings as Partial<CountrySettings>),
          code: String(row.code), nameEn: String(row.name_en), nameAr: String(row.name_ar), status: row.status as CountryStatus,
          currency: String(row.currency), timeZone: String(row.time_zone), vatRate: Number(row.vat_rate), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
        })),
        cities: cities.rows.map((row) => ({
          id: String(row.id), country: String(row.country_code), nameEn: String(row.name_en), nameAr: String(row.name_ar), status: row.status as PlaceStatus,
          latitude: num(row.latitude), longitude: num(row.longitude), radiusKm: num(row.radius_km), otherNames: (row.other_names as string[]) ?? [],
          sort: Number(row.sort_order ?? 0), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
        })),
        areas: areas.rows.map((row) => ({
          id: String(row.id), cityId: String(row.city_id), country: String(row.country_code), nameEn: String(row.name_en), nameAr: String(row.name_ar),
          status: row.status as PlaceStatus, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
        })),
      };
    },
    saveCountry: (c) => writeCountry(c),
    saveCity: (c) => writeCity(c),
    saveArea: (a) => writeArea(a),
  };
}

let repo: CountryRepo | null = null;
const repoOf = () => (repo ??= databaseConfigured() ? postgresRepo() : memoryRepo());

let loadedAt = 0;
let loading: Promise<void> | null = null;
const FRESH_MS = 10_000;

/** Reads every country, city and area into memory. Called at start-up and after each change. */
export async function loadCountries(): Promise<void> {
  const snapshot = await repoOf().load();
  applyCountryState(snapshot.countries, snapshot.cities, snapshot.areas);
  loadedAt = Date.now();
}

/** Reads again when the copy in memory is more than a few seconds old, so every server follows a change. Never throws. */
export function refreshCountriesIfStale(): Promise<void> {
  if (Date.now() - loadedAt < FRESH_MS) return Promise.resolve();
  loading ??= loadCountries()
    .catch((error) => logger.error({ err: error, event: "countries.load_failed" }, "Countries could not be read; the last copy stays in use"))
    .finally(() => { loading = null; });
  return loading;
}

/** For tests: start again from the built-in countries, in memory. */
export async function resetCountriesForTests() {
  repo = memoryRepo();
  await loadCountries();
}

// ------------------------------------------------------------------ what people see

/** The countries open to everyone, with their active cities and areas. The ORKIVA team also sees pilot countries. */
export function publicCountries(withPilot = false) {
  return allCountries()
    .filter((c) => c.status === "live" || (withPilot && c.status === "pilot"))
    .map((c) => ({
      code: c.code, nameEn: c.nameEn, nameAr: c.nameAr, status: c.status, currency: c.currency, vatRate: c.vatRate, timeZone: c.timeZone,
      taxIdLabelEn: c.taxIdLabelEn, taxIdLabelAr: c.taxIdLabelAr, taxIdHintEn: c.taxIdHintEn, taxIdHintAr: c.taxIdHintAr,
      centre: c.centre,
      cities: citiesIn(c.code).map((city) => ({
        id: city.id, nameEn: city.nameEn, nameAr: city.nameAr, latitude: city.latitude, longitude: city.longitude, radiusKm: city.radiusKm, otherNames: city.otherNames,
        areas: areasIn(city.id).map((a) => ({ id: a.id, nameEn: a.nameEn, nameAr: a.nameAr })),
      })),
    }));
}

// ------------------------------------------------------------------ checks

async function governance() {
  // Loaded when needed: the governance service reads countries.ts, which reads the registry this file fills.
  return import("../governance/service");
}

async function superAdminOnly(session: SessionClaims) {
  const { GovernanceError } = await governance();
  const { isSuperAdmin } = await import("./approval-authority");
  if (!isSuperAdmin(session)) throw new GovernanceError(403, "ROLE_FORBIDDEN", "Only an ORKIVA Super Admin can onboard countries and cities");
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/gu, " ").replace(/\s+/gu, " ").trim().slice(0, max) : "");
const hasArabic = (value: string) => /[\u0600-\u06ff]/u.test(value);

async function invalid(code: string, message: string): Promise<never> {
  const { GovernanceError } = await governance();
  throw new GovernanceError(422, code, message);
}

const STATUSES: CountryStatus[] = ["live", "pilot", "off"];
const SCHEMES: EInvoiceScheme[] = ["zatca", "pint-ae", "none"];
const MODES: CountryApprovalMode[] = ["default", "government", "orkiva"];

function validTimeZone(zone: string) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return /\//u.test(zone); } catch { return false; }
}

function validPattern(pattern: string) {
  if (pattern.length > 120) return false;
  try { new RegExp(pattern, "u"); return true; } catch { return false; }
}

type Changes = Record<string, { from: unknown; to: unknown }>;

/**
 * Reads the fields given in a form onto a copy of the country, checking each one. Fields not
 * given stay as they are, so each section of the country page saves on its own.
 */
async function readCountry(input: Record<string, unknown>, current: CountrySettings | null): Promise<CountrySettings> {
  const at = new Date().toISOString();
  const base: CountrySettings = current ? structuredClone(current) : {
    code: "", iso3: "", nameEn: "", nameAr: "", inTextEn: "", adjectiveEn: "", status: "pilot", currency: "", timeZone: "", weekendDays: [5, 6], vatRate: 0,
    taxAuthorityEn: "", taxAuthorityAr: "", taxIdLabelEn: "Tax number", taxIdLabelAr: "الرقم الضريبي", taxIdPattern: "", taxIdHintEn: "", taxIdHintAr: "",
    einvoiceScheme: "none", arabicInvoiceRequired: false, invoiceQrRequired: false, taxNoteEn: "Confirm with a tax adviser before invoicing here.", taxNoteAr: "تأكد من ذلك مع مستشار ضريبي قبل إصدار الفواتير هنا.",
    approvalMode: "default", permitDocuments: [], brandFeePercent: null, ownerCommissionPercent: null, paymentMethods: ["card", "bank_transfer"],
    dataLocationNoteEn: "", dataLocationNoteAr: "", legalEntity: { nameEn: "", nameAr: "", licenceNumber: "", taxNumber: "", address: "" },
    bounds: { lat: [-90, 90], lng: [-180, 180] }, centre: { latitude: 0, longitude: 0, label: "" }, createdAt: at, updatedAt: at, updatedBy: null,
  };
  const next = base;
  const given = (key: string) => input[key] !== undefined;

  if (!current) {
    const code = text(input.code, 4).toUpperCase();
    if (!/^[A-Z]{2}$/u.test(code)) await invalid("COUNTRY_CODE_INVALID", "Give the country's two-letter code, like OM for Oman");
    if (countrySettings(code)) await invalid("COUNTRY_EXISTS", "That country is already onboarded. Open it from the list to change it.");
    next.code = code;
  }
  if (given("iso3") || !current) {
    const iso3 = text(input.iso3, 4).toUpperCase();
    if (iso3 && !/^[A-Z]{3}$/u.test(iso3)) await invalid("ISO3_INVALID", "The three-letter code has three letters, like OMN");
    next.iso3 = iso3 || next.iso3;
  }
  if (given("nameEn") || !current) {
    const name = text(input.nameEn, 80);
    if (name.length < 2) await invalid("NAME_REQUIRED", "Give the country's name in English");
    next.nameEn = name;
  }
  if (given("nameAr") || !current) {
    const name = text(input.nameAr, 80);
    if (!hasArabic(name)) await invalid("NAME_AR_REQUIRED", "Give the country's name in Arabic");
    next.nameAr = name;
  }
  if (given("inTextEn")) next.inTextEn = text(input.inTextEn, 80);
  if (given("adjectiveEn")) next.adjectiveEn = text(input.adjectiveEn, 40);
  if (!next.inTextEn) next.inTextEn = next.nameEn;
  if (!next.adjectiveEn) next.adjectiveEn = next.nameEn;
  if (given("status") || !current) {
    const status = text(input.status ?? "pilot", 10) as CountryStatus;
    if (!STATUSES.includes(status)) await invalid("STATUS_INVALID", "Choose live, pilot or off");
    next.status = status;
  }
  if (given("currency") || !current) {
    const currency = text(input.currency, 4).toUpperCase();
    if (!/^[A-Z]{3}$/u.test(currency)) await invalid("CURRENCY_INVALID", "Give the currency's three-letter code, like OMR");
    next.currency = currency;
  }
  if (given("timeZone") || !current) {
    const zone = text(input.timeZone, 60);
    if (!validTimeZone(zone)) await invalid("TIME_ZONE_INVALID", "Give the time zone as a region and city, like Asia/Muscat");
    next.timeZone = zone;
  }
  if (given("weekendDays")) {
    const days = Array.isArray(input.weekendDays) ? [...new Set(input.weekendDays.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6).sort() : [];
    if (days.length < 1 || days.length > 3) await invalid("WEEKEND_INVALID", "Pick one to three weekend days");
    next.weekendDays = days;
  }
  if (given("vatPercent")) {
    const raw = input.vatPercent;
    const value = typeof raw === "string" ? Number(raw.replace("%", "").trim()) : Number(raw);
    if (raw === null || raw === "" || !Number.isFinite(value) || value < 0 || value > 50) await invalid("VAT_INVALID", "Give VAT as a percent from 0 to 50");
    next.vatRate = Math.round(value * 100) / 10_000;
  }
  for (const key of ["taxAuthorityEn", "taxIdLabelEn", "taxIdHintEn", "taxNoteEn", "dataLocationNoteEn"] as const) {
    if (given(key)) next[key] = text(input[key], key.startsWith("taxNote") || key.startsWith("dataLocation") ? 600 : 120);
  }
  for (const key of ["taxAuthorityAr", "taxIdLabelAr", "taxIdHintAr", "taxNoteAr", "dataLocationNoteAr"] as const) {
    if (!given(key)) continue;
    const value = text(input[key], key.startsWith("taxNote") || key.startsWith("dataLocation") ? 600 : 120);
    if (value && !hasArabic(value)) await invalid("ARABIC_REQUIRED", "Write the Arabic fields in Arabic");
    next[key] = value;
  }
  if (given("taxIdPattern")) {
    const pattern = text(input.taxIdPattern, 120);
    if (pattern && !validPattern(pattern)) await invalid("TAX_ID_RULE_INVALID", "The tax number rule isn't a valid pattern. Leave it empty to accept any number.");
    next.taxIdPattern = pattern;
  }
  if (given("einvoiceScheme")) {
    const scheme = text(input.einvoiceScheme, 10) as EInvoiceScheme;
    if (!SCHEMES.includes(scheme)) await invalid("SCHEME_INVALID", "Choose ZATCA, PINT AE or a normal invoice");
    next.einvoiceScheme = scheme;
  }
  if (given("arabicInvoiceRequired")) next.arabicInvoiceRequired = input.arabicInvoiceRequired === true;
  if (given("invoiceQrRequired")) next.invoiceQrRequired = input.invoiceQrRequired === true;
  if (given("approvalMode")) {
    const mode = text(input.approvalMode, 12) as CountryApprovalMode;
    if (!MODES.includes(mode)) await invalid("MODE_INVALID", "Choose the platform setting, government review or ORKIVA Verification");
    next.approvalMode = mode;
  }
  if (given("permitDocuments")) {
    const rows = Array.isArray(input.permitDocuments) ? input.permitDocuments : [];
    const docs = [];
    for (const row of rows.slice(0, 10)) {
      const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
      const en = text(r.en, 80); const ar = text(r.ar, 80);
      if (!en && !ar) continue;
      if (en.length < 2 || !hasArabic(ar)) await invalid("PERMIT_DOCUMENT_INVALID", "Give each permit document's name in English and Arabic");
      docs.push({ en, ar });
    }
    next.permitDocuments = docs;
  }
  for (const key of ["brandFeePercent", "ownerCommissionPercent"] as const) {
    if (!given(key)) continue;
    const raw = input[key];
    if (raw === null || raw === "") { next[key] = null; continue; }
    const value = typeof raw === "string" ? Number(raw.replace("%", "").trim()) : Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > 50) await invalid("PERCENT_INVALID", "Give the fee as a percent from 0 to 50, or leave it empty to use the platform rate");
    next[key] = Math.round(value * 100) / 100;
  }
  if (given("paymentMethods")) {
    const methods = Array.isArray(input.paymentMethods) ? [...new Set(input.paymentMethods.filter((m): m is PaymentMethod => PAYMENT_METHODS.includes(m as PaymentMethod)))] : [];
    if (!methods.length) await invalid("PAYMENT_METHODS_REQUIRED", "Pick at least one way to pay");
    next.paymentMethods = methods;
  }
  if (given("legalEntity")) {
    const r = (input.legalEntity && typeof input.legalEntity === "object" ? input.legalEntity : {}) as Record<string, unknown>;
    const nameAr = text(r.nameAr, 120);
    if (nameAr && !hasArabic(nameAr)) await invalid("ARABIC_REQUIRED", "Write the Arabic fields in Arabic");
    next.legalEntity = { nameEn: text(r.nameEn, 120), nameAr, licenceNumber: text(r.licenceNumber, 40), taxNumber: text(r.taxNumber, 30).replace(/[\s-]/gu, ""), address: text(r.address, 200) };
    if (next.legalEntity.taxNumber && !new RegExp(next.taxIdPattern || "^[A-Za-z0-9]{3,30}$", "u").test(next.legalEntity.taxNumber)) {
      await invalid("TAX_ID_INVALID", next.taxIdHintEn ? `That tax number doesn't match the rule for ${next.nameEn}: ${next.taxIdHintEn}` : `That tax number doesn't match the rule for ${next.nameEn}`);
    }
  }
  if (given("centre")) {
    const r = (input.centre && typeof input.centre === "object" ? input.centre : {}) as Record<string, unknown>;
    const lat = Number(r.latitude); const lng = Number(r.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) await invalid("CENTRE_INVALID", "Give the map centre as a latitude and longitude");
    next.centre = { latitude: lat, longitude: lng, label: text(r.label, 60) || next.centre.label };
  }
  if (given("bounds")) {
    const r = (input.bounds && typeof input.bounds === "object" ? input.bounds : {}) as Record<string, unknown>;
    const nums = [r.south, r.north, r.west, r.east].map(Number);
    const [s, n, w, e] = nums as [number, number, number, number];
    if (nums.some((v) => !Number.isFinite(v)) || s >= n || w >= e || Math.abs(s) > 90 || Math.abs(n) > 90 || Math.abs(w) > 180 || Math.abs(e) > 180)
      await invalid("BOUNDS_INVALID", "Give the map box as south, north, west and east, with south below north and west before east");
    next.bounds = { lat: [s, n], lng: [w, e] };
  }
  if (!current && !given("centre")) await invalid("CENTRE_INVALID", "Give the map centre as a latitude and longitude");
  if (!current && !given("bounds")) {
    // A new country's map box starts as about 3 degrees around its centre; the Super Admin can widen it.
    next.bounds = { lat: [next.centre.latitude - 3, next.centre.latitude + 3], lng: [next.centre.longitude - 3, next.centre.longitude + 3] };
  }
  return next;
}

const FIELD_ORDER: Array<keyof CountrySettings> = [
  "iso3", "nameEn", "nameAr", "inTextEn", "adjectiveEn", "status", "currency", "timeZone", "weekendDays", "vatRate", "taxAuthorityEn", "taxAuthorityAr",
  "taxIdLabelEn", "taxIdLabelAr", "taxIdPattern", "taxIdHintEn", "taxIdHintAr", "einvoiceScheme", "arabicInvoiceRequired", "invoiceQrRequired", "taxNoteEn", "taxNoteAr",
  "approvalMode", "permitDocuments", "brandFeePercent", "ownerCommissionPercent", "paymentMethods", "dataLocationNoteEn", "dataLocationNoteAr", "legalEntity", "bounds", "centre",
];

/** JSON with object keys in order: Postgres keeps jsonb keys in its own order, so plain JSON would see a change that isn't one. */
const stable = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : v));

function diff(before: CountrySettings, after: CountrySettings): Changes {
  const out: Changes = {};
  for (const key of FIELD_ORDER) {
    if (stable(before[key]) !== stable(after[key])) {
      // The legal entity's numbers are kept out of the audit record's detail; only that they changed.
      out[key] = key === "legalEntity" ? { from: "changed", to: "changed" } : { from: before[key], to: after[key] };
    }
  }
  return out;
}

// ------------------------------------------------------------------ what a change affects

/** Bookings not yet finished in a country, and screens listed there: what switching it off or changing VAT reaches. */
export async function countryImpact(code: string) {
  type BookingLite = { country?: string; to: string };
  type ListingLite = { country?: string; paused?: boolean };
  const now = Date.now();
  const [bookings, listings, invoices] = await Promise.all([
    recordStore().list<BookingLite>("booking", { statuses: ["held", "confirmed"], limit: "all" }),
    recordStore().list<ListingLite>("listing", { limit: "all" }),
    recordStore().list<{ country?: string }>("invoice", { statuses: ["due"], limit: "all" }),
  ]);
  const inCountry = (value: unknown) => (typeof value === "string" ? value : "AE") === code;
  return {
    openBookings: bookings.filter((row) => inCountry(row.data.country) && Date.parse(row.data.to) > now).length,
    listedScreens: listings.filter((row) => inCountry(row.data.country) && !row.data.paused).length,
    unpaidInvoices: invoices.filter((row) => inCountry(row.data.country)).length,
  };
}

// ------------------------------------------------------------------ the Super Admin's screens

async function recentChanges(code: string) {
  const { governanceStore } = await import("../governance/store");
  return (await governanceStore().listActions(2_000))
    .filter((a) => a.action.startsWith("country.") && (a.subject === code || (a.detail as Record<string, unknown>)?.country === code))
    .slice(0, 30)
    .map((a) => ({ id: a.id, action: a.action, by: a.actorName, at: a.at, detail: a.detail }));
}

function adminRow(c: CountrySettings) {
  const cities = citiesIn(c.code, true);
  return {
    code: c.code, nameEn: c.nameEn, nameAr: c.nameAr, status: c.status, currency: c.currency, vatPercent: Math.round(c.vatRate * 10_000) / 100,
    cities: cities.length, activeCities: cities.filter((city) => city.status === "active").length,
    areas: cities.reduce((sum, city) => sum + areasIn(city.id, true).length, 0),
    einvoiceScheme: c.einvoiceScheme, approvalMode: c.approvalMode, updatedAt: c.updatedAt,
  };
}

export async function listCountriesAdmin(session: SessionClaims) {
  await superAdminOnly(session);
  await refreshCountriesIfStale();
  return { countries: allCountries().map(adminRow), paymentMethods: PAYMENT_METHODS };
}

export async function countryAdmin(session: SessionClaims, code: string) {
  await superAdminOnly(session);
  await refreshCountriesIfStale();
  const c = countrySettings(text(code, 2).toUpperCase());
  if (!c) {
    const { GovernanceError } = await governance();
    throw new GovernanceError(404, "COUNTRY_NOT_FOUND", "That country isn't onboarded");
  }
  return {
    country: { ...c, vatPercent: Math.round(c.vatRate * 10_000) / 100, utcOffsetMinutes: offsetMinutesOf(c.timeZone) },
    cities: citiesIn(c.code, true).map((city) => ({ ...city, areas: areasIn(city.id, true) })),
    impact: await countryImpact(c.code),
    changes: await recentChanges(c.code),
    paymentMethods: PAYMENT_METHODS,
  };
}

export async function addCountry(session: SessionClaims, input: Record<string, unknown>) {
  await superAdminOnly(session);
  const { logAction } = await governance();
  const created = await withLock("countries", async () => {
    await loadCountries();
    const country = await readCountry(input, null);
    country.updatedBy = { name: session.name, at: country.createdAt };
    await repoOf().saveCountry(country);
    await loadCountries();
    return country;
  });
  await logAction(session, "country.added", created.code, { country: created.code, name: created.nameEn, status: created.status, currency: created.currency, vatRate: created.vatRate });
  return countryAdmin(session, created.code);
}

/**
 * Changes some of a country's settings. Switching a country off or changing its VAT asks for
 * confirm: true, and without it answers 409 with what the change reaches, so the screen can say so.
 */
export async function updateCountry(session: SessionClaims, code: string, input: Record<string, unknown>) {
  await superAdminOnly(session);
  const { GovernanceError, logAction } = await governance();
  const id = text(code, 2).toUpperCase();
  const result = await withLock("countries", async () => {
    await loadCountries();
    const current = countrySettings(id);
    if (!current) throw new GovernanceError(404, "COUNTRY_NOT_FOUND", "That country isn't onboarded");
    const next = await readCountry(input, current);
    const changes = diff(current, next);
    if (!Object.keys(changes).length) return { changes };
    const switchingOff = current.status !== "off" && next.status === "off";
    const vatChanged = current.vatRate !== next.vatRate;
    if ((switchingOff || vatChanged) && input.confirm !== true) {
      const impact = await countryImpact(id);
      const error = new GovernanceError(409, "CONFIRM_NEEDED", switchingOff
        ? `Switching ${current.nameEn} off stops new screens, sign-ups and bookings there. Bookings already made keep running.`
        : `New quotes in ${current.nameEn} will use ${Math.round(next.vatRate * 10_000) / 100}% VAT. Open bookings and issued invoices keep their old rate.`);
      Object.assign(error, { impact });
      throw error;
    }
    const at = new Date().toISOString();
    next.updatedAt = at;
    next.updatedBy = { name: session.name, at };
    await repoOf().saveCountry(next);
    await loadCountries();
    return { changes };
  });
  if (Object.keys(result.changes).length) await logAction(session, "country.changed", id, { country: id, changes: result.changes });
  return countryAdmin(session, id);
}

async function readCityFields(input: Record<string, unknown>, current: CitySettings | null, country: string): Promise<CitySettings> {
  const at = new Date().toISOString();
  const next: CitySettings = current ? structuredClone(current) : {
    id: "", country, nameEn: "", nameAr: "", status: "active", latitude: null, longitude: null, radiusKm: null, otherNames: [], sort: 1_000, createdAt: at, updatedAt: at,
  };
  if (input.nameEn !== undefined || !current) {
    const name = text(input.nameEn, 80);
    if (name.length < 2) await invalid("CITY_NAME_REQUIRED", "Give the city's name in English");
    next.nameEn = name;
  }
  if (input.nameAr !== undefined || !current) {
    const name = text(input.nameAr, 80);
    if (!hasArabic(name)) await invalid("CITY_NAME_AR_REQUIRED", "Give the city's name in Arabic");
    next.nameAr = name;
  }
  if (input.status !== undefined) {
    if (input.status !== "active" && input.status !== "off") await invalid("STATUS_INVALID", "Choose on or off");
    next.status = input.status as PlaceStatus;
  }
  if (input.latitude !== undefined || input.longitude !== undefined) {
    const blank = (v: unknown) => v === null || v === "" || v === undefined;
    if (blank(input.latitude) && blank(input.longitude)) { next.latitude = null; next.longitude = null; }
    else {
      const lat = Number(input.latitude); const lng = Number(input.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) await invalid("CENTRE_INVALID", "Give both latitude and longitude, or neither");
      next.latitude = Math.round(lat * 1e5) / 1e5; next.longitude = Math.round(lng * 1e5) / 1e5;
    }
  }
  if (input.radiusKm !== undefined) {
    if (input.radiusKm === null || input.radiusKm === "") next.radiusKm = null;
    else {
      const km = Number(input.radiusKm);
      if (!Number.isFinite(km) || km < 1 || km > 300) await invalid("RADIUS_INVALID", "Give how far the city reaches as 1 to 300 km");
      next.radiusKm = Math.round(km);
    }
  }
  if (input.otherNames !== undefined) {
    const list = Array.isArray(input.otherNames) ? input.otherNames : typeof input.otherNames === "string" ? input.otherNames.split(",") : [];
    next.otherNames = [...new Set(list.map((v) => text(v, 60).toLowerCase()).filter((v) => v.length >= 2))].slice(0, 40);
  }
  return next;
}

async function countryOrFail(code: string) {
  const { GovernanceError } = await governance();
  const c = countrySettings(text(code, 2).toUpperCase());
  if (!c) throw new GovernanceError(404, "COUNTRY_NOT_FOUND", "That country isn't onboarded");
  return c;
}

export async function addCity(session: SessionClaims, code: string, input: Record<string, unknown>) {
  await superAdminOnly(session);
  const { GovernanceError, logAction } = await governance();
  const city = await withLock("countries", async () => {
    await loadCountries();
    const country = await countryOrFail(code);
    const next = await readCityFields(input, null, country.code);
    if (citiesIn(country.code, true).some((c) => c.nameEn.toLowerCase() === next.nameEn.toLowerCase())) throw new GovernanceError(409, "CITY_EXISTS", `${next.nameEn} is already a city in ${country.nameEn}`);
    let id = `${country.code.toLowerCase()}-${slugOf(next.nameEn) || "city"}`;
    for (let n = 2; allCities().some((c) => c.id === id); n += 1) id = `${country.code.toLowerCase()}-${slugOf(next.nameEn) || "city"}-${n}`;
    next.id = id;
    next.sort = Math.max(0, ...citiesIn(country.code, true).map((c) => c.sort)) + 1;
    await repoOf().saveCity(next);
    await loadCountries();
    return next;
  });
  await logAction(session, "country.city_added", city.id, { country: city.country, nameEn: city.nameEn, nameAr: city.nameAr });
  return countryAdmin(session, city.country);
}

export async function updateCity(session: SessionClaims, id: string, input: Record<string, unknown>) {
  await superAdminOnly(session);
  const { GovernanceError, logAction } = await governance();
  const result = await withLock("countries", async () => {
    await loadCountries();
    const current = allCities().find((c) => c.id === text(id, 80));
    if (!current) throw new GovernanceError(404, "CITY_NOT_FOUND", "That city wasn't found");
    const next = await readCityFields(input, current, current.country);
    if (next.nameEn.toLowerCase() !== current.nameEn.toLowerCase() && citiesIn(current.country, true).some((c) => c.id !== current.id && c.nameEn.toLowerCase() === next.nameEn.toLowerCase()))
      throw new GovernanceError(409, "CITY_EXISTS", `${next.nameEn} is already a city in this country`);
    const changes: Changes = {};
    for (const key of ["nameEn", "nameAr", "status", "latitude", "longitude", "radiusKm", "otherNames"] as const)
      if (JSON.stringify(current[key]) !== JSON.stringify(next[key])) changes[key] = { from: current[key], to: next[key] };
    if (!Object.keys(changes).length) return { city: current, changes };
    next.updatedAt = new Date().toISOString();
    await repoOf().saveCity(next);
    await loadCountries();
    return { city: next, changes };
  });
  if (Object.keys(result.changes).length) await logAction(session, "country.city_changed", result.city.id, { country: result.city.country, changes: result.changes });
  return countryAdmin(session, result.city.country);
}

async function readAreaFields(input: Record<string, unknown>, current: AreaSettings | null, city: CitySettings): Promise<AreaSettings> {
  const at = new Date().toISOString();
  const next: AreaSettings = current ? structuredClone(current) : { id: "", cityId: city.id, country: city.country, nameEn: "", nameAr: "", status: "active", createdAt: at, updatedAt: at };
  if (input.nameEn !== undefined || !current) {
    const name = text(input.nameEn, 80);
    if (name.length < 2) await invalid("AREA_NAME_REQUIRED", "Give the area's name in English");
    next.nameEn = name;
  }
  if (input.nameAr !== undefined || !current) {
    const name = text(input.nameAr, 80);
    if (!hasArabic(name)) await invalid("AREA_NAME_AR_REQUIRED", "Give the area's name in Arabic");
    next.nameAr = name;
  }
  if (input.status !== undefined) {
    if (input.status !== "active" && input.status !== "off") await invalid("STATUS_INVALID", "Choose on or off");
    next.status = input.status as PlaceStatus;
  }
  return next;
}

export async function addArea(session: SessionClaims, cityId: string, input: Record<string, unknown>) {
  await superAdminOnly(session);
  const { GovernanceError, logAction } = await governance();
  const area = await withLock("countries", async () => {
    await loadCountries();
    const city = allCities().find((c) => c.id === text(cityId, 80));
    if (!city) throw new GovernanceError(404, "CITY_NOT_FOUND", "That city wasn't found");
    const next = await readAreaFields(input, null, city);
    if (areasIn(city.id, true).some((a) => a.nameEn.toLowerCase() === next.nameEn.toLowerCase())) throw new GovernanceError(409, "AREA_EXISTS", `${next.nameEn} is already an area of ${city.nameEn}`);
    let id = `${city.id}--${slugOf(next.nameEn) || "area"}`;
    for (let n = 2; allAreas().some((a) => a.id === id); n += 1) id = `${city.id}--${slugOf(next.nameEn) || "area"}-${n}`;
    next.id = id;
    await repoOf().saveArea(next);
    await loadCountries();
    return next;
  });
  await logAction(session, "country.area_added", area.id, { country: area.country, city: area.cityId, nameEn: area.nameEn, nameAr: area.nameAr });
  return countryAdmin(session, area.country);
}

export async function updateArea(session: SessionClaims, id: string, input: Record<string, unknown>) {
  await superAdminOnly(session);
  const { GovernanceError, logAction } = await governance();
  const result = await withLock("countries", async () => {
    await loadCountries();
    const current = allAreas().find((a) => a.id === text(id, 160));
    if (!current) throw new GovernanceError(404, "AREA_NOT_FOUND", "That area wasn't found");
    const city = allCities().find((c) => c.id === current.cityId)!;
    const next = await readAreaFields(input, current, city);
    if (next.nameEn.toLowerCase() !== current.nameEn.toLowerCase() && areasIn(city.id, true).some((a) => a.id !== current.id && a.nameEn.toLowerCase() === next.nameEn.toLowerCase()))
      throw new GovernanceError(409, "AREA_EXISTS", `${next.nameEn} is already an area of ${city.nameEn}`);
    const changes: Changes = {};
    for (const key of ["nameEn", "nameAr", "status"] as const) if (current[key] !== next[key]) changes[key] = { from: current[key], to: next[key] };
    if (!Object.keys(changes).length) return { area: current, changes };
    next.updatedAt = new Date().toISOString();
    await repoOf().saveArea(next);
    await loadCountries();
    return { area: next, changes };
  });
  if (Object.keys(result.changes).length) await logAction(session, "country.area_changed", result.area.id, { country: result.area.country, changes: result.changes });
  return countryAdmin(session, result.area.country);
}
