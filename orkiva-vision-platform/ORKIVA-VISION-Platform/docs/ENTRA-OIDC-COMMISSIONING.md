# ORKIVA VISION Entra ID commissioning

The production API has an OIDC authorization-code flow at:

- `GET /api/auth/oidc/start`
- `GET /api/auth/oidc/callback`

The callback accepts only ID tokens issued for the configured tenant and client (or by the server in `OIDC_ISSUER`, see [ON-PREMISES.md](deploy/ON-PREMISES.md)), validates the signature against the issuer's published keys, checks the nonce/state, and requires membership in the ORKIVA Super Admin security group before issuing an ORKIVA session.

## Azure resources

- Tenant: `efed63d7-2e4a-40fa-b301-56f267051104`
- Application (client) ID: `9b189a42-2cf6-49a6-a56b-5cfc20801892`
- Super Admin group: `9ee8c31f-440d-4642-8c89-aee2c06609c7`
- Redirect URI: `https://api-digital.orkiva.io/api/auth/oidc/callback`
- Invited account: the product owner's, as a guest. The first sign-in accepts the invitation.

## API environment

Set these in the API service's encrypted environment settings. Never commit the client secret. The addresses below are the ones first registered, for `digital.orkiva.io`. For the live site at `vision.orkiva.io`, where the website forwards `/api` to the API, use `https://vision.orkiva.io` in all four and register `https://vision.orkiva.io/api/auth/oidc/callback` as a redirect URI in Entra:

```text
NODE_ENV=production
PUBLIC_SITE_URL=https://digital.orkiva.io
PUBLIC_API_URL=https://api-digital.orkiva.io
ORKIVA_ALLOWED_ORIGINS=https://digital.orkiva.io
ENTRA_TENANT_ID=efed63d7-2e4a-40fa-b301-56f267051104
ENTRA_CLIENT_ID=9b189a42-2cf6-49a6-a56b-5cfc20801892
ENTRA_CLIENT_SECRET=<client secret from the app registration>
ENTRA_REDIRECT_URI=https://api-digital.orkiva.io/api/auth/oidc/callback
ORKIVA_SUPER_ADMIN_GROUP_ID=9ee8c31f-440d-4642-8c89-aee2c06609c7
ORKIVA_SESSION_SECRET=<unique 64+ character secret>
```

After setting the values, restart the API and open the website's `/sign-in` page. The organization sign-in button should go to Microsoft. The first login must redeem the guest invitation and complete MFA.

## MFA control

In production the API refuses a Microsoft sign-in without proof of MFA, unless `ENTRA_REQUIRE_MFA=false`. The tenant's own policy decides when people are asked for it. Enable one of the following in Entra admin center before production sign-off:

1. Security defaults (all users), or
2. Conditional Access policy targeting the ORKIVA Super Admin group, requiring multifactor authentication and blocking legacy authentication.

Still to confirm: which policy the tenant has, and whether it holds an Entra P1 or P2 licence, which Conditional Access needs. A tenant administrator must complete this step and verify a successful MFA challenge.
