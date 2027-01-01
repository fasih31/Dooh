/**
 * Where to go after signing in. The sign-in page gets the page a person came for as ?returnTo=, from
 * this app or from an email link, so it is only ever followed inside this website:
 * it must start with a single "/", with no backslash, control character or scheme, and it must still
 * be on this website once the browser has read it. The page's own access check then decides what shows.
 */

const BASE = "https://same-site.invalid";
// Signing in again, or the API, is never a place to return to.
const NOT_A_PAGE = /^\/(?:ar\/)?(?:sign-in|create-account|auth|api)(?:\/|$)/i;
/** Each role's own home page. Someone else's home is swapped for the person's own. */
const ROLE_HOMES = new Set([
  "/app/advertiser", "/app/agency", "/app/publisher", "/app/creative", "/app/approvals", "/app/finance",
  "/app/operations", "/app/compliance", "/app/regulator", "/app/ai-control", "/app/workspace-admin", "/app/admin",
]);

/** The path, query and hash to return to, or "" when the value can't be trusted. */
export function safeReturnPath(value: string | null | undefined): string {
  if (!value || value.length > 2500 || !/^\/(?![/\\])/.test(value) || /[\\\u0000-\u001f\u007f]/.test(value)) return "";
  let url: URL;
  try { url = new URL(value, BASE); } catch { return ""; }
  // "/..//other.site" reads as "//other.site" once the dots are resolved.
  if (url.origin !== BASE || url.pathname.startsWith("//") || NOT_A_PAGE.test(url.pathname)) return "";
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The page to open after signing in: the one asked for, or the person's own home. */
export function returnPathFor(homePath: string, requested: string | null | undefined): string {
  const target = safeReturnPath(requested);
  if (!target) return homePath;
  const path = target.split(/[?#]/)[0]!.replace(/\/$/, "");
  return ROLE_HOMES.has(path) && path !== homePath ? homePath : target;
}
