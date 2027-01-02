#!/bin/sh
# Google Analytics 4, only on the production website.
# It turns on only when GA_MEASUREMENT_ID (G-XXXXXXXXXX) is set together with SITE_INDEXABLE=true and
# SITE_PUBLIC=true, so the demo sites built from the same image never load it. GTM_CONTAINER_ID
# (GTM-XXXXXXX) is optional and loads Google Tag Manager instead of gtag.js.
# When it is on, this script lets Google's addresses through the security policy and writes
# /analytics-config.js: Consent Mode defaults (everything denied), and a loader for Google's tag.
# Nothing is asked of Google and no cookie is set until the visitor presses Accept: the loader runs only
# then (or on a later visit by someone who already accepted). Decline removes Google's _ga cookies.
# Otherwise the built, empty /analytics-config.js stays: nothing loads and no consent banner shows.
# A problem here never stops the site; analytics just stays off.
#
# SETUP STEP, before setting GA_MEASUREMENT_ID: the site sends its own page view on every route change, so
# Google's automatic ones must be off or every page is counted twice. In GA4 > Admin > Data streams > the
# stream > Enhanced measurement > Page views > Show advanced settings, turn off "Page changes based on
# browser history events" before setting GA_MEASUREMENT_ID.
#
# Before Google's tag loads, the config sets page_location and page_referrer to the cleaned address (record
# ids replaced with :id, query string and hash dropped, campaign tags kept) so automatic hits never carry the
# full address; the app does the same on every route change (src/lib/analytics.ts, keep both in step).
# The tag loads only on the website's own pages (PUBLIC below), never on sign-in, account or signed-in pages, and
# never for someone signed in. Moving from a public page to one of those loads the page afresh, without the tag.
set -eu
CONF=/etc/nginx/conf.d/default.conf
OUT=/usr/share/nginx/html/analytics-config.js
GA="${GA_MEASUREMENT_ID:-}"
GTM="${GTM_CONTAINER_ID:-}"

if [ -z "$GA" ]; then
  echo "Analytics off: GA_MEASUREMENT_ID is not set"
  exit 0
fi
if [ "${SITE_INDEXABLE:-false}" != "true" ] || [ "${SITE_PUBLIC:-false}" != "true" ]; then
  echo "Analytics off: only on the public, indexable website (SITE_PUBLIC=true and SITE_INDEXABLE=true)"
  exit 0
fi
if ! printf '%s' "$GA" | grep -Eq '^G-[A-Z0-9]{4,}$'; then
  echo "Analytics off: GA_MEASUREMENT_ID is not a G-XXXXXXXXXX measurement ID" >&2
  exit 0
fi
if [ -n "$GTM" ] && ! printf '%s' "$GTM" | grep -Eq '^GTM-[A-Z0-9]{4,}$'; then
  echo "GTM_CONTAINER_ID is not a GTM-XXXXXXX container ID; using gtag.js instead" >&2
  GTM=""
fi

# Let Google's tag and its measurement requests through the Content-Security-Policy, and nothing else.
TAG="https://www.googletagmanager.com"
sed -i \
  -e "s#script-src 'self';#script-src 'self' $TAG;#" \
  -e "s#connect-src 'self';#connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com $TAG;#" \
  -e "s#img-src 'self' data: blob:;#img-src 'self' data: blob: https://*.google-analytics.com $TAG;#" \
  "$CONF"
if ! grep -q "script-src 'self' $TAG;" "$CONF" || ! grep -q "connect-src 'self' https://\*.google-analytics.com" "$CONF"; then
  echo "Analytics off: could not update the Content-Security-Policy" >&2
  exit 0
fi

# Only the two checked IDs and Google's address are put into the script; the rest is written as is.
{
cat <<EOF
/* Written at container start by 45-analytics.sh. */
(function () {
  var id = "$GA", gtm = "$GTM", tagBase = "$TAG";
EOF
cat <<'EOF'
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied", wait_for_update: 500 });
  // Same cleaning as src/lib/analytics.ts: ids become :id, the hash and every query value but campaign tags go.
  var KEPT = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid"];
  var ID_PART = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|(?=.*\d)[A-Za-z0-9_-]{16,})$/i;
  function clean(href, keepCampaign) {
    var url;
    try { url = new URL(href); } catch (e) { return ""; }
    var path = url.pathname.split("/").map(function (part) { return ID_PART.test(part) ? ":id" : part; }).join("/");
    var kept = new URLSearchParams();
    if (keepCampaign) {
      for (var i = 0; i < KEPT.length; i++) {
        var value = url.searchParams.get(KEPT[i]);
        if (value) kept.set(KEPT[i], value.slice(0, 100));
      }
    }
    var rest = kept.toString();
    return url.origin + path + (rest ? "?" + rest : "");
  }
  // The website's own pages, the only ones the tag may be on. Same list as MEASURED in src/lib/analytics.ts.
  var PUBLIC = /^(\/ar)?\/?$|^(\/ar)?\/(product|solutions|government|security|legal|trust-center|pricing|contact|marketplace|demo|support|guides|accessibility|integrations|developers|partners|methodology)(\/|$)/;
  function allowed() {
    var signedIn = false;
    try { signedIn = Boolean(window.sessionStorage.getItem("orkiva-session-token")); } catch (e) { /* private mode */ }
    return PUBLIC.test(location.pathname) && !signedIn && !/(^#|&)(orkiva_token|token)=/.test(location.hash);
  }
  window["ga-disable-" + id] = !allowed();
  var loaded = false;
  // Called once, after Accept (src/lib/analytics.ts) or below for someone who accepted before.
  function load() {
    if (loaded || !allowed()) return;
    loaded = true;
    gtag("consent", "update", { analytics_storage: "granted" });
    var page = { page_location: clean(location.href, true), page_referrer: document.referrer ? clean(document.referrer, false) : "" };
    gtag("set", page);
    var tag = document.createElement("script");
    tag.async = true;
    if (gtm) {
      window.dataLayer.push(page);
      window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
      tag.src = tagBase + "/gtm.js?id=" + gtm;
    } else {
      gtag("js", new Date());
      gtag("config", id, { send_page_view: false, page_location: page.page_location, page_referrer: page.page_referrer });
      tag.src = tagBase + "/gtag/js?id=" + id;
    }
    document.head.appendChild(tag);
  }
  window.__orkivaAnalytics = { id: id, gtm: gtm, load: load };
  try { if (window.localStorage.getItem("orkiva_consent_v1") === "granted") load(); } catch (e) { /* private mode */ }
})();
EOF
} > "$OUT"
chmod 644 "$OUT"
if [ -n "$GTM" ]; then echo "Analytics on: Google Tag Manager $GTM"; else echo "Analytics on: Google Analytics $GA"; fi
