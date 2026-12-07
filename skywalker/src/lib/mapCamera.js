// The app's camera unit is `altitude`: globe radii above the surface, as
// seen through a 50° vertical-FOV reference camera (kept from the app's
// first globe, so saved views frame the same). Session cameras, country framing (geo.featureView), the
// picker's presets and every fly-to target use it. MapLibre speaks zoom
// levels instead; these convert between the two by matching what fills the
// screen, so each altitude keeps framing the view it always has.
//
// Close in, the match is the ground scale at the screen centre (a flat-map
// view: px per km ∝ 1/altitude). Far out it's the globe's apparent size
// (∝ 1/sqrt(d² − 1), d = 1 + altitude). The two are blended between
// BLEND_FROM and BLEND_TO so zoom stays smooth and monotonic.

const TILE_SIZE = 512; // MapLibre world size at zoom 0, in px
const REFERENCE_TAN_HALF_FOV = Math.tan((50 / 2) * (Math.PI / 180));
const BLEND_FROM = 0.6;
const BLEND_TO = 1.5;
export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 19;
// Breathing room around the whole globe when it must fit the stage.
const FIT_MARGIN = 1.12;

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Effective camera distance for the screen-fill match (see header). */
function effectiveDistance(altitude) {
  const near = altitude;
  const far = Math.sqrt(altitude * altitude + 2 * altitude);
  if (altitude <= BLEND_FROM) return near;
  if (altitude >= BLEND_TO) return far;
  // Geometric blend: both curves are positive and increasing, so is this.
  const t = (altitude - BLEND_FROM) / (BLEND_TO - BLEND_FROM);
  return Math.exp(Math.log(near) * (1 - t) + Math.log(far) * t);
}

/**
 * @param {number} altitude - globe radii above the surface (> 0)
 * @param {number} stageHeight - map height in CSS px
 * @returns {number} MapLibre zoom, clamped to [MIN_ZOOM, MAX_ZOOM]
 */
export function altitudeToZoom(altitude, stageHeight) {
  const a = Math.max(altitude, 1e-7);
  const h = Math.max(stageHeight, 1);
  return clamp(Math.log2((Math.PI * h) / (TILE_SIZE * REFERENCE_TAN_HALF_FOV * effectiveDistance(a))), MIN_ZOOM, MAX_ZOOM);
}

/**
 * Inverse of altitudeToZoom (bisection; the forward map is monotonic).
 * @returns {number} altitude in globe radii
 */
export function zoomToAltitude(zoom, stageHeight) {
  let lo = 1e-7;
  let hi = 100;
  // Higher altitude -> lower zoom.
  for (let i = 0; i < 80; i += 1) {
    const mid = Math.sqrt(lo * hi);
    if (altitudeToZoom(mid, stageHeight) > zoom) lo = mid;
    else hi = mid;
  }
  return Math.sqrt(lo * hi);
}

/**
 * Highest zoom at which the whole globe (plus margin) fits the stage's
 * narrower side; phones in portrait otherwise open with it spilling off the
 * sides.
 */
export function fitGlobeZoom(stageWidth, stageHeight) {
  const side = Math.max(Math.min(stageWidth, stageHeight), 1);
  // Globe diameter on screen ≈ world size / π.
  return clamp(Math.log2((Math.PI * side) / (TILE_SIZE * FIT_MARGIN)), MIN_ZOOM, MAX_ZOOM);
}

/** Wrap a longitude into [-180, 180). */
export const wrapLng = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;
