# ORKIVA VISION technical document

Last updated 13 December 2026. This is the current reference for developers and the people who run the platform. Older documents in `docs/deliverables` describe an earlier version; where they disagree, this file is right.

## 1. What it is

ORKIVA VISION is a marketplace for digital screens (DOOH) in the UAE and Saudi Arabia. Brands and agencies book screens, the government reviews permits and ads, screen owners earn from bookings, and the ORKIVA team runs the platform. Ads play only after the government approves them and the brand has paid.

## 2. Repository layout

| Path | What it holds |
|---|---|
| `artifacts/orkiva-vision` | The website and the signed-in app (React 18, Vite, wouter, Tailwind). |
| `artifacts/api-server` | The API (Node 20 or 22, Express, TypeScript bundled with esbuild). |
| `lib/db` | Database schema (Drizzle), SQL migrations `0001` to `0012`, and `security/least-privilege.sql`. |
| `lib/api-spec`, `lib/api-zod`, `lib/api-client-react` | The API contract and the generated client. |
| `scripts` | SEO and manual generators, release checks (`verify-orkiva-*.mjs`). |
| `deploy` | Hostinger environment templates and the on-premises Docker set-up (`deploy/onprem`). |
| `docs/manuals` | User manuals for each role, made from the website's guides. |
| `docs/SECURITY-AUDIT.md`, `docs/SEO-AUDIT.md` | The December 2026 audits. |

## 3. How it fits together

```
Browser ── https://digital.orkiva.io (static files on Hostinger, .htaccess rules)
   │
   └── https://api.digital.orkiva.io/api  (Node app)
          crawler guard → rate limit → browser guard → origin check → session → idempotency → routes
          │
          ├── PostgreSQL (app runs as the limited orkiva_app account)
          ├── SMTP (sign-up, sign-in codes, invoices, approvals)
          └── Screen players (/api/player, device keys)
```

- **Website**: public pages are pre-written as HTML at build time (title, description, heading, summary, links and structured data), then the React app takes over. The signed-in pages are `noindex`.
- **Roles and spaces**: four spaces, each with its own menu (`src/components/space-nav.ts`): brands (advertiser and agency accounts), screen owners (publisher accounts), government reviewers, and the ORKIVA team. The API checks the role on every request; the menu is only a convenience.
- **AI**: all AI runs inside the API (`src/ai`, `src/marketplace/planner.ts`, `audience.ts`, `pricing.ts`). By default it calls no outside AI service; an operator can opt in to an outside model with `ORKIVA_AI_PROVIDER=anthropic` and an API key (`src/ai/gateway.ts`). The AI suggests plans, prices and checks; a person confirms bookings and payments, and approvals are made by a person unless a screen owner turns on an automatic approval rule in Workflows.
- **Support assistant**: the public Support page answers in the visitor's browser only, from `src/lib/guides.json`. Nothing typed is sent anywhere.

## 4. Main flows

1. **Sign up**: own human check, email confirmation link, password of at least 10 characters. Government and ORKIVA staff also get a 6-digit sign-in code by email. Optional single sign-on: Microsoft Entra (OIDC) and UAE PASS (off until credentials are issued).
2. **Screen listing**: owner adds a screen, uploads the permit (PDF or photo, read by the AI), sends it for checking; the government approves or refuses in the permits queue. Only approved screens can be booked.
3. **Booking**: Book screens in four steps; the ad file (image or video, up to 8 MB) is checked, Arabic text is required in the UAE and Saudi Arabia, and slots are held during review.
4. **Approval and payment**: the regulator approves, then an invoice appears in Bills (VAT 5% UAE in AED, 15% Saudi Arabia in SAR). It is due by the start date or 7 days after approval, whichever comes first. The ad plays only once paid. A refused ad costs nothing.
5. **Cancelling**: free before payment and before the start; after that the ORKIVA team handles it.
6. **Proof of play and payouts**: players report plays into append-only records; owners ask for payouts, and the team marks them paid by bank transfer.

