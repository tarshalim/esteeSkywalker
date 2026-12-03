// Layout for the photo map's grid: one small date row per day, then that
// day's photos in rows of COLUMNS square tiles. Rows have known heights, so
// only the ones on screen are rendered (30,000 photos never mount at once).
// Pure, so it's tested without a browser.

export const COLUMNS = 4;
export const GAP = 3; // px between tiles, like a phone photo grid
export const DATE_ROW_HEIGHT = 40;

/**
 * @param {string[]} dates - newest first
 * @param {Map<string, object[]>} byDate
 * @param {number} width - the grid's width in px
 * @returns {{ rows: object[], height: number, tile: number }}
 *   rows: { kind: "date", date, top, height } | { kind: "photos", date, photos, top, height }
 */
export function buildGridRows(dates, byDate, width) {
  const tile = Math.max((width - GAP * (COLUMNS - 1)) / COLUMNS, 1);
  const rows = [];
  let top = 0;
  for (const date of dates) {
    rows.push({ kind: "date", date, top, height: DATE_ROW_HEIGHT });
    top += DATE_ROW_HEIGHT;
    const photos = byDate.get(date) ?? [];
    for (let i = 0; i < photos.length; i += COLUMNS) {
      rows.push({ kind: "photos", date, photos: photos.slice(i, i + COLUMNS), top, height: tile + GAP });
      top += tile + GAP;
    }
  }
  return { rows, height: top, tile };
}

/** Index of the row at `y` (binary search; rows are in top order). */
export function rowIndexAt(rows, y) {
  let lo = 0;
  let hi = rows.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (rows[mid].top <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The rows overlapping [scrollTop, scrollTop + viewport], plus `overscan` px either side. */
export function visibleRange(rows, scrollTop, viewport, overscan = 400) {
  if (!rows.length) return [0, -1];
  return [rowIndexAt(rows, Math.max(0, scrollTop - overscan)), rowIndexAt(rows, scrollTop + viewport + overscan)];
}

/**
 * Where to scroll so a day (and, if given, one of its photos) is in view:
 * the day's date row at the top, unless the photo's row would then be below
 * the fold, in which case that row sits just under a date-row's height.
 * @returns {?number}
 */
export function scrollTopFor(rows, date, photoId = null, viewport = Infinity) {
  const dateRow = rows.find((r) => r.kind === "date" && r.date === date);
  if (!dateRow) return null;
  if (!photoId) return dateRow.top;
  const photoRow = rows.find((r) => r.kind === "photos" && r.date === date && r.photos.some((p) => p.id === photoId));
  if (!photoRow || photoRow.top + photoRow.height <= dateRow.top + viewport) return dateRow.top;
  return Math.max(dateRow.top, photoRow.top - DATE_ROW_HEIGHT);
}
