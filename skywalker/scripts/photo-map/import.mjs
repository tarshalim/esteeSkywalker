#!/usr/bin/env node
// Photo map import: publishes the photos you allowlist to public/photo-map/
// for the /globe heatmap, sheet and Places screen.
//
//   npm run photo-map -- [--config photo-map.config.json] [--dry-run] [--force]
//
//   --dry-run  read everything and print the report, write nothing
//   --force    re-encode every photo, even ones unchanged since last run
//
// Privacy: only allowlisted files; hidden zones (>= 1 km) checked on the
// true position before rounding to 2 decimals; dates without times; images
// re-encoded without any metadata under random ids. See README "Photo map".
// The full report (with file names) is saved to scripts/.cache/, which is
// gitignored. Nothing in public/photo-map/ is committed until you've
// reviewed it (it's gitignored too).

import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, readAllowlist } from "./lib/config.mjs";
import { loadGeoNames } from "./lib/geonames.mjs";
import { formatReport, runImport } from "./lib/importer.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE_DIR = path.join(ROOT, "scripts/.cache");

function parseArgs(argv) {
  const args = { config: path.join(ROOT, "photo-map.config.json"), dryRun: false, force: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--config") args.config = path.resolve(argv[++i] ?? "");
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--force") args.force = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else throw new Error(`Unknown option ${a}. Try --help.`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log((await readFile(fileURLToPath(import.meta.url), "utf8")).split("\n").slice(1, 18).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
    return;
  }

  const config = await loadConfig(args.config);
  const allowEntries = await readAllowlist(config);
  if (!allowEntries.length) {
    console.log("The allowlist is empty, so nothing will be published. Add files to `allowlist` (or `allowlistFile`) in the config.");
  }
  console.log(`Source: ${config.sourceDir}`);
  console.log(`Output: ${config.outputDir}`);
  console.log(`Hidden zones: ${config.hiddenZones.length} (names only: ${config.hiddenZones.map((z) => z.name).join(", ") || "none"})`);

  const geoIndex = await loadGeoNames(CACHE_DIR, (m) => console.log(m));
  const manifestPath = path.join(path.dirname(args.config), "photo-map.manifest.json");
  let manifest = { version: 1, ids: {} };
  try {
    manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  } catch {
    // First run: ids are created now.
  }

  const { report, manifest: nextManifest } = await runImport({
    config,
    allowEntries,
    geoIndex,
    manifest,
    dryRun: args.dryRun,
    force: args.force,
    log: (m) => console.log(m),
  });

  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(path.join(CACHE_DIR, "photo-map-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  if (!args.dryRun) await writeFile(manifestPath, `${JSON.stringify(nextManifest, null, 2)}\n`);

  console.log("");
  console.log(formatReport(report, { dryRun: args.dryRun }));
  console.log("");
  console.log(`Full report: ${path.relative(ROOT, path.join(CACHE_DIR, "photo-map-report.json"))}`);
  if (!args.dryRun && report.published) {
    console.log(`Review ${path.relative(ROOT, config.outputDir)}/ (run \`npm run dev\` and open /globe) before committing anything there.`);
  }
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exitCode = 1;
});
