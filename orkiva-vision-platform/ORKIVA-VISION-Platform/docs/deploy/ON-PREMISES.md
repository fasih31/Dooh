# Installing ORKIVA VISION on the organisation's own servers

Some government customers will want ORKIVA VISION inside their own data centre, with no
personal data leaving their network. This guide shows how. It was tested in December 2026
with the three containers below (database, API, website) on one Docker host.

## What runs where

| Part | Container | Reaches |
| --- | --- | --- |
| PostgreSQL 16 | `db` | Nothing. It sits on a network with no route outside. |
| API (Node 22) | `api` | The database, and only the services you configure: mail relay, sign-in server, payment provider. |
| Website and portals (nginx) | `web` | The API, on the internal network. People reach it on port 8080. |

The website and API share one address: nginx forwards `/api` to the API, so browsers never
talk to a second host. The API runs as a normal user, with a read-only file system, no Linux
capabilities and no privilege escalation.

## Nothing has to leave the network

| Feature | Default | On-premises setting |
| --- | --- | --- |
| Maps | Our own base map (land and sea, served by the website) | For streets and place names, run your own tile server (for example OpenMapTiles or TileServer GL) and set `VITE_MAP_STYLE_URL` and `MAP_ORIGINS`. |
| Single sign-on | Off | Set `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` and `OIDC_REDIRECT_URI` for AD FS, Keycloak, UAE PASS or any OpenID Connect server. These replace the `ENTRA_*` settings. Email and password sign-in works without it. |
| Email | Queued until set | Point `SMTP_HOST` at the internal mail relay. Email to reserved test addresses (`example.com`, `.example`, `.test` and the like) is never sent. Check it with "Send me a test email" on the admin page. |
| AI planning and checks | Built-in engine | Nothing is sent outside by default: every AI feature runs on ORKIVA's built-in engine using the platform's own data. An outside model is used only if `ORKIVA_AI_PROVIDER=anthropic` and a key are set, which the organisation must approve. |
| Live weather for ad moments | Off | Leave `ORKIVA_LIVE_SIGNALS=false`, or set `ORKIVA_WEATHER_URL` to an internal weather service. |
| Payments | Not set | Use the payment provider the organisation has approved (`PAYMENT_PROVIDER_*`). |
| Fonts and pictures | Bundled | Nothing to do. |

## Steps

1. On a machine with internet access, build the images from the platform folder and save them:

   ```bash
   docker build -f deploy/onprem/Dockerfile.api -t orkiva-api:1 .
   docker build -f deploy/onprem/Dockerfile.web \
     --build-arg PUBLIC_SITE_URL=https://dooh.example.gov.ae \
     --build-arg VITE_MAP_STYLE_URL=https://tiles.example.gov.ae/styles/basic/style.json \
     -t orkiva-web:1 .
   docker save orkiva-api:1 orkiva-web:1 postgres:16-alpine | gzip > orkiva-images.tar.gz
   ```

2. Copy the file into the organisation's network and load it with `docker load`.
3. Copy `deploy/onprem/.env.onprem.example` to `deploy/onprem/.env` and fill it in. Keep the
   filled-in file in the organisation's secret store. Create the signing key with
   `openssl genpkey -algorithm ed25519 | base64 -w0`.
4. Start it:

   ```bash
   docker compose -f deploy/onprem/docker-compose.yml --env-file deploy/onprem/.env up -d
   ```

5. Put the organisation's TLS proxy or load balancer in front of port 8080. The address must be
   `https://`, because the API refuses to start in production with a plain `http://` address.
6. Check `https://<your-address>/api/readyz` shows `"status":"ready"`. Set
   `ORKIVA_REQUIRE_SSO=true` if it should only report ready once single sign-on works.
7. The first administrator (`ORKIVA_ADMIN_EMAIL`) gets an invitation email. They invite the
   government reviewers from the admin page.

## Government revenue share

Every booking pays the screen owner, a small platform fee and VAT. A share of the platform fee
goes to the regulator of the screen's country: 30% unless `ORKIVA_GOVERNMENT_SHARE_PERCENT`
(or `_AE`, `_SA`, `_QA`) says otherwise. The administrator can change it on the commission page;
each invoice keeps the share that applied when it was booked. Regulators see the amount due to
them, per country, on their Reports page.

## Demo data

For a pitch or a training session, load demo companies, 40 screens across the UAE and Saudi
Arabia and nine sample ads with `scripts/seed-demo-marketplace.mjs`. See
[DEMO-DATA.md](DEMO-DATA.md). Never run it on a live system.

## Keeping it safe

- **Backups:** back up the `orkiva-db` volume every night with `pg_dump`, keep copies off the
  host, and test a restore every quarter.
- **Encryption at rest:** put the Docker volume on an encrypted disk.
- **Database on another host:** set `DATABASE_URL`, `DB_SSL=true` and
  `DB_SSL_REJECT_UNAUTHORIZED=true`.
- **Logs:** the API writes JSON logs to standard output; send them to the organisation's SIEM.
- **Updates:** rebuild the images for each release; database changes run on start
  (`ORKIVA_AUTO_MIGRATE=true`).
- **Sign-ups:** `ORKIVA_SIGNUP_ENABLED=false` means only invited people can join.
