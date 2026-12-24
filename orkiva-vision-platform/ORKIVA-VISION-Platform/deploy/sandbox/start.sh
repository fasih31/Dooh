#!/bin/sh
# Starts the reference API on 127.0.0.1 and nginx in front of it on $PORT.
# Needs ORKIVA_DEMO_PASSWORD, ORKIVA_SESSION_SECRET, ORKIVA_SIGNING_SEED and the public address in
# ORKIVA_ALLOWED_ORIGINS (Render can generate the secrets).
set -eu
WEB_PORT="${PORT:-10000}"
export API_UPSTREAM="http://127.0.0.1:${API_PORT:-5000}" API_HOST="127.0.0.1" PORT="$WEB_PORT"
# The API here listens only inside the container, so the website-only header isn't needed: it stays empty (nginx then
# sends no header) unless ORKIVA_EDGE_SECRET is set on this service, which the API in the same container then reads too.
export ORKIVA_EDGE_SECRET="${ORKIVA_EDGE_SECRET:-}"
envsubst '${API_UPSTREAM} ${API_HOST} ${PORT} ${ORKIVA_EDGE_SECRET}' < /app/nginx.conf.template > /etc/nginx/conf.d/default.conf
# The demo is open to anyone with the link and stays out of search engines.
sed -i 's/^\(\s*\)auth_basic .*;/\1auth_basic off;/; /auth_basic_user_file/d' /etc/nginx/conf.d/default.conf
# The test-site template clears Authorization so its site password never reaches the API. Here there is
# no site password, and the portals send their session in that header, so keep it.
sed -i '/proxy_set_header Authorization "";/d' /etc/nginx/conf.d/default.conf
nginx -t
( cd /app && PORT="${API_PORT:-5000}" exec sh /app/start-api.sh ) &
API_PID=$!
# Sample screens, permits and ads, made through the API each start (the demo's data lives in memory).
( API_PORT="${API_PORT:-5000}" node /app/demo-seed.mjs || echo "demo seed: failed, see the lines above" ) &
nginx -g 'daemon off;' &
NGINX_PID=$!
# Stop the container when either one stops, so the host restarts it.
while kill -0 "$API_PID" 2>/dev/null && kill -0 "$NGINX_PID" 2>/dev/null; do sleep 5; done
kill "$API_PID" "$NGINX_PID" 2>/dev/null || true
exit 1
