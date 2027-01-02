import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** What a container build gets: everything the Dockerfiles copy, and no settings, keys, history or leftovers. */
const root = path.resolve(process.cwd(), "../..");

// The parts of the .dockerignore format used here: **/ at any depth, * within one name, ! to let back in, last match wins.
const rules = () => readFileSync(path.join(root, ".dockerignore"), "utf8").split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#")).map((line) => {
  const back = line.startsWith("!");
  const words = (back ? line.slice(1) : line).replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*\//g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, "(?:.*/)?");
  return { back, match: new RegExp(`^${words}(?:/.*)?$`) };
});
const leftOut = (file: string) => rules().reduce((out, rule) => (rule.match.test(file) ? !rule.back : out), false);

test("settings, keys, history and leftovers stay out of every container build", () => {
  for (const file of [".env", ".env.production", "artifacts/api-server/.env", "artifacts/orkiva-vision/.env.local", "deploy/onprem/.env.onprem", "signing.pem", "deploy/onprem/tls.key", ".git/config", "node_modules/a/index.js", "artifacts/api-server/node_modules/a/index.js", "artifacts/api-server/dist/index.mjs", "artifacts/api-server/tmp-governance-tests-x1/a.mjs", "tmp/note.txt", "lib/db/debug.log"])
    assert.equal(leftOut(file), true, file);
});

test("every file the builds copy or need is still there", () => {
  const folders = readdirSync(path.join(root, "deploy")).filter((name) => existsSync(path.join(root, "deploy", name)) && !name.includes("."));
  const dockerfiles = folders.flatMap((name) => readdirSync(path.join(root, "deploy", name)).filter((file) => file.startsWith("Dockerfile")).map((file) => path.join("deploy", name, file)));
  assert.ok(dockerfiles.length >= 5);
  for (const dockerfile of dockerfiles)
    for (const line of readFileSync(path.join(root, dockerfile), "utf8").split("\n").filter((text) => /^COPY /.test(text) && !/--from=/.test(text)))
      for (const source of line.replace(/^COPY /, "").split(/\s+/).filter((part) => !part.startsWith("--")).slice(0, -1)) {
        if (source === ".") continue;
        assert.ok(existsSync(path.join(root, source)), `${dockerfile} copies ${source}`);
        assert.equal(leftOut(source.replace(/\/$/, "")), false, `${dockerfile} copies ${source}`);
      }
  for (const file of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc", "tsconfig.base.json", ".env.example", "artifacts/api-server/build.mjs", "artifacts/api-server/package.json", "artifacts/orkiva-vision/vite.config.ts", "artifacts/orkiva-vision/public", "lib/db/migrations/0030_faster_reads.sql", "deploy/test-site/seed.mjs", "scripts/generate-orkiva-seo.mjs"]) {
    assert.ok(existsSync(path.join(root, file)), file);
    assert.equal(leftOut(file), false, file);
  }
});
