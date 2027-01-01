import { randomUUID } from "node:crypto";
import { getPool } from "@workspace/db";
import { demoIdentities } from "../auth/session";

const organizationNames: Record<string, [string, string]> = {
  "org-orkiva": ["ORKIVA", "platform"],
  "org-orkiva-ops": ["ORKIVA Operations", "operations"],
  "org-northstar": ["Northstar Retail", "advertiser"],
  "org-harbor-coffee": ["Harbor Coffee", "advertiser"],
  "org-meridian": ["Meridian Global", "advertiser"],
  "org-atlas": ["Atlas Media Partners", "agency"],
  "org-marina": ["Marina Media Network", "publisher"],
  "org-assembly-house": ["Assembly House", "publisher"],
  "org-downtown": ["Downtown Screen Network", "publisher"],
  "org-towergrid": ["TowerGrid Media", "publisher"],
  "org-demo-authority": ["Demo Advertising Authority", "regulator"],
  "org-demo-authority-sa": ["Demo Saudi Advertising Authority", "regulator"],
};

const places = [
  "Dubai Marina",
  "Business Bay",
  "Downtown Dubai",
  "JLT",
  "Al Wasl",
  "Palm Jumeirah",
  "DIFC",
  "Al Quoz",
  "Dubai Hills",
  "Mirdif",
  "Deira",
  "Jumeirah",
  "Silicon Oasis",
  "Expo City",
  "Al Barsha",
  "Creek Harbour",
  "Dubai Design District",
  "City Walk",
  "JBR",
  "Dubai South",
  "Bluewaters",
  "Dubai Festival City",
  "Dubai Internet City",
  "Dubai Media City",
  "Motor City",
  "Arabian Ranches",
  "Jumeirah Village Circle",
  "Dubai Creek",
  "Dubai Airport",
  "World Trade Centre",
];

