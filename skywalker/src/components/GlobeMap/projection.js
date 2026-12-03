import { angularDistanceDeg } from "../../lib/geo";
import { wrapLng } from "../../lib/mapCamera";

// Screen <-> globe helpers. MapLibre's unproject still answers for points
// off the sphere (space around a zoomed-out globe), and project still
// answers for points on its far side, so both round-trip to tell.

const ON_GLOBE_TOLERANCE_PX = 2;

/**
 * The globe coordinate under a point in the map's own pixels, or null when
 * the point is off the sphere.
 * @returns {?{lat:number,lng:number}}
 */
export function lngLatAtPoint(map, x, y) {
  const ll = map.unproject([x, y]);
  if (!Number.isFinite(ll.lat) || !Number.isFinite(ll.lng)) return null;
  const back = map.project(ll);
  if (Math.hypot(back.x - x, back.y - y) > ON_GLOBE_TOLERANCE_PX) return null;
  return { lat: ll.lat, lng: wrapLng(ll.lng) };
}

/**
 * Where a coordinate sits in the map's pixels, and whether it faces the
 * camera (false once it has turned to the far side of the globe).
 * @returns {{x:number,y:number,visible:boolean}}
 */
export function pointAtLngLat(map, lat, lng) {
  const p = map.project([lng, lat]);
  const ll = map.unproject(p);
  // A far-side point projects onto the near side; unprojecting gives that
  // near point back, far from where we started. A few pixels' worth of
  // degrees absorbs rounding at low zoom.
  const degPerPx = 360 / (512 * 2 ** map.getZoom());
  const tolerance = Math.max(0.05, degPerPx * 4);
  const visible = Number.isFinite(ll.lat) && angularDistanceDeg(lat, lng, ll.lat, ll.lng) <= tolerance;
  return { x: p.x, y: p.y, visible };
}
