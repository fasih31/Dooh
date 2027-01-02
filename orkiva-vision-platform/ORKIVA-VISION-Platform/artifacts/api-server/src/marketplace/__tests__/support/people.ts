import assert from "node:assert/strict";
import type { SessionClaims } from "../../../auth/session";
import { GovernanceError, registerScreen, reviewPermit } from "../../../governance/service";
import { createMemoryStore, setGovernanceStoreForTests } from "../../../governance/store";
import { setListing, type Invoice } from "../../commerce";
import { recordStore, setRecordStoreForTests } from "../../records";
import { decideSubmission, submitAd, type Submission } from "../../submissions";

/** The people, a listed screen and an approved ad that most market tests start from. All of it is made up. */
export const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@demo", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
export const regulator = session({ name: "Reviewer One" });
export const owner = session({ sub: "usr-publisher", name: "Owner", profile: "Administrator", role: "Publisher Operations User", portal: "publisher", organizationId: "org-marina", organizationName: "Marina Media Network" });
export const otherOwner = session({ sub: "usr-publisher-2", name: "Other owner", profile: "Administrator", role: "Publisher Operations User", portal: "publisher", organizationId: "org-palm", organizationName: "Palm Screens" });
export const brand = session({ sub: "usr-advertiser", name: "Mara", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });
export const otherBrand = session({ sub: "usr-smb", role: "Campaign Manager", portal: "advertiser", organizationId: "org-harbor", organizationName: "Harbor Coffee" });
export const team = session({ sub: "usr-admin", name: "Admin", role: "ORKIVA Platform Administrator", portal: "admin", organizationId: "org-orkiva", organizationName: "ORKIVA" });
export const finance = session({ sub: "usr-finance", name: "Fin", role: "ORKIVA Finance Admin", portal: "finance", organizationId: "org-orkiva", organizationName: "ORKIVA" });

export const picture = (words = "png-bytes-for-test") => `data:image/png;base64,${Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(words)]).toString("base64")}`;
export const DAY = 86_400_000;
export const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
export const code = (wanted: string) => (error: unknown) => {
  assert.ok(error instanceof GovernanceError, String(error));
  assert.equal(error.code, wanted, error.message);
  return true;
};

export function freshStores() {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
}

export async function listed(options: { dailyAed?: number; slots?: number; permitDays?: number; name?: string; by?: SessionClaims; more?: Record<string, unknown> } = {}) {
  const by = options.by ?? owner;
  const { screen } = await registerScreen(by, { name: options.name ?? "Lift Lobby", area: "Dubai Marina", venue: "Mall", country: "AE", permitRef: "P-1", permitExpiresOn: inDays(options.permitDays ?? 300).slice(0, 10) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(by, screen.id, { dailyAed: options.dailyAed ?? 1000, slots: options.slots ?? 3, country: "AE", ...options.more });
  return screen.id;
}

export async function approvedAd(screens: string[], from = inDays(2), to = inDays(6), by = brand) {
  const sent = await submitAd(by, { title: "Launch", dataUrl: picture(), screens, validFrom: from, validTo: to });
  const done = await decideSubmission(regulator, sent.id, { decision: "approve" });
  return { id: done.id, tid: done.data.decision!.tid!, invoiceId: done.data.invoiceId!, bookingId: done.data.bookingId! };
}

export const ad = async (id: string) => (await recordStore().get<Submission>("submission", id))!;
export const bill = async (id: string) => (await recordStore().get<Invoice>("invoice", id))!;
