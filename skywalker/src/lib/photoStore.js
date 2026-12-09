import { makeId } from "./storage";
import { createCollection } from "./collection";
import { notifyDataChanged } from "./liveSync";
import { dateYear } from "./dateFilters";
import { MOCK_KEYS } from "./mockCascades";
import { roundPublicCoord } from "./geo";
import { getPins } from "./pinStore";
import { publicPhoto } from "./photoPlace";
import { fetchPhotoDetails, mergeGalleryDetails } from "./photoDetails";

// Gallery API (photos and videos): Supabase `gallery_items` table when
// configured, otherwise a localStorage mock. Every function returns a Promise
// so callers (Gallery, GlobeExplorer) don't care which backend is active.
//
// An item can sit standalone in a trip's gallery (`tripId`), be attached to
// one of the trip's posts (`blogId` — the trip follows from the post), or be
// unfiled. On Supabase a trigger derives `pinId` (the location) from the trip
// or post when there is one; otherwise it keeps the `location_id` written
// here, so an item filed at a location but "not part of a trip" stays there.

/** @typedef {import("../types/hierarchy").GalleryItem} GalleryItem */

const photos = createCollection({
  table: "gallery_items",
  storageKey: MOCK_KEYS.photos,
  toRow: (item) => ({ trip_id: item.tripId ?? null, blog_id: item.blogId ?? null, location_id: item.pinId ?? null }),
});

/**
 * Every gallery item, ready to show: its place is area-level only (city,
 * else country; lib/photoPlace), never the free-text Location typed at
 * upload. Pins are read for the city of items saved before `city` existed.
 * @returns {Promise<GalleryItem[]>}
 */
export async function getPhotos() {
  const [items, pins, details] = await Promise.all([photos.list(), getPins().catch(() => []), fetchPhotoDetails()]);
  const pinsById = new Map(pins.map((p) => [p.id, p]));
  // With the camera and time this visitor may see (lib/photoDetails).
  return items.map((item) => publicPhoto(mergeGalleryDetails(item, details), { pinsById }));
}

/**
 * @param {Partial<GalleryItem> & { url: string, timestamp: string }} input
 *   `pinId` is the trip's location; pass it so the local mock places the item
 *   like the database trigger would.
 * @returns {Promise<GalleryItem>}
 */
export async function createPhoto({
  type = "image",
  url,
  thumbUrl,
  lat = null,
  lng = null,
  countryCode = "",
  countryName = "",
  continent = "",
  locationName = "",
  city = "",
  timestamp,
  timeTaken = null,
  camera = null,
  locationSource = "manual",
  width = null,
  height = null,
  fileSize = null,
  tripId = null,
  blogId = null,
  pinId = null,
  caption = "",
  tags = [],
}) {
  const created = await photos.insert({
    id: makeId("photo"),
    type,
    url,
    thumbUrl: thumbUrl || url,
    // A photo's GPS is stored only to ~1 km (geo.roundPublicCoord), never exactly.
    lat: roundPublicCoord(lat),
    lng: roundPublicCoord(lng),
    countryCode,
    countryName,
    continent,
    locationName,
    // Area-level place shown publicly (lib/photoPlace); locationName is the uploader's own label.
    city,
    timestamp,
    year: dateYear(timestamp),
    timeTaken,
    camera,
    locationSource,
    width,
    height,
    fileSize,
    tripId,
    blogId,
    pinId,
    caption,
    tags,
  });
  notifyDataChanged("gallery_items");
  // Shown straight away in the grid: same area-level place as getPhotos.
  return publicPhoto(created);
}
