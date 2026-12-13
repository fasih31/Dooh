/**
 * A website can be built for one country (VITE_SITE_COUNTRY=AE or SA), for
 * example a UAE demo and a Saudi demo. It then shows only that country's
 * screens, cities and examples. Without it, the site covers both countries.
 */
const raw = String(import.meta.env.VITE_SITE_COUNTRY ?? "").trim().toUpperCase();
export const SITE_COUNTRY: "AE" | "SA" | null = raw === "AE" || raw === "SA" ? raw : null;
export const inSiteCountry = (country: string | undefined | null) => !SITE_COUNTRY || (country || "AE") === SITE_COUNTRY;
export const siteCountryName = SITE_COUNTRY === "SA" ? "Saudi Arabia" : SITE_COUNTRY === "AE" ? "the UAE" : "the UAE and Saudi Arabia";
/** The currency the examples on the site use. */
export const siteCurrency = SITE_COUNTRY === "SA" ? "SAR" : "AED";
