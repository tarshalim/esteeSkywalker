#!/usr/bin/env node
// DRY RUN ONLY: reports which stored files still carry a location (and
// camera / capture-time metadata). It reads files over their public URLs,
// holds them in memory only, and changes nothing.
//
//   npm run photo-privacy:audit -- --list <objects.json> [--bucket media]
//
// <objects.json> is the storage listing, e.g. the result of (Supabase SQL
// editor, or any read-only connection):
//   select name, metadata->>'mimetype' as type, (metadata->>'size')::bigint as size
//   from storage.objects where bucket_id = 'media' order by name;
// saved as a JSON array. The project URL comes from VITE_SUPABASE_URL
// (.env); no keys are needed, since the bucket is public.
//
// The report (file paths + yes/no flags, never coordinates) is printed and
// saved to scripts/.cache/gps-audit.json (gitignored).

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { detectImageMetadata, detectVideoLocation } from "./lib/detect.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// EXIF lives at the start of a JPEG/PNG; 512 KB covers even large thumbnails.
const IMAGE_RANGE_BYTES = 512 * 1024;
const CONCURRENCY = 4;

async function supabaseUrl() {
  if (process.env.VITE_SUPABASE_URL) return process.env.VITE_SUPABASE_URL;
  const env = await readFile(path.join(ROOT, ".env"), "utf8").catch(() => "");
  const match = /^VITE_SUPABASE_URL=(.*)$/m.exec(env);
  if (!match?.[1]?.trim()) throw new Error("Set VITE_SUPABASE_URL (or add it to .env).");
  return match[1].trim().replace(/\/$/, "");
}

function parseArgs(argv) {
  const args = { list: null, bucket: "media" };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--list") args.list = argv[++i];
    else if (argv[i] === "--bucket") args.bucket = argv[++i];
    else throw new Error(`Unknown option ${argv[i]}`);
  }
  if (!args.list) throw new Error("Pass --list <objects.json> (see the comment at the top of this script).");
  return args;
}

async function fetchBytes(url, range) {
  const res = await fetch(url, range ? { headers: { Range: `bytes=0-${range - 1}` } } : {});
  if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export async function auditObject(base, bucket, object) {
  const url = `${base}/storage/v1/object/public/${bucket}/${object.name.split("/").map(encodeURIComponent).join("/")}`;
  const type = object.type ?? "";
  try {
    if (type.startsWith("video/")) {
      // Location atoms can sit at either end of a movie file: read it all.
      const bytes = await fetchBytes(url, null);
      return { file: object.name, type, gps: detectVideoLocation(bytes), camera: null, dateTime: null };
    }
    if (type.startsWith("image/")) {
      const found = await detectImageMetadata(await fetchBytes(url, IMAGE_RANGE_BYTES));
      return { file: object.name, type, ...found };
    }
    return { file: object.name, type, skipped: "not a photo or video" };
  } catch (err) {
    return { file: object.name, type, error: String(err?.message ?? err) };
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const objects = JSON.parse(await readFile(path.resolve(args.list), "utf8"));
  const base = await supabaseUrl();
  console.log(`Checking ${objects.length} file(s) in "${args.bucket}" (read-only)…`);

  const results = [];
  for (let i = 0; i < objects.length; i += CONCURRENCY) {
    results.push(...(await Promise.all(objects.slice(i, i + CONCURRENCY).map((o) => auditObject(base, args.bucket, o)))));
  }

  const withGps = results.filter((r) => r.gps);
  const summary = {
    checked: results.length,
    withGps: withGps.length,
    withCameraInfo: results.filter((r) => r.camera).length,
    withCaptureTime: results.filter((r) => r.dateTime).length,
    errors: results.filter((r) => r.error).length,
  };
  await mkdir(path.join(ROOT, "scripts/.cache"), { recursive: true });
  const reportPath = path.join(ROOT, "scripts/.cache/gps-audit.json");
  await writeFile(reportPath, `${JSON.stringify({ bucket: args.bucket, summary, results }, null, 2)}\n`);

  console.log(JSON.stringify(summary, null, 2));
  for (const r of results) {
    const flags = r.error ? `ERROR ${r.error}` : r.skipped ? r.skipped : [r.gps ? "GPS" : "no GPS", r.camera ? "camera" : null, r.dateTime ? "time" : null].filter(Boolean).join(", ");
    console.log(`${r.gps ? "!" : " "} ${r.file}  ${flags}`);
  }
  console.log(`\nSaved: ${path.relative(ROOT, reportPath)}. Nothing was changed.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message ?? err);
    process.exitCode = 1;
  });
}
