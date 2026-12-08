/** Small stable hash of a string (FNV-1a), for a trip's ticket code and barcode. */
export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Airline-style code for a trip, e.g. "XIA-4F2": destination letters + a hash of its id. */
export function ticketCode(trip, destination) {
  const letters = (destination || trip.title || "").replace(/[^a-z]/gi, "").slice(0, 3).toUpperCase().padEnd(3, "X");
  const suffix = hashString(trip.id).toString(36).slice(-3).toUpperCase().padStart(3, "0");
  return `${letters}-${suffix}`;
}

/** "Alex", "Alex & Sarah", "Alex, Sarah & Ben". */
export function joinNames(names) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;
}

/**
 * Everyone on the trip, for the pass's "Passenger name": its posts' authors
 * first, then its companions, each once (case-insensitively).
 * @param {string[]} authors
 * @param {string[]} companions
 * @returns {string[]}
 */
export function travellerNames(authors = [], companions = []) {
  const seen = new Set();
  const names = [];
  for (const raw of [...authors, ...companions]) {
    const name = String(raw ?? "").trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

/**
 * The distinct countries a trip went to, as upper-case ISO codes in visiting
 * order: its stops' countries, else the countries of its other known places.
 * @param {{ stops?: Array<{ countryCode?: string }> }} trip - stops already sorted
 * @param {Array<{ countryCode?: string }>} fallbackPlaces
 */
export function tripCountryCodes(trip, fallbackPlaces = []) {
  const fromStops = (trip?.stops ?? []).map((s) => s.countryCode);
  const source = fromStops.some(Boolean) ? fromStops : fallbackPlaces.map((p) => p.countryCode);
  return [...new Set(source.filter((c) => typeof c === "string" && c.length === 2).map((c) => c.toUpperCase()))];
}

/** Where a trip's boarding pass leads: its detail page. */
export const tripPath = (tripId) => `/trips/${encodeURIComponent(tripId)}`;

/** Starts a new post already filed under the trip (the editor reads `?trip=`). */
export const newBlogInTripPath = (tripId) => `/blogs/new?trip=${encodeURIComponent(tripId)}`;
