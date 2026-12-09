// A story's details (Place, trip, dates, summary, cover, weather, vibes,
// music) as the story editor's Details panel edits them, and the fields a
// save sends. Pure: the editor supplies countries, pins and trips.
//
// One Place field replaces the separate location, country and city fields:
// picking a place fills the country and city from it. A story joins a globe
// pin only when it's published (or updated while published): saving a draft
// never creates a pin.

import { continentForCountryCode, centroidForCountryCode, findCountryForPoint, hasCoords } from "../geo";
import { COUNTRY_TO_CONTINENT } from "../countries";
import { cityFromPlaceName } from "../geocode";
import { isWithinTrip, sortStops, stopHasCoords } from "../hierarchy";
import { pinsNear } from "../pinStore";
import { postLocationFields, postLocationPayload } from "../postLocation";
import { getBlogMusic } from "../music";
import { realCover } from "../media";
import { formatDateRange } from "../dateFilters";

const todayISO = () => new Date().toISOString().slice(0, 10);

/** The panel's fields for a stored story (or a new one). */
export function detailsFromBlog(blog) {
  const loc = postLocationFields(blog?.location);
  return {
    place: { name: loc.name, coords: loc.coords, label: null },
    countryCode: blog?.countryCode ?? "",
    countryName: blog?.countryName ?? "",
    city: blog?.city ?? "",
    tripId: blog?.tripId ?? "",
    stopId: blog?.stopId ?? "",
    startDate: blog?.startDate || blog?.postDate || blog?.date || todayISO(),
    endDate: blog?.endDate || "",
    excerpt: blog?.excerpt ?? "",
    coverImage: realCover(blog?.coverImage) || "",
    weather: blog?.weather ?? null,
    vibes: blog?.vibes ?? [],
    music: blog ? getBlogMusic(blog) : null,
  };
}

/**
 * Details after picking a place (search result, current location, or null to
 * clear). Country and city come from the place; a typed name stays the
 * reader-facing name.
 * @param {{ lat:number, lng:number, label?:string, placeName?:string }|null} place
 */
export function withPlace(details, place, countries = []) {
  if (!place) return { ...details, place: { ...details.place, coords: null, label: null } };
  const country = hasCoords(place) && countries.length ? findCountryForPoint(place.lat, place.lng, countries) : null;
  return {
    ...details,
    place: { name: place.label || place.placeName || details.place.name, coords: { lat: place.lat, lng: place.lng }, label: place.placeName ?? null },
    countryCode: country?.code ?? details.countryCode,
    countryName: country?.name ?? details.countryName,
    city: cityFromPlaceName(place.placeName) || place.label || details.city,
  };
}

/** Details after choosing a trip ("" for none): the trip's dates, and its stops to choose from. */
export function withTrip(details, trip) {
  if (!trip) return { ...details, tripId: "", stopId: "" };
  const range = trip.endDate && trip.endDate !== trip.startDate;
  return { ...details, tripId: trip.id, stopId: "", startDate: trip.startDate, endDate: range ? trip.endDate : "" };
}

/** Details after choosing a stop of the chosen trip: its dates and, when it's placed, its place. */
export function withStop(details, trip, stopId) {
  const stop = (trip?.stops ?? []).find((s) => s.id === stopId);
  if (!stop) return { ...details, stopId: "" };
  const range = stop.endDate && stop.endDate !== stop.startDate;
  const next = { ...details, stopId, startDate: stop.startDate, endDate: range ? stop.endDate : "" };
  if (stopHasCoords(stop)) {
    next.place = { name: stop.locationName || details.place.name, coords: { lat: stop.lat, lng: stop.lng }, label: [stop.locationName, stop.country].filter(Boolean).join(", ") || null };
    if (stop.countryCode) {
      next.countryCode = stop.countryCode;
      next.countryName = stop.country || stop.countryCode;
    }
    next.city = details.city || stop.locationName || "";
  }
  return next;
}

export const tripStops = (trip) => (trip ? sortStops(trip.stops ?? []) : []);

/** What's wrong with the details, or null. `forPublish` adds what publishing needs. */
export function detailsProblem(details, { trip = null, forPublish = false } = {}) {
  const end = details.endDate || details.startDate;
  if (details.endDate && details.endDate < details.startDate) return "The end date can't be before the start date.";
  if (trip && !isWithinTrip(trip, details.startDate, end)) return `Story dates must fall within the trip (${formatDateRange(trip.startDate, trip.endDate)}).`;
  if (forPublish && !details.countryCode) return "Choose a place in Details first, so the story can appear on the globe.";
  return null;
}

/**
 * The globe pin a save files the story under:
 * - in a trip: the trip's pin (as the classic editor and the database do);
 * - place unchanged since it was loaded: the pin it already has, or none if
 *   it was deliberately left off the globe, so a save never moves or pins a
 *   story on its own. Unless a pin was still `pinPending` from a draft save;
 * - otherwise the nearest pin to the new place, else `needsNewPin`: a publish
 *   creates one; a draft saves `pinPending` and waits with no pin.
 * @returns {{ pinId: string|null, needsNewPin: boolean }}
 */
export function resolvePin(details, { pins = [], trip = null, prevPinId = null, placeChanged = true, pinPending = false }) {
  if (trip) return { pinId: trip.locationId ?? null, needsNewPin: false };
  if (!placeChanged && !pinPending) return { pinId: prevPinId ?? null, needsNewPin: false };
  if (!hasCoords(details.place.coords)) return { pinId: null, needsNewPin: false };
  const near = pinsNear(pins, details.place.coords)[0];
  if (near) return { pinId: near.id, needsNewPin: false };
  return { pinId: null, needsNewPin: true };
}

/** Whether the place (its spot) differs from the one the story was loaded with. */
export function placeChanged(details, loaded) {
  const a = details.place.coords;
  const b = loaded.place.coords;
  if (!a || !b) return Boolean(a) !== Boolean(b);
  return Math.abs(a.lat - b.lat) > 1e-6 || Math.abs(a.lng - b.lng) > 1e-6;
}

/** The stored fields for the details (everything except pin, trip and status, which the save resolves). */
export function detailsPayload(details, countries = []) {
  const country = details.countryCode ? { code: details.countryCode, name: details.countryName || details.countryCode } : null;
  const music = details.music ?? null;
  return {
    excerpt: details.excerpt.trim(),
    coverImage: details.coverImage,
    location: postLocationPayload({
      name: details.place.name,
      coords: details.place.coords,
      countryName: country?.name,
      centroid: country ? centroidForCountryCode(country.code, countries) : null,
    }),
    countryCode: country?.code ?? "",
    countryName: country?.name ?? "",
    continent: country ? continentForCountryCode(country.code, countries, COUNTRY_TO_CONTINENT) : "",
    city: details.city.trim(),
    startDate: details.startDate || todayISO(),
    endDate: details.endDate || null,
    vibes: details.vibes,
    weather: details.weather,
    music,
    // Legacy field older readers use; also clears a stale one when music changes.
    audioUrl: music?.type === "upload" ? music.url : "",
  };
}
