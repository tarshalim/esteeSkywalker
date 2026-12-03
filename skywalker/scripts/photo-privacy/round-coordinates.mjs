#!/usr/bin/env node
// Rounds coordinates already stored in the database to 2 decimals (~1 km),
// checking your hidden zones first. NOT APPLIED WITHOUT --apply.
//
//   node scripts/photo-privacy/round-coordinates.mjs                 preview
//   node scripts/photo-privacy/round-coordinates.mjs --apply         back up, then round
//   node scripts/photo-privacy/round-coordinates.mjs --restore <backup>/rows.json --apply
//
// Covers pins (locations: columns + data), posts (data.location), trip stops
// and gallery items. Rows inside a hidden zone are never changed here; the
// preview lists them for you to decide. Hidden zones come from
// photo-map.config.json (local, gitignored); they never leave this machine.
//
// Preview uses the public key from .env and so sees published content only,
// unless SUPABASE_SERVICE_ROLE_KEY is set (then drafts too). --apply and
// --restore need SUPABASE_SERVICE_ROLE_KEY in this shell (never in .env).
// Backups go to ~/skywalker-photo-backups/db-<time>/rows.json.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { loadConfig } from "../photo-map/lib/config.mjs";
import { collectPoints, formatPlan, planRounding } from "./lib/coordinates.mjs";
import { projectUrl } from "./lib/storage.mjs";
import { assertPrivateBackupDir } from "./lib/rewrite.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function parseArgs(argv) {
  const args = { apply: false, restore: null, noZones: false, backupDir: path.join(os.homedir(), "skywalker-photo-backups") };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--apply") args.apply = true;
    else if (a === "--restore") args.restore = path.resolve(argv[++i]);
    else if (a === "--confirm-no-hidden-zones") args.noZones = true;
    else if (a === "--backup-dir") args.backupDir = path.resolve(argv[++i]);
    else throw new Error(`Unknown option ${a}`);
  }
  return args;
}

async function anonKey() {
  const env = await readFile(path.join(ROOT, ".env"), "utf8").catch(() => "");
  return /^VITE_SUPABASE_ANON_KEY=(.*)$/m.exec(env)?.[1]?.trim() || null;
}

async function client({ write }) {
  const url = await projectUrl(ROOT);
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (write && !service) throw new Error("This needs SUPABASE_SERVICE_ROLE_KEY set in this shell only (never in .env).");
  const key = service || (await anonKey());
  if (!key) throw new Error("No Supabase key found (.env VITE_SUPABASE_ANON_KEY).");
  return { db: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }), seesDrafts: Boolean(service) };
}

const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

async function readRows(db) {
  return {
    locations: must(await db.from("locations").select("id, name, lat, lng, data"), "locations"),
    blogs: must(await db.from("blogs").select("id, status, data"), "blogs"),
    tripStops: must(await db.from("trip_stops").select("id, location_name, latitude, longitude"), "trip_stops"),
    galleryItems: must(await db.from("gallery_items").select("id, data"), "gallery_items"),
  };
}

async function hiddenZones() {
  try {
    return (await loadConfig(path.join(ROOT, "photo-map.config.json"))).hiddenZones;
  } catch (err) {
    if (/No config/.test(err.message)) return null;
    throw err;
  }
}

/** Writes one row's new coordinates (both copies, for pins). */
async function writeRow(db, rows, change, lat, lng) {
  if (change.table === "locations") {
    const row = rows.locations.find((r) => r.id === change.id);
    must(await db.from("locations").update({ lat, lng, data: { ...row.data, lat, lng } }).eq("id", change.id), change.id);
  } else if (change.table === "blogs") {
    const row = rows.blogs.find((r) => r.id === change.id);
    must(await db.from("blogs").update({ data: { ...row.data, location: { ...row.data.location, lat, lng } } }).eq("id", change.id), change.id);
  } else if (change.table === "trip_stops") {
    must(await db.from("trip_stops").update({ latitude: lat, longitude: lng }).eq("id", change.id), change.id);
  } else if (change.table === "gallery_items") {
    const row = rows.galleryItems.find((r) => r.id === change.id);
    must(await db.from("gallery_items").update({ data: { ...row.data, lat, lng } }).eq("id", change.id), change.id);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.restore) {
    const backup = JSON.parse(await readFile(args.restore, "utf8"));
    console.log(`${args.apply ? "RESTORING" : "Checking backup (no changes)"}: ${backup.changes.length} row(s).`);
    if (!args.apply) return;
    const { db } = await client({ write: true });
    const rows = await readRows(db);
    for (const c of backup.changes) {
      await writeRow(db, rows, c, c.lat, c.lng);
      console.log(`restored  ${c.table} ${c.label}`);
    }
    return;
  }

  const zones = await hiddenZones();
  const { db, seesDrafts } = await client({ write: args.apply });
  const rows = await readRows(db);
  const plan = planRounding(collectPoints(rows), zones ?? []);

  console.log(zones ? `Hidden zones: ${zones.length} (${zones.map((z) => z.name).join(", ") || "none"})` : "No photo-map.config.json: NO hidden zones are being checked.");
  if (!seesDrafts) console.log("Public key: drafts aren't visible to this preview (set SUPABASE_SERVICE_ROLE_KEY to include them).");
  console.log("");
  console.log(formatPlan(plan));

  if (!args.apply) {
    console.log("\nPreview only: nothing was changed.");
    return;
  }
  if (!zones?.length && !args.noZones) {
    throw new Error("No hidden zones are configured. Add them to photo-map.config.json first, or pass --confirm-no-hidden-zones.");
  }

  // Back up every row that will change (exact original values) before writing.
  const changes = plan.filter((p) => p.status === "round");
  assertPrivateBackupDir(args.backupDir, ROOT);
  const runDir = path.join(args.backupDir, `db-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}`);
  await mkdir(runDir, { recursive: true });
  const backupPath = path.join(runDir, "rows.json");
  const backup = { project: await projectUrl(ROOT), createdAt: new Date().toISOString(), changes: changes.map(({ table, id, label, lat, lng }) => ({ table, id, label, lat, lng })) };
  await writeFile(backupPath, `${JSON.stringify(backup, null, 2)}\n`);
  const check = JSON.parse(await readFile(backupPath, "utf8"));
  if (check.changes.length !== changes.length) throw new Error("Backup check failed; nothing was changed.");

  for (const c of changes) {
    await writeRow(db, rows, c, c.newLat, c.newLng);
    console.log(`rounded   ${c.table} ${c.label}`);
  }
  console.log(`\nBackup of the exact values: ${backupPath}`);
  console.log(`Undo: node scripts/photo-privacy/round-coordinates.mjs --restore "${backupPath}" --apply`);
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exitCode = 1;
});
