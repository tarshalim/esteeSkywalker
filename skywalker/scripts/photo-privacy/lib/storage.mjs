// Supabase Storage access for the maintenance scripts (run on your own
// machine only). Reading uses the public URL; writing needs the
// service-role key, because no policy lets anyone overwrite `media` files.
// The key is read from SUPABASE_SERVICE_ROLE_KEY in the shell, never from
// .env (whose VITE_ variables end up in the website bundle).

import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

export async function projectUrl(repoRoot) {
  const fromEnv = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, "");
  const env = await readFile(path.join(repoRoot, ".env"), "utf8").catch(() => "");
  const match = /^VITE_SUPABASE_URL=(.*)$/m.exec(env);
  if (!match?.[1]?.trim()) throw new Error("Set SUPABASE_URL (or VITE_SUPABASE_URL in .env).");
  return match[1].trim().replace(/\/$/, "");
}

export const publicUrl = (base, bucket, name) =>
  `${base}/storage/v1/object/public/${bucket}/${name.split("/").map(encodeURIComponent).join("/")}`;

export async function downloadPublic(base, bucket, name, { cacheBust = false } = {}) {
  const url = publicUrl(base, bucket, name) + (cacheBust ? `?verify=${Date.now()}` : "");
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Download failed for ${name} (HTTP ${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

/** A Supabase client with the service-role key from this shell (bypasses RLS). */
export function serviceClient(base) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error(
      "Writing needs SUPABASE_SERVICE_ROLE_KEY in this shell only (Supabase dashboard → Project Settings → API). Never put it in .env or commit it."
    );
  }
  return createClient(base, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * An uploader that writes to an exact path (same public URL), replacing a
 * file that's there or putting back one that was deleted.
 */
export function serviceUploader(base, bucket) {
  const client = serviceClient(base);
  return async (name, bytes, contentType) => {
    const { error } = await client.storage.from(bucket).upload(name, bytes, { contentType, upsert: true, cacheControl: "3600" });
    if (error) throw new Error(`Upload failed for ${name}: ${error.message}`);
  };
}
