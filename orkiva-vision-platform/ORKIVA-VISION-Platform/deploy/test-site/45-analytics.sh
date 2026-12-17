#!/bin/sh
# Google Analytics 4, only on the production website.
# It turns on only when GA_MEASUREMENT_ID (G-XXXXXXXXXX) is set together with SITE_INDEXABLE=true and
# SITE_PUBLIC=true, so the demo sites built from the same image never load it. GTM_CONTAINER_ID
# (GTM-XXXXXXX) is optional and loads Google Tag Manager instead of gtag.js.
# When it is on, this script lets Google's addresses through the security policy and writes
# /analytics-config.js: Consent Mode defaults (everything denied) first, then Google's tag.
# Otherwise the built, empty /analytics-config.js stays: nothing loads and no consent banner shows.
# A problem here never stops the site; analytics just stays off.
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

cat > "$OUT" <<EOF
/* Written at container start by 45-analytics.sh. */
(function () {
  var id = "$GA", gtm = "$GTM";
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = gtag;
  gtag("consent", "default", { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied", wait_for_update: 500 });
  try {
    if (window.localStorage.getItem("orkiva_consent_v1") === "granted") gtag("consent", "update", { analytics_storage: "granted" });
  } catch (e) { /* private mode */ }
  window.__orkivaAnalytics = { id: id, gtm: gtm };
  var tag = document.createElement("script");
  tag.async = true;
  if (gtm) {
    window.dataLayer.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
    tag.src = "$TAG/gtm.js?id=" + gtm;
  } else {
    gtag("js", new Date());
    gtag("config", id, { send_page_view: false });
    tag.src = "$TAG/gtag/js?id=" + id;
  }
  document.head.appendChild(tag);
})();
EOF
chmod 644 "$OUT"
if [ -n "$GTM" ]; then echo "Analytics on: Google Tag Manager $GTM"; else echo "Analytics on: Google Analytics $GA"; fi
