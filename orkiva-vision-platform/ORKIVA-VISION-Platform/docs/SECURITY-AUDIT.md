# ORKIVA VISION security audit

Date: 13 December 2026. Scope: the website (`artifacts/orkiva-vision`), the API (`artifacts/api-server`), the database migrations (`lib/db`) and the Hostinger build output.

How to re-run the checks:

```
node scripts/verify-orkiva-security.mjs          # 36 code checks, all pass
cd artifacts/api-server && pnpm run test        # 9 test suites, all pass (includes security.test.ts)
pnpm audit --prod                               # 0 known vulnerable packages on 13 Dec 2026
```

## Summary

| Area | State before | What changed |
|---|---|---|
| Bots on public forms | Rate limits only | ORKIVA's own human check (no outside service) on sign-up, resend, forgot password, contact, and sign-in after 3 failed tries |
| AI crawlers reading the site | Allowed | Blocked in robots.txt, in the web server (.htaccess, 403) and in the API; `X-Robots-Tag: noai, noimageai` on every page |
| Scripts calling the API | Allowed with a stolen session | On the live site the signed-in API answers real browsers only. Screens, the partner API and payment webhooks keep their own keys |
| Hidden files on the web server | Served if present | Dotfiles (except `.well-known`), source maps and any method other than GET/HEAD/OPTIONS are refused |
| Audit and approval records | Could be edited by anyone with database access | Migration 0012 makes the approval ledger, regulator actions, audit trail and evidence add-only, enforced by the database itself |
| Database account | The API could run as the database owner or a superuser | `lib/db/security/least-privilege.sql` creates `orkiva_app`, which can only read and write rows. With `ORKIVA_DB_STRICT=true` the API refuses to start with a more powerful account |
| Upgrades running twice | Every migration re-ran on each start (tracking table never created) | Fixed: each migration runs once and is recorded |
| Out-of-date security checks | 4 of 33 checks failed on old wording | Checks updated to the current design; 3 new checks added; 36 of 36 pass |
| Leftover pages | `/auth/...` pages from the old design mentioned Microsoft Entra only | Now point to email sign-in, forgot password, and organization sign-in |

Already in place and confirmed: strict security headers and content security policy, CORS allow-list, origin check on every change, rate limits, sign-in lockout per account and per address, hashed passwords and tokens, signed ad approvals, payment fails closed without a configured provider, no source maps in the published site, no secrets in the repository (only test data and placeholders).

## How the human check works

1. The form asks the API for a puzzle (`GET /api/public/human-check?purpose=signup`).
2. The visitor's browser solves it in the background (about a second on a phone). Nothing to click, no images, no outside company sees the visitor.
3. The answer is signed by the server, works for one form only, once, and runs out after 5 minutes.
4. Bots that send thousands of requests have to pay that second of computing for every one.

Settings: `ORKIVA_HUMAN_CHECK` (on/off), `ORKIVA_HUMAN_CHECK_KEY` (32+ random characters), `ORKIVA_HUMAN_CHECK_BITS` (difficulty, default 19).

## Database lock-down, step by step

1. Run migrations once with the owner account (`ORKIVA_AUTO_MIGRATE=true`, owner `DATABASE_URL`).
2. Run `lib/db/security/least-privilege.sql` as the owner, with a long random password for `orkiva_app`.
3. Point the live API at `orkiva_app` with `sslmode=require`, set `ORKIVA_AUTO_MIGRATE=false` and `ORKIVA_DB_STRICT=true`.
4. In the hosting firewall, allow database connections only from the API server's address.

Tested on 13 December 2026: with the limited account the full brand, screen owner, regulator and admin flow ran without errors, and attempts to change audit records, create tables or edit the upgrade record were refused.

## What code cannot do, and the owner's steps

- **Make the repository private.** The GitHub repository `fasih31/Dooh` is public, so anyone, including AI tools, can read the whole code today. Only the owner can change this: GitHub, the repository, Settings, General, Danger zone, Change visibility, Make private.
- **The website's own JavaScript is always readable.** Every website sends its front-end code to the visitor's browser; that cannot be hidden. It is minified and has no source maps, and nothing secret is in it. Prices, permissions, approvals and payments are decided on the server.
- **Set the new environment values** listed at the end of `.env.production.example`.
- **Outside protection.** Hostinger's or Cloudflare's firewall and bot protection in front of the site add a second layer against floods; recommended but optional.
- **The Microsoft Entra tenant and app ids** in `.env.production.example` are identifiers, not passwords, but they are now public. Keep the client secret only in Hostinger's encrypted settings, and rotate it if it was ever written anywhere else.
- A professional penetration test before launch is still recommended. This audit is a code review plus automated tests, not a certification.
