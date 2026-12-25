ORKIVA VISION deployment package for Hostinger (the live site runs on Render, see docs/TECHNICAL.md)

API archive:
1. Create a Hostinger Node.js application with Node 20 or 22.
2. Upload/extract the archive so package.json and index.mjs are at the application root.
3. Set the environment variables from the matching environment file in Hostinger; do not upload a real .env file.
4. Use npm start as the start command and restart the application.
5. Verify /api/healthz and /api/readyz. Readiness must return HTTP 200 before directing users to the environment.

Web archive:
1. Extract the contents directly into the matching domain public_html directory.
2. Keep .htaccess; it provides deep-link fallback and security/cache headers.
3. Purge Hostinger/CDN/browser service-worker caches after replacing the release.

Production and demo must use different DATABASE_URL and ORKIVA_SESSION_SECRET values. The API refuses to start if a database is claimed by the other environment. Demo seeding is technically blocked in production.
