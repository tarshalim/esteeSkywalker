import { dateTime, formatDateRange } from "./dateFilters";

// Pure helpers for the Location -> Trip -> (posts, gallery items) hierarchy.
// No store imports, so filters, pickers and search can all share them.

/** @typedef {import("../types/hierarchy").Trip} Trip */
/** @typedef {import("../types/hierarchy").TripDraft} TripDraft */
/** @typedef {import("../types/hierarchy").TripStop} TripStop */
/** @typedef {import("../types/hierarchy").GalleryItem} GalleryItem */

/** TripSelect's value for "create a new trip". */
export const NEW_TRIP = "new";

const todayISO = () => new Date().toISOString().slice(0, 10);

/** @returns {TripDraft} */
export function emptyTripDraft(startDate = todayISO(), endDate = startDate) {
  return { title: "", coverImage: "", startDate, endDate, note: "", showPhotoDetails: true, companions: [], stops: [] };
}

/** @returns {TripDraft} */
export function draftFromTrip(trip) {
  return {
    title: trip.title,
    coverImage: trip.coverImage ?? "",
    startDate: trip.startDate,
    endDate: trip.endDate,
    note: trip.note ?? "",
    showPhotoDetails: trip.showPhotoDetails !== false,
    companions: (trip.companions ?? []).map((c) => ({ ...c, names: [...c.names] })),
    stops: sortStops(trip.stops ?? []).map((s) => ({ ...s })),
  };
}

/**
 * Stops in journey order: by start date, then `sequenceOrder` for stops
 * starting the same day. Returns a new array.
 * @param {TripStop[]} stops
 */
export function sortStops(stops) {
  return [...stops].sort(
    (a, b) => (a.startDate ?? "").localeCompare(b.startDate ?? "") || (a.sequenceOrder ?? 0) - (b.sequenceOrder ?? 0)
  );
}

/** A post's own date: `startDate`, else the legacy mirrors. */
const postStart = (post) => post.startDate ?? post.postDate ?? post.date;
const trailX = (post) => (Number.isFinite(post.trackX) ? post.trackX : 0);

/**
 * A trip's posts in the order they happened: by date, then (same day) by
 * where their stop falls in the journey, then by trail position (creation
 * order). A missing or broken date sorts first instead of breaking the sort.
 * Newest first is this list reversed. Returns a new array.
 * @param {import("../types/hierarchy").BlogPost[]} posts
 * @param {?{ stops?: TripStop[] }} [trip] - for the stop order; optional
 */
export function sortPostsByJourney(posts, trip = null) {
  const stopIndex = new Map(sortStops(trip?.stops ?? []).map((s, i) => [s.id, i]));
  const stopOf = (p) => stopIndex.get(p.stopId) ?? -1;
  return [...posts].sort(
    (a, b) =>
      dateTime(postStart(a)) - dateTime(postStart(b)) ||
      stopOf(a) - stopOf(b) ||
      trailX(a) - trailX(b) ||
      String(a.id).localeCompare(String(b.id))
  );
}

const isCoord = (value, limit) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

/** Whether a stop has been placed on the globe. */
export const stopHasCoords = (stop) => isCoord(stop?.lat, 90) && isCoord(stop?.lng, 180);

let stopRowSeq = 0;

/**
 * A blank itinerary row to append to `stops`: it starts the day the last one
 * ends (or the trip's first day) and has no place yet. The `new-` id is
 * replaced by tripStore on save.
 * @param {TripStop[]} stops
 * @returns {TripStop}
 */
export function blankStop(stops, tripStart, tripEnd) {
  const last = stops.at(-1);
  const startDate = last?.endDate && last.endDate <= tripEnd ? last.endDate : tripStart;
  return {
    id: `new-${Date.now().toString(36)}-${stopRowSeq++}`,
    locationName: "",
    country: "",
    countryCode: "",
    continent: "",
    lat: "",
    lng: "",
    startDate,
    endDate: startDate,
    sequenceOrder: stops.length,
  };
}

