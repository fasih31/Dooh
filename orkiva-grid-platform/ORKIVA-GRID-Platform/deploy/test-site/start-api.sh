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
exec node --enable-source-maps dist/index.mjs