**Ad checks and brand safety** (`api-server/src/marketplace/brand-safety.ts`). Screen owners set topics they don't show, brands or words they don't accept (whole words; Arabic matched inside words) and whether screens near schools and kids areas keep products that can't be advertised to children off them. Stored as a `setting` record `brand-rules:<org>`; `GET/PUT /api/market/brand-rules`. Every ad is checked before it is sent (`POST /api/market/ad-check`, nothing stored) and again in `submitAd`, including any text read from the picture; a screen whose owner doesn't accept the ad is refused with `OWNER_RULES`. The check also reads the file's own size (PNG, JPEG, WebP headers) and MP4 length, or the sizes the browser measured, and compares them with each screen's resolution, orientation and slot length, plus word count on roadside screens and missing Arabic in the UAE and Saudi Arabia. Results are kept on the submission as `check.fit` for the reviewer. The AI planner leaves out screens whose owners don't show the product. Nothing is sent to an outside service.

**Automatic resizing** (`orkiva-vision/src/lib/ad-resize.ts`, `submissions.ts`, `governance/token.ts`). For a picture ad, the brand's browser groups the picked digital screens by shape (resolution, or 16:9 / 9:16 by orientation) and draws one version per shape on a canvas: fill (whole ad over a blurred copy) or crop (cover, centred), JPEG, never enlarged beyond the source. Each version is uploaded on its own (`POST /api/market/ad-versions`, brands only, PNG/JPEG/WebP, 8 MB) and referenced in the submission as `versions: [{creativeId, screens, fit}]`. The server checks each one is the brand's own picture, its screens are picked digital screens (each screen once), and its shape matches those screens within about 4%. It stores `data.versions` with the measured size, and the ad check reads each screen's own version. On approval the signed claims carry `versions: [{creativeId, sha256, screens}]`; `fileFor(claims, screenId)` picks the file for a screen. The manifest, `/api/player/media`, the player's fingerprint check and play records all use that screen's file, so a screen can't play another screen's version or the main file in its place. Videos and printed boards are not resized. No image library or outside service is used.

**View forecasts and share of screen time** (`api-server/src/marketplace/footfall.ts`, `forecast.ts`, `insights.ts`). Views are `daily views × share of the day's people in the booked hours × 1 / slots`. The share of the day follows a footfall curve for the venue type (mall, metro, road, office and so on), weighted for the country's weekend (Saturday and Sunday in the UAE, Friday and Saturday in Saudi Arabia) so a week averages to one. Quotes and forecasts use the same day-by-day sum, so they always agree; the price still uses the plain share of hours. `POST /api/market/forecast` (brands only, same input as the quote) returns the expected views, a likely range (±10% for sensor counts, ±25% for an owner's count, ±40% for ORKIVA estimates), the views if no more brands book the free slots, views per day (up to 92 days), the busiest three hours, and per screen: plays a day (booked seconds / (slots × spot length)), share of time (1 / slots) and how many other brands hold those dates. Brand results add `shareOfScreenTime`: the ad's play time over all play time on its screens in the period, from the proof-of-play records. Nothing is sent to an outside service.

**Carbon estimates** (`api-server/src/marketplace/carbon.ts`). A screen's average power is the owner's measured figure (`details.powerW`, 5 to 200,000 W), else its area × 250 W/m² indoors or 450 W/m² outdoors, else a typical screen (0.85 m² indoors, 18 m² outdoors); a lit printed board uses 60 W/m² for 12 hours a night, an unlit one none. Energy is power × hours on in the booked hours × the brand's share (1 / slots); CO₂e is energy × the country's grid factor. The defaults (UAE 0.41, Saudi Arabia 0.57, Qatar 0.49 kg CO₂e per kWh) are approximate national averages and should be replaced with the utility's published figure through `ORKIVA_GRID_KG_PER_KWH_AE`, `_SA` and `_QA`. The forecast returns per-screen and total kWh, kg CO₂e and grams per 1000 views; brand results use the seconds actually played from proof of play. Printing and making the screens are not counted. These are estimates, not a certified footprint. Nothing is sent to an outside service.

