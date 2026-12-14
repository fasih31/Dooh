import table from "@/lib/seo-country.json";
import { SITE_COUNTRY } from "@/lib/site-country";

/** Page titles and descriptions name both countries; a one-country website names only its own. */
export function forSiteCountry(text: string): string {
  if (!SITE_COUNTRY || !text) return text;
  const col = SITE_COUNTRY === "AE" ? 1 : 2;
  return (table.rows as string[][]).reduce((out, row) => out.split(row[0]).join(row[col]), text);
}
