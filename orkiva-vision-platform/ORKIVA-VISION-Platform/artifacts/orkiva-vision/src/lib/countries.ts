import { useEffect, useState } from "react";
import { apiUrl } from "./api-url";
import { rememberPlaces, siteLang } from "./site-lang";
import { getWorkspaceRequestHeaders } from "./workspace-context";

/**
 * The one place the website and the app read countries, cities and areas
 * from. The ORKIVA Super Admin onboards them under Admin settings, Countries;
 * the server sends the live ones (and pilot ones to the ORKIVA team) at
 * /api/public/countries, with their active cities and areas.
 *
 * Until that answer arrives, the built-in UAE, Saudi Arabia and Qatar are
 * used, so nothing waits on the network. Every page that names a country,
 * a currency or a city goes through these functions:
 *
 *   countries()            the countries, in the order to list them
 *   countryOf(code)        one country, or undefined
 *   countryNameOf(code)    its name in the reader's language
 *   currencyOfCountry(code) the currency it prices in
 *   citiesOf(code)         its active cities, each with its active areas
 *   useCountries()         the same list in a component, drawn again when it changes
 */

export type PlaceArea = { id: string; nameEn: string; nameAr: string };
export type PlaceCity = { id: string; nameEn: string; nameAr: string; latitude: number | null; longitude: number | null; radiusKm: number | null; otherNames: string[]; areas: PlaceArea[] };
export type PlaceCountry = {
  code: string; nameEn: string; nameAr: string; status: "live" | "pilot" | "off"; currency: string; vatRate: number; timeZone: string;
  taxIdLabelEn: string; taxIdLabelAr: string; taxIdHintEn: string; taxIdHintAr: string;
  centre: { latitude: number; longitude: number; label: string };
  cities: PlaceCity[];
};

const city = (id: string, nameEn: string, nameAr: string, centre: [number, number, number] | null, otherNames: string[] = []): PlaceCity =>
  ({ id, nameEn, nameAr, latitude: centre?.[0] ?? null, longitude: centre?.[1] ?? null, radiusKm: centre?.[2] ?? null, otherNames, areas: [] });

/** What the server starts with, so the site works before (or without) the answer. */
const BUILT_IN: PlaceCountry[] = [
  {
    code: "AE", nameEn: "United Arab Emirates", nameAr: "الإمارات العربية المتحدة", status: "live", currency: "AED", vatRate: 0.05, timeZone: "Asia/Dubai",
    taxIdLabelEn: "Tax registration number (TRN)", taxIdLabelAr: "رقم التسجيل الضريبي", taxIdHintEn: "15 digits", taxIdHintAr: "15 رقمًا",
    centre: { latitude: 25.2048, longitude: 55.2708, label: "Dubai" },
    cities: [
      city("ae-dubai", "Dubai", "دبي", [25.13, 55.22, 26], ["dubai", "business bay", "jlt", "jbr", "difc", "al wasl", "jumeirah", "al quoz", "deira", "mirdif", "silicon oasis", "expo city", "al barsha", "creek harbour", "city walk", "bluewaters", "motor city", "arabian ranches", "world trade centre"]),
      city("ae-abu-dhabi", "Abu Dhabi", "أبوظبي", [24.45, 54.45, 45], ["abu dhabi"]),
      city("ae-sharjah", "Sharjah", "الشارقة", [25.33, 55.42, 14], ["sharjah"]),
    ],
  },
  {
    code: "SA", nameEn: "Saudi Arabia", nameAr: "المملكة العربية السعودية", status: "live", currency: "SAR", vatRate: 0.15, timeZone: "Asia/Riyadh",
    taxIdLabelEn: "VAT registration number", taxIdLabelAr: "رقم التسجيل في ضريبة القيمة المضافة", taxIdHintEn: "15 digits, starting and ending with 3", taxIdHintAr: "15 رقمًا، يبدأ وينتهي بالرقم 3",
    centre: { latitude: 24.7136, longitude: 46.6753, label: "Riyadh" },
    cities: [
      city("sa-riyadh", "Riyadh", "الرياض", [24.75, 46.68, 45], ["riyadh"]),
      city("sa-jeddah", "Jeddah", "جدة", [21.55, 39.17, 35], ["jeddah"]),
      city("sa-eastern-province", "Eastern Province", "المنطقة الشرقية", [26.36, 50.12, 45], ["dammam", "khobar", "dhahran"]),
    ],
  },
  {
    code: "QA", nameEn: "Qatar", nameAr: "قطر", status: "live", currency: "QAR", vatRate: 0, timeZone: "Asia/Qatar",
    taxIdLabelEn: "Tax identification number (TIN)", taxIdLabelAr: "الرقم الضريبي", taxIdHintEn: "10 digits, starting with 5", taxIdHintAr: "10 أرقام، يبدأ بالرقم 5",
    centre: { latitude: 25.2854, longitude: 51.531, label: "Doha" },
    cities: [city("qa-doha", "Doha", "الدوحة", [25.29, 51.53, 30], ["doha"])],
  },
];

