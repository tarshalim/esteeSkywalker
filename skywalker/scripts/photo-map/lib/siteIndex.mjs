// Photos already on the site (in a published post's canvas, or a gallery
// upload), so the import can skip them and /globe shows each photo once.
// A photo is recognised by when it was taken (day + minute, from EXIF) and
// its pixel size (orientation applied): what the site saved at upload
// (lib/mediaMeta, gallery items) and what the import reads from the file.
// Only the site's public data is read; nothing is published from here, so
// imported photos' times stay private.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

/** "2025-04-23|09:41|4032x3024", or null without all four parts. */
export function photoFingerprint({ date, time, width, height }) {
  const day = typeof date === "string" ? date.slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time ?? "") || !(width > 0) || !(height > 0)) return null;
  return `${day}|${time}|${Math.round(width)}x${Math.round(height)}`;
}

/** Fingerprints of every photo on the site that has the metadata for one. */
export function siteFingerprints({ blogs = [], galleryItems = [] }) {
  const prints = new Set();
  const add = (fp) => fp && prints.add(fp);
  for (const item of galleryItems) {
    const d = item.data ?? item;
    add(photoFingerprint({ date: d.timestamp, time: d.timeTaken, width: d.width, height: d.height }));
  }
  for (const blog of blogs) {
    const d = blog.data ?? blog;
    if ((blog.status ?? d.status) !== "published") continue;
    for (const el of d.canvas?.elements ?? []) {
      const m = el?.mediaMeta;
      if (m?.mediaType === "video") continue;
      if (m) add(photoFingerprint({ date: m.dateTaken, time: m.timeTaken, width: m.width, height: m.height }));
    }
  }
  return prints;
}

/**
 * Loads the site's fingerprints with the public (anon) key from .env.
 * Resolves null (and the import carries on without the check) if the site
 * can't be reached or isn't configured.
 */
export async function loadSiteFingerprints(repoRoot, log = () => {}) {
  const env = await readFile(path.join(repoRoot, ".env"), "utf8").catch(() => "");
  const url = process.env.VITE_SUPABASE_URL || /^VITE_SUPABASE_URL=(.*)$/m.exec(env)?.[1]?.trim();
  const key = process.env.VITE_SUPABASE_ANON_KEY || /^VITE_SUPABASE_ANON_KEY=(.*)$/m.exec(env)?.[1]?.trim();
  if (!url || !key) {
    log("No Supabase settings in .env: not checking for photos already on the site.");
    return null;
  }
  try {
    const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const [blogs, gallery] = await Promise.all([db.from("blogs").select("status, data"), db.from("gallery_items").select("data")]);
    if (blogs.error || gallery.error) throw blogs.error ?? gallery.error;
    return siteFingerprints({ blogs: blogs.data, galleryItems: gallery.data });
  } catch (err) {
    log(`Couldn't read the site (${err?.message ?? err}): not checking for photos already on it.`);
    return null;
  }
}
