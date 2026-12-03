// Plans the rounding of coordinates already stored in the database, with
// the same rules as the photo map import (lib/privacy): hidden zones are
// checked on the stored (exact) point and on the rounded one; rows inside
// a zone are NOT changed automatically, they're listed for you to decide.

import { haversineKm, roundCoord, zoneContaining } from "../../photo-map/lib/privacy.mjs";

/**
 * Every stored point, flattened. Pins keep lat/lng both as columns and in
 * `data`; posts keep them in data.location; trip stops as columns; gallery
 * items in data.
 * @returns {{ table: string, id: string, label: string, lat: number, lng: number }[]}
 */
export function collectPoints({ locations = [], blogs = [], tripStops = [], galleryItems = [] }) {
  const ok = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng);
  const points = [];
  for (const r of locations) if (ok(r.lat, r.lng)) points.push({ table: "locations", id: r.id, label: r.name || r.data?.title || r.id, lat: r.lat, lng: r.lng });
  for (const r of blogs) {
    const loc = r.data?.location;
    if (ok(loc?.lat, loc?.lng)) points.push({ table: "blogs", id: r.id, label: `${r.data?.title || r.id}${r.status === "published" ? "" : " (draft)"}`, lat: loc.lat, lng: loc.lng });
  }
  for (const r of tripStops) if (ok(r.latitude, r.longitude)) points.push({ table: "trip_stops", id: r.id, label: r.location_name || r.id, lat: r.latitude, lng: r.longitude });
  for (const r of galleryItems) if (ok(r.data?.lat, r.data?.lng)) points.push({ table: "gallery_items", id: r.id, label: r.data?.locationName || r.id, lat: r.data.lat, lng: r.data.lng });
  return points;
}

/**
 * What would happen to each point:
 *   "unchanged" - already at 2 decimals;
 *   "round"     - will be rounded (shiftM: how far it moves);
 *   "in-zone"   - inside a hidden zone before or after rounding: left
 *                 alone and listed for a decision.
 * @returns {(object & { status: string, newLat?: number, newLng?: number, shiftM?: number, zone?: string })[]}
 */
export function planRounding(points, zones) {
  return points.map((p) => {
    const newLat = roundCoord(p.lat);
    const newLng = roundCoord(p.lng);
    const zone = zoneContaining(p, zones) ?? zoneContaining({ lat: newLat, lng: newLng }, zones);
    if (zone) return { ...p, status: "in-zone", zone: zone.name };
    if (newLat === p.lat && newLng === p.lng) return { ...p, status: "unchanged", shiftM: 0 };
    return { ...p, status: "round", newLat, newLng, shiftM: Math.round(haversineKm(p, { lat: newLat, lng: newLng }) * 1000) };
  });
}

/** Preview lines: never coordinates, only what moves and how far. */
export function formatPlan(plan) {
  const lines = plan.map((p) => {
    const what = p.status === "round" ? `moves ${p.shiftM} m` : p.status === "in-zone" ? `INSIDE "${p.zone}": not changed, needs your decision` : "already rounded";
    return `${p.table.padEnd(13)} ${String(p.label).slice(0, 40).padEnd(40)} ${what}`;
  });
  const counts = { round: 0, unchanged: 0, "in-zone": 0 };
  for (const p of plan) counts[p.status] += 1;
  const maxShift = Math.max(0, ...plan.filter((p) => p.status === "round").map((p) => p.shiftM));
  lines.push("", `To round: ${counts.round} (largest move ${maxShift} m) · already rounded: ${counts.unchanged} · inside a hidden zone: ${counts["in-zone"]}`);
  return lines.join("\n");
}
