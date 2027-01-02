import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { copyFile, rm } from "node:fs/promises";

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });

  await esbuild({
    entryPoints: [path.resolve(artifactDir, "src/index.ts")],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    minify: true,
    define: { "process.env.ORKIVA_REFERENCE_BUILD": JSON.stringify(process.env.ORKIVA_REFERENCE_BUILD === "true" ? "true" : "false") },
    // Some packages may not be bundleable, so we externalize them, we can add more here as needed.
    // Some of the packages below may not be imported or installed, but we're adding them in case they are in the future.
    // Examples of unbundleable packages:
    // - uses native modules and loads them dynamically (e.g. sharp)
    // - use path traversal to read files (e.g. @google-cloud/secret-manager loads sibling .proto files)
    external: [
      "*.node",
      "sharp",
      "better-sqlite3",
      "sqlite3",
      "canvas",
      "bcrypt",
      "argon2",
      "fsevents",
      "re2",
      "farmhash",
      "xxhash-addon",
      "bufferutil",
      "utf-8-validate",
      "ssh2",
      "cpu-features",
      "dtrace-provider",
      "isolated-vm",
      "lightningcss",
      "pg-native",
      "oracledb",
      "mongodb-client-encryption",
      "handlebars",
      "knex",
      "typeorm",
      "protobufjs",
      "onnxruntime-node",
      "tesseract.js",
      "@tensorflow/*",
      "@prisma/client",
      "@mikro-orm/*",
      "@grpc/*",
      "@swc/*",
      "@aws-sdk/*",
      "@azure/*",
      "@opentelemetry/*",
      "@google-cloud/*",
      "@google/*",
      "googleapis",
      "firebase-admin",
      "@parcel/watcher",
      "@sentry/profiling-node",
      "@tree-sitter/*",
      "aws-sdk",
      "classic-level",
      "dd-trace",
      "ffi-napi",
      "grpc",
      "hiredis",
      "kerberos",
      "leveldown",
      "miniflare",
      "mysql2",
      "newrelic",
      "odbc",
      "piscina",
      "realm",
      "ref-napi",
      "rocksdb",
      "sass-embedded",
      "sequelize",
      "serialport",
      "snappy",
      "tinypool",
      "usb",
      "workerd",
      "wrangler",
      "zeromq",
      "zeromq-prebuilt",
      "playwright",
      "puppeteer",
      "puppeteer-core",
      "electron",
    ],
    sourcemap: "linked",
    plugins: [
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ["pino-pretty"] })
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
  });
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0001_production_foundation.sql"),
    path.resolve(distDir, "0001_production_foundation.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0002_plans_and_preferences.sql"),
    path.resolve(distDir, "0002_plans_and_preferences.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0003_screen_governance.sql"),
    path.resolve(distDir, "0003_screen_governance.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0004_marketplace_records.sql"),
    path.resolve(distDir, "0004_marketplace_records.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0005_marketplace_commerce.sql"),
    path.resolve(distDir, "0005_marketplace_commerce.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0006_password_accounts_and_email.sql"),
    path.resolve(distDir, "0006_password_accounts_and_email.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0007_permit_review.sql"),
    path.resolve(distDir, "0007_permit_review.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0008_marketplace_settings_partners.sql"),
    path.resolve(distDir, "0008_marketplace_settings_partners.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0009_security_and_privacy.sql"),
    path.resolve(distDir, "0009_security_and_privacy.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0010_consent.sql"),
    path.resolve(distDir, "0010_consent.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0011_permit_files.sql"),
    path.resolve(distDir, "0011_permit_files.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0012_append_only_records.sql"),
    path.resolve(distDir, "0012_append_only_records.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0013_printed_boards_and_links.sql"),
    path.resolve(distDir, "0013_printed_boards_and_links.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0014_credit_notes.sql"),
    path.resolve(distDir, "0014_credit_notes.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0015_renewals_and_company_checks.sql"),
    path.resolve(distDir, "0015_renewals_and_company_checks.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0016_screen_blocks_and_refunds.sql"),
    path.resolve(distDir, "0016_screen_blocks_and_refunds.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0017_screen_media.sql"),
    path.resolve(distDir, "0017_screen_media.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0018_arabic_place_names.sql"),
    path.resolve(distDir, "0018_arabic_place_names.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0019_workflows.sql"),
    path.resolve(distDir, "0019_workflows.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0021_customer_management.sql"),
    path.resolve(distDir, "0021_customer_management.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0022_ai_guardrails.sql"),
    path.resolve(distDir, "0022_ai_guardrails.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0023_custom_deal_requests.sql"),
    path.resolve(distDir, "0023_custom_deal_requests.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0024_support_desk.sql"),
    path.resolve(distDir, "0024_support_desk.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0025_authenticator_app.sql"),
    path.resolve(distDir, "0025_authenticator_app.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0026_idempotent_money_actions.sql"),
    path.resolve(distDir, "0026_idempotent_money_actions.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0027_data_erasure.sql"),
    path.resolve(distDir, "0027_data_erasure.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0028_country_onboarding.sql"),
    path.resolve(distDir, "0028_country_onboarding.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0029_security_record_protected.sql"),
    path.resolve(distDir, "0029_security_record_protected.sql"),
  );
  await copyFile(
    path.resolve(artifactDir, "../../lib/db/migrations/0030_faster_reads.sql"),
    path.resolve(distDir, "0030_faster_reads.sql"),
  );
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
