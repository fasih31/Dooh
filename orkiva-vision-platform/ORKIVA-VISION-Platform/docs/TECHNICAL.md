# ORKIVA VISION technical document

Last updated 25 December 2026. This is the current reference for developers and the people who run the platform. Older documents in `docs/deliverables` describe an earlier version; where they disagree, this file is right.

## 1. What it is

ORKIVA VISION is a marketplace for digital screens (DOOH) and printed billboards in the UAE, Saudi Arabia and Qatar. Brands and agencies book screens, the reviewing authority checks permits and ads, screen owners earn from bookings, and the ORKIVA team runs the platform. Ads play only after they are approved and the brand has paid. The reviewing authority is the country's own government reviewers or, where government review is switched off (for the platform or for one country), ORKIVA's own verification team (`api-server/src/marketplace/approval-authority.ts`).

## 2. Repository layout

| Path | What it holds |
|---|---|
| `artifacts/orkiva-vision` | The website and the signed-in app (React 19, Vite, wouter, Tailwind). |
| `artifacts/api-server` | The API (Node 22, Express 5, TypeScript bundled with esbuild). |
| `lib/db` | Database schema (Drizzle), SQL migrations `0001` to `0029` (there is no `0020`), and `security/least-privilege.sql`. |
| `lib/api-spec`, `lib/api-zod`, `lib/api-client-react` | The API contract and the generated client. |
| `scripts` | SEO and manual generators, the Arabic text check, release checks (`verify-orkiva-*.mjs`). |
| `deploy/test-site` | The Render set-up the hosted sites are built from: blueprint (`render.yaml`), Dockerfiles and nginx. |
| `deploy/sandbox` | The self-serve demo: website, API and sample data in one container, with no database. |
| `deploy/onprem` | The on-premises Docker set-up. |
| `deploy/*.txt` | Environment templates and upload steps for Hostinger, the other hosting option. |
| `artifacts/mockup-sandbox` | A local page for previewing single components. Not part of any deployed site. |
| `docs/manuals` | User manuals for each role, made from the website's guides. |
| `docs/SECURITY-AUDIT.md`, `docs/SEO-AUDIT.md` | The December 2026 audits. |

## 3. How it fits together

```
Browser ── https://vision.orkiva.io (website container on Render: nginx and the built pages)
   │
   └── /api and /go, forwarded by nginx to the API container (Node app)
          website-only check (optional) → crawler guard → rate limit → browser guard → origin check
            → session → idempotency → routes
          │
          ├── PostgreSQL
          ├── SMTP (sign-up, sign-in codes, invoices, approvals)
          └── Screen players (/api/player, device keys) and partners (/api/partner, partner keys)
```

The browser only talks to the website's own address. On Hostinger the website and the API have separate
addresses instead, and the website is built with `VITE_API_ORIGIN` set to the API's.

- **Website**: public pages are pre-written as HTML at build time (title, description, heading, summary, links and structured data), then the React app takes over. The signed-in pages are `noindex`.
- **Roles and spaces**: four spaces, each with its own menu (`src/components/space-nav.ts`): brands (advertiser and agency accounts), screen owners (publisher accounts), government reviewers, and the ORKIVA team. The API checks the role on every request; the menu is only a convenience.
- **AI**: all AI runs inside the API (`src/ai`, `src/marketplace/planner.ts`, `audience.ts`, `pricing.ts`). By default it calls no outside AI service; an operator can opt in to an outside model with `ORKIVA_AI_PROVIDER=anthropic` and an API key (`src/ai/gateway.ts`). The AI suggests plans, prices and checks; a person confirms bookings and payments, and approvals are made by a person unless a screen owner turns on an automatic approval rule in Workflows.
- **Support assistant**: the public Support page answers in the visitor's browser only, from `src/lib/guides.json`. Nothing typed there is sent anywhere unless the visitor chooses Talk to a person: signed in, the chat becomes a support ticket once they confirm; otherwise it fills in the contact form for them to send. Signed in, the Help page asks the API (`POST /api/market/support/ask`).

