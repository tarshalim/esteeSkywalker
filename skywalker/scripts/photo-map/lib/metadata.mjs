// Where and when a photo was taken: EXIF first, then Google Takeout's JSON
// sidecar for anything EXIF lacks. Only the DATE is kept (never the time);
// the full timestamp is used privately to order a day's photos.

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import exifr from "exifr";

const pad = (n) => String(n).padStart(2, "0");
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A plausible coordinate pair; 0,0 means "no fix" (some phones write it). */
export function validPosition(lat, lng) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

/**
 * Date taken from an exifr result: the camera's own wall-clock day. exifr
 * builds DateTimeOriginal as a local Date from that wall clock, so local
 * getters read it back unchanged (toISOString would shift it near midnight).
 * @returns {?{ date: string, sortKey: number }}
 */
export function dateFromExif(exif) {
  const raw = exif?.DateTimeOriginal ?? exif?.CreateDate ?? exif?.DateTimeDigitized;
  if (!(raw instanceof Date) || Number.isNaN(raw.getTime())) return null;
  const date = `${raw.getFullYear()}-${pad(raw.getMonth() + 1)}-${pad(raw.getDate())}`;
  // `time` (HH:MM) is only used locally to spot photos already on the site; never published.
  const time = `${pad(raw.getHours())}:${pad(raw.getMinutes())}`;
  return DATE_RE.test(date) && raw.getFullYear() > 1900 ? { date, time, sortKey: raw.getTime() } : null;
}

/**
 * Pixel size as displayed (EXIF orientation applied), as the site measures
 * uploads; null when the EXIF doesn't say.
 */
export function displaySizeFromExif(exif) {
  const w = exif?.ExifImageWidth ?? exif?.PixelXDimension ?? exif?.ImageWidth;
  const h = exif?.ExifImageHeight ?? exif?.PixelYDimension ?? exif?.ImageHeight;
  if (!(w > 0) || !(h > 0)) return null;
  // Orientations 5–8 turn the picture a quarter turn.
  const turned = Number(exif?.Orientation) >= 5 && Number(exif?.Orientation) <= 8;
  return turned ? { width: h, height: w } : { width: w, height: h };
}

export const positionFromExif = (exif) => validPosition(exif?.latitude, exif?.longitude);

/**
 * Takeout stores the time in UTC with no time zone. The local day is
 * estimated from the longitude (15° per hour), which is right for almost
 * every photo; without a position, the UTC day is used.
 */
export function localDateFromUtc(epochSeconds, lng = null) {
  if (!Number.isFinite(epochSeconds)) return null;
  const offsetHours = Number.isFinite(lng) ? Math.round(lng / 15) : 0;
  const d = new Date((epochSeconds + offsetHours * 3600) * 1000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Position and date from a Takeout sidecar's JSON. */
export function parseTakeout(json) {
  const geo = validPosition(json?.geoData?.latitude, json?.geoData?.longitude) ?? validPosition(json?.geoDataExif?.latitude, json?.geoDataExif?.longitude);
  const ts = Number(json?.photoTakenTime?.timestamp);
  const date = Number.isFinite(ts) && ts > 0 ? localDateFromUtc(ts, geo?.lng) : null;
  return { position: geo, date: date ? { date, sortKey: ts * 1000 } : null };
}

// Takeout cuts sidecar names to 51 characters including ".json".
const TAKEOUT_NAME_LIMIT = 46;

/**
 * Sidecar file names Takeout may have used for `fileName`, best first:
 * "IMG_1.jpg.json", "IMG_1.jpg.supplemental-metadata.json", the edited
 * copy "IMG_1(1).jpg" -> "IMG_1.jpg(1).json", and names truncated to 46
 * characters.
 */
export function takeoutSidecarNames(fileName) {
  // Stems: what comes before ".json".
  const stems = [`${fileName}.supplemental-metadata`, fileName];
  const dup = /^(.*)\((\d+)\)(\.[^.]+)$/.exec(fileName);
  if (dup) stems.push(`${dup[1]}${dup[3]}.supplemental-metadata(${dup[2]})`, `${dup[1]}${dup[3]}(${dup[2]})`);
  stems.push(fileName.replace(/\.[^.]+$/, ""));
  const names = stems.flatMap((stem) => [`${stem}.json`, `${stem.slice(0, TAKEOUT_NAME_LIMIT)}.json`]);
  return [...new Set(names)];
}

/** Whether a photo has a Google Takeout sidecar next to it (so it came from Google Photos). */
export function hasTakeoutSidecar(filePath, dirListing) {
  const lower = new Set(dirListing.map((n) => n.toLowerCase()));
  return takeoutSidecarNames(path.basename(filePath)).some((n) => lower.has(n.toLowerCase()));
}

/** The Takeout sidecar for a photo, parsed, or null. */
export async function readTakeoutSidecar(filePath, dirListing = null) {
  const dir = path.dirname(filePath);
  const listing = dirListing ?? (await readdir(dir).catch(() => []));
  const lower = new Map(listing.map((n) => [n.toLowerCase(), n]));
  for (const candidate of takeoutSidecarNames(path.basename(filePath))) {
    const found = lower.get(candidate.toLowerCase());
    if (!found) continue;
    try {
      return parseTakeout(JSON.parse(await readFile(path.join(dir, found), "utf8")));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Position and date for a photo file, EXIF first, Takeout for the gaps.
 * @returns {Promise<{ position: ?{lat,lng}, date: ?{date,time?,sortKey}, size: ?{width,height}, sources: string[] }>}
 */
export async function readPhotoFacts(filePath, dirListing = null) {
  let exif = null;
  try {
    // translateValues off: Orientation as its number (1–8), not a description.
    exif = await exifr.parse(filePath, { gps: true, tiff: true, exif: true, xmp: false, icc: false, iptc: false, translateValues: false });
  } catch {
    // No EXIF at all (screenshots, stripped files): Takeout may still know.
  }
  let position = positionFromExif(exif);
  let date = dateFromExif(exif);
  const sources = [];
  if (position) sources.push("exif-gps");
  if (date) sources.push("exif-date");
  if (!position || !date) {
    const takeout = await readTakeoutSidecar(filePath, dirListing);
    if (takeout) {
      if (!position && takeout.position) {
        position = takeout.position;
        sources.push("takeout-gps");
      }
      if (!date && takeout.date) {
        // Recompute the local day now the position is known.
        date = { ...takeout.date, date: localDateFromUtc(takeout.date.sortKey / 1000, position?.lng) };
        sources.push("takeout-date");
      }
    }
  }
  return { position, date, size: displaySizeFromExif(exif), sources };
}
