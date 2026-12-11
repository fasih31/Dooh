// Bundles the screen-governance tests (their modules import each other
// without file extensions) and runs them with Node's test runner.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = mkdtempSync(path.join(root, "tmp-governance-tests-"));
const outfile = path.join(outDir, "governance.test.mjs");
try {
  await build({
    entryPoints: [path.join(root, "src/governance/__tests__/governance.test.ts")],
    bundle: true, platform: "node", format: "esm", outfile, logLevel: "error",
    external: ["pg-native", "pino", "pino-http", "pino-pretty", "express"],
    banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, ["--test", outfile], { stdio: "inherit", env: { ...process.env, NODE_ENV: "test" } });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
