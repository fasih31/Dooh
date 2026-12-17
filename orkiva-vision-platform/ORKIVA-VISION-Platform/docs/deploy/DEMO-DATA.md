# Demo data

`scripts/seed-demo-marketplace.mjs` fills an empty test system with made-up companies, screens
and ads so the platform can be shown with something on every page. It talks to the API the same
way a person would, so every screen goes through permit review and every ad through approval.

## What it adds

- **Building owners:** Gulf Screens, Emirates Towers Media, Najd Displays and Red Sea Malls.
- **Brands:** Desert Cafe, Falcon Games, Oasis Savings, Dune Media Agency and Palm Fitness.
- **Regulators:** a UAE advertising office (sees UAE screens only) and a Saudi media office
  (sees Saudi screens only).
- **Screens:** 25 in the UAE (Dubai, Abu Dhabi, Sharjah, the Northern Emirates) and 15 in Saudi
  Arabia (Riyadh, Jeddah, the Eastern Province), each with its building, street, size,
  resolution, hours, price, audience and map position.
- **Ads:** nine. Five are approved and paid, two are approved with the invoice still due, and
  two wait for the regulator.

Every name ends in "(demo)" and every email address uses the reserved `.example` domain, so no
mail can reach a real person.

## Running it

Use a fresh test database with no mail server set (`SMTP_HOST` empty): the script reads the
sign-in links and codes from the database outbox.

```sh
ORKIVA_DEMO_SEED=yes \
ORKIVA_SEED_API=http://127.0.0.1:8080 \
ORKIVA_SEED_ORIGIN=https://<the web address in ORKIVA_ALLOWED_ORIGINS> \
ORKIVA_DEMO_PASSWORD='<at least 12 characters>' \
DATABASE_URL=... ORKIVA_ADMIN_EMAIL=... \
node scripts/seed-demo-marketplace.mjs
```

It refuses to run unless `ORKIVA_DEMO_SEED=yes`, refuses a non-local API unless
`ORKIVA_DEMO_SEED_REMOTE=yes`, and refuses when a mail server is set. Running it twice is safe:
screens that already exist are skipped. The API's rate limit allows 180 changes per address
every 15 minutes, so the full run takes about 20 minutes; the script waits and carries on.

Sign in with any of the demo addresses and the password you chose. The regulator pages show
the government's revenue share for the paid bookings.
