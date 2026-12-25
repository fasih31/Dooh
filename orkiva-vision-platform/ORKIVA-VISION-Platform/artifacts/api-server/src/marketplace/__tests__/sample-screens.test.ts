// Sample screens: a made-up company's screens are marked on the public website, on Book screens and on
// the map, and are never called checked. A real owner's screens never are. All data here is synthetic.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SessionClaims } from "../../auth/session";
import { createMemoryStore, setGovernanceStoreForTests } from "../../governance/store";
import { registerScreen, reviewPermit, uaeToday } from "../../governance/service";
import { setRecordStoreForTests } from "../records";
import { marketMap, publicMarketScreens, setListing } from "../commerce";
import { bookableScreens } from "../submissions";
import { isSampleCompany, setCompanyEmailsForTests } from "../sample-screens";

process.env["ORKIVA_AI_DISABLED"] = "true";
process.env["ORKIVA_REFERENCE_BUILD"] = "true";
process.env["ORKIVA_COMPANY_CHECKS"] = "off";

const session = (over: Partial<SessionClaims>): SessionClaims => ({
  sub: "usr-x", email: "x@synthetic.example", name: "X", initials: "X", role: "Regulator", portal: "compliance",
  organizationId: "org-demo-authority", organizationName: "Demo Advertising Authority", homePath: "/app/regulator",
  activePerspectiveId: "p", profile: "Reviewer", perspectives: [], sessionId: "s", authTime: 0, issuedAt: 0, exp: 0, ...over,
});
const regulator = session({});
const ownerOf = (organizationId: string, organizationName: string) => session({ sub: `usr-${organizationId}`, role: "Publisher Operations User", portal: "publisher", organizationId, organizationName });
const brand = session({ sub: "usr-advertiser", role: "Campaign Manager", portal: "advertiser", organizationId: "org-northstar", organizationName: "Northstar Retail" });

const EMAILS: Record<string, string[]> = { "org-made-up": ["ops@gulfscreens.example"], "org-real": ["ops@screens.ae"], "org-unknown": [] };
beforeEach(() => {
  setGovernanceStoreForTests(createMemoryStore());
  setRecordStoreForTests(null);
  setCompanyEmailsForTests(async (id) => EMAILS[id] ?? []);
});

async function listed(organizationId: string, name: string) {
  const owner = ownerOf(organizationId, name);
  const { screen } = await registerScreen(owner, { name, area: "Dubai Marina", venue: "Mall", permitRef: "P-1", permitExpiresOn: uaeToday(new Date(Date.now() + 300 * 86_400_000)) }, false);
  await reviewPermit(regulator, screen.id, { decision: "accept" });
  await setListing(owner, screen.id, { dailyAed: 500, slots: 4 });
}

test("a company is a sample only when every address is a reserved test address", () => {
  assert.equal(isSampleCompany(["ops@gulfscreens.example"]), true);
  assert.equal(isSampleCompany(["a@one.example", "b@example.com"]), true);
  assert.equal(isSampleCompany(["a@one.example", "real@screens.ae"]), false, "one real person makes it a real company");
  assert.equal(isSampleCompany(["ops@example-media.ae"]), false, "a look-alike name is real");
  assert.equal(isSampleCompany([]), false, "nobody known: never marked");
});

test("a sample screen is marked everywhere and never called checked; a real one is not marked", async () => {
  await listed("org-made-up", "Sample Walk");
  await listed("org-real", "Real Walk");
  await listed("org-unknown", "Unknown Walk");
  const wanted = { "Sample Walk": true, "Real Walk": false, "Unknown Walk": false };
  const site = await publicMarketScreens();
  assert.deepEqual(Object.fromEntries(site.map((s) => [s.name, s.sample])), wanted, "the public website");
  assert.deepEqual(Object.fromEntries(site.map((s) => [s.name, !s.verified])), wanted, "checked only when real");
  const sample = site.find((s) => s.name === "Sample Walk")!;
  assert.ok(!sample.capabilities.some((line) => /permit/i.test(line)));
  assert.ok(site.find((s) => s.name === "Real Walk")!.capabilities.some((line) => /permit/i.test(line)));
  assert.deepEqual(Object.fromEntries((await bookableScreens()).map((s) => [s.name, s.sample])), wanted, "Book screens");
  assert.deepEqual(Object.fromEntries((await marketMap(brand)).screens.map((s) => [s.name, s.sample])), wanted, "the map");
});

test("the website makes no flat claim that every screen is licensed or checked, in English or Arabic", () => {
  const web = path.resolve(process.cwd(), "../orkiva-vision/src");
  for (const file of ["pages/site-home.tsx", "pages/public-marketplace.tsx", "pages/site-pages.tsx", "lib/site-ar.json"]) {
    const text = readFileSync(path.join(web, file), "utf8");
    for (const claim of [/Every screen licensed/i, /Every screen has a checked permit/i, /Only screens with a checked permit/i, /كل شاشة مرخّصة/, /لكل شاشة تصريح/])
      assert.doesNotMatch(text, claim, `${file}: ${claim}`);
  }
});
