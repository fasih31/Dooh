# Running ORKIVA VISION: rollback, restore and incidents

This page is for whoever looks after a live copy of ORKIVA VISION, on Render or on the
organisation's own servers. It covers what to do when a release goes wrong, when data has to be
brought back, and when something looks like an attack.

## Checking that it is healthy

- `GET /api/healthz` answers as soon as the API process is up.
- `GET /api/readyz` answers `"status":"ready"` only when the database is reachable and the
  start-up checks passed. Use this one for load balancer and uptime checks.
- Every error answer carries a `requestId`. The same id is in the API log line for that error,
  so a user's screenshot of an error can be matched to the log.

## Rolling back a release

1. Find the last release that worked. On Render this is the previous successful deploy of the
   API and of the website; on your own servers it is the previous image tag (`orkiva-api:<n>`).
2. Roll back the API first, then the website.
   - Render: open the service, pick the earlier deploy and choose Rollback. Turn off automatic
     deploys for that service until the fault is fixed, or the next push deploys again.
   - Own servers: change the image tag in `docker-compose.yml` and run
     `docker compose ... up -d` again.
3. Database changes run at start-up and only add tables, columns and indexes, so an earlier API
   still runs on a newer database. If a release ever needs a change that removes or renames
   something, its notes must say how to roll it back before it ships.
4. Check `/api/readyz`, sign in as a test account and open a booking and a bill.

## Backing up and restoring the database

- Render's free database has no backups and is deleted when its trial ends. A live copy needs a
  paid database plan with daily backups, or its own regular `pg_dump`.
- Own servers: run `pg_dump --format=custom` every night to storage outside the database
  server, keep at least 30 days, and copy one backup a week off site.
- Restore drill, at least every three months:
  1. Create an empty database.
  2. `pg_restore --no-owner --dbname=<empty database> <backup file>`.
  3. Start an API against it with `DATABASE_URL` pointing at the restored copy, check
     `/api/readyz`, and compare the number of bookings, bills and screens with the live copy.
  4. Write down how long it took. That is the real recovery time.
- To restore for real, stop the API, restore into a new database, point `DATABASE_URL` at it and
  start the API. Keep the damaged database until the cause is known.

## When something looks like an attack or a leak

1. Write down the time, what was seen and any `requestId`.
2. Contain it:
   - Change `ORKIVA_SESSION_SECRET` to sign everyone out.
   - Change any key that may have been seen: database password, email settings, e-invoice
     provider credentials, signing key.
   - If one account is involved, suspend it: Admin settings, People and access, Suspend. That
     signs it out everywhere at once and stops every way in (password, links, codes, Microsoft,
     UAE PASS) until a Super Admin reactivates it. Then reset its password.
3. Keep the evidence: copy the API logs for the period before they roll over, and take a
   database backup before changing data.
4. Find out what was reached. The governance ledger and the action log are append-only and show
   who approved, pulled or changed what, and when.
5. Tell the people who must be told. In the UAE and Saudi Arabia, a leak of personal data can
   have to be reported to the regulator within a set time; the organisation's legal adviser
   decides this.
6. After it is fixed, write a short note: what happened, what was reached, what changed so it
   can't happen again.

## Authenticator app sign-in

People can confirm sign-ins with an authenticator app (Settings, Privacy and security) instead of
an emailed code. Each app key is stored encrypted with `ORKIVA_TOTP_KEY`. The same key seals the bank
accounts screen owners give for payouts: without it owners can't add one or ask for a payout.

- Set `ORKIVA_TOTP_KEY` once on every live and demo API: 32 random bytes in base64
  (`openssl rand -base64 32`). Without it the API still starts, but nobody can turn the app on.
- Keep it with the other secrets and include it in the backup of secrets. Never change it on its
  own: every existing authenticator app would stop working. People can still sign in with one of
  their recovery codes, then turn the app off and on again.
- Database upgrade `0025_authenticator_app` adds the columns it needs. Run it before (or with)
  the release that brings this feature.
- Someone who lost their phone and their recovery codes can't sign in. A Super Admin can't see or
  reset an app key; the way back is support checking who they are, then turning the app off for
  them directly in the database (set `totp_secret`, `totp_enabled_at`, `totp_last_step` to null and
  `totp_recovery_hashes` to '{}' for that identity), and noting it in the security record.

## Who does what

Fill this in for your organisation:

| Role | Name | How to reach them |
| --- | --- | --- |
| Platform owner | | |
| On-call engineer | | |
| Database owner | | |
| Legal and privacy | | |
