// The photo map's data: imported, allowlisted photos (scripts/photo-map),
// published as one GeoJSON file. Pure helpers, tested without a browser.
//
// File format (public/photo-map/photos.geojson):
//
//   { "type": "FeatureCollection",
//     "meta": { "version": 1, "imageBase": "/photo-map/img/", "thumbBase": "/photo-map/thumb/", "ext": "webp" },
//     "features": [
//       { "type": "Feature",
//         "geometry": { "type": "Point", "coordinates": [103.82, 1.35] },   // rounded to 2 dp at import
//         "properties": { "id": "8f0c…", "takenAt": "2025-04-23", "placeName": "Singapore",
//                         "source": "Google Photos", "blogId": "…", "caption": "…" } } ] }
//
// `source`, `blogId` and `caption` are optional.
//
// Dates only, never times. Image URLs are built from the id (imageBase +
// id + "." + ext); a feature may instead carry its own `imageUrl` /
// `thumbnailUrl` (the dev sample data does).

/**
 * @typedef {object} PhotoPoint
 * @property {string} id
 * @property {string} imageUrl
 * @property {string} thumbnailUrl
 * @property {number} lat
 * @property {number} lng
 * @property {string} takenAt - "YYYY-MM-DD"
 * @property {string} placeName
 * @property {string} [caption]
 * @property {string} [source] - where it came from, e.g. "Google Photos", "NAS"
 * @property {string} [blogId] - a post it's tied to by the import config
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_META = { imageBase: "/photo-map/img/", thumbBase: "/photo-map/thumb/", ext: "webp" };

/** Whether the import wrote 480 and 960px copies beside each image (meta.widths, from the import). */
const hasCopies = (meta) => Array.isArray(meta.widths) && meta.widths.includes(480) && meta.widths.includes(960);

const isLat = (v) => Number.isFinite(v) && v >= -90 && v <= 90;
const isLng = (v) => Number.isFinite(v) && v >= -180 && v <= 180;

/**
 * Valid photos from a photo-map collection, newest day first. Malformed
 * features (bad id, date or position, duplicate id) are skipped, not fatal.
 * @returns {PhotoPoint[]}
 */
export function parsePhotoCollection(collection) {
  if (collection?.type !== "FeatureCollection" || !Array.isArray(collection.features)) {
    throw new Error("Not a photo map file (expected a GeoJSON FeatureCollection).");
  }
  const meta = { ...DEFAULT_META, ...(collection.meta ?? {}) };
  const seen = new Set();
  const photos = [];
  for (const feature of collection.features) {
    const p = feature?.properties ?? {};
    const [lng, lat] = feature?.geometry?.type === "Point" ? feature.geometry.coordinates ?? [] : [];
    const id = typeof p.id === "string" ? p.id : "";
    if (!id || seen.has(id) || !DATE_RE.test(p.takenAt ?? "") || !isLat(lat) || !isLng(lng)) continue;
    seen.add(id);
    const ownImage = typeof p.imageUrl === "string";
    photos.push({
      id,
      imageUrl: ownImage ? p.imageUrl : `${meta.imageBase}${id}.${meta.ext}`,
      // The import's smaller copies beside the image, when its meta says they exist.
      ...(!ownImage && hasCopies(meta) && {
        webCopies: { w480: `${meta.imageBase}${id}.w480.${meta.ext}`, w960: `${meta.imageBase}${id}.w960.${meta.ext}` },
      }),
      thumbnailUrl: typeof p.thumbnailUrl === "string" ? p.thumbnailUrl : `${meta.thumbBase}${id}.${meta.ext}`,
      lat,
      lng,
      takenAt: p.takenAt,
      placeName: typeof p.placeName === "string" ? p.placeName : "",
      ...(typeof p.caption === "string" && p.caption ? { caption: p.caption } : {}),
      // Where it came from ("Google Photos", "NAS"…) and a post it's tied to (import config).
      ...(typeof p.source === "string" && p.source ? { source: p.source } : {}),
      ...(typeof p.blogId === "string" && p.blogId ? { blogId: p.blogId } : {}),
    });
  }
  // Newest day first; within a day, file order (the import keeps capture order).
  return photos
    .map((photo, i) => ({ photo, i }))
    .sort((a, b) => (a.photo.takenAt === b.photo.takenAt ? a.i - b.i : a.photo.takenAt < b.photo.takenAt ? 1 : -1))
    .map(({ photo }) => photo);
}

/**
 * Lean GeoJSON for the map's heatmap/dot source: only the photo's index in
 * `photos` and its day, so 30,000 points stay light in the map's worker.
 */
