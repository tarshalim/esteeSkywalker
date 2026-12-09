#!/usr/bin/env node
// Checks that visitors can't read the private `media-originals` bucket
// (web copies, step W1). Run it after the migration
// 20261209000000_media_originals_bucket.sql:
//
//   node scripts/web-copies/check-private-bucket.mjs
//
// Needs SUPABASE_SERVICE_ROLE_KEY in this shell only (never in .env): with
// it the script puts one small test file in the bucket, tries to reach it
// as a visitor every way Storage offers, then deletes it. The test file
// holds a random marker, no photo. Exits with code 1 if any check fails.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { projectUrl, publicUrl, serviceClient } from "../photo-privacy/lib/storage.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BUCKET = "media-originals";

async function anonKey() {
  if (process.env.VITE_SUPABASE_ANON_KEY) return process.env.VITE_SUPABASE_ANON_KEY;
  const env = await readFile(path.join(ROOT, ".env"), "utf8").catch(() => "");
  const match = /^VITE_SUPABASE_ANON_KEY=(.*)$/m.exec(env);
  if (!match?.[1]?.trim()) throw new Error("No VITE_SUPABASE_ANON_KEY in .env.");
  return match[1].trim();
}

const results = [];
function record(ok, label, detail = "") {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? `  (${detail})` : ""}`);
}

async function main() {
  const base = await projectUrl(ROOT);
  const admin = serviceClient(base);
  const visitor = createClient(base, await anonKey(), { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: bucket, error: bucketError } = await admin.storage.getBucket(BUCKET);
  if (bucketError || !bucket) throw new Error(`Bucket "${BUCKET}" not found. Run the migration first. ${bucketError?.message ?? ""}`);
  record(bucket.public === false, "bucket is not public", `public = ${bucket.public}`);

  const marker = `privacy-check ${crypto.randomUUID()}`;
  const probe = `__privacy-check__/${crypto.randomUUID()}.txt`;
  const { error: putError } = await admin.storage.from(BUCKET).upload(probe, Buffer.from(marker), { contentType: "text/plain", upsert: false });
  if (putError) throw new Error(`Couldn't put the test file in place: ${putError.message}`);

  try {
    // The file is really there (so the visitor checks below mean something).
    const { data: signed } = await admin.storage.from(BUCKET).createSignedUrl(probe, 60);
    const own = signed ? await fetch(signed.signedUrl, { cache: "no-store" }) : null;
    record(own?.ok && (await own.text()) === marker, "the owner can read the test file (signed link)");

    const viaPublicUrl = await fetch(publicUrl(base, BUCKET, probe), { cache: "no-store" });
    const publicBody = await viaPublicUrl.text();
    record(!viaPublicUrl.ok && !publicBody.includes(marker), "a visitor can't open it by its public address", `HTTP ${viaPublicUrl.status}`);

    const { data: downloaded, error: downloadError } = await visitor.storage.from(BUCKET).download(probe);
    record(Boolean(downloadError) && !downloaded, "a visitor can't download it", downloadError?.message ?? "downloaded!");

    const { data: listed, error: listError } = await visitor.storage.from(BUCKET).list("__privacy-check__");
    record(Boolean(listError) || (listed ?? []).length === 0, "a visitor can't list the bucket", listError?.message ?? `${(listed ?? []).length} files seen`);

    const { data: visitorSigned, error: signError } = await visitor.storage.from(BUCKET).createSignedUrl(probe, 60);
    record(Boolean(signError) && !visitorSigned, "a visitor can't make a signed link", signError?.message ?? "signed!");

    const stray = `__privacy-check__/${crypto.randomUUID()}.txt`;
    const { error: uploadError } = await visitor.storage.from(BUCKET).upload(stray, Buffer.from("x"), { contentType: "text/plain" });
    record(Boolean(uploadError), "a visitor can't upload to it", uploadError?.message ?? "uploaded!");
    if (!uploadError) await admin.storage.from(BUCKET).remove([stray]);
  } finally {
    const { error } = await admin.storage.from(BUCKET).remove([probe]);
    if (error) console.warn(`Couldn't delete the test file ${probe}: ${error.message}. Delete it in the dashboard.`);
    else console.log("Test file removed.");
  }

  const failed = results.filter((ok) => !ok).length;
  console.log(failed ? `\n${failed} check(s) FAILED: the bucket is not private yet.` : "\nAll checks passed: visitors can't read media-originals.");
  process.exitCode = failed ? 1 : 0;
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
