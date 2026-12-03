// Privacy rules for the photo map import.
//
// 1. Hidden zones (e.g. around home) are checked against each photo's
//    ORIGINAL coordinates, before anything is rounded. A photo inside one
//    is never published.
// 2. Survivors are rounded to 2 decimal places (~1.1 km).
// 3. The rounded point is checked against the zones again, so rounding can
//    never move a published point into a zone.
// No offset or jitter is added here; nothing published is derived from the
// true position except the rounded value.

export const PUBLIC_DECIMALS = 2;
export const MIN_ZONE_RADIUS_KM = 1;

const EARTH_RADIUS_KM = 6371.0088;
const rad = (deg) => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The first hidden zone containing `point` (edge included), or null. */
export function zoneContaining(point, zones) {
  return zones.find((zone) => haversineKm(point, zone) <= zone.radiusKm) ?? null;
}

/** Rounds to `decimals` places (half away from zero), never "-0". */
export function roundCoord(value, decimals = PUBLIC_DECIMALS) {
  const f = 10 ** decimals;
  const r = (Math.sign(value) * Math.round(Math.abs(value) * f)) / f;
  return r === 0 ? 0 : r;
}

/**
 * Where a photo may be shown publicly, or why it may not.
 * @param {{lat:number,lng:number}} original - the photo's true position
 * @param {{name:string,lat:number,lng:number,radiusKm:number}[]} zones
 * @returns {{ ok: true, lat: number, lng: number } | { ok: false, reason: "hidden-zone", zone: string }}
 */
export function publicPosition(original, zones) {
  const before = zoneContaining(original, zones);
  if (before) return { ok: false, reason: "hidden-zone", zone: before.name };
  const rounded = { lat: roundCoord(original.lat), lng: roundCoord(original.lng) };
  const after = zoneContaining(rounded, zones);
  if (after) return { ok: false, reason: "hidden-zone", zone: after.name };
  return { ok: true, ...rounded };
}
