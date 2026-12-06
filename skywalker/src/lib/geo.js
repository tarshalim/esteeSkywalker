import { photoArea } from "./photoPlace";
const DEG2RAD = Math.PI / 180;

/** True when `point` has finite lat/lng (0 is a valid coordinate). */
export function hasCoords(point) {
  return Number.isFinite(point?.lat) && Number.isFinite(point?.lng);
}

// Natural Earth leaves both ISO_A2 and WB_A2 as "-99" on a few features.
const CODE_BY_NAME = { Norway: "NO" };
const isIsoCode = (code) => typeof code === "string" && /^[A-Z]{2}$/.test(code);

/**
 * A countries.geojson feature's ISO 3166-1 alpha-2 code. Natural Earth puts the
 * placeholder "-99" in ISO_A2 for France and Norway (and for N. Cyprus and
 * Somaliland, which have no ISO code at all), so fall back to WB_A2, then to a
 * by-name fix-up. Null when the feature has no usable code.
 * @returns {string|null}
 */
export function featureCountryCode(feature) {
  const props = feature?.properties ?? {};
  if (isIsoCode(props.ISO_A2)) return props.ISO_A2;
  if (isIsoCode(props.WB_A2)) return props.WB_A2;
  return CODE_BY_NAME[props.NAME] ?? null;
}

function featureForCountryCode(code, countryFeatures) {
  return code ? countryFeatures.find((f) => featureCountryCode(f) === code) : undefined;
}

/**
 * One entry per country in the geojson, A–Z by the dataset's name, skipping
 * features without a usable code. The single source for country pickers.
 * @returns {{code: string, name: string, feature: object}[]}
 */
export function countryList(countryFeatures) {
  const byCode = new Map();
  for (const feature of countryFeatures) {
    const code = featureCountryCode(feature);
    const name = feature.properties?.NAME;
    if (code && name && !byCode.has(code)) byCode.set(code, { code, name, feature });
  }
  return [...byCode.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Centroid of the geojson feature for an ISO_A2 code — a fallback location. */
export function centroidForCountryCode(code, countryFeatures) {
  const feature = featureForCountryCode(code, countryFeatures);
  return feature ? getFeatureCentroid(feature) : null;
}

/**
 * Coordinates are stored (and so published) to 2 decimal places, about
 * 1 km: enough to put a pin, post or photo in the right part of town
 * without pointing at a doorstep. Half away from zero; never "-0";
 * null/blank stays as it is.
 */
const PUBLIC_COORD_DECIMALS = 2;
export function roundPublicCoord(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return value ?? null;
  const f = 10 ** PUBLIC_COORD_DECIMALS;
  const r = (Math.sign(value) * Math.round(Math.abs(value) * f)) / f;
  return r === 0 ? 0 : r;
}

/** A copy of `point` with rounded lat/lng (other fields kept); falsy passes through. */
export const roundPublicPoint = (point) =>
  point ? { ...point, lat: roundPublicCoord(point.lat), lng: roundPublicCoord(point.lng) } : point;

/** Escapes text for the globe's HTML-string tooltips. */
export function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Great-circle angular distance between two lat/lng points, in degrees
 * (fly-to durations, the far-side test in isPointInView, nearby pins).
 */
export function angularDistanceDeg(lat1, lng1, lat2, lng2) {
  const phi1 = lat1 * DEG2RAD;
  const phi2 = lat2 * DEG2RAD;
  const dPhi = (lat2 - lat1) * DEG2RAD;
  const dLambda = (lng2 - lng1) * DEG2RAD;

  const a =
    Math.sin(dPhi / 2) ** 2 +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return c / DEG2RAD;
}

const KM_PER_DEG = 111.195;

/** Great-circle distance between two `{lat, lng}` points, in km. */
export const distanceKm = (a, b) => angularDistanceDeg(a.lat, a.lng, b.lat, b.lng) * KM_PER_DEG;

const toUnitVector = (lat, lng) => {
  const phi = lat * DEG2RAD;
  const lambda = lng * DEG2RAD;
  return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
};

/**
 * Spherical linear interpolation between two lat/lng points (t in 0..1):
 * follows the great circle, so camera flights take the shortest way round
 * and never swing through the poles or the long way across the antimeridian.
 */
export function slerpLatLng(from, to, t) {
  const a = toUnitVector(from.lat, from.lng);
  const b = toUnitVector(to.lat, to.lng);
  const dot = Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const omega = Math.acos(dot);
  const sinOmega = Math.sin(omega);
  // Same or exactly opposite points: no unique great circle, lerp instead.
  if (sinOmega < 1e-6) return { lat: from.lat + (to.lat - from.lat) * t, lng: from.lng + (to.lng - from.lng) * t };
  const k0 = Math.sin((1 - t) * omega) / sinOmega;
  const k1 = Math.sin(t * omega) / sinOmega;
  const [x, y, z] = [0, 1, 2].map((i) => k0 * a[i] + k1 * b[i]);
  return { lat: Math.asin(Math.max(-1, Math.min(1, z))) / DEG2RAD, lng: Math.atan2(y, x) / DEG2RAD };
}

/**
 * Camera framing for a country: the area-weighted centroid of its largest
 * polygon (so France centres on the mainland, not between it and Guiana)
 * and an altitude that fits that polygon's extent.
 * @returns {?{lat:number,lng:number,altitude:number}}
 */
export function featureView(feature) {
  const geometry = feature?.geometry;
  if (!geometry) return null;
  const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];

  let best = null;
  for (const [ring] of polygons) {
    if (!ring?.length) continue;
    // Shoelace in plain lng/lat degrees: fine for picking and centring one polygon.
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x0, y0] = ring[j];
      const [x1, y1] = ring[i];
      const cross = x0 * y1 - x1 * y0;
      area += cross;
      cx += (x0 + x1) * cross;
      cy += (y0 + y1) * cross;
    }
    if (!best || Math.abs(area) > Math.abs(best.area)) best = { area, cx, cy, ring };
  }
  if (!best) return null;

  const center =
    Math.abs(best.area) > 1e-9
      ? { lat: best.cy / (3 * best.area), lng: best.cx / (3 * best.area) }
      : { lat: best.ring[0][1], lng: best.ring[0][0] };
  const lngs = best.ring.map((p) => p[0]);
  const lats = best.ring.map((p) => p[1]);
  const span = Math.max(
    (Math.max(...lngs) - Math.min(...lngs)) * Math.cos(center.lat * DEG2RAD),
    Math.max(...lats) - Math.min(...lats)
  );
  return { ...center, altitude: Math.min(Math.max(span / 40, 0.25), 2) };
}

