import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { regulatorDisabled } from "../approval-authority";
import { listRegulators, recordRegulator, regulatorCountries, reviewCountriesFor, setRegulatorCountries } from "../regulators";
import { decideSubmission, listSubmissions, submitAd } from "../submissions";
import { brand, code, freshStores, inDays, listed, picture, session, team } from "./support/people";

beforeEach(freshStores);

/** A reviewer whose office has no country on record: signed in before offices had countries, or added by hand. */
const unknown = session({ sub: "usr-new-office", organizationId: "org-gov-new", organizationName: "New office" });

test("an office with no country on record reviews nothing until the team gives it one", async () => {
  const screen = await listed();
  const sent = await submitAd(brand, { title: "Launch", dataUrl: picture(), screens: [screen], validFrom: inDays(2), validTo: inDays(4) });
  assert.deepEqual(await regulatorCountries(unknown.organizationId), []);
  assert.deepEqual(await reviewCountriesFor(unknown), []);
  assert.deepEqual(await listSubmissions(unknown), []);
  await assert.rejects(decideSubmission(unknown, sent.id, { decision: "approve" }), code("SUBMISSION_NOT_FOUND"));
  // It isn't told that government review is off: it only waits for its country.
  assert.equal(await regulatorDisabled(unknown), false);
  // Opening the queue put the office on the team's list, still with no country.
  const admin = { ...team, role: "Super Admin" };
  assert.deepEqual((await listRegulators(admin)).offices.find((office) => office.organizationId === unknown.organizationId)?.countries, []);
  await setRegulatorCountries(admin, unknown.organizationId, { countries: ["AE"] });
  assert.equal((await listSubmissions(unknown)).length, 1);
});

test("an office keeps the countries it has when it opens the queue", async () => {
  await recordRegulator("org-gov-new", "New office", ["SA"], "Admin");
  await listSubmissions(unknown);
  assert.deepEqual(await regulatorCountries("org-gov-new"), ["SA"]);
});
