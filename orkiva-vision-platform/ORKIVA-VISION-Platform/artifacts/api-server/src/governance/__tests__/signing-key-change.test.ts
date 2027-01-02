import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createPrivateKey, createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { approvedAd, finance, freshStores, inDays, listed } from "../../marketplace/__tests__/support/people";
import { markInvoicePaid } from "../../marketplace/commerce";
import { resetSigningKeyForTests, signingKey } from "../keys";
import { manifestFor, recordPlays } from "../service";
import { governanceStore } from "../store";
import { publicKeyFromRaw } from "../token";

/** A planned change of the approval signing key: what the old key signed goes on counting, and screens can trust the new one. */
const newPem = () => generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const rawOf = (pem: string) => (createPublicKey(createPrivateKey(pem)).export({ format: "jwk" }) as { x: string }).x;
const use = (current: string, previous?: string) => {
  process.env["ORKIVA_APPROVAL_SIGNING_KEY"] = current;
  if (previous === undefined) delete process.env["ORKIVA_APPROVAL_PREVIOUS_KEYS"]; else process.env["ORKIVA_APPROVAL_PREVIOUS_KEYS"] = previous;
  resetSigningKeyForTests();
};
const endorse = (oldPem: string, nextPem: string) => execFileSync(process.execPath, ["scripts/endorse-signing-key.mjs"], { env: { OLD_SIGNING_KEY: oldPem, NEW_SIGNING_KEY: nextPem }, encoding: "utf8" }).trim();
type Listed = { signingKeys?: Array<{ kid: string; x: string; current: boolean; endorsements?: Array<{ by: string; signature: string }> }> };

beforeEach(freshStores);
afterEach(() => { delete process.env["ORKIVA_APPROVAL_SIGNING_KEY"]; delete process.env["ORKIVA_APPROVAL_PREVIOUS_KEYS"]; resetSigningKeyForTests(); });

async function runningAd() {
  const id = await listed();
  const made = await approvedAd([id], inDays(0), inDays(6));
  await markInvoicePaid(finance, made.invoiceId, { reference: "TT-1234" });
  return { screen: (await governanceStore().getScreen(id))!, tid: made.tid, file: (await governanceStore().getApproval(made.tid))!.claims.creativeSha256 };
}

test("after a planned change, plays of an ad approved with the old key still count", async () => {
  const before = newPem();
  const after = newPem();
  use(before);
  const { screen, tid, file } = await runningAd();
  const play = (ms: number) => [{ tid, creativeSha256: file, startedAt: new Date(Date.now() + ms).toISOString(), durationMs: 5_000 }];
  use(after, rawOf(before));
  assert.equal((await recordPlays(screen, play(1_000))).violations, 0);
  // Without the old key on the list the approval can't be checked, as before.
  use(after);
  assert.equal((await recordPlays(screen, play(20_000))).violations, 1);
});

test("the playlist names both keys, and the old key vouches for the new one", async () => {
  const before = newPem();
  const after = newPem();
  use(before);
  const { screen } = await runningAd();
  const oldKid = signingKey().kid;
  assert.equal("signingKeys" in (await manifestFor(screen)), false, "nothing changes while no previous key is set");
  use(after, endorse(before, after));
  const manifest = (await manifestFor(screen)) as Awaited<ReturnType<typeof manifestFor>> & Listed;
  assert.equal(manifest.signingKey.x, rawOf(after));
  assert.deepEqual(manifest.signingKeys!.map((key) => [key.kid, key.current]), [[manifest.signingKey.kid, true], [oldKid, false]]);
  const [endorsement] = manifest.signingKeys![0]!.endorsements!;
  assert.equal(endorsement!.by, oldKid);
  const words = `orkiva-signing-key:v1:${manifest.signingKey.kid}:${manifest.signingKey.x}`;
  assert.equal(verify(null, Buffer.from(words), publicKeyFromRaw(rawOf(before)), Buffer.from(endorsement!.signature, "base64url")), true);
});

test("an endorsement for another key is not published, and an entry that can't be read never stops a screen", async () => {
  const before = newPem();
  const after = newPem();
  use(before);
  const { screen } = await runningAd();
  use(after, endorse(before, newPem()));
  const manifest = (await manifestFor(screen)) as Listed;
  assert.equal(manifest.signingKeys!.length, 2);
  assert.equal(manifest.signingKeys![0]!.endorsements, undefined);
  for (const broken of ["[not json", "[null, 5, {}]", "tooshort", JSON.stringify([{ kid: "0000000000000000", x: rawOf(before) }])]) {
    use(after, broken);
    assert.equal("signingKeys" in (await manifestFor(screen)), false, broken);
  }
});
