// What the photo viewer's Info panel shows: the details stored with the item
// at upload (date, time, place, camera, size) plus camera settings read from
// the file's own EXIF when it still has them. Pure formatting, so it's
// tested without a browser.

import { formatFileSize } from "./exif";
import { formatDate } from "./dateFilters";

/** "1/250 s", "0.5 s", "2 s" from an exposure time in seconds. */
export function formatExposure(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds >= 1) return `${Number(seconds.toFixed(1))} s`;
  const denominator = Math.round(1 / seconds);
  // Exact reciprocals read as fractions; odd values (0.3 s) as decimals.
  return Math.abs(1 / denominator - seconds) / seconds < 0.05 ? `1/${denominator} s` : `${Number(seconds.toFixed(2))} s`;
}

/**
 * Camera settings from an exifr parse result: lens, aperture, shutter, ISO,
 * focal length. Location fields are deliberately ignored here: the panel
 * shows the stored, rounded place instead (this is a public blog).
 * @returns {{label:string,value:string}[]}
 */
export function cameraSettingRows(exif) {
  if (!exif) return [];
  const rows = [];
  const lens = typeof exif.LensModel === "string" ? exif.LensModel.trim() : "";
  if (lens) rows.push({ label: "Lens", value: lens });
  const settings = [
    Number.isFinite(exif.FNumber) ? `ƒ/${Number(exif.FNumber.toFixed(1))}` : null,
    formatExposure(exif.ExposureTime),
    Number.isFinite(exif.ISO) ? `ISO ${exif.ISO}` : null,
    Number.isFinite(exif.FocalLength) ? `${Number(exif.FocalLength.toFixed(1))} mm` : null,
  ].filter(Boolean);
  if (settings.length) rows.push({ label: "Settings", value: settings.join(" · ") });
  if (exif.Flash != null && typeof exif.Flash === "string") rows.push({ label: "Flash", value: exif.Flash });
  return rows;
}

/** "4032 × 3024 · 12.2 MP". */
function dimensionsLabel(width, height) {
  if (!(width > 0 && height > 0)) return null;
  const mp = (width * height) / 1e6;
  return `${width} × ${height}${mp >= 0.1 ? ` · ${mp.toFixed(1)} MP` : ""}`;
}

/**
 * The stored details of a gallery item, in display order. Coordinates are
 * rounded to 2 decimals (≈1 km), matching what the blog publishes.
 * @param {import("../types/hierarchy").GalleryItem & { blog?: {title?:string} }} photo
 * @returns {{label:string,value:string}[]}
 */
export function storedInfoRows(photo) {
  const rows = [];
  const add = (label, value) => value && rows.push({ label, value: String(value) });
  add("Date", photo.timestamp ? formatDate(photo.timestamp, "long") : null);
  add("Time", photo.timeTaken);
  const place = [photo.locationName, photo.countryName].filter((p, i, all) => p && all.indexOf(p) === i).join(", ");
  add("Place", place);
  if (Number.isFinite(photo.lat) && Number.isFinite(photo.lng)) {
    const source = photo.locationSource === "exif" ? "from the photo's GPS" : "set by hand";
    add("Location", `${photo.lat.toFixed(2)}, ${photo.lng.toFixed(2)} (${source}, rounded)`);
  }
  // Photo map photos carry where they were imported from ("Google Photos",
  // "NAS"…); everything else was uploaded through the site.
  add("Source", photo.source || "Uploaded to Skywalker");
  add("Camera", photo.camera);
  add("Size", dimensionsLabel(photo.width, photo.height));
  add("File", formatFileSize(photo.fileSize));
  add("Type", photo.type === "video" ? "Video" : "Photo");
  add("Caption", photo.caption);
  add("Tags", photo.tags?.length ? photo.tags.join(", ") : null);
  add("Story", photo.blog?.title);
  return rows;
}

const EXTENSION_BY_TYPE = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

/**
 * "kyoto-2025-04-23.jpg": place and day, safe for any file system. The
 * extension follows the downloaded file's type, else the URL's.
 */
export function downloadFileName(photo, mimeType = "") {
  const fromUrl = /\.([a-z0-9]{2,5})(?:[?#]|$)/i.exec(photo.url ?? "")?.[1]?.toLowerCase();
  const ext = EXTENSION_BY_TYPE[mimeType.split(";")[0]] ?? fromUrl ?? (photo.type === "video" ? "mp4" : "jpg");
  const place = (photo.locationName || "photo")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "photo";
  const day = typeof photo.timestamp === "string" ? photo.timestamp.slice(0, 10) : "";
  return `${place}${/^\d{4}-\d{2}-\d{2}$/.test(day) ? `-${day}` : ""}.${ext}`;
}
