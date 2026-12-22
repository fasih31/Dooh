import {
  cpSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { basename, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const releaseRoot = resolve(root, "release", "ORKIVA-GRID-FINAL");
const stageRoot = resolve(releaseRoot, ".stage");
const pnpmCommand = process.platform === "win32" ? process.execPath : "pnpm";
const pnpmPrefix =
  process.platform === "win32"
    ? [
        resolve(
          process.env.APPDATA ?? "",
          "npm",
          "node_modules",
          "pnpm",
          "bin",
          "pnpm.cjs",
        ),
      ]
    : [];

function run(command, args, environment, cwd = root) {
  const result = spawnSync(command, args, {
    cwd,
    env: { ...process.env, ...environment },
    encoding: "utf8",
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed with exit code ${result.status}${result.error ? `: ${result.error.message}` : ""}`,
    );
  }
}

function runPnpm(args, environment) {
  run(pnpmCommand, [...pnpmPrefix, ...args], environment);
}

function stageApi(name, referenceBuild, envTemplate) {
  runPnpm(["--dir", "artifacts/api-server", "run", "build"], {
    ORKIVA_REFERENCE_BUILD: referenceBuild ? "true" : "false",
  });
  const target = resolve(stageRoot, name);
  mkdirSync(target, { recursive: true });
  cpSync(resolve(root, "artifacts/api-server/dist"), target, {
    recursive: true,
  });
  writeFileSync(
    resolve(target, "package.json"),
    `${JSON.stringify(
      {
        name: `orkiva-grid-${name}`,
        version: "1.0.0",
        private: true,
        type: "module",
        main: "index.mjs",
        engines: { node: ">=20" },
        scripts: { start: "node --enable-source-maps index.mjs" },
      },
      null,
      2,
    )}\n`,
  );
  cpSync(resolve(root, envTemplate), resolve(target, ".env.example"));
}

function stageWeb(name, environment) {
  runPnpm(["--dir", "artifacts/orkiva-vision", "run", "build"], environment);
  const target = resolve(stageRoot, name);
  mkdirSync(target, { recursive: true });
  cpSync(resolve(root, "artifacts/orkiva-vision/dist/public"), target, {
    recursive: true,
  });
}

function zipDirectory(name) {
  const archive = resolve(releaseRoot, `${name}.zip`);
  run("tar", ["-a", "-c", "-f", archive, "."], {}, resolve(stageRoot, name));
  return archive;
}

rmSync(releaseRoot, { recursive: true, force: true });
mkdirSync(stageRoot, { recursive: true });

stageWeb("production-web", {
  NODE_ENV: "production",
  PUBLIC_SITE_URL: "https://digital.orkiva.io",
  VITE_API_ORIGIN: "https://api-digital.orkiva.io",
  VITE_REFERENCE_AUTH: "false",
  VITE_REFERENCE_SANDBOX: "false",
  BASE_PATH: "/",
});
stageApi("production-api", false, ".env.production.example");

stageWeb("demo-web", {
  NODE_ENV: "production",
  PUBLIC_SITE_URL: "https://demo-digital.orkiva.io",
  VITE_API_ORIGIN: "https://api-demo-digital.orkiva.io",
  VITE_REFERENCE_AUTH: "true",
  VITE_REFERENCE_SANDBOX: "true",
  BASE_PATH: "/",
});
stageApi("demo-api", true, ".env.demo.example");

const archives = [
  "production-web",
  "production-api",
  "demo-web",
  "demo-api",
].map(zipDirectory);

const checksums = archives.map((path) => {
  const digest = createHash("sha256").update(readFileSync(path)).digest("hex");
  return `${digest}  ${basename(path)}`;
});
writeFileSync(
  resolve(releaseRoot, "SHA256SUMS.txt"),
  `${checksums.join("\n")}\n`,
);
writeFileSync(
  resolve(releaseRoot, "README.txt"),
  [
    "ORKIVA VISION FINAL DEPLOYMENT PACKAGES",
    "",
    "production-web.zip -> digital.orkiva.io document root",
    "production-api.zip -> api-digital.orkiva.io Node application root",
    "demo-web.zip -> demo-digital.orkiva.io document root",
    "demo-api.zip -> api-demo-digital.orkiva.io Node application root",
    "",
    "DEPLOYMENT ORDER",
    "1. Verify SHA256SUMS.txt before uploading.",
    "2. In each Hostinger Node application, replace the application files with the CONTENTS of the matching API ZIP. Do not add a wrapper folder.",
    "3. Use Node 20 or 22, run npm install, set the start command to npm start, and configure variables from .env.example in Hostinger's environment panel.",
    "4. Production DATABASE_URL must target orkiva_grid. Demo DATABASE_URL must target orkiva_grid_demo and use a separate database credential, session secret and demo password.",
    "5. Restart each API and require /api/readyz HTTP 200 before publishing its web build.",
    "6. Replace each website document root with the CONTENTS of the matching web ZIP. Do not add a wrapper folder.",
    "7. Purge Hostinger/CDN cache and unregister any stale browser service worker when validating the first load.",
    "8. Production must return 404 for /api/auth/demo-accounts. Demo must return 24 personas and 30 public marketplace sites after its isolated seed completes.",
    "",
    "Each archive opens at its deployable root. API archives include package.json and .env.example only; actual secrets are never packaged.",
    "Never copy demo API environment values, database, storage, credentials or secrets into production.",
    "",
  ].join("\n"),
);
rmSync(stageRoot, { recursive: true, force: true });
console.log(`Created four isolated deployment archives in ${releaseRoot}`);
