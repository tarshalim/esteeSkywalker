// The globe's Grid mode, kept free of React and the DOM so it can be unit
// tested (photoTiles.test.js). PhotoGrid.jsx renders it.

const MONTH = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" });

/** Milliseconds for a photo's timestamp, or NaN when it has none. */
function timeOf(item) {
  if (!item?.timestamp) return NaN;
  return Date.parse(item.timestamp);
}

/**
 * Newest first, grouped under a month heading ("December 2026"). Photos with
 * no usable date go last, under "Undated". Ties keep their incoming order.
 * @param {object[]} items - normalized media (lib/media collectMedia)
 * @returns {{ key: string, label: string, items: object[] }[]}
 */
export function groupByMonth(items) {
  const dated = [];
  const undated = [];
  items.forEach((item, index) => {
    const t = timeOf(item);
    (Number.isFinite(t) ? dated : undated).push({ item, t, index });
  });
  dated.sort((a, b) => b.t - a.t || a.index - b.index);

  const groups = [];
  for (const { item, t } of dated) {
    const d = new Date(t);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, label: MONTH.format(d), items: [item] });
  }
  if (undated.length > 0) groups.push({ key: "undated", label: "Undated", items: undated.map((u) => u.item) });
  return groups;
}

/**
 * What a grid tile loads: the smallest copy there is, never the original
 * when a smaller one exists.
 *
 * - `webCopies` ({ w480, w960 }): the web copies, once they exist. 480 is the
 *   tile, 960 covers 2x screens.
 * - else the stored thumbnail (`thumbUrl`, a video's poster frame);
 * - else, for an image, the image itself (there is nothing smaller).
 *
 * A video with no poster returns `src: null`: the tile shows a placeholder
 * rather than downloading the clip.
 * @returns {{ src: ?string, srcSet?: string }}
 */
export function gridImage(item) {
  const copies = item?.webCopies;
  if (copies?.w480) {
    return copies.w960 ? { src: copies.w480, srcSet: `${copies.w480} 480w, ${copies.w960} 960w` } : { src: copies.w480 };
  }
  if (item?.thumbUrl && (item.type !== "video" || item.thumbUrl !== item.url)) return { src: item.thumbUrl };
  if (item?.type === "video") return { src: null };
  return { src: item?.url ?? null };
}

/** The trip a photo belongs to: its own, else its story's. */
export function tripIdOf(item, blogsById) {
  return item.tripId ?? (item.blogId ? blogsById.get(item.blogId)?.tripId ?? null : null);
}

/**
 * The trips that have photos in `items`, newest first, plus `chosen` (so a
 * selected trip stays listed and can be cleared).
 */
export function tripsWithPhotos(items, trips, blogsById, chosen = "") {
  const ids = new Set(items.map((item) => tripIdOf(item, blogsById)).filter(Boolean));
  if (chosen) ids.add(chosen);
  return trips
    .filter((t) => ids.has(t.id))
    .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""));
}
