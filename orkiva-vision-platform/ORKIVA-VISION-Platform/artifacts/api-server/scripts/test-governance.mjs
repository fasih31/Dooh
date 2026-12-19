// Bundles a test file (the modules import each other without file
// extensions) and runs it with Node's test runner. Defaults to the
// screen-governance tests; pass another test file to run that instead.
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = mkdtempSync(path.join(root, "tmp-governance-tests-"));
const entry = process.argv[2] ? path.resolve(root, process.argv[2]) : path.join(root, "src/governance/__tests__/governance.test.ts");
const outfile = path.join(outDir, `${path.basename(entry, ".ts")}.mjs`);
try {
  await build({
    entryPoints: [entry],
    bundle: true, platform: "node", format: "esm", outfile, logLevel: "error",
    external: ["pg-native", "pino", "pino-http", "pino-pretty", "express", "tesseract.js"],
    banner: { js: "import{createRequire as __cr}from'module';const require=__cr(import.meta.url);" },
  });
  const run = spawnSync(process.execPath, ["--test", outfile], { stdio: "inherit", env: { ORKIVA_COMPANY_CHECKS: "off", ORKIVA_OCR: "off", ...process.env, NODE_ENV: "test" } });
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
