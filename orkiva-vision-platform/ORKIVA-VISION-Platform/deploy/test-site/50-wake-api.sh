#!/bin/sh
# Free hosting puts idle servers to sleep. When this web server starts, ask the API to start too,
# in the background, so both are awake by the time the first page asks for data.
# It calls only the health check, which the API answers without the website's header (ORKIVA_EDGE_SECRET).
if [ -n "${API_UPSTREAM:-}" ]; then
  ( wget -q -T 90 -O /dev/null "${API_UPSTREAM%/}/api/healthz" >/dev/null 2>&1 || true ) &
fi
exit 0
