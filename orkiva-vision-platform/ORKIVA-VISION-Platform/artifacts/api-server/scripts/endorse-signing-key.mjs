// For a planned change of the approval signing key (docs/TECHNICAL.md, "Changing the approval signing key").
// Reads the key in use and the next one from the environment, never from the command line, and prints the entry
// for ORKIVA_APPROVAL_PREVIOUS_KEYS. Only public values are printed.
//
//   OLD_SIGNING_KEY=... NEW_SIGNING_KEY=... node scripts/endorse-signing-key.mjs
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";

function read(name) {
  const value = process.env[name]?.trim();
  if (!value) { console.error(`Set ${name} to an Ed25519 private key (PKCS#8 PEM, or that PEM in base64).`); process.exit(1); }
  const key = createPrivateKey(value.includes("BEGIN") ? value : Buffer.from(value, "base64").toString("utf8"));
  if (key.asymmetricKeyType !== "ed25519") { console.error(`${name} is not an Ed25519 key.`); process.exit(1); }
  const x = createPublicKey(key).export({ format: "jwk" }).x;
  return { key, x, kid: createHash("sha256").update(x).digest("hex").slice(0, 16) };
}

const old = read("OLD_SIGNING_KEY");
const next = read("NEW_SIGNING_KEY");
const endorsement = sign(null, Buffer.from(`orkiva-signing-key:v1:${next.kid}:${next.x}`), old.key).toString("base64url");
console.log(JSON.stringify([{ kid: old.kid, x: old.x, endorsement }]));
