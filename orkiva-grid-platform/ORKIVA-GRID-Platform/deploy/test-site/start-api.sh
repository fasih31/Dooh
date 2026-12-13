#!/bin/sh
# Test site only: makes the approval signing key from ORKIVA_SIGNING_SEED, a random value that Render
# generates, so the key never has to be typed or passed around. Production sets the key itself.
set -eu
if [ -z "${ORKIVA_APPROVAL_SIGNING_KEY:-}" ]; then
  if [ -z "${ORKIVA_SIGNING_SEED:-}" ]; then echo "Set ORKIVA_SIGNING_SEED or ORKIVA_APPROVAL_SIGNING_KEY" >&2; exit 1; fi
  ORKIVA_APPROVAL_SIGNING_KEY=$(node -e "
const c = require('node:crypto');
const seed = c.createHash('sha256').update(process.env.ORKIVA_SIGNING_SEED).digest();
const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
const key = c.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
process.stdout.write(Buffer.from(key.export({ format: 'pem', type: 'pkcs8' })).toString('base64'));")
  export ORKIVA_APPROVAL_SIGNING_KEY
fi
# Fill an empty test database with demo data once the API answers. It runs beside the API and
# never stops it: a failed seed only leaves a message in the log.
if [ -f /app/seed.mjs ] && [ -n "${TEST_PASSWORD:-}" ]; then
  (
    for i in $(seq 1 60); do
      node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && break
      sleep 2
    done
    node /app/seed.mjs || echo "seed: failed, see the lines above"
  ) &
fi
exec node --enable-source-maps dist/index.mjs