export function photoSourceData(photos) {
  return {
    type: "FeatureCollection",
    features: photos.map((photo, i) => ({
      type: "Feature",
      properties: { i, d: photo.takenAt },
      geometry: { type: "Point", coordinates: [photo.lng, photo.lat] },
    })),
  };
}

/** Photos grouped by day, and the days newest first. */
export function groupByDate(photos) {
  const byDate = new Map();
  for (const photo of photos) {
    if (!byDate.has(photo.takenAt)) byDate.set(photo.takenAt, []);
    byDate.get(photo.takenAt).push(photo);
  }
  return { byDate, dates: [...byDate.keys()].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "23 Apr 2025" from "2025-04-23" (no Date parsing, so no time-zone shifts). */
export function formatPhotoDate(day) {
  if (!DATE_RE.test(day ?? "")) return "";
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/**
 * Bounding box of some photos as [[west, south], [east, north]], or null.
 * Spans crossing the antimeridian take the narrower way round.
 */
export function photoBounds(photos) {
  if (!photos.length) return null;
  let south = 90;
  let north = -90;
  const lngs = [];
  for (const p of photos) {
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
    lngs.push(p.lng);
  }
  lngs.sort((a, b) => a - b);
  // The widest gap between neighbouring longitudes is where the box doesn't go.
  let gap = 360 - (lngs[lngs.length - 1] - lngs[0]);
  let west = lngs[0];
  let east = lngs[lngs.length - 1];
  for (let i = 1; i < lngs.length; i += 1) {
    const g = lngs[i] - lngs[i - 1];
    if (g > gap) {
      gap = g;
      west = lngs[i];
      east = lngs[i - 1] + 360;
    }
  }
  return [
    [west, south],
    [east, north],
  ];
}

export const UNNAMED_PLACE = "Unnamed place";

// Typed-array sort: numeric without a comparator, several times faster on
// the tens of thousands of values a big place has.
const median = (values) => {
  const sorted = Float64Array.from(values).sort();
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * Photos grouped by place name, busiest first (then A–Z): each place's
 * count, a representative point (the median position, so one far-off photo
 * doesn't drag it into the sea), and its newest photo as the cover.
 * `photos` are newest first (parsePhotoCollection), so the first one seen
 * is the cover.
 * @returns {{ name: string, count: number, lat: number, lng: number, cover: PhotoPoint, photos: PhotoPoint[] }[]}
 */
export function groupPlaces(photos) {
  const byName = new Map();
  for (const photo of photos) {
    const name = photo.placeName || UNNAMED_PLACE;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(photo);
  }
  return [...byName.entries()]
    .map(([name, list]) => ({
      name,
      count: list.length,
      lat: median(list.map((p) => p.lat)),
      lng: median(list.map((p) => p.lng)),
      cover: list[0],
      photos: list,
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** "1 item", "23,030 items". */
export const formatItemCount = (n) => `${new Intl.NumberFormat("en").format(n)} item${n === 1 ? "" : "s"}`;

/** How far a photo may be from a post's location to count as from that post. */
const POST_MATCH_KM = 50;

const toRad = (d) => (d * Math.PI) / 180;
function kmBetween(a, b) {
  const h =
    Math.sin(toRad(b.lat - a.lat) / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The published post a photo map photo belongs to, if any: the photo's day
 * falls within the post's dates and it was taken within POST_MATCH_KM of
 * the post's location; the nearest such post wins. A `blogId` set at
 * import (a config rule) always wins, if that post is published.
 * @param {PhotoPoint & { blogId?: string }} photo
 * @param {{ id: string, status?: string, startDate?: string, endDate?: ?string, location?: {lat:?number,lng:?number} }[]} posts
 * @returns {?string} post id
 */
export function postForPhoto(photo, posts) {
  const published = posts.filter((p) => p.status === "published");
  if (photo.blogId) return published.some((p) => p.id === photo.blogId) ? photo.blogId : null;
  let best = null;
  let bestKm = POST_MATCH_KM;
  for (const post of published) {
    const start = post.startDate?.slice(0, 10);
    const end = (post.endDate || post.startDate)?.slice(0, 10);
    if (!start || photo.takenAt < start || photo.takenAt > end) continue;
    const { lat, lng } = post.location ?? {};
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const km = kmBetween(photo, { lat, lng });
    if (km <= bestKm) {
      best = post.id;
      bestKm = km;
    }
  }
  return best;
}

/** Centre of a bounds box, longitude wrapped to [-180, 180). */
export function boundsCenter([[west, south], [east, north]]) {
  const lng = (west + east) / 2;
  return { lat: (south + north) / 2, lng: ((((lng + 180) % 360) + 360) % 360) - 180 };
}