/**
 * Consecutive placed stops of a trip, as the legs of its route:
 * [{ from, to, index }]. Unplaced stops are skipped over, not breaks.
 * @param {Trip} trip
 */
export function journeyLegs(trip) {
  const placed = routeStops(trip);
  return placed.slice(1).map((to, i) => ({ from: placed[i], to, index: i }));
}

// Two stories in a row this close (or with the same place name) are one stop.
const SAME_PLACE_DEG = 0.01;
const samePlace = (stop, post) => {
  const name = (post.location?.name ?? "").trim().toLowerCase();
  if (name && name === stop.locationName.trim().toLowerCase()) return true;
  return Math.abs(stop.lat - post.location.lat) < SAME_PLACE_DEG && Math.abs(stop.lng - post.location.lng) < SAME_PLACE_DEG;
};

/**
 * A trip's route read from its stories, for trips with no placed itinerary
 * stops: each published, geolocated post in journey order is a stop, and the
 * same place twice in a row is one stop. A post dated over the whole trip
 * counts from its start date. Never saved: `fromStories` marks these, and
 * `postIds` names the posts at each.
 * @param {{ posts?: import("../types/hierarchy").BlogPost[] }} trip
 * @returns {(TripStop & { fromStories: true, postIds: string[] })[]}
 */
export function storyStops(trip) {
  const posts = sortPostsByJourney(
    (trip.posts ?? []).filter((p) => p.status === "published" && stopHasCoords(p.location))
  );
  const stops = [];
  for (const post of posts) {
    const start = postStart(post) ?? "";
    const end = post.endDate || start;
    const prev = stops.at(-1);
    if (prev && samePlace(prev, post)) {
      prev.postIds.push(post.id);
      if (end > prev.endDate) prev.endDate = end;
      continue;
    }
    stops.push({
      id: `story:${post.id}`,
      locationName: post.location.name || post.city || "",
      country: post.countryName ?? "",
      countryCode: post.countryCode ?? "",
      continent: post.continent ?? "",
      lat: post.location.lat,
      lng: post.location.lng,
      startDate: start,
      endDate: end,
      sequenceOrder: stops.length,
      fromStories: true,
      postIds: [post.id],
    });
  }
  return stops;
}

/**
 * The placed stops the globe draws for a trip, in journey order: its
 * itinerary stops, or — when none of those is placed — its stories' places
 * (storyStops), so a trip told only through stories still shows its route.
 * @param {{ stops?: TripStop[], posts?: import("../types/hierarchy").BlogPost[] }} trip
 */
export function routeStops(trip) {
  const placed = sortStops(trip?.stops ?? []).filter(stopHasCoords);
  return placed.length > 0 ? placed : storyStops(trip ?? {});
}

/**
 * The posts set at `stop`: those naming it, plus — on a single-stop trip,
 * where "anywhere on the trip" can only mean there — those naming no stop.
 * A stop read from stories holds the posts it was read from.
 * @param {{ stops?: TripStop[], posts?: import("../types/hierarchy").BlogPost[] }} trip
 * @param {TripStop} stop
 */
function postsAtStop(trip, stop) {
  if (stop.fromStories) {
    const ids = new Set(stop.postIds);
    return (trip.posts ?? []).filter((p) => ids.has(p.id));
  }
  const onlyStop = (trip.stops ?? []).length === 1;
  return (trip.posts ?? []).filter((p) => p.stopId === stop.id || (onlyStop && !p.stopId));
}

/**
 * The globe pins for a trip: one per placed stop, in journey order, each
 * numbered and carrying the posts set there. A 1-stop trip is a single pin;
 * a many-stop trip is a route of pins joined by journeyLegs' arcs.
 * @param {import("../types/hierarchy").TripNode} trip
 * @param {string} locationId - the trip's home location (whose card the pin opens)
 * @returns {import("../types/hierarchy").StopPin[]}
 */
