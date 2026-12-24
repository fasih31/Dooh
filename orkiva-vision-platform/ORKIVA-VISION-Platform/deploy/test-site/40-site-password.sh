#!/bin/sh
# Test site only. SITE_PUBLIC=true opens the site to anyone with the link (still hidden from search engines
# unless SITE_INDEXABLE=true is also set).
# Otherwise it writes the site password file from SITE_USER and TEST_PASSWORD (or SITE_PASSWORD), and nginx
# refuses to start without them, so a private test site is never served without a password.
set -eu
if [ -z "${API_UPSTREAM:-}" ] || [ -z "${API_HOST:-}" ]; then
  echo "Set API_UPSTREAM and API_HOST" >&2
  exit 1
fi
# ORKIVA_EDGE_SECRET goes into the nginx config as a header value, so only plain characters are allowed
# (letters, digits and + / = _ . ~ -, which covers Render's generated values). Anything else stops the start
# here with a clear message; on Render the previous deploy then keeps serving.
EDGE_SECRET="${ORKIVA_EDGE_SECRET:-}"
if [ -n "$EDGE_SECRET" ]; then
  if ! printf '%s' "$EDGE_SECRET" | grep -Eq '^[A-Za-z0-9+/=_.~-]+$'; then
    echo "ORKIVA_EDGE_SECRET may only contain letters, digits and + / = _ . ~ - (no spaces or quotes)" >&2
    exit 1
  fi
  if [ "${#EDGE_SECRET}" -lt 32 ]; then
    echo "Warning: ORKIVA_EDGE_SECRET is shorter than 32 characters; the API ignores it and stays open to direct calls" >&2
  else
    echo "Website-only access: the API header is sent"
  fi
fi
# SITE_INDEXABLE=true (only together with SITE_PUBLIC=true) lets search engines index the site by
# dropping the X-Robots-Tag "noindex" header. Set it only on the production website, never on demos.
if [ "${SITE_INDEXABLE:-false}" = "true" ] && [ "${SITE_PUBLIC:-false}" = "true" ]; then
  sed -i '/X-Robots-Tag "noindex, nofollow"/d' /etc/nginx/conf.d/default.conf
  echo "Site is indexable: no noindex header"
fi
if [ "${SITE_PUBLIC:-false}" = "true" ]; then
  sed -i 's/^\(\s*\)auth_basic .*;/\1auth_basic off;/' /etc/nginx/conf.d/default.conf
  # With no site password, the Authorization header carries only the portal's sign-in (Bearer), so it
  # must reach the API. Clearing it signs everyone out straight after they sign in.
  sed -i '/proxy_set_header Authorization "";/d' /etc/nginx/conf.d/default.conf
  echo "Site is public: no site password"
  exit 0
fi
SITE_PASSWORD="${TEST_PASSWORD:-${SITE_PASSWORD:-}}"
if [ -z "${SITE_USER:-}" ] || [ -z "${SITE_PASSWORD}" ]; then
  echo "Set SITE_USER and TEST_PASSWORD, or SITE_PUBLIC=true" >&2
  exit 1
fi
printf '%s:%s\n' "$SITE_USER" "$(openssl passwd -apr1 "$SITE_PASSWORD")" > /etc/nginx/.site-password
chmod 644 /etc/nginx/.site-password
