#!/usr/bin/env node
// Removes GPS (and other EXIF) from photos already in storage, losslessly,
// keeping their orientation and their URLs. NOT RUN WITHOUT YOUR APPROVAL.
//
// Without --apply it only checks and reports what it would do (no backup,
// no upload). With --apply, for each photo that has GPS:
//   original -> backup folder (verified by SHA-256) -> clean copy uploaded
//   to the same path -> re-downloaded and checked.
//
//   node scripts/photo-privacy/strip-existing.mjs --list <objects.json>
//        [--kind image|video|all] [--from-audit scripts/.cache/gps-audit.json]
//        [--only <path,path,…> | --limit <n>] [--apply]
//        [--backup-dir <folder outside the repo>] [--bucket media]
//
// --kind (default image): videos (MP4/MOV) have their location atoms
// blanked in place, same length and clip data (src/lib/stripVideoLocation).
// --from-audit: keep only the files audit-gps.mjs flagged with GPS, so
// --limit 3 means "the first 3 files with GPS".
//
// Start with a few: --limit 3 --apply. Writing needs
// SUPABASE_SERVICE_ROLE_KEY set in this shell only (never in .env).
// Restore with restore-originals.mjs and the manifest this prints.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectImageMetadata } from "./lib/detect.mjs";
import { assertPrivateBackupDir, cleanStoredPhoto, cleanStoredVideo, videoHasLocation } from "./lib/rewrite.mjs";
import { downloadPublic, projectUrl, serviceUploader } from "./lib/storage.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function parseArgs(argv) {
  const args = { list: null, bucket: "media", kind: "image", fromAudit: null, only: null, limit: null, apply: false, backupDir: path.join(os.homedir(), "skywalker-photo-backups") };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--list") args.list = argv[++i];
    else if (a === "--kind") args.kind = argv[++i];
    else if (a === "--bucket") args.bucket = argv[++i];
    else if (a === "--only") args.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--from-audit") args.fromAudit = argv[++i];
    else if (a === "--limit") args.limit = Number(argv[++i]);
    else if (a === "--backup-dir") args.backupDir = path.resolve(argv[++i]);
    else if (a === "--apply") args.apply = true;
    else throw new Error(`Unknown option ${a}`);
  }
  if (!args.list) throw new Error("Pass --list <objects.json> (the storage listing, as for audit-gps.mjs).");
  if (!["image", "video", "all"].includes(args.kind)) throw new Error("--kind is image, video or all.");
  if (args.apply && !args.only && !Number.isFinite(args.limit) && !process.env.STRIP_ALL_CONFIRMED) {
    throw new Error("--apply needs --only or --limit (try a few first). To run on everything, set STRIP_ALL_CONFIRMED=1 after the test run is approved.");
  }
  return args;
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = await projectUrl(ROOT);
  const isVideo = (o) => (o.type ?? "").startsWith("video/");
  const wanted = (o) => ((o.type ?? "").startsWith("image/") && args.kind !== "video") || (isVideo(o) && args.kind !== "image");
  let objects = JSON.parse(await readFile(path.resolve(args.list), "utf8")).filter(wanted);
  if (args.fromAudit) {
    // Only files audit-gps.mjs flagged, so --limit counts GPS files, not any files.
    const flagged = new Set(JSON.parse(await readFile(path.resolve(args.fromAudit), "utf8")).results.filter((r) => r.gps).map((r) => r.file));
    objects = objects.filter((o) => flagged.has(o.name));
  }
  if (args.only) objects = objects.filter((o) => args.only.includes(o.name));
  if (Number.isFinite(args.limit)) objects = objects.slice(0, Math.max(0, args.limit));

  let runDir = null;
  let upload = async () => {
    throw new Error("Not applying.");
  };
  if (args.apply) {
    assertPrivateBackupDir(args.backupDir, ROOT);
    runDir = path.join(args.backupDir, `${args.bucket}-${stamp()}`);
    await mkdir(runDir, { recursive: true });
    upload = serviceUploader(base, args.bucket);
  }

  console.log(`${args.apply ? "APPLYING" : "Checking (no changes)"}: ${objects.length} file(s) (${args.kind}) in "${args.bucket}".`);
  const entries = [];
  for (const object of objects) {
    try {
      const clean = isVideo(object) ? cleanStoredVideo : cleanStoredPhoto;
      const entry = await clean(object, {
        download: (name) => downloadPublic(base, args.bucket, name),
        upload,
        backupDir: runDir,
        apply: args.apply,
      });
      if (entry.status === "cleaned") {
        // Read it back from storage (bypassing caches) and check again.
        const live = await downloadPublic(base, args.bucket, object.name, { cacheBust: true });
        entry.verified = isVideo(object) ? !(await videoHasLocation(live)) : !(await detectImageMetadata(live.subarray(0, 512 * 1024))).gps;
      }
      entries.push(entry);
      console.log(`${entry.status.padEnd(18)} ${object.name}${entry.verified === false ? "  ← STILL HAS GPS, check this one" : ""}`);
    } catch (err) {
      entries.push({ name: object.name, status: "error", error: String(err?.message ?? err) });
      console.log(`${"error".padEnd(18)} ${object.name}  ${err?.message ?? err}`);
    }
  }

  if (runDir) {
    const manifest = { bucket: args.bucket, project: base, createdAt: new Date().toISOString(), entries };
    const manifestPath = path.join(runDir, "manifest.json");
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`\nOriginals backed up in ${runDir}`);
    console.log(`Restore: node scripts/photo-privacy/restore-originals.mjs --manifest "${manifestPath}" --apply`);
  } else {
    console.log("\nNothing was changed. Add --limit 3 --apply (with SUPABASE_SERVICE_ROLE_KEY set) to try a few.");
  }
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exitCode = 1;
});