export function stopPinsOf(trip, locationId = trip.locationId) {
  const placed = routeStops(trip);
  return placed.map((stop, i) => ({
    ...stop,
    id: `stop:${trip.id}:${stop.id}`,
    // A stop read from stories is no itinerary row: nothing to file a new post under.
    stopId: stop.fromStories ? null : stop.id,
    tripId: trip.id,
    pinId: locationId,
    tripTitle: trip.title,
    order: i + 1,
    stopCount: placed.length,
    posts: postsAtStop(trip, stop),
  }));
}

/** Unique countries / continents a trip visits, in journey order. */
export function tripCountries(trip) {
  return [...new Set(sortStops(trip?.stops ?? []).map((s) => s.country).filter(Boolean))];
}
export function tripContinents(trip) {
  return [...new Set(sortStops(trip?.stops ?? []).map((s) => s.continent).filter(Boolean))];
}

/** "Santiago → Cusco → La Paz"; repeated places in a row collapse to one. */
export function routeLabel(trip) {
  const names = sortStops(trip?.stops ?? []).map((s) => s.locationName);
  return names.filter((name, i) => name && name !== names[i - 1]).join(" → ");
}

/** The stop a post is set at, if it names one of its trip's stops. */
export function stopForPost(blog, trip) {
  return (blog?.stopId && trip?.stops?.find((s) => s.id === blog.stopId)) || null;
}

/** "Kyoto Food Tour · Oct 1 – Oct 9, 2026" */
export function tripLabel(trip) {
  return `${trip.title} · ${formatDateRange(trip.startDate, trip.endDate)}`;
}

/** Does [start, end] (yyyy-mm-dd, `end` optional) sit inside the trip's dates? */
export function isWithinTrip(trip, start, end = start) {
  return Boolean(start) && start >= trip.startDate && (end || start) <= trip.endDate;
}

/**
 * The trip at `locationId` that a photo taken on `day` (yyyy-mm-dd) most
 * likely belongs to: the shortest one covering that day, or null.
 * @param {Trip[]} trips
 */
export function tripCovering(trips, locationId, day) {
  if (!locationId || !day) return null;
  const span = (t) => Date.parse(t.endDate) - Date.parse(t.startDate);
  return (
    trips
      .filter((t) => t.locationId === locationId && isWithinTrip(t, day))
      .sort((a, b) => span(a) - span(b))[0] ?? null
  );
}

/**
 * Why a trip's name and dates aren't usable yet, or null — step 1 of the
 * new-trip wizard, before its stops are added.
 * @param {TripDraft | Trip} trip
 */
export function validateTripBasics(trip) {
  if (!trip.title?.trim()) return "Give the trip a name";
  if (!trip.startDate) return "Pick the trip's start date";
  if (!trip.endDate) return "Pick the trip's end date";
  if (trip.endDate < trip.startDate) return "The trip can't end before it starts";
  return null;
}

/**
 * Why a trip (or draft) can't be saved, or null. Companion intervals must sit
 * inside the trip and name at least one person; stops must sit inside the
 * trip, have a name, and either valid coordinates or none.
 *
 * `stopsHidden`: the form shows the trip's dates but not its stops (My
 * Stories), so a stop the new dates leave out is named with its own dates and
 * where to change it, instead of an error the reader can't act on.
 * @param {TripDraft | Trip} trip
 * @param {{ stopsHidden?: boolean }} [options]
 */
