import { dateTime, dateYear } from "./dateFilters";
import { sortPostsByJourney } from "./hierarchy";

// The footer of a story page: "Continue the journey" (the previous and next
// story in its trip) and "More stories" (the best-related others). Pure, so
// the ranking, exclusion and fallback rules are unit-tested.

/** How many cards "More stories" shows at most. */
export const MORE_STORIES_LIMIT = 6;

const isPublic = (story) => story?.status === "published";
const norm = (text) => (typeof text === "string" ? text.trim().toLowerCase() : "");
const startOf = (story) => story.startDate ?? story.postDate ?? story.date;

/** Published stories, each id once (the first copy wins). */
function publicStories(stories) {
  const byId = new Map();
  for (const story of stories ?? []) {
    if (isPublic(story) && story.id && !byId.has(story.id)) byId.set(story.id, story);
  }
  return [...byId.values()];
}

/** Same place: the same city, or (no city to compare) the same globe pin. */
function samePlace(a, b) {
  const cityA = norm(a.city);
  const cityB = norm(b.city);
  if (cityA && cityB) return cityA === cityB;
  return Boolean(a.pinId) && a.pinId === b.pinId;
}

function sharedVibes(a, b) {
  const mine = new Set(a.vibes ?? []);
  return (b.vibes ?? []).filter((v) => mine.has(v)).length;
}

/**
 * How `candidate` relates to `current`, as a tuple compared left to right:
 * same trip, same country, same place, shared vibes, same year.
 */
export function relatedness(current, candidate) {
  const year = dateYear(startOf(current));
  return [
    Boolean(current.tripId) && candidate.tripId === current.tripId ? 1 : 0,
    Boolean(current.countryCode) && norm(candidate.countryCode) === norm(current.countryCode) ? 1 : 0,
    samePlace(current, candidate) ? 1 : 0,
    sharedVibes(current, candidate),
    // dateYear is NaN for a missing date, and NaN never equals itself.
    dateYear(startOf(candidate)) === year ? 1 : 0,
  ];
}

/** Newest first: story date, then when it was written, then id (stable). */
function newestFirst(a, b) {
  return (
    dateTime(startOf(b)) - dateTime(startOf(a)) ||
    dateTime(b.createdAt) - dateTime(a.createdAt) ||
    String(a.id).localeCompare(String(b.id))
  );
}

/**
 * The previous and next published story in `current`'s trip, in trip order
 * (the trip page's order). Null when the story isn't in a trip.
 * @returns {?{ prev: ?object, next: ?object, position: number, total: number }}
 */
export function tripNeighbours(current, stories, trip = null) {
  if (!current?.tripId) return null;
  const inTrip = publicStories(stories).filter((s) => s.tripId === current.tripId);
  // The page's own story may not be in the list yet (e.g. a stale cache).
  if (!inTrip.some((s) => s.id === current.id)) inTrip.push(current);
  const ordered = sortPostsByJourney(inTrip, trip);
  const index = ordered.findIndex((s) => s.id === current.id);
  return {
    prev: ordered[index - 1] ?? null,
    next: ordered[index + 1] ?? null,
    position: index + 1,
    total: ordered.length,
  };
}

/**
 * Up to `limit` other published stories, best related first (see
 * `relatedness`), newest first among equals, so a story with nothing in
 * common still gets the latest ones. Never `current` or anything in `exclude`.
 * @param {object} current
 * @param {object[]} stories
 * @param {{ exclude?: Iterable<string>, limit?: number }} [options]
 */
export function rankRelatedStories(current, stories, { exclude = [], limit = MORE_STORIES_LIMIT } = {}) {
  const skip = new Set([current?.id, ...exclude]);
  return publicStories(stories)
    .filter((s) => !skip.has(s.id))
    .map((story) => ({ story, score: relatedness(current, story) }))
    .sort((a, b) => {
      for (let i = 0; i < a.score.length; i++) {
        if (a.score[i] !== b.score[i]) return b.score[i] - a.score[i];
      }
      return newestFirst(a.story, b.story);
    })
    .slice(0, Math.max(0, limit))
    .map(({ story }) => story);
}

/**
 * Both footer sections for a story page. `journey` is null outside a trip;
 * `more` never repeats the journey's previous/next story and is empty only
 * when there is no other story to show.
 */
export function storyFooter(current, stories, trip = null) {
  const journey = tripNeighbours(current, stories, trip);
  const shown = [journey?.prev?.id, journey?.next?.id].filter(Boolean);
  return { journey, more: rankRelatedStories(current, stories, { exclude: shown }) };
}
