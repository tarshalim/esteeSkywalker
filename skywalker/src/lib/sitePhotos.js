// The site's own photos (gallery uploads and every photo in a published
// post) as photo map points, so /globe shows them together with the photos
// published by the import script (lib/photoMap).
//
// A photo without GPS of its own takes its post's place, then the post's
// trip stop, the trip's home pin, then the post's pin; its date falls back
// to the post's. Positions are rounded like everything else that's public.
// The same file used twice (a cover that's also in the canvas, a gallery
// upload that's also in a post) counts once; a gallery upload wins.

import { BLOCK_KIND } from "./blocks";
import { ELEMENT_KIND } from "./canvasElements";
import { hasCoords, roundPublicCoord } from "./geo";
import { mediaSourceOf, mediaTypeOf, readMediaMeta } from "./mediaMeta";
import { photoArea, publicPhoto } from "./photoPlace";
import { detailsShownFor } from "./photoDetails";

const DATE_RE = /^\d{4}-\d{2}-\d{2}/;
// Only real uploads: remote files, or data/blob URLs in the local mock mode.
// The app's own artwork (paths like /scrapbook/…) is never a photo.
const PHOTO_URL = /^(https?:|data:image\/|blob:)/i;

/** Every photo URL in a post, with its canvas metadata when it has some. */
function postPhotos(post) {
  const found = [];
  const add = (src, meta = null) => {
    if (typeof src === "string" && PHOTO_URL.test(src)) found.push({ src, meta });
  };
  add(post.coverImage);
  for (const block of post.blocks ?? []) if (block?.kind === BLOCK_KIND.IMAGE) add(block.src);
  for (const el of post.canvas?.elements ?? []) {
    if (el?.kind === ELEMENT_KIND.COLLAGE) {
      for (const item of el.collage?.items ?? []) add(item?.src);
    } else if (mediaTypeOf(el) === "image") {
      add(mediaSourceOf(el), readMediaMeta(el));
    }
  }
  return found;
}

const dayOf = (value) => (typeof value === "string" && DATE_RE.test(value) ? value.slice(0, 10) : null);

/**
 * @param {{ galleryItems?: object[], blogs?: object[], pins?: object[], trips?: object[] }} data
 * @returns {import("./photoMap").PhotoPoint[]}
 */
export function sitePhotoPoints({ galleryItems = [], blogs = [], pins = [], trips = [] }) {
  const pinsById = new Map(pins.map((p) => [p.id, p]));
  const tripsById = new Map(trips.map((t) => [t.id, t]));
  const published = blogs.filter((b) => b.status === "published");
  const postsById = new Map(published.map((b) => [b.id, b]));

  /** Where a post happened: its own spot, else its stop, its trip's pin, its pin. */
  const postPoint = (post) => {
    if (!post) return null;
    if (hasCoords(post.location)) return post.location;
    const trip = tripsById.get(post.tripId);
    const stop = trip?.stops?.find((s) => s.id === post.stopId);
    if (hasCoords(stop)) return stop;
    const tripPin = pinsById.get(trip?.locationId);
    if (hasCoords(tripPin)) return tripPin;
    const pin = pinsById.get(post.pinId);
    return hasCoords(pin) ? pin : null;
  };
  const tripPoint = (tripId) => {
    const trip = tripsById.get(tripId);
    const stop = trip?.stops?.find(hasCoords);
    return stop ?? (hasCoords(pinsById.get(trip?.locationId)) ? pinsById.get(trip.locationId) : null);
  };
  // Area-level only (lib/photoPlace): the post's or its pin's city, else
  // the country. Never the waypoint name, which can be a park or a street.
  const postPlace = (post) => post?.city || pinsById.get(post?.pinId)?.city || post?.countryName || "";
  const postDay = (post) => dayOf(post?.startDate) ?? dayOf(post?.postDate) ?? dayOf(post?.date);

  const seen = new Set();
  const points = [];
  const push = ({ id, url, point, day, placeName, source, blogId, caption, details }) => {
    if (!url || seen.has(url) || !hasCoords(point) || !day) return;
    seen.add(url);
    points.push({
      id,
      imageUrl: url,
      thumbnailUrl: url,
      lat: roundPublicCoord(point.lat),
      lng: roundPublicCoord(point.lng),
      takenAt: day,
      placeName,
      source,
      ...(blogId ? { blogId } : {}),
      ...(caption ? { caption } : {}),
      // Camera and time, only once the database allows them (lib/photoDetails).
      ...(details ? { details } : {}),
    });
  };

  // Gallery uploads first: they carry their own GPS and date.
  for (const item of galleryItems) {
    if ((item.type ?? "image") !== "image" || !PHOTO_URL.test(item.url ?? "")) continue;
    const post = postsById.get(item.blogId);
    push({
      id: `site:${item.id}`,
      url: item.url,
      point: hasCoords(item) ? item : postPoint(post) ?? tripPoint(item.tripId) ?? pinsById.get(item.pinId),
      day: dayOf(item.timestamp) ?? postDay(post),
      placeName: photoArea(publicPhoto(item, { pinsById, postsById })) || postPlace(post),
      source: post ? "Blog post" : "Gallery upload",
      blogId: post?.id,
      caption: item.caption,
      details: detailsShownFor({ galleryItemId: item.id }, item),
    });
  }

  for (const post of published) {
    postPhotos(post).forEach(({ src, meta }, i) => {
      push({
        id: `site:${post.id}:${i}`,
        url: src,
        point: meta && hasCoords(meta) ? meta : postPoint(post),
        day: dayOf(meta?.dateTaken) ?? postDay(post),
        placeName: postPlace(post),
        source: "Blog post",
        blogId: post.id,
        details: detailsShownFor({ blogId: post.id, src: meta?.src }, meta),
      });
    });
  }
  return points;
}

/**
 * The photo map's single dataset: imported photos plus the site's, newest
 * day first. Ids are distinct by construction (imported: uuid; site:
 * "site:…"), and a photo appearing in both is skipped at import time
 * (scripts/photo-map, "already on the site").
 */
export function mergePhotoSets(imported, site) {
  const all = [...imported, ...site];
  const ids = new Set();
  return all
    .filter((p) => !ids.has(p.id) && ids.add(p.id))
    .map((photo, i) => ({ photo, i }))
    .sort((a, b) => (a.photo.takenAt === b.photo.takenAt ? a.i - b.i : a.photo.takenAt < b.photo.takenAt ? 1 : -1))
    .map(({ photo }) => photo);
}