export function validateTrip(trip, { stopsHidden = false } = {}) {
  const basics = validateTripBasics(trip);
  if (basics) return basics;
  for (const c of trip.companions ?? []) {
    const who = c.names?.filter((n) => n.trim()).join(", ") || "Companions";
    if (!c.startDate || !c.endDate) return `${who}: pick both dates`;
    if (c.endDate < c.startDate) return `${who}: the end date is before the start date`;
    if (c.startDate < trip.startDate || c.endDate > trip.endDate) return `${who}: dates must fall within the trip`;
  }
  for (const [i, s] of (trip.stops ?? []).entries()) {
    const where = s.locationName?.trim() || `Stop ${i + 1}`;
    if (!s.locationName?.trim()) return `Stop ${i + 1}: give it a place name`;
    if (!s.startDate || !s.endDate) return `${where}: pick both dates`;
    if (s.endDate < s.startDate) return `${where}: the end date is before the start date`;
    if (s.startDate < trip.startDate || s.endDate > trip.endDate) {
      return stopsHidden
        ? `${where} (${formatDateRange(s.startDate, s.endDate)}) is outside these dates. Keep the trip covering it, or change the stop from the trip's pin on the globe first.`
        : `${where}: dates must fall within the trip`;
    }
    const hasLat = s.lat != null && s.lat !== "";
    const hasLng = s.lng != null && s.lng !== "";
    if (hasLat !== hasLng) return `${where}: enter both latitude and longitude, or neither`;
    if (hasLat && !stopHasCoords({ lat: Number(s.lat), lng: Number(s.lng) })) return `${where}: those coordinates aren't on the globe`;
  }
  return null;
}

/** Names of everyone with the trip at any point in [start, end] (yyyy-mm-dd, inclusive). */
function companionsDuring(trip, start, end = start) {
  if (!trip || !start) return [];
  const names = new Set();
  for (const c of trip.companions ?? []) {
    if (c.startDate <= end && c.endDate >= start) c.names.forEach((n) => names.add(n));
  }
  return [...names];
}

/** Everyone who came on the trip at some point. */
export const allCompanions = (trip) => companionsDuring(trip, trip?.startDate, trip?.endDate);

/** Companions for a post: those overlapping its own dates within its trip. */
export function companionsForPost(blog, trip) {
  if (!trip) return [];
  const start = blog.startDate ?? blog.postDate ?? blog.date ?? trip.startDate;
  return companionsDuring(trip, start, blog.endDate || start);
}

/** Companions for a photo: those with the trip on the day it was taken. */
export function companionsForPhoto(item, trip) {
  if (!trip) return [];
  const day = (item.timestamp ?? "").slice(0, 10) || trip.startDate;
  return companionsDuring(trip, day, day);
}

/**
 * How a gallery item hangs off the hierarchy.
 * @param {GalleryItem} item
 * @returns {import("../types/hierarchy").Attachment}
 */
export function attachmentOf(item) {
  if (item.blogId) return "blog";
  return item.tripId ? "standalone" : "unfiled";
}

export const ATTACHMENT_FILTERS = [
  { id: "", label: "All photos" },
  { id: "blog", label: "Blog-attached only" },
  { id: "standalone", label: "Standalone trip photos" },
];

/** Splits "Aiko, Ben ,  " into ["Aiko", "Ben"]. */
export function parseNames(text) {
  return [...new Set(text.split(",").map((n) => n.trim()).filter(Boolean))];
}

/** Parses "street food, temples" into lower-case tags. */
export function parseTags(text) {
  return [...new Set(text.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];
}

/**
 * The trips that `items` (posts or gallery items, already narrowed by place
 * and date) point at — the options for a cascading Trip filter.
 * @param {Trip[]} trips
 * @param {{ tripId?: ?string }[]} items
 */
export function tripsReferencedBy(trips, items) {
  const ids = new Set(items.map((i) => i.tripId).filter(Boolean));
  return trips.filter((t) => ids.has(t.id));
}

/** Sorted unique companion names across `trips`. */
export function companionOptions(trips) {
  const names = new Set();
  for (const trip of trips) allCompanions(trip).forEach((n) => names.add(n));
  return [...names].sort((a, b) => a.localeCompare(b));
}