let current: PlaceCountry[] = BUILT_IN;
let version = 0;
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** Teaches the app's Arabic every country, city and area name, so a new country name reads in Arabic too. */
function rememberNames(list: PlaceCountry[]) {
  rememberPlaces(list.flatMap((c) => [
    [c.nameEn, c.nameAr] as const,
    ...c.cities.flatMap((x) => [[x.nameEn, x.nameAr] as const, ...x.areas.map((a) => [a.nameEn, a.nameAr] as const)]),
  ]), true);
}
rememberNames(BUILT_IN);

function apply(list: PlaceCountry[]) {
  if (!list.length) return;
  current = list;
  version += 1;
  rememberNames(list);
  for (const listener of listeners) listener();
}

/** Asks the server for the countries once per page load (again after `force`, for the Super Admin's pages). */
export function loadCountries(force = false): Promise<void> {
  if (loaded && !force) return loaded;
  loaded = fetch(apiUrl("/api/public/countries"), { headers: { ...getWorkspaceRequestHeaders() } })
    .then((response) => (response.ok ? response.json() : null))
    .then((body: { countries?: PlaceCountry[] } | null) => { if (Array.isArray(body?.countries)) apply(body!.countries); })
    .catch(() => undefined);
  return loaded;
}

export const countries = (): PlaceCountry[] => current;
/** Goes up each time the list changes, for code that keeps its own copy. */
export const countriesVersion = () => version;
export const countryOf = (code: string | null | undefined) => current.find((c) => c.code === code) ?? BUILT_IN.find((c) => c.code === code);
/** The name in the reader's language; the code itself for a country not known here. */
export const countryNameOf = (code: string | null | undefined) => {
  const c = countryOf(code);
  return c ? (siteLang() === "ar" ? c.nameAr : c.nameEn) : code ?? "";
};
/** The English name, for code that translates with t(). */
export const countryNameEn = (code: string | null | undefined) => countryOf(code)?.nameEn ?? code ?? "";
export const currencyOfCountry = (code: string | null | undefined) => countryOf(code)?.currency ?? "AED";
export const citiesOf = (code: string | null | undefined): PlaceCity[] => countryOf(code)?.cities ?? [];
export const cityNameOf = (c: Pick<PlaceCity, "nameEn" | "nameAr">) => (siteLang() === "ar" ? c.nameAr : c.nameEn);

export function onCountriesChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The countries in a component: starts the load, and draws the component again when the list arrives or changes. */
export function useCountries(): PlaceCountry[] {
  const [, setVersion] = useState(version);
  useEffect(() => {
    const off = onCountriesChange(() => setVersion(version));
    void loadCountries();
    return off;
  }, []);
  return current;
}