## 4. Main flows

1. **Sign up**: own human check, email confirmation link, password of at least 10 characters. Government and ORKIVA staff also confirm each sign-in with a 6-digit code, by email or from an authenticator app (`src/auth/totp.ts`); anyone else can turn this on. Optional single sign-on: Microsoft Entra (OIDC) and UAE PASS (off until credentials are issued).
2. **Screen listing**: owner adds a screen, uploads the permit (PDF or photo, read by the AI), sends it for checking; the reviewing authority accepts or refuses it in the permits queue. Only approved screens can be booked.
3. **Booking**: Book screens in four steps; the ad file (image or video, up to 8 MB) is checked, missing Arabic text is flagged for the UAE and Saudi Arabia, and slots are held during review. One booking covers one country.
4. **Approval and payment**: the reviewer approves, asks for changes (the booking stays held while the brand edits the ad and sends it back) or refuses. After approval an invoice appears in Bills (VAT 5% in the UAE in AED, 15% in Saudi Arabia in SAR, none in Qatar in QAR; the team sets each country's rate). It is due by the start date or 7 days after approval, whichever comes first. The ad plays only once paid. A refused ad costs nothing.
5. **Cancelling**: free before payment and before the start; after that the brand asks for a refund on the paid bill and the ORKIVA team decides (`marketplace/refunds.ts`).
6. **Proof of play and payouts**: players report plays into append-only records; owners ask for payouts, and the team marks them paid by bank transfer.

**Ad checks and brand safety** (`api-server/src/marketplace/brand-safety.ts`). Screen owners set topics they don't show, brands or words they don't accept (whole words; Arabic matched inside words) and whether screens near schools and kids areas keep products that can't be advertised to children off them. Stored as a `setting` record `brand-rules:<org>`; `GET/PUT /api/market/brand-rules`. Every ad is checked before it is sent (`POST /api/market/ad-check`, nothing stored) and again in `submitAd`, including any text read from the picture; a screen whose owner doesn't accept the ad is refused with `OWNER_RULES`. The check also reads the file's own size (PNG, JPEG, WebP headers) and MP4 length, or the sizes the browser measured, and compares them with each screen's resolution, orientation and slot length, plus word count on roadside screens and missing Arabic in the UAE and Saudi Arabia. Results are kept on the submission as `check.fit` for the reviewer. The AI planner leaves out screens whose owners don't show the product. Nothing is sent to an outside service.

**Automatic resizing** (`orkiva-vision/src/lib/ad-resize.ts`, `submissions.ts`, `governance/token.ts`). For a picture ad, the brand's browser groups the picked digital screens by shape (resolution, or 16:9 / 9:16 by orientation) and draws one version per shape on a canvas: fill (whole ad over a blurred copy) or crop (cover, centred), JPEG, never enlarged beyond the source. Each version is uploaded on its own (`POST /api/market/ad-versions`, brands only, PNG/JPEG/WebP, 8 MB) and referenced in the submission as `versions: [{creativeId, screens, fit}]`. The server checks each one is the brand's own picture, its screens are picked digital screens (each screen once), and its shape matches those screens within about 4%. It stores `data.versions` with the measured size, and the ad check reads each screen's own version. On approval the signed claims carry `versions: [{creativeId, sha256, screens}]`; `fileFor(claims, screenId)` picks the file for a screen. The manifest, `/api/player/media`, the player's fingerprint check and play records all use that screen's file, so a screen can't play another screen's version or the main file in its place. Videos and printed boards are not resized. No image library or outside service is used.

**View forecasts and share of screen time** (`api-server/src/marketplace/footfall.ts`, `forecast.ts`, `insights.ts`). Views are `daily views × share of the day's people in the booked hours × 1 / slots`. The share of the day follows a footfall curve for the venue type (mall, metro, road, office and so on), weighted for the country's weekend (Saturday and Sunday in the UAE, Friday and Saturday in Saudi Arabia) so a week averages to one. Quotes and forecasts use the same day-by-day sum, so they always agree; the price still uses the plain share of hours. `POST /api/market/forecast` (brands only, same input as the quote) returns the expected views, a likely range (±10% for sensor counts, ±25% for an owner's count, ±40% for ORKIVA estimates), the views if no more brands book the free slots, views per day (up to 92 days), the busiest three hours, and per screen: plays a day (booked seconds / (slots × spot length)), share of time (1 / slots) and how many other brands hold those dates. Brand results add `shareOfScreenTime`: the ad's play time over all play time on its screens in the period, from the proof-of-play records. Nothing is sent to an outside service.