export async function seedDemoDatabase(): Promise<void> {
  if (
    process.env.ORKIVA_ENVIRONMENT !== "demo" ||
    process.env.ORKIVA_REFERENCE_BUILD !== "true"
  )
    throw new Error("Demo seed refused outside isolated reference environment");
  const client = await getPool().connect();
  try {
    await client.query("select pg_advisory_lock($1)", [731946103]);
    await client.query("begin");
    for (const [id, [name, kind]] of Object.entries(organizationNames)) {
      await client.query(
        `insert into organizations(id,name,slug,kind,status) values($1,$2,$3,$4,'active') on conflict(id) do update set name=excluded.name,kind=excluded.kind,updated_at=now()`,
        [id, name, id.replace(/^org-/, ""), kind],
      );
    }
    for (const identity of demoIdentities) {
      await client.query(
        `insert into identities(id,email,display_name,status) values($1,$2,$3,'active') on conflict(id) do update set email=excluded.email,display_name=excluded.display_name,updated_at=now()`,
        [identity.sub, identity.email.toLowerCase(), identity.name],
      );
      const perspectives = identity.perspectives?.length
        ? identity.perspectives
        : [
            {
              portal: identity.portal,
              role: identity.role,
              profile: identity.role.includes("Admin")
                ? "Administrator"
                : "Specialist",
              organizationId: identity.organizationId,
            },
          ];
      for (const perspective of perspectives) {
        await client.query(
          `insert into memberships(organization_id,identity_id,portal,role,profile,status) values($1,$2,$3,$4,$5,'active') on conflict(organization_id,identity_id,portal) do update set role=excluded.role,profile=excluded.profile,status='active',updated_at=now()`,
          [
            perspective.organizationId,
            identity.sub,
            perspective.portal,
            perspective.role,
            perspective.profile,
          ],
        );
      }
    }
    for (let index = 0; index < 30; index += 1) {
      const number = String(index + 1).padStart(3, "0");
      const publisher =
        index % 4 === 0
          ? "org-assembly-house"
          : index % 3 === 0
            ? "org-downtown"
            : index % 2 === 0
              ? "org-towergrid"
              : "org-marina";
      const location = places[index]!;
      await client.query(
        `insert into inventory_sites(id,publisher_organization_id,name,venue,location,category,image_url,status,score,uptime,footfall,cpm,orientation,resolution,latitude,longitude,available_slots,next_window,verified,capabilities,published_at)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,true,$19::jsonb,now())
        on conflict(id) do update set available_slots=excluded.available_slots,updated_at=now()`,
        [
          `asset-${number}`,
          publisher,
          `${location} Digital Screen ${number}`,
          `${location} Commercial District`,
          location,
          index % 3 === 0
            ? "Retail / Outdoor"
            : index % 3 === 1
              ? "Office / Indoor"
              : "Transit / Digital",
          "/images/orkiva-grid-city-network-v1.jpg",
          index % 4 === 0 ? "live" : "available",
          82 + (index % 16),
          (98.4 + (index % 14) / 10).toFixed(2),
          6800 + index * 910,
          18 + (index % 12),
          index % 2 ? "Portrait" : "Landscape",
          index % 2 ? "1080 × 1920" : "1920 × 1080",
          (25.05 + (index % 10) * 0.023).toFixed(7),
          (55.12 + (index % 12) * 0.019).toFixed(7),
          8 + (index % 6) * 4,
          index % 2 ? "Tomorrow 09:00 GST" : "Today 18:30 GST",
          JSON.stringify([
            "Proof-of-play",
            index % 2 ? "Audience" : "QR",
            "Edge connected",
          ]),
        ],
      );
    }
    const advertisers = ["org-northstar", "org-harbor-coffee", "org-meridian"];
    for (let index = 0; index < 30; index += 1) {
      const number = String(index + 1).padStart(3, "0");
      const advertiser = advertisers[index % advertisers.length]!;
      const creator =
        advertiser === "org-harbor-coffee"
          ? "usr-advertiser-smb"
          : advertiser === "org-meridian"
            ? "usr-advertiser-enterprise"
            : "usr-advertiser";
      const status =
        index % 5 === 0
          ? "live"
          : index % 5 === 1
            ? "approved"
            : index % 5 === 2
              ? "pending_approval"
              : index % 5 === 3
                ? "paused"
                : "draft";
      await client.query(
        `insert into campaigns(id,advertiser_organization_id,agency_organization_id,name,objective,market,status,budget,spent,reach,progress,evidence_status,created_by)
        values($1,$2,'org-atlas',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) on conflict(id) do nothing`,
        [
          `cmp-demo-${number}`,
          advertiser,
          `${places[index]!} Campaign ${number}`,
          index % 2 ? "Store visits" : "Reach",
          places[index]!,
          status,
          12000 + index * 1700,
          status === "live" || status === "paused" ? 2400 + index * 230 : 0,
          38000 + index * 9100,
          status === "live" ? 42 + (index % 40) : 0,
          status === "live" ? "verified" : "pending",
          creator,
        ],
      );
      for (let slot = 0; slot < 3; slot += 1)
        await client.query(
          `insert into campaign_inventory(campaign_id,site_id,allocation_percent) values($1,$2,$3) on conflict do nothing`,
          [
            `cmp-demo-${number}`,
            `asset-${String(((index + slot) % 30) + 1).padStart(3, "0")}`,
            slot === 0 ? 40 : 30,
          ],
        );
      if (["pending_approval", "approved", "live", "paused"].includes(status))
        await client.query(
          `insert into approvals(id,organization_id,campaign_id,type,status,requested_by,decided_by,decided_at) values($1,$2,$3,'campaign',$4,$5,$6,$7) on conflict do nothing`,
          [
            `apr-demo-${number}`,
            advertiser,
            `cmp-demo-${number}`,
            status === "pending_approval" ? "pending" : "approved",
            creator,
            status === "pending_approval" ? null : "usr-approver",
            status === "pending_approval" ? null : new Date(),
          ],
        );
      if (["live", "paused"].includes(status)) {
        const primaryPublisher =
          index % 4 === 0
            ? "org-assembly-house"
            : index % 3 === 0
              ? "org-downtown"
              : index % 2 === 0
                ? "org-towergrid"
                : "org-marina";
        await client.query(
          `insert into bookings(id,campaign_id,publisher_organization_id,status,amount,activated_by,activated_at) values($1,$2,$3,$4,$5,'usr-noc',now()) on conflict(id) do update set publisher_organization_id=excluded.publisher_organization_id,status=excluded.status,amount=excluded.amount,updated_at=now()`,
          [
            `booking-demo-${number}`,
            `cmp-demo-${number}`,
            primaryPublisher,
            status === "live" ? "active" : "paused",
            7600 + index * 500,
          ],
        );
        await client.query(
          `insert into evidence_events(id,organization_id,campaign_id,booking_id,type,provider,status,payload,observed_at) values($1,$2,$3,$4,'proof_of_play','ORKIVA Demo Edge','verified',$5::jsonb,now()) on conflict do nothing`,
          [
            `evidence-demo-${number}`,
            advertiser,
            `cmp-demo-${number}`,
            `booking-demo-${number}`,
            JSON.stringify({ plays: 1200 + index * 47, reference: true }),
          ],
        );
      }
    }
    // Demo companies start verified, so their ads and payouts aren't held for a company check.
    const seededAt = new Date().toISOString();
    for (const [id, [name, kind]] of Object.entries(organizationNames)) {
      if (!["advertiser", "agency", "publisher"].includes(kind)) continue;
      const check = {
        kind: kind === "publisher" ? "owner" : "brand", organizationName: name, legalName: name, country: "AE",
        number: `DEMO${id.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 12)}`, authority: "Demo licence", expiresOn: "2099-12-31",
        file: { name: "demo.pdf", mimeType: "application/pdf", size: 0, sha256: "", uploadedAt: seededAt }, checks: [],
        sentBy: { name: "Demo data", at: seededAt }, decision: { by: "Demo data", at: seededAt, note: "Demo company" },
      };
      await client.query(
        `insert into orkiva_records(kind,id,organization_id,status,data,created_at,updated_at) values('company_check',$1,$1,'verified',$2::jsonb,$3,$3) on conflict do nothing`,
        [id, JSON.stringify(check), seededAt],
      );
    }
    await client.query(
      `insert into audit_events(id,organization_id,actor_identity_id,action,resource_type,resource_id,outcome,metadata) values($1,'org-orkiva','usr-admin','demo.seeded','environment','demo','success',$2::jsonb)`,
      [
        randomUUID(),
        JSON.stringify({ inventories: 30, campaigns: 30, isolated: true }),
      ],
    );
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    await client.query("select pg_advisory_unlock($1)", [731946103]);
    client.release();
  }
}
