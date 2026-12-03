// Download, "Save to Photos" and EXIF reading for one gallery item, used by
// the photo viewer. Files come from another origin (Supabase storage), where
// <a download> is ignored, so they're fetched as a Blob first; the last one
// is kept so Info + Download + Save don't fetch the same file three times.

import exifr from "exifr/dist/lite.esm.js";
import { isDirectVideo } from "./media";
import { downloadFileName } from "./photoInfo";

let cached = { url: null, blob: null };

/** The item's original file, fetched once. */
export async function fetchMediaBlob(url) {
  if (cached.url === url && cached.blob) return cached.blob;
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const blob = await res.blob();
  cached = { url, blob };
  return blob;
}

/** A file the browser can save: photos, and videos hosted here (not YouTube/Vimeo embeds). */
export const isSavable = (photo) => Boolean(photo?.url) && (photo.type !== "video" || isDirectVideo(photo.url));

/** Saves the original file to the device's downloads. */
export async function downloadMedia(photo) {
  try {
    const blob = await fetchMediaBlob(photo.url);
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = downloadFileName(photo, blob.type);
    document.body.append(a);
    a.click();
    a.remove();
    // Give the download a moment to start before freeing the Blob.
    setTimeout(() => URL.revokeObjectURL(href), 10_000);
  } catch (err) {
    // CORS or network trouble: let the browser open it, where long-press /
    // right-click "Save" still works.
    console.error("Download failed, opening the file instead", err);
    window.open(photo.url, "_blank", "noopener");
  }
}

/**
 * Whether this browser can hand a file to the system share sheet, which is
 * how a web page saves to the photo library ("Save Image" on iOS, "Save to
 * device" / Photos on Android). Only offered on touch devices: on desktop,
 * Download does the job.
 */
export function canSaveToPhotos() {
  if (typeof navigator === "undefined" || !navigator.canShare) return false;
  if (!window.matchMedia?.("(pointer: coarse)").matches) return false;
  try {
    return navigator.canShare({ files: [new File([""], "photo.jpg", { type: "image/jpeg" })] });
  } catch {
    return false;
  }
}

/**
 * Opens the share sheet with the file. Resolves false if the user closed
 * the sheet, true once shared; throws on other failures.
 */
export async function saveToPhotos(photo) {
  const blob = await fetchMediaBlob(photo.url);
  const file = new File([blob], downloadFileName(photo, blob.type), { type: blob.type || "image/jpeg" });
  if (!navigator.canShare?.({ files: [file] })) throw new Error("This browser can't share this file.");
  try {
    await navigator.share({ files: [file] });
    return true;
  } catch (err) {
    if (err?.name === "AbortError") return false;
    throw err;
  }
}

/** The file's own EXIF (camera settings), or null if it has none or can't be read. */
export async function readMediaExif(photo) {
  if (photo?.type === "video" || !photo?.url) return null;
  try {
    return (await exifr.parse(await fetchMediaBlob(photo.url))) ?? null;
  } catch {
    return null;
  }
}