Card payments need a payment provider (`PAYMENT_PROVIDER_*`); until one is set, bills are paid by bank transfer.

**Reading permits and company documents (OCR)** (`api-server/src/ocr`). When an owner picks a permit (`POST /api/governance/permit-read`) or a company picks its trade licence or commercial registration (`POST /api/market/company-check/read`), the API suggests the number, expiry date and, for companies, the registered name and issuer; nothing is saved and the person checks every field. A PDF's own text is read first. A photo, or a scanned PDF (its JPEG pages), goes through Tesseract OCR in English and Arabic, running inside the API from `tesseract.js` and the `@tesseract.js-data` language files: nothing is downloaded at run time and nothing is sent to an outside service. One page at a time, 30 seconds at most (`ORKIVA_OCR_TIMEOUT_MS`), the engine stops after two idle minutes, a company can read 30 documents an hour, and `ORKIVA_OCR=off` switches it off. The same reading feeds two reviewer checks: whether the permit number is on the permit photo, and whether the company number is on the licence. Arabic-Indic digits are read as 0-9.

**E-invoices** (`api-server/src/marketplace/einvoice.ts`). Every invoice gets, when issued, a number per country and year (`SA-2026-000042`), a UUID, a running counter (ZATCA's ICV) and the hash of the previous invoice in that country, so a missing or changed invoice shows up. Saudi invoices carry ZATCA's QR code (seller, VAT number, time, total, VAT) and are written as UBL 2.1 in ZATCA's format, simplified unless the buyer gave a VAT number. UAE invoices use the PINT AE profile. Brands download the XML from Bills; the team checks a country's chain at `GET /api/market/einvoice/chain/:country`. This is built to be aligned with ZATCA Phase 1 and the data Phase 2 and the UAE system need. Signing and sending to ZATCA or a UAE accredited service provider needs credentials only the business can get (`EINVOICE_PROVIDER_*`); until then invoices are kept as "not sent". Until `ORKIVA_VAT_NUMBER_SA` and `ORKIVA_VAT_NUMBER_AE` are set, invoices use a sample VAT number and are marked as samples, and can't be sent.

**Buyer tax details and credit notes** (`marketplace/tax-details.ts`, `marketplace/credit-notes.ts`). A brand saves its registered name and, per VAT country, its VAT number and registered address (`GET`/`PUT /api/market/tax-details`, stored as the setting `tax-details:<org>`). Invoices issued after that carry `buyerVatNumber`, `buyerLegalName` and `buyerAddress`, which makes a Saudi invoice a standard tax invoice (`0100000`) with the buyer's national address. The XML adds these parts only when present, so every older invoice still rebuilds to its stored hash. The team issues a credit note on a paid invoice (`POST /api/market/invoices/:id/credit-notes`, with `screenId` for a paused screen or `totalAed` and `reason`). It is stored as kind `credit_note` (migration `0014_credit_notes.sql`), takes the next counter and hash in the country's chain with its own number series (`SA-CN-2026-000001`), and is written as ZATCA's Invoice document with type 381 in Saudi Arabia, or UBL's CreditNote document in the UAE, with a billing reference to the invoice and the reason. The chain check covers invoices and credit notes together. Brands read theirs at `GET /api/market/credit-notes` and `/api/market/credit-notes/:id/einvoice.xml`.

**Customer management and the admin menu** (`api-server/src/crm`, `routes/customers.ts`, `orkiva-vision/src/pages/customers.tsx`, `components/admin-sections.ts`). Two lists, picked on the server from the session, never from the request: the ORKIVA team sees every onboarded organization (screen owners, brands, agencies, government offices); a screen owner sees the brands and agencies that booked its screens, with only its own part of each booking. Brands have no customers, and agencies have none yet because bookings don't name a brand client; `/api/crm/dashboard` answers `level: "none"` for both. `GET /api/crm/dashboard`, `GET /api/crm/customers` (search, filters, sort, pages, `format=csv`), `GET /api/crm/customers/:id`, `PUT` the same address for stage and tags (the team, or a company's managers) and `POST .../notes`. Who a customer is, its people, bookings, money, commission deal, support requests and company check are read from the existing records; only stage, tags and notes are stored (`crm_profiles`, `crm_notes`, migration `0020`), keyed by whose list they are on. Each change and CSV export is written to the activity record without the note's words. On the website the team's pages sit under `/admin/customers` and the admin menu; the admin's other parts have their own pages (`/admin-overview`, `/admin/money`, `/admin/commission`, `/admin/company-checks`, `/admin/settings`). New admin screens add one line to `ADMIN_SECTIONS`.

