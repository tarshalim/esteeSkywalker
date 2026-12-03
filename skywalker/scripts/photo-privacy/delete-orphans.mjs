#!/usr/bin/env node
// Deletes uploads nothing uses any more, after backing each one up.
// NOT RUN WITHOUT --apply, and only for the files you name.
//
//   node scripts/photo-privacy/delete-orphans.mjs --only <path,path,…> [--apply] [--bucket media] [--backup-dir <folder>]
//
// Each file is re-checked against every table that can reference uploads
// (posts, pins, trips, templates, gallery, profiles, comments) right before
// it's touched; anything still in use is refused. Backups (verified by
// SHA-256) go to ~/skywalker-photo-backups/orphans-<time>/; put files back
// with restore-originals.mjs and the manifest this prints. Needs
// SUPABASE_SERVICE_ROLE_KEY in this shell (it also sees drafts).

import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { backupAndDelete } from "./lib/orphans.mjs";
import { assertPrivateBackupDir } from "./lib/rewrite.mjs";
import { downloadPublic, projectUrl, publicUrl, serviceClient } from "./lib/storage.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TABLES = ["blogs", "locations", "trips", "templates", "gallery_items", "profiles", "section_comments"];

function parseArgs(argv) {
  const args = { only: null, apply: false, bucket: "media", backupDir: path.join(os.homedir(), "skywalker-photo-backups") };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--only") args.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--apply") args.apply = true;
    else if (a === "--bucket") args.bucket = argv[++i];
    else if (a === "--backup-dir") args.backupDir = path.resolve(argv[++i]);
    else throw new Error(`Unknown option ${a}`);
  }
  if (!args.only?.length) throw new Error("Name the files: --only <path,path,…> (paths inside the bucket).");
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = await projectUrl(ROOT);
  const db = serviceClient(base);

  // Fresh rows of everything that can point at an upload (drafts included).
  const tables = {};
  for (const table of TABLES) {
    const { data, error } = await db.from(table).select("*");
    if (error) throw new Error(`Couldn't read ${table}: ${error.message}`);
    tables[table] = data;
  }
  // Content type for a later restore, from the extension.
  const TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", mov: "video/quicktime", mp4: "video/mp4" };
  const typeOf = (name) => TYPES[name.split(".").pop().toLowerCase()] ?? "application/octet-stream";

  let runDir = null;
  if (args.apply) {
    assertPrivateBackupDir(args.backupDir, ROOT);
    runDir = path.join(args.backupDir, `orphans-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`);
    await mkdir(runDir, { recursive: true });
  }

  console.log(`${args.apply ? "DELETING (after backup)" : "Checking (no changes)"}: ${args.only.length} file(s) in "${args.bucket}".`);
  const entries = [];
  for (const name of args.only) {
    try {
      const entry = await backupAndDelete(
        { name, type: typeOf(name) },
        {
          tables,
          download: (n) => downloadPublic(base, args.bucket, n),
          remove: async (n) => {
            const { error } = await db.storage.from(args.bucket).remove([n]);
            if (error) throw new Error(`Delete failed for ${n}: ${error.message}`);
          },
          backupDir: runDir,
          apply: args.apply,
        }
      );
      if (entry.status === "deleted") {
        const res = await fetch(`${publicUrl(base, args.bucket, name)}?verify=${Date.now()}`, { cache: "no-store" });
        entry.goneFromStorage = res.status === 400 || res.status === 404;
      }
      entries.push(entry);
      console.log(`${entry.status.padEnd(13)} ${name}${entry.usedBy ? `  (still used by ${entry.usedBy.join(", ")}: kept)` : ""}`);
    } catch (err) {
      entries.push({ name, status: "error", error: String(err?.message ?? err) });
      console.log(`${"error".padEnd(13)} ${name}  ${err?.message ?? err}`);
    }
  }

  if (runDir) {
    const manifestPath = path.join(runDir, "manifest.json");
    await writeFile(manifestPath, `${JSON.stringify({ bucket: args.bucket, project: base, createdAt: new Date().toISOString(), entries }, null, 2)}\n`);
    console.log(`\nBackups: ${runDir}`);
    console.log(`Restore: node scripts/photo-privacy/restore-originals.mjs --manifest "${manifestPath}" --apply`);
  } else {
    console.log("\nNothing was changed. Add --apply to back these up and delete them.");
  }
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exitCode = 1;
});
