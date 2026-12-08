// The globe's viewing modes and the trip list the "Trips" mode steps
// through. Pure: tested without a map.

import { stopPinsOf } from "../../lib/hierarchy";

/**
 * - all:    the overview: places, trip routes and photo spots together
 * - trips:  trip routes only (stop pins + arcs), stepped through one by one
 * - places: places and photo spots only, no routes
 */
export const VIEW_MODES = ["all", "trips", "places"];
export const DEFAULT_VIEW_MODE = "all";

/**
 * Grid: every photo as a square-tile grid over the stage (/globe?view=grid).
 * Not a map mode: it lives in the URL, so links and the old /gallery address
 * can open it, and the map keeps whichever mode it was in underneath.
 */
export const GRID_MODE = "grid";
/** The switch on /globe: the map modes, then Grid. */
export const STANDALONE_MODES = [...VIEW_MODES, GRID_MODE];

export const isViewMode = (value) => VIEW_MODES.includes(value);

/** What each mode puts on the globe. */
export function modeLayers(mode) {
  return {
    showRoutes: mode !== "places",
    showPlaces: mode !== "trips",
    showPhotoSpots: mode !== "trips",
  };
}

/**
 * The trips on the globe, once each (a trip lives at one location, but be
 * safe), newest first, with their placed stop pins. Trips with no placed
 * stop are left out: there's nothing to fly to.
 * @param {{ trip: object, pinId: string }[]} journeys
 * @returns {{ trip: object, pinId: string, stops: object[] }[]}
 */
export function tripsOnGlobe(journeys) {
  const seen = new Set();
  const list = [];
  for (const { trip, pinId } of journeys) {
    if (seen.has(trip.id)) continue;
    seen.add(trip.id);
    const stops = stopPinsOf(trip, pinId);
    if (stops.length > 0) list.push({ trip, pinId, stops });
  }
  return list.sort((a, b) => (b.trip.startDate ?? "").localeCompare(a.trip.startDate ?? ""));
}

// One-stop trips (and routes inside one spot) fly to this altitude instead
// of fitting bounds that would zoom to street level.
const SINGLE_STOP_ALTITUDE = 0.45;
const MIN_SPAN_DEG = 0.05;

/**
 * A GlobeMap fly target framing a trip's stops: `bounds` ([[w,s],[e,n]])
 * for a route, a point for a single spot. A route across the antimeridian
 * is framed the short way round (east may run past 180).
 * @param {{ lat: number, lng: number }[]} stops
 */
export function tripFlyTarget(stops) {
  if (stops.length === 0) return null;
  const lats = stops.map((s) => s.lat);
  let lngs = stops.map((s) => s.lng);
  if (Math.max(...lngs) - Math.min(...lngs) > 180) lngs = lngs.map((lng) => (lng < 0 ? lng + 360 : lng));
  const [west, east] = [Math.min(...lngs), Math.max(...lngs)];
  const [south, north] = [Math.min(...lats), Math.max(...lats)];
  const centre = { lat: (south + north) / 2, lng: ((((west + east) / 2 + 180) % 360) + 360) % 360 - 180 };
  if (east - west < MIN_SPAN_DEG && north - south < MIN_SPAN_DEG) return { ...centre, altitude: SINGLE_STOP_ALTITUDE };
  return { ...centre, altitude: SINGLE_STOP_ALTITUDE, bounds: [[west, south], [east, north]] };
}
