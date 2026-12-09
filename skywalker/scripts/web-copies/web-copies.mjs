#!/usr/bin/env node
// Web copies for photos already in storage (step W3). NOTHING CHANGES
// WITHOUT --apply. Run from the skywalker folder.
//
// 1. The storage listing, from the Supabase SQL editor, saved as a JSON array:
//      select name, metadata->>'mimetype' as type, (metadata->>'size')::bigint as size
//      from storage.objects where bucket_id = 'media' order by name;
//
// 2. Preview (no key, nothing written; downloads each photo it looks at):
//      node scripts/web-copies/web-copies.mjs --list objects.json --sample 20
//      node scripts/web-copies/web-copies.mjs --list objects.json
//
// 3. Apply (SUPABASE_SERVICE_ROLE_KEY in this shell only, never in .env):
//      node scripts/web-copies/web-copies.mjs --list objects.json --limit 1 --apply
//      ... --limit 10 --apply, then --all --apply
//    For each photo: backup on this machine (hash checked) -> original into
//    the private media-originals bucket (read back, hash checked) -> 480,
//    960 and 1600px WebP copies -> the 1600 copy replaces the public file
//    at the same address -> everything read back and checked. Photos that
//    already have copies are skipped, so a run can be repeated or resumed.
//
// 4. Rollback (originals back at their addresses, copies deleted):
//      node scripts/web-copies/web-copies.mjs --rollback <run folder>/manifest.json            (check)
//      node scripts/web-copies/web-copies.mjs --rollback <run folder>/manifest.json --apply    (do it)
//    add --drop-private to also delete the private originals.
//
// Options: --only <path,path>  --backup-dir <folder outside the repo>
// (default ~/skywalker-photo-backups). GIFs, SVGs, videos and audio are
// left alone. The preview report goes to scripts/.cache/web-copies-preview.json.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ORIGINALS_BUCKET } from "../../src/lib/webCopies.js";
import { assertPrivateBackupDir } from "../photo-privacy/lib/rewrite.mjs";
import { projectUrl, publicUrl, serviceClient } from "../photo-privacy/lib/storage.mjs";
import { applyImage, previewImage, rollbackImage, selectImages } from "./lib/migrate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BUCKET = "media";

