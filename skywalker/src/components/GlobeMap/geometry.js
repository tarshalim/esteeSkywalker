import { slerpLatLng } from "../../lib/geo";

/**
 * Great-circle route as [lng, lat] positions, longitudes unwrapped so a
 * route over the antimeridian stays continuous instead of crossing the
 * whole map.
 */
export function greatCircleCoords(from, to, segments = 64) {
  const coords = [];
  let prevLng = null;
  for (let i = 0; i <= segments; i += 1) {
    const { lat, lng } = slerpLatLng(from, to, i / segments);
    let x = lng;
    if (prevLng !== null) {
      while (x - prevLng > 180) x -= 360;
      while (x - prevLng < -180) x += 360;
    }
    coords.push([x, lat]);
    prevLng = x;
  }
  return coords;
}

/** Lat/lng grid every 15° (poles excluded), sampled every 5° so lines hug the globe. */
export function graticuleFeatures() {
  const range = (from, to, step) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
  const line = (coordinates) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates } });
  return [
    ...range(-180, 165, 15).map((lng) => line(range(-90, 90, 5).map((lat) => [lng, lat]))),
    ...range(-75, 75, 15).map((lat) => line(range(-180, 180, 5).map((lng) => [lng, lat]))),
  ];
}

/** [r, g, b, a] from "#rgb", "#rrggbb", "rgb(…)" or "rgba(…)". */
export function parseColor(color) {
  const s = String(color).trim();
  if (s.startsWith("#")) {
    const hex = s.length === 4 ? [...s.slice(1)].map((c) => c + c).join("") : s.slice(1);
    const n = parseInt(hex, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const parts = s.slice(s.indexOf("(") + 1, s.indexOf(")")).split(",").map((p) => Number(p.trim()));
  return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
}

const rgba = ([r, g, b, a]) => `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Number(a.toFixed(3))})`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const EDGE = 1e-4;

/**
 * A `line-gradient` expression for MapLibre: dashes of `dash` length with
 * `gap` between them (fractions of the whole line, like the old globe's
 * arcs), coloured from `fromColor` to `toColor` along the line and shifted
 * forward by `phase` (0..1 = one full line length) so they travel start to
 * end when animated.
 */
export function dashedGradient(fromColor, toColor, phase = 0, dash = 0.5, gap = 0.12) {
  const from = parseColor(fromColor);
  const to = parseColor(toColor);
  const period = dash + gap;
  const colorAt = (p) => mix(from, to, p);
  const clear = (p) => [...colorAt(p).slice(0, 3), 0];
  const visible = (p) => ((((p - phase) % period) + period) % period) < dash;

  const stops = [[0, visible(0) ? colorAt(0) : clear(0)]];
  // Dash edges inside (0, 1): k·period + phase (start) and + dash (end).
  const first = Math.floor(-phase / period) - 1;
  for (let k = first; k * period + phase < 1; k += 1) {
    const start = k * period + phase;
    const end = start + dash;
    if (start > 0 && start < 1) {
      stops.push([start, clear(start)], [start + EDGE, colorAt(start)]);
    }
    if (end > 0 && end < 1) {
      stops.push([end, colorAt(end)], [end + EDGE, clear(end)]);
    }
  }
  stops.push([1, visible(1 - EDGE) ? colorAt(1) : clear(1)]);

  // Strictly ascending, inside [0, 1], as interpolate requires.
  const clean = [];
  for (const [p, c] of stops.sort((a, b) => a[0] - b[0])) {
    const pos = Math.min(Math.max(p, 0), 1);
    if (clean.length && pos <= clean[clean.length - 1][0]) continue;
    clean.push([pos, c]);
  }
  return ["interpolate", ["linear"], ["line-progress"], ...clean.flatMap(([p, c]) => [p, rgba(c)])];
}

/** Plain gradient (no dashes), for reduced motion. */
export const solidGradient = (fromColor, toColor) => [
  "interpolate",
  ["linear"],
  ["line-progress"],
  0,
  rgba(parseColor(fromColor)),
  1,
  rgba(parseColor(toColor)),
];
