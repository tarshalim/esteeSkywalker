import { supabase, MEDIA_BUCKET, unwrap } from "./supabase";
import { stripImageMetadata } from "./stripMetadata";
import { isIsoBmffVideo, stripVideoLocation, videoLocationLeft } from "./stripVideoLocation";
import { extractVideoMetadata } from "./videoMeta";
import {
  COPY_CACHE_SECONDS,
  FULL_WIDTH,
  ORIGINALS_BUCKET,
  WEB_WIDTHS,
  canMakeWebCopies,
  copyPath,
  copyPaths,
  newPhotoPath,
  webCopiesEnabled,
} from "./webCopies";

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Supabase's project-wide upload cap (50 MB on the Free plan) — anything
// bigger is rejected with 413 only after the whole file has been sent. Keep
// in step with the `media` bucket's file_size_limit (see migrations).
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

// Formats every current browser can play in a <video>. QuickTime is the
// iPhone camera's format; Safari plays all of it, Chrome/Firefox the H.264 ones.
const VIDEO_MIME_TYPES = ["video/mp4", "video/webm", "video/quicktime", "video/x-m4v"];
const VIDEO_EXT_TYPES = { mp4: "video/mp4", m4v: "video/x-m4v", webm: "video/webm", mov: "video/quicktime" };

const extensionOf = (file) => file.name?.split(".").pop()?.toLowerCase() ?? "";
const formatMb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** The upload's MIME type, falling back to its extension (some OS pickers leave `type` empty for .mov/.m4v). */
function mimeTypeOf(file) {
  return file.type || VIDEO_EXT_TYPES[extensionOf(file)] || "";
}

/** Throws a user-facing Error when `file` can't be uploaded (too big, unplayable video). */
function validateUpload(file) {
  const type = mimeTypeOf(file);
  if (type.startsWith("video/") && !VIDEO_MIME_TYPES.includes(type)) {
    throw new Error("That video format can't play on the web — use MP4, WebM or MOV.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    const isVideo = type.startsWith("video/");
    const hint = isVideo ? " Try a shorter or lower-resolution clip." : type.startsWith("image/") ? " Try exporting a smaller copy." : "";
    throw new Error(`${isVideo ? "Videos" : "Files"} must be ${formatMb(MAX_UPLOAD_BYTES)} or smaller — this one is ${formatMb(file.size)}.${hint}`);
  }
}

/**
 * A video without its capture location (lib/stripVideoLocation), checked
 * by reading it back: a clip whose location is still readable is refused.
 */
async function stripVideoForUpload(original) {
  // Throws a user-facing VideoLocationError when a location can't be removed safely.
  const file = await stripVideoLocation(original);
  const left = await extractVideoMetadata(file);
  const remaining = isIsoBmffVideo(file) ? await videoLocationLeft(file) : 0;
  if (left.lat != null || left.lng != null || remaining > 0) {
    throw new Error("This video's location couldn't be removed, so it wasn't uploaded. Export it without location and try again.");
  }
  return file;
}

// Uploads to Supabase Storage and returns the public URL; falls back to a
// data URL when Supabase isn't configured. Photos are stored without their
// metadata (GPS, camera, dates; see lib/stripMetadata) and videos without
// their location (lib/stripVideoLocation): callers that need the date or
// location read them from the original `file` first (extractPhotoMetadata),
// so pins and dates still work.
//
// With web copies on (lib/webCopies.js), a photo is stored as its three
// WebP copies instead, and the original, exactly as uploaded, goes to the
// private bucket.
export async function fileToUrl(original) {
  validateUpload(original);
  const isVideo = mimeTypeOf(original).startsWith("video/");
  const file = isVideo ? await stripVideoForUpload(original) : await stripImageMetadata(original);
  if (!supabase) return fileToDataUrl(file);
  if (!isVideo && webCopiesEnabled() && canMakeWebCopies(file)) return uploadPhotoWithCopies(original, file);
  const ext = extensionOf(file) || "bin";
  const path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, { contentType: mimeTypeOf(file) || undefined, upsert: false });
  if (error) throw error;
  return supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Best-effort removal of what an upload that failed part-way had already stored. */
async function removeStored(stored) {
  for (const [bucket, name] of stored) {
    const { error } = await supabase.storage.from(bucket).remove([name]);
    if (error) console.warn("Couldn't remove a partly uploaded file", bucket, name, error);
  }
}

/**
 * A photo as web copies: the original goes to the private bucket untouched
 * (GPS, camera and all), and its 480, 960 and 1600 WebP copies to `media`.
 * All or nothing: if any part fails, the parts already stored are removed.
 * @returns {Promise<string>} the public URL of the 1600 copy
 */
async function uploadPhotoWithCopies(original, cleaned) {
  const { makeWebCopies } = await import("./webCopyEncoder");
  const { copies } = await makeWebCopies(cleaned);
  const path = newPhotoPath();
  const stored = [];
  const put = async (bucket, name, body, contentType, cacheControl) => {
    const { error } = await supabase.storage
      .from(bucket)
      .upload(name, body, { contentType, upsert: false, ...(cacheControl && { cacheControl }) });
    if (error) throw error;
    stored.push([bucket, name]);
  };
  try {
    await put(ORIGINALS_BUCKET, path, original, mimeTypeOf(original) || "application/octet-stream");
    // The photo's own address last: once it exists, every size does.
    for (const width of WEB_WIDTHS.filter((w) => w !== FULL_WIDTH)) {
      await put(MEDIA_BUCKET, copyPath(path, width), copies[width], "image/webp", COPY_CACHE_SECONDS);
    }
    await put(MEDIA_BUCKET, path, copies[FULL_WIDTH], "image/webp", COPY_CACHE_SECONDS);
  } catch (err) {
    await removeStored(stored);
    throw err;
  }
  return supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl;
}

// Public media URLs look like <project>/storage/v1/object/public/media/<path>.
const MEDIA_URL_PATTERN = new RegExp(`/storage/v1/object/public/${MEDIA_BUCKET}/([^?#"'\\s)]+)`, "g");

/** Adds the storage path of every media-bucket file referenced anywhere in `value` (nested objects/arrays included). */
function collectMediaPaths(value, paths = new Set()) {
  if (typeof value === "string") {
    for (const m of value.matchAll(MEDIA_URL_PATTERN)) paths.add(decodeURIComponent(m[1]));
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) collectMediaPaths(v, paths);
  }
  return paths;
}

