ORKIVA GRID FINAL DEPLOYMENT PACKAGES

production-web.zip -> digital.orkiva.io document root
production-api.zip -> api-digital.orkiva.io Node application root
demo-web.zip -> demo-digital.orkiva.io document root
demo-api.zip -> api-demo-digital.orkiva.io Node application root

DEPLOYMENT ORDER
1. Verify SHA256SUMS.txt before uploading.
2. In each Hostinger Node application, replace the application files with the CONTENTS of the matching API ZIP. Do not add a wrapper folder.
3. Use Node 20 or 22, run npm install, set the start command to npm start, and configure variables from .env.example in Hostinger's environment panel.
4. Production DATABASE_URL must target orkiva_grid. Demo DATABASE_URL must target orkiva_grid_demo and use a separate database credential, session secret and demo password.
5. Restart each API and require /api/readyz HTTP 200 before publishing its web build.
6. Replace each website document root with the CONTENTS of the matching web ZIP. Do not add a wrapper folder.
7. Purge Hostinger/CDN cache and unregister any stale browser service worker when validating the first load.
8. Production must return 404 for /api/auth/demo-accounts. Demo must return 24 personas and 30 public marketplace sites after its isolated seed completes.

Each archive opens at its deployable root. API archives include package.json and .env.example only; actual secrets are never packaged.
Never copy demo API environment values, database, storage, credentials or secrets into production.
