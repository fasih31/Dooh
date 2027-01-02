import { recordStore, type StoredRecord } from "../marketplace/records";

/**
 * Companies an ORKIVA Super Admin has suspended. One record per company, kept in the same store as the rest of the
 * marketplace, so companies with no account of their own (a partner's billing company) can be suspended too.
 * Everything that lets a company in, books its screens or pays it asks here (see marketplace/company-suspension.ts).
 */
export type Suspension = { organizationId: string; name: string; reason: string; by: string; at: string; liftedAt?: string; liftedBy?: string };

const SUSPENDED = "organization-suspended";
const idOf = (organizationId: string) => `suspended-organization:${organizationId}`;

export async function suspendedOrganizations(): Promise<Map<string, Suspension>> {
  const rows = await recordStore().list<Suspension>("setting", { statuses: [SUSPENDED], limit: "all" });
  return new Map(rows.map((row) => [row.data.organizationId, row.data]));
}

export async function suspensionOf(organizationId: string): Promise<Suspension | null> {
  if (!organizationId) return null;
  const row = await recordStore().get<Suspension>("setting", idOf(organizationId));
  return row?.status === SUSPENDED ? row.data : null;
}
export const organizationSuspended = async (organizationId: string) => (await suspensionOf(organizationId)) !== null;

export async function saveSuspension(data: Suspension, suspended: boolean): Promise<void> {
  const before = await recordStore().get<Suspension>("setting", idOf(data.organizationId));
  const at = new Date().toISOString();
  const row: StoredRecord<Suspension> = { kind: "setting", id: idOf(data.organizationId), organizationId: data.organizationId, status: suspended ? SUSPENDED : "organization-active", createdAt: before?.createdAt ?? at, updatedAt: at, data };
  await recordStore().put(row);
}