/**
 * Deletes media-bucket files with their web copies (a file without copies
 * just has nothing extra to remove) and, with web copies on, their private
 * originals. Failures are logged, not thrown — a stray file isn't worth
 * blocking the UI.
 */
async function deleteMediaFiles(paths) {
  if (!supabase || paths.length === 0) return;
  const publicPaths = [...new Set(paths.flatMap(copyPaths))];
  const { error } = await supabase.storage.from(MEDIA_BUCKET).remove(publicPaths);
  if (error) console.warn("Couldn't delete media files", publicPaths, error);
  if (!webCopiesEnabled()) return;
  const { error: originalsError } = await supabase.storage.from(ORIGINALS_BUCKET).remove(paths);
  if (originalsError) console.warn("Couldn't delete original files", paths, originalsError);
}

// Every table whose `data` can reference an upload.
const MEDIA_TABLES = ["blogs", "templates", "gallery_items", "locations", "trips"];

/**
 * Deletes the uploads a just-deleted record referenced. Templates copy a
 * post's cover/canvas URLs, and gallery photos, pins or trips can point at
 * the same upload, so only files nothing else references are removed.
 * `keep` is anything else still in use but not saved yet (an open editor's
 * canvas), whose files are spared too. Failures are logged, not thrown.
 */
export async function deleteOrphanedMedia(value, label, keep = null) {
  const paths = collectMediaPaths(value);
  if (!supabase || paths.size === 0) return;
  try {
    const results = await Promise.all(MEDIA_TABLES.map((t) => supabase.from(t).select("data")));
    const stillUsed = collectMediaPaths(keep);
    for (const rows of results.map(unwrap)) for (const row of rows) collectMediaPaths(row.data, stillUsed);
    await deleteMediaFiles([...paths].filter((p) => !stillUsed.has(p)));
  } catch (err) {
    console.warn(`Couldn't clean up media for deleted ${label}`, err);
  }
}
