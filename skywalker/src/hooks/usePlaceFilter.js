import { useCallback, useMemo, useState } from "react";
import { dateTime } from "../lib/dateFilters";
import {
  EMPTY_PLACE_FILTER,
  hasPlaceFilter,
  matchesPlaceFilter,
  placeFilterCrumbs,
  placeFilterOptions,
  resolvePlaceFilter,
  selectContinent,
  selectCountry,
  toggleCity,
} from "../lib/blogPlaces";

export const ALL_YEARS = "all";

const NO_YEARS = () => [];

/**
 * State and logic behind PlaceFilterBar: a cascading Continent -> Country ->
 * City/Region filter (lib/blogPlaces), plus an optional year and newest/oldest
 * sort. Generic over what's filtered (posts, trips, globe pins) — each item
 * just reports its places. Every caller owns its own instance, so two
 * sections on one page never share or reset each other's picks.
 *
 * Accessors must be stable (module-level or useCallback): they key the memos.
 *
 * @template T
 * @param {T[]} items
 * @param {{
 *   placesOf: (item: T) => import("../lib/blogPlaces").BlogPlace[],
 *   yearsOf?: (item: T) => number[],   // omit to hide the year tier
 *   timeOf?: (item: T) => ?string,      // omit to hide sorting (and keep `items` order)
 * }} accessors
 */
export function usePlaceFilter(items, { placesOf, yearsOf = NO_YEARS, timeOf = null }) {
  const [placeFilter, setPlaceFilter] = useState(EMPTY_PLACE_FILTER);
  const [activeYear, setActiveYear] = useState(ALL_YEARS);
  const [sortOrder, setSortOrder] = useState("newest");

  const entries = useMemo(() => items.map((item) => ({ item, places: placesOf(item) })), [items, placesOf]);
  const options = useMemo(() => placeFilterOptions(entries), [entries]);
  // A pick that's no longer on offer (item deleted/edited) quietly falls away.
  // Memoised: a stale pick resolves to a new object, and callers key resets on it.
  const place = useMemo(() => resolvePlaceFilter(placeFilter, options), [placeFilter, options]);
  const countryOptions = useMemo(
    () => (place.continent ? options.countries.filter((c) => c.continent === place.continent) : options.countries),
    [options, place.continent]
  );
  const cityOptions = useMemo(
    () => (place.country ? options.cities.filter((c) => c.countryCode === place.country) : []),
    [options, place.country]
  );

  const years = useMemo(
    () => [...new Set(items.flatMap(yearsOf).filter((y) => Number.isFinite(y) && y > 0))].sort((a, b) => b - a),
    [items, yearsOf]
  );
  // Same for a year that's gone.
  const year = activeYear !== ALL_YEARS && years.includes(Number(activeYear)) ? activeYear : ALL_YEARS;

  /** Does an item with these places (and years) pass the place and year tiers? */
  const matches = useCallback(
    (places, itemYears = null) =>
      matchesPlaceFilter(places, place) && (year === ALL_YEARS || !itemYears || itemYears.includes(Number(year))),
    [place, year]
  );

  const filtered = useMemo(() => {
    const kept = entries.filter(({ item, places }) => matches(places, yearsOf(item))).map((e) => e.item);
    if (!timeOf) return kept;
    return kept.sort((a, b) => {
      const diff = dateTime(timeOf(a)) - dateTime(timeOf(b));
      return sortOrder === "newest" ? -diff : diff;
    });
  }, [entries, matches, yearsOf, timeOf, sortOrder]);

  const placeActive = hasPlaceFilter(place);
  const hasActiveFilters = placeActive || year !== ALL_YEARS;

  return {
    filtered,
    matches,
    options,
    place,
    placeActive,
    countryOptions,
    cityOptions,
    crumbs: placeFilterCrumbs(place, options),
    // Picking a continent starts the lower tiers over; picking the active one goes back to All.
    selectContinent: (name) => setPlaceFilter(selectContinent(name === place.continent ? "" : name)),
    selectCountry: (code) => setPlaceFilter(selectCountry(place, code, options)),
    toggleCity: (key) => setPlaceFilter(toggleCity(place, key)),
    clearCities: () => setPlaceFilter({ ...place, cities: [] }),
    clearPlace: () => setPlaceFilter(EMPTY_PLACE_FILTER),
    years,
    activeYear: year,
    setActiveYear,
    sortable: Boolean(timeOf),
    sortOrder,
    toggleSortOrder: () => setSortOrder((s) => (s === "newest" ? "oldest" : "newest")),
    hasActiveFilters,
    clearFilters: () => {
      setPlaceFilter(EMPTY_PLACE_FILTER);
      setActiveYear(ALL_YEARS);
    },
  };
}