**Carbon estimates** (`api-server/src/marketplace/carbon.ts`). A screen's average power is the owner's measured figure (`details.powerW`, 5 to 200,000 W), else its area × 250 W/m² indoors or 450 W/m² outdoors, else a typical screen (0.85 m² indoors, 18 m² outdoors); a lit printed board uses 60 W/m² for 12 hours a night, an unlit one none. Energy is power × hours on in the booked hours × the brand's share (1 / slots); CO₂e is energy × the country's grid factor. The defaults (UAE 0.41, Saudi Arabia 0.57, Qatar 0.49 kg CO₂e per kWh) are approximate national averages and should be replaced with the utility's published figure through `ORKIVA_GRID_KG_PER_KWH_AE`, `_SA` and `_QA`. The forecast returns per-screen and total kWh, kg CO₂e and grams per 1000 views; brand results use the seconds actually played from proof of play. Printing and making the screens are not counted. These are estimates, not a certified footprint. Nothing is sent to an outside service.

Card payments need a payment provider (`PAYMENT_PROVIDER_*`); until one is set, bills are paid by bank transfer. When the provider gives no clear answer (a timeout, a lost connection, an answer that isn't a plain yes or no), the bill or payout becomes `pending`: it can't be paid again, sent again, cancelled or run out until finance looks it up and records what happened with a reason (`POST /api/market/invoices/:id/payment-outcome` or `/api/market/payouts/:id/payment-outcome` with `{ moved, reason, reference }`, see `marketplace/payment-outcome.ts`).

**Reading permits and company documents (OCR)** (`api-server/src/ocr`). When an owner picks a permit (`POST /api/governance/permit-read`) or a company picks its trade licence or commercial registration (`POST /api/market/company-check/read`), the API suggests the number, expiry date and, for companies, the registered name and issuer; nothing is saved and the person checks every field. A PDF's own text is read first. A photo, or a scanned PDF (its JPEG pages), goes through Tesseract OCR in English and Arabic, running inside the API from `tesseract.js` and the `@tesseract.js-data` language files: nothing is downloaded at run time and nothing is sent to an outside service. One page at a time, 30 seconds at most (`ORKIVA_OCR_TIMEOUT_MS`), the engine stops after two idle minutes, a company can read 30 documents an hour, and `ORKIVA_OCR=off` switches it off. The same reading feeds two reviewer checks: whether the permit number is on the permit photo, and whether the company number is on the licence. Arabic-Indic digits are read as 0-9.

**E-invoices** (`api-server/src/marketplace/einvoice.ts`). Every invoice gets, when issued, a number per country and year (`SA-2026-000042`), a UUID, a running counter (ZATCA's ICV) and the hash of the previous invoice in that country, so a missing or changed invoice shows up. Saudi invoices carry ZATCA's QR code (seller, VAT number, time, total, VAT) and are written as UBL 2.1 in ZATCA's format, simplified unless the buyer gave a VAT number. UAE invoices use the PINT AE profile. Brands download the XML from Bills; the team checks a country's chain at `GET /api/market/einvoice/chain/:country`. This is built to be aligned with ZATCA Phase 1 and the data Phase 2 and the UAE system need. Signing and sending to ZATCA or a UAE accredited service provider needs credentials only the business can get (`EINVOICE_PROVIDER_*`); until then invoices are kept as "not sent". Until ORKIVA's VAT number is set for a country (`ORKIVA_VAT_NUMBER_<country>`, or the legal entity under Countries), what it issues there is a plain bill: its own number series (`AE-B-2027-000001`) and chain, no VAT number, address, QR or XML file, and the words "Not a tax invoice". Bills made earlier with the sample seller are shown the same way. Only the demo build (`ORKIVA_REFERENCE_BUILD=true`) and tests use the sample seller, labelled as a sample.

**Buyer tax details and credit notes** (`marketplace/tax-details.ts`, `marketplace/credit-notes.ts`). A brand saves its registered name and, per VAT country, its VAT number and registered address (`GET`/`PUT /api/market/tax-details`, stored as the setting `tax-details:<org>`). Invoices issued after that carry `buyerVatNumber`, `buyerLegalName` and `buyerAddress`, which makes a Saudi invoice a standard tax invoice (`0100000`) with the buyer's national address. The XML adds these parts only when present, so every older invoice still rebuilds to its stored hash. The team issues a credit note on a paid invoice (`POST /api/market/invoices/:id/credit-notes`, with `screenId` for a paused screen or `totalAed` and `reason`). It is stored as kind `credit_note` (migration `0014_credit_notes.sql`), takes the next counter and hash in the country's chain with its own number series (`SA-CN-2026-000001`), and is written as ZATCA's Invoice document with type 381 in Saudi Arabia, or UBL's CreditNote document in the UAE, with a billing reference to the invoice and the reason. The chain check covers invoices and credit notes together. Brands read theirs at `GET /api/market/credit-notes` and `/api/market/credit-notes/:id/einvoice.xml`.

**When an ad ends early** (`marketplace/ad-ends.ts`). When the reviewer pulls a booked ad, an unpaid bill is cancelled, a paid one gets a refund request (reason `pulled`) for the whole days that won't play, the slots are free from that moment, and the brand and owners are emailed the reason. Nothing is refunded until the team decides the request. `submission.data.cancelled.who` records who ended an ad (brand, team, reviewer, system), and reports count only the reviewer's pulls. An unpaid ad can be cancelled on any date by the brand or ORKIVA's finance. Every hour `runAdEndSweep` cancels bills still unpaid three days after they were due, or when the ad starts if that is earlier (a brand always gets a full day after approval), frees their slots, and finishes a pull that was cut short. `runPermitEndSweep` stops a paid ad on a screen whose permit ended or was taken back, leaves those days out of the owner's earnings and opens a refund request for them. A bill is paid only for days the ad can still run: when some are gone, the bill is replaced by a new one (`BILL_UPDATED`).

**Owner earnings and payouts** (`marketplace/commerce.ts`, `marketplace/payout-account.ts`). An owner's share of a paid booking is on the way until its days run: each full booked day makes its part ready, and the rest at the end. Ready money never goes below zero; anything paid out ahead is taken from what is on the way, then from later bookings (`paidAheadAed`). Admin and government totals are after refunds (`splitOf`). The owner's bank account (`GET`/`PUT /api/market/payout-account`) is checked (IBAN length and check digits), sealed with `security/secret-box.ts`, stored as the setting `payout-account:<org>`, and shown back masked. Finance opens it in full at `GET /api/market/payouts/:id/account`. Each look and change is in the activity log, and the owner is emailed on a change. A payout can't be asked for without an account.

**Customer management and the admin menu** (`api-server/src/crm`, `routes/customers.ts`, `orkiva-vision/src/pages/customers.tsx`, `components/admin-sections.ts`). Two lists, picked on the server from the session, never from the request: the ORKIVA team sees every onboarded organization (screen owners, brands, agencies, government offices); a screen owner sees the brands and agencies that booked its screens, with only its own part of each booking. Brands have no customers, and agencies have none yet because bookings don't name a brand client; `/api/crm/dashboard` answers `level: "none"` for both. `GET /api/crm/dashboard`, `GET /api/crm/customers` (search, filters, sort, pages, `format=csv`), `GET /api/crm/customers/:id`, `PUT` the same address for stage and tags (the team, or a company's managers) and `POST .../notes`. Who a customer is, its people, bookings, money, commission deal, support requests and company check are read from the existing records; only stage, tags and notes are stored (`crm_profiles`, `crm_notes`, migration `0021`), keyed by whose list they are on. Each change and CSV export is written to the activity record without the note's words. On the website the team's pages sit under `/admin/customers` and the admin menu; the admin's other parts have their own pages (`/admin-overview`, `/admin/money`, `/admin/commission`, `/admin/pricing`, `/admin/company-checks`, `/admin/countries`, `/admin/ai-guardrails`, `/admin/help-center`, `/admin/settings`). New admin screens add one line to `ADMIN_SECTIONS`.

**Countries** (`marketplace/country-registry.ts`, `country-settings.ts`, `/admin/countries`). The UAE, Saudi Arabia and Qatar are built in. Each country's currency, VAT rate, weekend, e-invoice format, reviewing authority, permit documents, cities and areas are stored (migration `0028`) and edited by the team; new countries are added there too.

**Printed billboards and tracked links** (`marketplace/installs.ts`, `links.ts`). A printed board takes one brand at a time and adds a print and put-up charge. After approval and payment the owner gets a print job and proves it with photos. When a brand adds its website, each screen gets its own short link and QR code (`/go/<code>`), which forwards only while the ad is approved.

**Workflows** (`marketplace/workflows.ts`). Each company can add its own sign-off steps and alerts; owners can add an automatic approval rule for their own screen rules. No workflow can skip the review of an ad, payment before play, permits or the ad check.

**AI guardrails** (`src/ai/guard.ts`, `guardrails.ts`). Four layers (ORKIVA, product, company, person) decide what may be asked and answered; each can only tighten the one above. Blocked requests are logged without their text.

**Deletion requests** (`src/privacy`). A request runs when a Super Admin approves it, or by itself after `ORKIVA_ERASURE_AFTER_DAYS` days (25 unless set). The person's name and email are replaced in kept records.

## 5. Data

Main tables: `organizations`, `identities`, `memberships`, `sessions`, `auth_tokens`, `inventory_sites`, `campaigns`, `campaign_inventory`, `bookings`, `approvals`, `orkiva_records` (marketplace records), `governance_screens`, `governance_permit_files`, `governance_creatives`, `governance_approvals`, `governance_ledger`, `governance_actions`, `evidence_events`, `audit_events`, `security_events`, `email_outbox`, `contact_requests`, `ai_plans`, `user_preferences`, `crm_profiles`, `crm_notes`, `orkiva_countries`, `orkiva_cities`, `orkiva_areas`, `orkiva_link_scans`, `orkiva_proof_photos`, `orkiva_schema_migrations`, `orkiva_environment_registry`.

- `governance_ledger`, `governance_actions`, `audit_events` and `evidence_events` are append-only: a database trigger refuses any change or delete (migration `0012`). `security_events` can't be changed, or deleted before its time (migration `0029`).
- Each migration runs once and is recorded in `orkiva_schema_migrations`. One that starts with `-- orkiva:no-transaction` (such as `0030`) runs its parts one by one, split at `-- next`, so indexes are built without holding up the tables. Each part must be safe to run again.
- A database can be claimed by only one environment (production or demo); the API refuses to start against the other's database.

## 6. Configuration

Templates: `.env.production.example` (the fullest list, with a note on each), `deploy/PRODUCTION-ENVIRONMENT.txt`, `deploy/DEMO-ENVIRONMENT.txt` and `deploy/onprem/.env.onprem.example`. The Render services list theirs in `deploy/test-site/render.yaml`. Never commit real values.

| Group | Variables |
|---|---|
| Runtime | `NODE_ENV`, `ORKIVA_ENVIRONMENT`, `PORT`, `ORKIVA_TRUST_PROXY`, `ORKIVA_ALLOWED_ORIGINS`, `PUBLIC_SITE_URL`, `PUBLIC_API_URL` |
| Database | `DATABASE_URL`, `DB_SSL`, `DB_SSL_REJECT_UNAUTHORIZED`, `DB_POOL_MAX`, `ORKIVA_AUTO_MIGRATE`, `ORKIVA_DB_STRICT` |
| Secrets | `ORKIVA_SESSION_SECRET`, `ORKIVA_APPROVAL_SIGNING_KEY`, `ORKIVA_APPROVAL_PREVIOUS_KEYS` (public keys only, see "Changing the approval signing key"), `ORKIVA_HUMAN_CHECK_KEY`, `ORKIVA_TOTP_KEY` (authenticator app keys and payout bank accounts) |
| Protection | `ORKIVA_HUMAN_CHECK`, `ORKIVA_HUMAN_CHECK_BITS`, `ORKIVA_BROWSER_ONLY`, `ORKIVA_SECURITY_LOG_DAYS`, `ORKIVA_EDGE_SECRET`, `ORKIVA_EDGE_SECRET_PREVIOUS` (website-only access, see `src/security/edge-guard.ts`) |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `EMAIL_REPLY_TO` |
| First admin | `ORKIVA_ADMIN_EMAIL`, `ORKIVA_ADMIN_NAME`, `ORKIVA_SIGNUP_ENABLED` |
| Sign-on | `ENTRA_*`, `ORKIVA_SUPER_ADMIN_GROUP_ID`, `ORKIVA_REQUIRE_SSO`, `UAEPASS_*` |
| Payments | `PAYMENT_PROVIDER_NAME`, `PAYMENT_PROVIDER_URL`, `PAYMENT_PROVIDER_API_KEY`, `PAYMENT_PROVIDER_WEBHOOK_SECRET`, `BANK_TRANSFER_DETAILS_<country>` (ORKIVA's bank details for transfers, lines split by `\n`) |
| E-invoices | `ORKIVA_SELLER_NAME`, `ORKIVA_SELLER_NAME_AR`, `ORKIVA_VAT_NUMBER_SA`, `ORKIVA_VAT_NUMBER_AE`, `ORKIVA_SELLER_STREET_<country>`, `ORKIVA_SELLER_CITY_<country>`, `ORKIVA_SELLER_POSTAL_CODE_<country>`, `EINVOICE_PROVIDER_NAME`, `EINVOICE_PROVIDER_URL`, `EINVOICE_PROVIDER_API_KEY` |
| Company details, privacy notice and deletion | `CONTROLLER_LEGAL_NAME`, `CONTROLLER_ADDRESS`, `COMPANY_LICENCE`, `DATA_HOSTING_LOCATION` (these four also with `_AR`), `COMPANY_VAT_NUMBER`, `COMPANY_PHONE`, `SUPPORT_EMAIL`, `PRIVACY_CONTACT_EMAIL`, `ORKIVA_ERASURE_AFTER_DAYS` |
| AI and documents | `ORKIVA_AI_DISABLED`, `ORKIVA_AI_PROVIDER`, `ORKIVA_AI_MODEL`, `ORKIVA_OCR`, `ORKIVA_OCR_TIMEOUT_MS`, `ORKIVA_LIVE_SIGNALS`, `ORKIVA_WEATHER_URL` |
| Revenue share | `ORKIVA_GOVERNMENT_SHARE_PERCENT` (also `_AE`, `_SA`, `_QA`) |
| Website build | `PUBLIC_SITE_URL`, `VITE_API_ORIGIN` (empty when nginx forwards `/api`), `VITE_SITE_COUNTRY`, `VITE_DEMO_URL`, `VITE_MAP_STYLE_URL`, `VITE_EXTRA_CONNECT_ORIGINS`, `BASE_PATH` |
| Website container (Render) | `API_UPSTREAM`, `API_HOST`, `SITE_PUBLIC`, `SITE_INDEXABLE`, `SITE_USER`, `SITE_PASSWORD`, `GA_MEASUREMENT_ID`, `GTM_CONTAINER_ID`, `ORKIVA_EDGE_SECRET` |

Email notes: `SMTP_PORT` must be a whole number from 1 to 65535 (anything else falls back to 465). Port 465 uses TLS from the start; 587 and 2525 upgrade with STARTTLS. Render's free plan blocks outgoing mail on ports 25, 465 and 587, so use the mail provider's port 2525 there (Brevo, Mailgun, SendGrid and Postmark offer it). Email to reserved test addresses (`example.com`, `example.net`, `example.org`, and anything ending `.example`, `.test`, `.invalid`, `.localhost`, `.demo` or `.local`) is kept in the outbox marked "Test address, not sent" and never sent. Unsent sign-in codes and account links are blanked after an hour, other unsent email is deleted after 7 days, and sent email 7 days after it went out (`purgeOutbox` in `src/email/mailer.ts`). While email is off, `GET /api/auth/options` answers `email.configured: false` and the sign-up, sign-in and forgot-password pages say so. The ORKIVA team sees the outbox and can send itself a test email from the Email card on the admin page (`GET /api/admin/email`, `POST /api/admin/email/test`).

Google Analytics notes: the tag is loaded, and events are sent, only after a visitor presses Accept. Decline removes the `_ga` cookies. `deploy/test-site/45-analytics.sh` writes the loader and `src/lib/analytics.ts` calls it.

Retention: contact form messages are deleted after 12 months, and finished support requests made from them 12 months after their last change (`src/privacy/retention.ts`, daily).

Smart features: the public pages say that planning, checks and prices use fixed rules and that no outside AI service is switched on. If an outside AI provider is ever switched on (`ORKIVA_AI_PROVIDER`), change that wording on `/product/ai`, `/legal/ai-usage`, the Terms, the Privacy Notice and the government pages first.

## 7. Build and run locally

```bash
pnpm install
# API
cd artifacts/api-server && pnpm run build && DATABASE_URL=postgres://... ORKIVA_AUTO_MIGRATE=true pnpm start
# Website
cd artifacts/orkiva-vision && PUBLIC_SITE_URL=http://localhost:5173 VITE_API_ORIGIN=http://localhost:5057 pnpm run build
```

For local testing, `ORKIVA_HUMAN_CHECK=off` and `ORKIVA_BROWSER_ONLY=off` switch off the bot checks. Never set these in production.

## 8. Deploy

### On Render (the live site)

The website at `vision.orkiva.io` and its API run as containers on Render, built from `deploy/test-site/Dockerfile.web` and `Dockerfile.api`. `deploy/test-site/render.yaml` describes the services: `orkiva-vision-api`, `orkiva-vision-web`, and the UAE and Saudi demo sites. They follow the `test-site` branch, so a push to it deploys. Values marked `sync: false` are set in the Render dashboard and never stored here. Migrations run when the API starts (`ORKIVA_AUTO_MIGRATE=true`). A search engine may index a site only when it runs with `SITE_PUBLIC=true` and `SITE_INDEXABLE=true`. The self-serve demo is a separate container, `deploy/sandbox/Dockerfile`.

Rollback, backups and incidents are in the [operations runbook](deploy/RUNBOOK.md).

### On Hostinger (the other option)

The upload archives still use the earlier `digital.orkiva.io` addresses; change them in `scripts/build-orkiva-packages.mjs` before building for another address.

1. **Database**: run migrations once as the database owner (`ORKIVA_AUTO_MIGRATE=true` for one start, or run the SQL files in order). Then create the limited account: `psql -v app_password="'a-long-random-password'" -f lib/db/security/least-privilege.sql`.
2. **API**: run `pnpm run build:orkiva-packages` from the platform folder; it writes the upload archives to `release/ORKIVA-GRID-FINAL` (not committed). Follow `deploy/UPLOAD-README.txt`: upload the API archive, set the variables in Hostinger, start with `npm start`. Use the `orkiva_app` account in `DATABASE_URL`, `ORKIVA_AUTO_MIGRATE=false` and `ORKIVA_DB_STRICT=true`. Check `/api/healthz` and `/api/readyz`.
3. **Website**: upload the web archive (or `artifacts/orkiva-vision/dist/public` built with the production URLs) into `public_html`, keeping `.htaccess`. Clear the CDN cache after each release.
4. **Database firewall**: allow connections only from the API server.

### On-premises (government data centre)

`deploy/onprem/docker-compose.yml` runs the database, API and website; see `docs/deploy/ON-PREMISES.md`.

## 9. Security in short

Full details in `docs/SECURITY-AUDIT.md`. Own human check (no outside CAPTCHA), AI crawlers asked to stay out in `robots.txt` and refused by the API (and by the Hostinger build's `.htaccess`), API answers only to real browsers in production, origin and idempotency checks on changes, rate limits, staff sign-in codes, optional authenticator app, append-only records, limited database account, strict security headers, no source maps published.

### Changing the approval signing key

Every approval is signed with one Ed25519 key. A screen keeps the public part of the first key it saw and stops if it sees another one, so a change is planned:

1. Make the next key: `openssl genpkey -algorithm ed25519 | base64 -w0`.
2. On a trusted computer, run `OLD_SIGNING_KEY=... NEW_SIGNING_KEY=... node artifacts/api-server/scripts/endorse-signing-key.mjs`. It prints the old key's public part and its endorsement: a signature by the old key over the new one. Nothing it prints is secret.
3. Set `ORKIVA_APPROVAL_SIGNING_KEY` to the next key and `ORKIVA_APPROVAL_PREVIOUS_KEYS` to the printed line, on every server at the same time, and restart them. If a previous key is already listed, add to the list.
4. Approvals signed with the old key keep working, and their plays keep counting. New approvals use the next key. The playlist a screen gets then also has `signingKeys`: every key, with the endorsement on the one in use. `signingKey` stays as it was.
5. Take the old key off the list once the last approval it signed has ended.

The screen player must read `signingKeys` before a change is made on a live site. A player that only reads `signingKey` has to be set up again after the change.

If the old private key may be known to someone else, don't list it. Set only the next key, approve the running ads again and set the screens up again.

## 10. Content and SEO

- Page titles and descriptions: `artifacts/orkiva-vision/src/lib/public-seo.json`.
- Guides, common questions and the support assistant: `artifacts/orkiva-vision/src/lib/guides.json`, and `guides.ar.json` for Arabic; keep the two in step. After editing it, run `node scripts/build-orkiva-manuals.mjs` to refresh `docs/manuals`.
- `scripts/generate-orkiva-seo.mjs` (run by the website build) writes the per-page HTML, `sitemap.xml`, `robots.txt`, `.htaccess` and `security.txt`.

## 11. Tests and checks

| Command | Checks |
|---|---|
| `cd artifacts/api-server && pnpm run test` | 49 test files in ten groups: governance, marketplace, accounts, email, AI, security, support, OCR, customers and privacy |
| `cd artifacts/orkiva-vision && node --test scripts/dates.test.mjs` | Dates and time zones on the website |
| `pnpm run typecheck:libs`, then `npx tsc -p tsconfig.json --noEmit` in the API and the website | Types |
| `node scripts/check-arabic-keys.mjs` | Every text has Arabic |
| `node scripts/verify-orkiva-security.mjs` | 40 security checks on the source |
| `pnpm audit --prod` | Known vulnerable packages |

GitHub runs these on every push to the main branches and every pull request, with both website builds and a scan for committed passwords (`.github/workflows/checks.yml` at the top of the repository). `verify-orkiva-ux.mjs` and `verify-orkiva-role-journeys.mjs` were written for the first release's pages and need updating before they can be used again.
