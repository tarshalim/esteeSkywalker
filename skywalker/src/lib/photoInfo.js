// What the photo viewer's Info panel shows: a title, the post it belongs to,
// date, place, a small map, source, and caption/tags when there are any.
// Time taken and camera only from photo.details, which holds them only once
// the photo's trip has ended (lib/photoDetails). Never lens, file size or
// faces. Pure formatting, so it's tested without a browser.

import { formatDate } from "./dateFilters";
import { roundPublicCoord } from "./geo";
import { areaLabel, photoArea } from "./photoPlace";

/**
 * @param {import("../types/hierarchy").GalleryItem & { blog?: {id?:string,title?:string}, source?:string }} photo
 * @returns {{
 *   title: string,
 *   blogId: ?string,
 *   date: ?string,
 *   place: string,
 *   point: ?{lat:number,lng:number},
 *   source: string,
 *   caption: string,
 *   tags: string[],
 *   time: ?string,
 *   camera: string,
 * }}
 */
export function photoDetails(photo) {
  // City/area and country only, never free text (lib/photoPlace).
  const area = photoArea(photo);
  const place = areaLabel(area, photo.countryName);
  // Only the published, rounded position (2 dp ≈ 1 km), whatever the item carries.
  const lat = roundPublicCoord(photo.lat);
  const lng = roundPublicCoord(photo.lng);
  return {
    title: photo.blog?.title?.trim() || area || (photo.type === "video" ? "Video" : "Photo"),
    blogId: photo.blog?.id ?? photo.blogId ?? null,
    date: photo.timestamp ? formatDate(photo.timestamp, "long") : null,
    place,
    point: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null,
    // Photo map photos carry where they were imported from ("Google Photos",
    // "NAS"…); everything else was uploaded through the site.
    source: photo.source || "Uploaded to Skywalker",
    caption: typeof photo.caption === "string" ? photo.caption.trim() : "",
    tags: Array.isArray(photo.tags) ? photo.tags.filter(Boolean) : [],
    time: typeof photo.details?.timeTaken === "string" && photo.details.timeTaken ? photo.details.timeTaken : null,
    camera: typeof photo.details?.camera === "string" ? photo.details.camera.trim() : "",
  };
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
  const place = (photoArea(photo) || "photo")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "photo";
  const day = typeof photo.timestamp === "string" ? photo.timestamp.slice(0, 10) : "";
  return `${place}${/^\d{4}-\d{2}-\d{2}$/.test(day) ? `-${day}` : ""}.${ext}`;
}