function parseArgs(argv) {
  const args = { list: null, sample: null, limit: null, only: null, all: false, apply: false, rollback: null, dropPrivate: false, backupDir: path.join(os.homedir(), "skywalker-photo-backups") };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--list") args.list = path.resolve(argv[++i]);
    else if (a === "--sample") args.sample = Number(argv[++i]);
    else if (a === "--limit") args.limit = Number(argv[++i]);
    else if (a === "--only") args.only = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--all") args.all = true;
    else if (a === "--apply") args.apply = true;
    else if (a === "--rollback") args.rollback = path.resolve(argv[++i]);
    else if (a === "--drop-private") args.dropPrivate = true;
    else if (a === "--backup-dir") args.backupDir = path.resolve(argv[++i]);
    else throw new Error(`Unknown option ${a}`);
  }
  if (!args.rollback && !args.list) throw new Error("Pass --list <objects.json> (see the top of this file), or --rollback <manifest.json>.");
  if (args.apply && !args.rollback) {
    if (args.sample) throw new Error("--sample is for the preview; use --limit with --apply.");
    if (!args.only && !Number.isFinite(args.limit) && !args.all) throw new Error("--apply needs --limit <n>, --only <paths> or --all. Start with --limit 1.");
  }
  return args;
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Public download with its Content-Type; cacheBust skips the CDN's copy. */
async function fetchPublic(base, name, { cacheBust = false } = {}) {
  const url = publicUrl(base, BUCKET, name) + (cacheBust ? `?verify=${Date.now()}` : "");
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Download failed for ${name} (HTTP ${res.status}).`);
  return { bytes: Buffer.from(await res.arrayBuffer()), contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim() };
}

function storageIo(base, runDir) {
  const client = serviceClient(base);
  const pub = client.storage.from(BUCKET);
  const priv = client.storage.from(ORIGINALS_BUCKET);
  const backupPath = (name) => path.join(runDir, "originals", ...name.split("/"));
  return {
    downloadPublic: (name, opts) => fetchPublic(base, name, opts),
    uploadPublic: async (name, bytes, { contentType, cacheControl }) => {
      const { error } = await pub.upload(name, bytes, { contentType, cacheControl, upsert: true });
      if (error) throw new Error(`Upload failed for ${name}: ${error.message}`);
    },
    removePublic: async (names) => {
      const { error } = await pub.remove(names);
      if (error) throw new Error(`Delete failed for ${names.join(", ")}: ${error.message}`);
    },
    downloadPrivate: async (name) => {
      const { data, error } = await priv.download(name);
      if (error) return null;
      return Buffer.from(await data.arrayBuffer());
    },
    uploadPrivate: async (name, bytes, contentType) => {
      const { error } = await priv.upload(name, bytes, { contentType, upsert: false });
      if (error) throw new Error(`Private upload failed for ${name}: ${error.message}`);
    },
    removePrivate: async (names) => {
      const { error } = await priv.remove(names);
      if (error) throw new Error(`Private delete failed: ${error.message}`);
    },
    writeBackup: async (name, bytes) => {
      const file = backupPath(name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, bytes);
      return path.relative(runDir, file);
    },
    readBackup: (name) => readFile(backupPath(name)),
  };
}

async function preview(args, base, listing) {
  const { todo, hasCopies, notPhotos, copies } = selectImages(listing, { sample: args.sample, limit: args.limit, only: args.only });
  const all = selectImages(listing, { only: args.only }).todo;
  const io = { downloadPublic: (name) => fetchPublic(base, name) };
  console.log(`Preview (nothing is written). ${listing.length} objects in "${BUCKET}":`);
  console.log(`  photos to copy: ${all.length}  ·  already have copies: ${hasCopies.length}  ·  left alone (GIF, SVG, video, audio): ${notPhotos.length}  ·  copy files: ${copies.length}`);
  console.log(`  looking at ${todo.length}${args.sample ? " (a sample)" : ""}; this downloads them once.\n`);

  const entries = [];
  for (const object of todo) {
    try {
      const entry = await previewImage(object, io);
      entries.push(entry);
      const c = entry.copyBytes;
      console.log(`would-copy  ${object.name}  ${mb(entry.sizeBefore)} -> 480 ${Math.round(c[480] / 1024)} KB, 960 ${Math.round(c[960] / 1024)} KB, 1600 ${Math.round(c[1600] / 1024)} KB  (${entry.shown})`);
    } catch (err) {
      entries.push({ name: object.name, status: "error", error: String(err?.message ?? err) });
      console.log(`error       ${object.name}  ${err?.message ?? err}`);
    }
  }

  const ok = entries.filter((e) => e.status === "would-copy");
  const sum = (key) => ok.reduce((n, e) => n + (typeof key === "function" ? key(e) : e[key]), 0);
  const looked = sum("sizeBefore");
  const copyTotal = sum((e) => e.copyBytes[480] + e.copyBytes[960] + e.copyBytes[1600]);
  const ratio = looked ? copyTotal / looked : 0;
  const allOriginals = all.reduce((n, o) => n + (Number(o.size) || 0), 0);
  console.log(`\nLooked at ${ok.length} photo(s): originals ${mb(looked)}, copies ${mb(copyTotal)} (${(ratio * 100).toFixed(1)}% of the originals).`);
  if (allOriginals) {
    console.log(`All ${all.length} photos (sizes from the listing): originals ${mb(allOriginals)}, copies about ${mb(allOriginals * ratio)}.`);
    console.log(`Storage after the run: originals move to the private bucket (same size), plus about ${mb(allOriginals * ratio)} of copies; the 1600 copies replace the public originals.`);
  }
  await mkdir(path.join(ROOT, "scripts/.cache"), { recursive: true });
  const report = path.join(ROOT, "scripts/.cache/web-copies-preview.json");
  await writeFile(report, `${JSON.stringify({ createdAt: new Date().toISOString(), sample: args.sample, entries }, null, 2)}\n`);
  console.log(`\nReport: ${report}\nNothing was changed. Next: --limit 1 --apply (with SUPABASE_SERVICE_ROLE_KEY set).`);
}

async function apply(args, base, listing) {
  const { todo, hasCopies } = selectImages(listing, { limit: args.limit, only: args.only });
  assertPrivateBackupDir(args.backupDir, ROOT);
  const runDir = path.join(args.backupDir, `web-copies-${stamp()}`);
  await mkdir(runDir, { recursive: true });
  const io = storageIo(base, runDir);
  const manifestPath = path.join(runDir, "manifest.json");
  const manifest = { bucket: BUCKET, project: base, createdAt: new Date().toISOString(), entries: [] };
  const save = () => writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  await save();

  console.log(`APPLYING to ${todo.length} photo(s) (${hasCopies.length} already have copies). Backups: ${runDir}\n`);
  for (const object of todo) {
    let entry;
    try {
      entry = await applyImage(object, io);
    } catch (err) {
      entry = { name: object.name, type: object.type ?? "", status: "error", error: String(err?.message ?? err) };
    }
    manifest.entries.push(entry);
    await save(); // after every photo, so a stopped run can still be rolled back
    const note = entry.status === "check-failed" ? "  <- a copy didn't check out, look at this one" : entry.error ? `  ${entry.error}` : "";
    console.log(`${entry.status.padEnd(14)} ${object.name}${note}`);
    if (entry.status === "error" || entry.status === "check-failed") {
      console.log("\nStopped at the first problem. Nothing after it was touched.");
      break;
    }
  }
  console.log(`\nManifest: ${manifestPath}`);
  console.log(`Rollback: node scripts/web-copies/web-copies.mjs --rollback "${manifestPath}" --apply`);
}

async function rollback(args, base) {
  const manifest = JSON.parse(await readFile(args.rollback, "utf8"));
  if (manifest.project !== base) throw new Error(`This manifest is for ${manifest.project}, not ${base}.`);
  const runDir = path.dirname(args.rollback);
  const io = args.apply
    ? storageIo(base, runDir)
    : { readBackup: (name) => readFile(path.join(runDir, "originals", ...name.split("/"))) };
  const entries = manifest.entries.filter((e) => !args.only || args.only.includes(e.name)).reverse();
  console.log(`${args.apply ? "ROLLING BACK" : "Checking the rollback (no changes)"}: ${entries.length} photo(s).\n`);
  for (const entry of entries) {
    let result;
    try {
      result = await rollbackImage(entry, io, { apply: args.apply, dropPrivate: args.dropPrivate });
    } catch (err) {
      result = { name: entry.name, status: `error: ${err?.message ?? err}` };
    }
    console.log(`${String(result.status).padEnd(16)} ${entry.name}`);
  }
  if (!args.apply) console.log("\nNothing was changed. Add --apply (with SUPABASE_SERVICE_ROLE_KEY set) to restore.");
  else console.log("\nVisitors get the originals back within about an hour (the replaced addresses are cached for 3600 s).");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = await projectUrl(ROOT);
  if (args.rollback) return rollback(args, base);
  const listing = JSON.parse(await readFile(args.list, "utf8"));
  if (!Array.isArray(listing)) throw new Error("The listing must be a JSON array of { name, type, size }.");
  return args.apply ? apply(args, base, listing) : preview(args, base, listing);
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exitCode = 1;
});
