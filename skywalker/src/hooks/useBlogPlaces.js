import { useMemo } from "react";
import { blogPlaces, buildGazetteer } from "../lib/blogPlaces";
import { useCountriesGeoJson } from "./useCountriesGeoJson";

/**
 * Every place each post belongs to (lib/blogPlaces: its own city, its trip
 * stops, where its photos were taken), keyed by post id. Shared by the
 * homepage feed, the blog trail and the globe so a post files under the same
 * continent / country / city everywhere.
 *
 * @param {Array} blogs - the posts to place (also the gazetteer's source, so pass what's shown, e.g. published only)
 * @param {Array} trips
 * @returns {{ placesById: Map<string, import("../lib/blogPlaces").BlogPlace[]>, countryFeatures: object[] }}
 */
export function useBlogPlaces(blogs, trips) {
  const countryFeatures = useCountriesGeoJson();
  const placesById = useMemo(() => {
    const tripsById = new Map(trips.map((t) => [t.id, t]));
    const gazetteer = buildGazetteer(blogs, trips, countryFeatures);
    return new Map(blogs.map((b) => [b.id, blogPlaces(b, { trip: tripsById.get(b.tripId) ?? null, gazetteer, countryFeatures })]));
  }, [blogs, trips, countryFeatures]);
  return { placesById, countryFeatures };
}