/**
 * Maps camera altitude (globe radii above the surface, see lib/mapCamera)
 * to a visible angular radius in degrees. A heuristic, used only when a
 * viewport has no `bounds` (the globe always reports them).
 */
function visibleRadiusDeg(altitude) {
  const raw = altitude * 55;
  return Math.min(Math.max(raw, 6), 90);
}

/**
 * Whether a lat/lng is within the currently visible globe viewport, given the
 * camera's point-of-view. Combines the zoom-derived radius with a hard 90°
 * cutoff so points on the far side of the globe are never considered visible.
 */
export function isPointInView(pointOfView, lat, lng) {
  if (!pointOfView) return true;
  // The MapLibre globe reports its real visible bounds; the far-side cutoff
  // still applies, since a zoomed-out globe's bounds span the whole world.
  if (pointOfView.bounds) {
    const { west, south, east, north } = pointOfView.bounds;
    if (lat < south || lat > north) return false;
    const inLng = west <= east ? lng >= west && lng <= east : lng >= west || lng <= east;
    return inLng && angularDistanceDeg(pointOfView.lat, pointOfView.lng, lat, lng) <= 89.5;
  }
  const radius = Math.min(visibleRadiusDeg(pointOfView.altitude), 89.5);
  return angularDistanceDeg(pointOfView.lat, pointOfView.lng, lat, lng) <= radius;
}

/**
 * Rough centroid of a geojson Polygon/MultiPolygon feature — a naive average
 * of every vertex, not an area-weighted centroid. Good enough to fly the
 * camera "into" a country from search; not meant for precise cartography.
 */
export function getFeatureCentroid(feature) {
  const geometry = feature.geometry;
  const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];

  let sumLng = 0;
  let sumLat = 0;
  let count = 0;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      for (const [lng, lat] of ring) {
        sumLng += lng;
        sumLat += lat;
        count += 1;
      }
    }
  }
  return count === 0 ? null : { lat: sumLat / count, lng: sumLng / count };
}

/**
 * Even-odd ray-casting test: is (lat, lng) inside this single linear ring?
 * Ring is a geojson coordinate array of [lng, lat] pairs.
 */
