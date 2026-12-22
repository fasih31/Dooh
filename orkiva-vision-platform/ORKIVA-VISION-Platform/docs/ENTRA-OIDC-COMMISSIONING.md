# ORKIVA VISION Entra ID commissioning

The production API now has an OIDC authorization-code flow at:

- `GET /api/auth/oidc/start`
- `GET /api/auth/oidc/callback`

The callback accepts only Microsoft Entra ID tokens issued for the configured tenant and client, validates the signature against Microsoft's JWKS, checks the nonce/state, and requires membership in the ORKIVA Super Admin security group before issuing an ORKIVA session.

## Azure resources

- Tenant: `efed63d7-2e4a-40fa-b301-56f267051104`
- Application (client) ID: `9b189a42-2cf6-49a6-a56b-5cfc20801892`
- Super Admin group: `9ee8c31f-440d-4642-8c89-aee2c06609c7`
- Redirect URI: `https://api-digital.orkiva.io/api/auth/oidc/callback`
- Invited account: `fasih05@hotmail.com` (guest invitation pending redemption)

## Hostinger API environment

Set these in the API service's encrypted environment settings. Never commit or paste the client secret into source control or a public chat:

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

After setting the values, restart the API and open `https://digital.orkiva.io/sign-in`. The Organization SSO action should redirect to Microsoft. The first login must redeem the guest invitation and complete MFA.

## MFA control

MFA is enforced by the tenant's Conditional Access/security-defaults policy, not by the web application. Enable one of the following in Entra admin center before production sign-off:

1. Security defaults (all users), or
2. Conditional Access policy targeting the ORKIVA Super Admin group, requiring multifactor authentication and blocking legacy authentication.

The current Azure CLI identity did not have permission to read or write the tenant authentication policy, and the tenant subscription did not expose an Entra P1/P2 license in the CLI check. A tenant administrator must complete this step and verify a successful MFA challenge.
