#!/bin/sh
# Writes the site password file from SITE_USER and TEST_PASSWORD (or SITE_PASSWORD). Without both,
# nginx refuses to start, so the test site is never served without a password.
set -eu
SITE_PASSWORD="${TEST_PASSWORD:-${SITE_PASSWORD:-}}"
if [ -z "${SITE_USER:-}" ] || [ -z "${SITE_PASSWORD:-}" ] || [ -z "${API_UPSTREAM:-}" ] || [ -z "${API_HOST:-}" ]; then
  echo "Set SITE_USER, TEST_PASSWORD, API_UPSTREAM and API_HOST" >&2
  exit 1
fi
printf '%s:%s\n' "$SITE_USER" "$(openssl passwd -apr1 "$SITE_PASSWORD")" > /etc/nginx/.site-password
chmod 644 /etc/nginx/.site-password
