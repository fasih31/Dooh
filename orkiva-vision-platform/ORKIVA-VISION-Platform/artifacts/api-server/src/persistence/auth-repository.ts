import { getPool } from "@workspace/db";

/**
 * Creates (or refreshes the name and email of) the Super Admin identity for a Microsoft sign-in.
 * The identity's status is never changed here: a suspended account stays suspended.
 */
export async function provisionOidcSuperAdmin(input: { id: string; oidcSubject: string; email: string; name: string }): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query(`insert into organizations(id,name,slug,kind,status) values('org-orkiva','ORKIVA','orkiva','platform','active')
      on conflict(id) do update set status='active',updated_at=now()`);
    await client.query(`insert into identities(id,oidc_subject,email,display_name,status) values($1,$2,$3,$4,'active')
      on conflict(id) do update set oidc_subject=excluded.oidc_subject,email=excluded.email,display_name=excluded.display_name,updated_at=now()`, [input.id, input.oidcSubject, input.email, input.name]);
    await client.query(`insert into memberships(organization_id,identity_id,portal,role,profile,status) values('org-orkiva',$1,'admin','Super Admin','Administrator','active')
      on conflict(organization_id,identity_id,portal) do update set role='Super Admin',profile='Administrator',status='active',updated_at=now()`, [input.id]);
    await client.query("commit");
  } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
}

export async function provisionReferenceIdentity(session: import("../auth/session").SessionClaims): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    for (const perspective of session.perspectives) {
      await client.query(`insert into organizations(id,name,slug,kind,status) values($1,$2,$3,$4,'pending') on conflict(id) do nothing`, [perspective.organizationId, perspective.organizationName, perspective.organizationId.replace(/^org-/, ""), perspective.portal]);
    }
    await client.query(`insert into identities(id,email,display_name,status) values($1,$2,$3,'active') on conflict(id) do nothing`, [session.sub, session.email, session.name]);
    for (const perspective of session.perspectives) await client.query(`insert into memberships(organization_id,identity_id,portal,role,profile,status) values($1,$2,$3,$4,$5,'active') on conflict(organization_id,identity_id,portal) do update set role=excluded.role,profile=excluded.profile,status='active',updated_at=now()`, [perspective.organizationId, session.sub, perspective.portal, perspective.role, perspective.profile]);
    await client.query("commit");
  } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
}
