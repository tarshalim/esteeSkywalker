// The place a photo or video shows publicly: never more precise than a
// city or area. Free text (a gallery upload's "Location" field, a post's
// waypoint name, a pin's or trip stop's name) can name a park, a street or
// a home, so it's never shown for a photo: not in the viewer, grid
// captions, alt text, search results or download names.
//
// Allowed, in order:
//   1. imported photo-map photos: their GeoNames place (a city or regional seat)
//   2. the item's own `city` (new uploads: the reverse-geocoded locality),
//      then its post's `city`, then its pin's `city`
//   3. otherwise the country alone.

const uniq = (parts) => parts.filter((p, i) => p && parts.indexOf(p) === i);
const clean = (s) => (typeof s === "string" ? s.trim() : "");

/** "Kyoto, Japan", "Japan" or "". */
export const areaLabel = (city, countryName) => uniq([clean(city), clean(countryName)]).join(", ");

/**
 * The area-level place of an item: its city, else its country, else "".
 * Items cleaned by publicPhoto (or imported with a GeoNames place) carry
 * `placeLevel: "area"`; anything else falls back to `city`/country only,
 * so an unexpected path can't surface free text.
 */
export function photoArea(item) {
  if (!item) return "";
  if (item.placeLevel === "area") return clean(item.locationName) || clean(item.countryName);
  return clean(item.city) || clean(item.countryName);
}

/**
 * A gallery item (or post media item) ready for display: `locationName`
 * replaced by its area (city, else country), `city` filled from the post
 * or pin when the item has none. The stored row is never written back.
 * @param {object} item
 * @param {{ pinsById?: Map<string, object>, postsById?: Map<string, object> }} [ctx]
 */
export function publicPhoto(item, { pinsById, postsById } = {}) {
  if (!item) return item;
  const city =
    clean(item.city) || clean(postsById?.get(item.blogId)?.city) || clean(pinsById?.get(item.pinId)?.city);
  return { ...item, city, locationName: city || clean(item.countryName), placeLevel: "area" };
}
