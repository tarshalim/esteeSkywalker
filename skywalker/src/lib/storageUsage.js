import { supabase } from "./supabase";

// Supabase Free plan quotas. Not readable from the database, so keep these in
// step with https://supabase.com/pricing if the plan changes.
export const FREE_TIER = {
  storageBytes: 1024 ** 3, // 1 GB file storage
  databaseBytes: 500 * 1024 ** 2, // 500 MB database
};

const UNITS = ["B", "KB", "MB", "GB", "TB"];

/** "0 B", "812 KB", "1.4 MB", "1.02 GB": 1024-based, like files.js's upload limit message. */
export function formatBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  const exp = Math.min(Math.floor(Math.log(n) / Math.log(1024)), UNITS.length - 1);
  const value = n / 1024 ** exp;
  return `${Number(value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2))} ${UNITS[exp]}`;
}

/** { used, limit, remaining, pct } for a quota meter. `remaining` goes negative when over quota; `pct` is uncapped. */
export function quota(used, limit) {
  const u = Math.max(0, Number(used) || 0);
  return { used: u, limit, remaining: limit - u, pct: limit > 0 ? (u / limit) * 100 : 0 };
}

/**
 * Live storage numbers from the admin_storage_usage() RPC, computed on the
 * server per call (nothing is cached or stored). Rejects for non-admins.
 */
export async function fetchStorageUsage() {
  if (!supabase) throw new Error("Storage usage needs Supabase to be configured.");
  const { data, error } = await supabase.rpc("admin_storage_usage");
  if (error) throw error;
  return normalizeUsage(data);
}

/** Every uploaded file with the records that reference it, from the admin_storage_files() RPC. Rejects for non-admins. */
export async function fetchStorageFiles() {
  if (!supabase) throw new Error("Storage files need Supabase to be configured.");
  const { data, error } = await supabase.rpc("admin_storage_files");
  if (error) throw error;
  return normalizeFiles(data);
}

/** "photo" | "video" | "audio" | "drawing" | "other", from the folder or bucket, MIME type, then extension. */
export function fileKind(bucket, mimetype, name = "") {
  // Drawings live in media/drawings/ (lib/drawings.js); blog-drawings was their planned bucket, never created.
  if (bucket === "blog-drawings" || (bucket === "media" && name.startsWith("drawings/"))) return "drawing";
  const type = mimetype || "";
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (type.startsWith("image/") || /^(jpe?g|png|gif|webp|avif|heic|svg)$/.test(ext)) return "photo";
  if (type.startsWith("video/") || /^(mp4|m4v|mov|webm)$/.test(ext)) return "video";
  if (bucket === "blog-audio" || type.startsWith("audio/") || /^(mp3|m4a|wav|aac)$/.test(ext)) return "audio";
  return "other";
}

export function normalizeFiles(raw) {
  return (raw ?? []).map((f) => ({
    key: `${f.bucket}/${f.name}`,
    bucket: f.bucket,
    name: f.name,
    bytes: Number(f.bytes) || 0,
    mimetype: f.mimetype ?? "",
    kind: fileKind(f.bucket, f.mimetype, f.name),
    createdAt: f.created_at ?? null,
    refs: (f.refs ?? []).map((r) => ({ kind: r.kind, id: r.id, title: r.title })),
  }));
}

/** { count, bytes } per kind plus "all", for summary chips. */
export function summarizeFiles(files) {
  const out = { all: { count: 0, bytes: 0 } };
  for (const f of files) {
    for (const k of ["all", f.kind]) {
      out[k] ??= { count: 0, bytes: 0 };
      out[k].count += 1;
      out[k].bytes += f.bytes;
    }
  }
  return out;
}

/** Singular noun per file kind. */
export const KIND_NAME = { photo: "photo", video: "video", audio: "audio file", drawing: "drawing", other: "file" };
/** What each referencing record is called in the UI. */
export const REF_LABEL = { blog: "Post", trip: "Trip", gallery: "Gallery", location: "Pin", template: "Template" };

/** Confirm text for deleting files, naming what will show a missing file afterwards. */
export function deleteConfirmText(files) {
  const bytes = files.reduce((s, f) => s + f.bytes, 0);
  const what = files.length === 1 ? `this ${KIND_NAME[files[0].kind]}` : `${files.length} files`;
  const users = [...new Map(files.flatMap((f) => f.refs).map((r) => [`${r.kind}:${r.id}`, r])).values()];
  const shown = users.slice(0, 5).map((r) => `${REF_LABEL[r.kind]} “${r.title}”`).join(", ");
  const more = users.length > 5 ? ` and ${users.length - 5} more` : "";
  const warning = users.length ? `\n\nStill used by: ${shown}${more}. They will show a missing file.` : "";
  return `Permanently delete ${what} (${formatBytes(bytes)})? This can't be undone.${warning}`;
}

export function publicFileUrl(file) {
  if (!supabase) return "";
  return supabase.storage.from(file.bucket).getPublicUrl(file.name).data.publicUrl;
}

/**
 * Deletes files from storage, bucket by bucket. Throws when nothing in a
 * bucket was removed: storage RLS turns a forbidden delete into an empty
 * success, so that is the only sign it was refused.
 */
export async function deleteStorageFiles(files) {
  if (!supabase || files.length === 0) return;
  const byBucket = new Map();
  for (const f of files) byBucket.set(f.bucket, [...(byBucket.get(f.bucket) ?? []), f.name]);
  for (const [bucket, names] of byBucket) {
    const { data, error } = await supabase.storage.from(bucket).remove(names);
    if (error) throw error;
    if (!data?.length) throw new Error(`Couldn't delete from "${bucket}": you may not have permission.`);
  }
}

export function normalizeUsage(raw) {
  const num = (v) => Number(v) || 0;
  return {
    computedAt: raw?.computed_at ?? null,
    databaseBytes: num(raw?.database_bytes),
    storageBytes: num(raw?.storage_bytes),
    storageFiles: num(raw?.storage_files),
    blogMediaBytes: num(raw?.blog_media_bytes),
    blogMediaFiles: num(raw?.blog_media_files),
    buckets: (raw?.buckets ?? []).map((b) => ({ bucket: b.bucket, files: num(b.files), bytes: num(b.bytes) })),
    blogs: (raw?.blogs ?? []).map((b) => ({
      id: b.id,
      title: b.title || "Untitled Blog Post",
      status: b.status,
      updatedAt: b.updated_at ?? null,
      files: num(b.files),
      mediaBytes: num(b.media_bytes),
      rowBytes: num(b.row_bytes),
      totalBytes: num(b.media_bytes) + num(b.row_bytes),
    })),
  };
}