function ringContainsPoint(lat, lng, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

/**
 * geojson Polygon coordinates = [outerRing, ...holes]. XOR-ing the per-ring
 * even-odd result across every ring (not just the outer one) correctly
 * excludes holes regardless of winding order — enclaves like Lesotho inside
 * South Africa are modelled as a hole in South Africa's polygon.
 */
function polygonContainsPoint(lat, lng, rings) {
  let inside = false;
  for (const ring of rings) {
    if (ringContainsPoint(lat, lng, ring)) inside = !inside;
  }
  return inside;
}

/** Whether (lat, lng) falls inside a geojson Polygon/MultiPolygon feature. */
export function isPointInFeature(lat, lng, feature) {
  const geometry = feature?.geometry;
  if (!geometry) return false;
  const polygons = geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
  return polygons.some((rings) => polygonContainsPoint(lat, lng, rings));
}

/** `code` is null for the few features with no ISO code (see featureCountryCode). */
function featureToCountryInfo(feature) {
  const props = feature.properties || {};
  return { code: featureCountryCode(feature), name: props.NAME, continent: props.CONTINENT || "" };
}

/**
 * Looks up which continent a manually-picked (or auto-detected) ISO_A2 code
 * belongs to, by matching it back against the same geojson features used for
 * reverse geocoding — so a country picked by hand in CountrySelect gets the
 * same continent tagging as one resolved from GPS. `fallback` covers codes
 * missing from this geojson (e.g. Malta, Bahrain) via a small hardcoded map.
 */
export function continentForCountryCode(code, countryFeatures, fallback = {}) {
  const feature = featureForCountryCode(code, countryFeatures);
  if (feature) return feature.properties.CONTINENT || fallback[code] || "";
  return fallback[code] || "";
}

/**
 * Strict variant of findCountryForPoint: only a polygon that actually
 * contains the point, else null — so a pin in mid-ocean isn't labelled with
 * whichever country's centroid happens to be nearest.
 */
export function countryContainingPoint(lat, lng, countryFeatures) {
  // Cheap bbox reject first: this runs on every pointer move of a pin drag.
  const feature = countryFeatures.find((f) => {
    const [minLng, minLat, maxLng, maxLat] = featureBbox(f);
    return lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng && isPointInFeature(lat, lng, f);
  });
  return feature ? featureToCountryInfo(feature) : null;
}

const bboxCache = new WeakMap();

/** [minLng, minLat, maxLng, maxLat] of a Polygon/MultiPolygon feature, memoized. */
function featureBbox(feature) {
  if (!bboxCache.has(feature)) {
    const bbox = [Infinity, Infinity, -Infinity, -Infinity];
    const geometry = feature.geometry;
    const polygons = !geometry ? [] : geometry.type === "MultiPolygon" ? geometry.coordinates : [geometry.coordinates];
    for (const polygon of polygons) {
      for (const [lng, lat] of polygon[0] ?? []) {
        bbox[0] = Math.min(bbox[0], lng);
        bbox[1] = Math.min(bbox[1], lat);
        bbox[2] = Math.max(bbox[2], lng);
        bbox[3] = Math.max(bbox[3], lat);
      }
    }
    bboxCache.set(feature, bbox);
  }
  return bboxCache.get(feature);
}

/** "35.01°N, 135.77°E" — the place label of last resort. */
export function formatCoords(lat, lng) {
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"}, ${Math.abs(lng).toFixed(2)}°${lng >= 0 ? "E" : "W"}`;
}

/**
 * Which ocean an offshore point is in ("North Atlantic Ocean"), from coarse
 * longitude bands — only meant for points no country polygon or geocoder
 * claims, so the land boundaries between basins can stay rough.
 */
export function oceanForPoint(lat, lng) {
  if (lat >= 66) return "Arctic Ocean";
  if (lat <= -60) return "Southern Ocean";
  const hemisphere = lat >= 0 ? "North" : "South";
  // Indian: east of Africa, west of the Malay archipelago / Australia.
  if (lng >= 20 && lng < (lat < -10 ? 147 : 100) && lat < 30) return "Indian Ocean";
  // Atlantic: east of the Americas (Caribbean/Gulf included north of ~8°N).
  if (lng >= (lat > 8 ? -100 : -70) && lng < 20) return `${hemisphere} Atlantic Ocean`;
  return `${hemisphere} Pacific Ocean`;
}

/** Whether a place label names open water, so it reads "in the …". */
export function isWaterName(name) {
  return /\b(Ocean|Sea)$/.test(name ?? "");
}

/**
 * Client-side reverse geocoding: which country (and continent, read straight
 * off the same feature) contains this point. Falls back to the nearest
 * country by centroid distance when no polygon contains the point — some
 * small countries (e.g. Malta, Bahrain) have no feature at all in this
 * Natural Earth dataset, so an exact match isn't always possible. (Singapore
 * was added by hand, cut out of Malaysia's coarse peninsula.)
 */
export function findCountryForPoint(lat, lng, countryFeatures) {
  const containing = countryContainingPoint(lat, lng, countryFeatures);
  if (containing) return containing;

  let nearest = null;
  let nearestDist = Infinity;
  for (const feature of countryFeatures) {
    if (!featureCountryCode(feature)) continue;
    const centroid = getFeatureCentroid(feature);
    if (!centroid) continue;
    const dist = angularDistanceDeg(lat, lng, centroid.lat, centroid.lng);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = feature;
    }
  }
  return nearest ? featureToCountryInfo(nearest) : null;
}

/**
 * Groups photos that share (roughly) the same coordinates into map pins, so a
 * city with many photos renders as one pin sized by count instead of an
 * overlapping pile. Precision ~0.05deg (~5km) keeps distinct cities separate.
 */
export function clusterPhotosByLocation(photos, precision = 0.05) {
  const groups = new Map();
  // Uploads without GPS have null coords; Math.round(null) is 0, so without
  // this guard they'd all pile into one bogus pin at 0°N 0°E.
  for (const photo of photos.filter(hasCoords)) {
    const key = `${Math.round(photo.lat / precision)}:${Math.round(photo.lng / precision)}`;
    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        lat: photo.lat,
        lng: photo.lng,
        // Area-level only (lib/photoPlace): city or country, never free text.
        locationName: photoArea(photo),
        countryCode: photo.countryCode,
        photos: [],
      });
    }
    groups.get(key).photos.push(photo);
  }
  return Array.from(groups.values());
}