## 5. Data

Main tables: `organizations`, `identities`, `memberships`, `sessions`, `auth_tokens`, `inventory_sites`, `campaigns`, `campaign_inventory`, `bookings`, `approvals`, `orkiva_records` (marketplace records), `governance_screens`, `governance_permit_files`, `governance_creatives`, `governance_approvals`, `governance_ledger`, `governance_actions`, `evidence_events`, `audit_events`, `security_events`, `email_outbox`, `contact_requests`, `ai_plans`, `user_preferences`, `crm_profiles`, `crm_notes`, `orkiva_schema_migrations`, `orkiva_environment_registry`.

- `governance_ledger`, `governance_actions`, `audit_events` and `evidence_events` are append-only: a database trigger refuses any change or delete (migration `0012`).
- Each migration runs once and is recorded in `orkiva_schema_migrations`.
- A database can be claimed by only one environment (production or demo); the API refuses to start against the other's database.

## 6. Configuration

Templates: `.env.production.example`, `deploy/PRODUCTION-ENVIRONMENT.txt`, `deploy/DEMO-ENVIRONMENT.txt`. Never commit real values.

| Group | Variables |
|---|---|
| Runtime | `NODE_ENV`, `ORKIVA_ENVIRONMENT`, `PORT`, `ORKIVA_TRUST_PROXY`, `ORKIVA_ALLOWED_ORIGINS`, `PUBLIC_SITE_URL`, `PUBLIC_API_URL` |
| Database | `DATABASE_URL`, `DB_SSL`, `DB_SSL_REJECT_UNAUTHORIZED`, `DB_POOL_MAX`, `ORKIVA_AUTO_MIGRATE`, `ORKIVA_DB_STRICT` |
| Secrets | `ORKIVA_SESSION_SECRET`, `ORKIVA_APPROVAL_SIGNING_KEY`, `ORKIVA_HUMAN_CHECK_KEY` |
| Protection | `ORKIVA_HUMAN_CHECK`, `ORKIVA_HUMAN_CHECK_BITS`, `ORKIVA_BROWSER_ONLY`, `ORKIVA_SECURITY_LOG_DAYS`, `ORKIVA_EDGE_SECRET`, `ORKIVA_EDGE_SECRET_PREVIOUS` (website-only access, see `src/security/edge-guard.ts`) |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_REPLY_TO` |
| First admin | `ORKIVA_ADMIN_EMAIL`, `ORKIVA_ADMIN_NAME`, `ORKIVA_SIGNUP_ENABLED` |
| Sign-on | `ENTRA_*`, `ORKIVA_SUPER_ADMIN_GROUP_ID`, `ORKIVA_REQUIRE_SSO`, `UAEPASS_*` |
| Payments | `PAYMENT_PROVIDER_NAME`, `PAYMENT_PROVIDER_URL`, `PAYMENT_PROVIDER_API_KEY`, `PAYMENT_PROVIDER_WEBHOOK_SECRET` |
| E-invoices | `ORKIVA_SELLER_NAME`, `ORKIVA_SELLER_NAME_AR`, `ORKIVA_VAT_NUMBER_SA`, `ORKIVA_VAT_NUMBER_AE`, `ORKIVA_SELLER_STREET_<country>`, `ORKIVA_SELLER_CITY_<country>`, `ORKIVA_SELLER_POSTAL_CODE_<country>`, `EINVOICE_PROVIDER_NAME`, `EINVOICE_PROVIDER_URL`, `EINVOICE_PROVIDER_API_KEY` |
| Website build | `VITE_API_ORIGIN`, `VITE_MAP_STYLE_URL`, `BASE_PATH` |

Email notes: `SMTP_PORT` must be a whole number from 1 to 65535 (anything else falls back to 465). Port 465 uses TLS from the start; 587 and 2525 upgrade with STARTTLS. Render's free plan blocks outgoing mail on ports 25, 465 and 587, so use the mail provider's port 2525 there (Brevo, Mailgun, SendGrid and Postmark offer it). Email to reserved test addresses (`example.com`, `example.net`, `example.org`, and anything ending `.example`, `.test`, `.invalid`, `.localhost`, `.demo` or `.local`) is kept in the outbox marked "Test address, not sent" and never sent. The ORKIVA team sees the outbox and can send itself a test email from the Email card on the admin page (`GET /api/admin/email`, `POST /api/admin/email/test`).

## 7. Build and run locally

```bash
pnpm install
# API
cd artifacts/api-server && pnpm run build && DATABASE_URL=postgres://... ORKIVA_AUTO_MIGRATE=true pnpm start
# Website
cd artifacts/orkiva-vision && PUBLIC_SITE_URL=http://localhost:5173 VITE_API_ORIGIN=http://localhost:5057 pnpm run build
```

For local testing, `ORKIVA_HUMAN_CHECK=off` and `ORKIVA_BROWSER_ONLY=off` switch off the bot checks. Never set these in production.

## 8. Deploy on Hostinger

1. **Database**: run migrations once as the database owner (`ORKIVA_AUTO_MIGRATE=true` for one start, or run the SQL files in order). Then create the limited account: `psql -v app_password="'a-long-random-password'" -f lib/db/security/least-privilege.sql`.
2. **API**: run `pnpm run build:orkiva-packages` from the repository root; it writes the upload archives to `release/ORKIVA-GRID-FINAL` (not committed). Follow `deploy/UPLOAD-README.txt`: upload the API archive, set the variables in Hostinger, start with `npm start`. Use the `orkiva_app` account in `DATABASE_URL`, `ORKIVA_AUTO_MIGRATE=false` and `ORKIVA_DB_STRICT=true`. Check `/api/healthz` and `/api/readyz`.
3. **Website**: upload the web archive (or `artifacts/orkiva-vision/dist/public` built with the production URLs) into `public_html`, keeping `.htaccess`. Clear the CDN cache after each release.
4. **Database firewall**: allow connections only from the API server.

On-premises (government data centre): `deploy/onprem/docker-compose.yml` runs the database, API and website; see `docs/deploy/ON-PREMISES.md`.

## 9. Security in short

Full details in `docs/SECURITY-AUDIT.md`. Own human check (no outside CAPTCHA), AI crawlers and scripts blocked on both the website and the API, API answers only to real browsers in production, origin and idempotency checks on changes, rate limits, staff sign-in codes, append-only records, limited database account, strict security headers, no source maps published.

## 10. Content and SEO

- Page titles and descriptions: `artifacts/orkiva-vision/src/lib/public-seo.json`.
- Guides, common questions and the support assistant: `artifacts/orkiva-vision/src/lib/guides.json`. After editing it, run `node scripts/build-orkiva-manuals.mjs` to refresh `docs/manuals`.
- `scripts/generate-orkiva-seo.mjs` (run by the website build) writes the per-page HTML, `sitemap.xml`, `robots.txt`, `.htaccess` and `security.txt`.

## 11. Tests and checks

| Command | Checks |
|---|---|
| `cd artifacts/api-server && pnpm run test` | 10 suites: governance, marketplace, commerce, accounts, AI (4), security, support assistant |
| `pnpm run -s typecheck` (API) and `npx tsc -p tsconfig.json --noEmit` (website) | Types |
| `node scripts/verify-orkiva-security.mjs` | 36 security checks on the source |
| `pnpm audit --prod` | Known vulnerable packages |
