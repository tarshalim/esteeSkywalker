#!/usr/bin/env node
// Puts the original files back from a strip-existing.mjs or
// delete-orphans.mjs backup, at the same paths (so URLs keep working). Each backup is checked against the
// SHA-256 recorded when it was made before it's uploaded.
//
//   node scripts/photo-privacy/restore-originals.mjs --manifest <backup>/manifest.json [--only <path,…>] [--apply]
//
// Without --apply it only checks the backups. Needs SUPABASE_SERVICE_ROLE_KEY
// in this shell to write.

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serviceUploader } from "./lib/storage.mjs";

function parseArgs(argv) {
  const args = { manifest: null, only: null, apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--manifest") args.manifest = path.resolve(argv[++i]);
    else if (a === "--only") args.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--apply") args.apply = true;
    else throw new Error(`Unknown option ${a}`);
  }
  if (!args.manifest) throw new Error("Pass --manifest <backup folder>/manifest.json");
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const manifest = JSON.parse(await readFile(args.manifest, "utf8"));
  const runDir = path.dirname(args.manifest);
  // Cleaned files are overwritten with their originals; deleted ones re-created.
  const entries = manifest.entries.filter((e) => ["cleaned", "deleted"].includes(e.status) && e.backup && (!args.only || args.only.includes(e.name)));
  const upload = args.apply ? serviceUploader(manifest.project, manifest.bucket) : null;
  console.log(`${args.apply ? "RESTORING" : "Checking backups (no changes)"}: ${entries.length} file(s) to "${manifest.bucket}".`);
  for (const e of entries) {
    const bytes = await readFile(path.join(runDir, ...e.backup.split("/")));
    const ok = createHash("sha256").update(bytes).digest("hex") === e.sha256Original;
    if (!ok) {
      console.log(`backup damaged    ${e.name} (skipped)`);
      continue;
    }
    if (upload) await upload(e.name, bytes, e.type || "image/jpeg");
    console.log(`${args.apply ? "restored" : "backup ok"}         ${e.name}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message ?? err);
    process.exitCode = 1;
  });
}
