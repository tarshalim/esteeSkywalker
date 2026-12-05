import { useEffect, useState } from "react";
import { createCountriesLoader, subscribeCountries } from "../lib/countriesLoader";

// One shared request: the globe, globe search and the pin-placement UI
// all read the same geojson, so fetch it once per page load.
const loadCountries = createCountriesLoader();

/**
 * Loads the world countries geojson once and shares it between the globe
 * (GlobeMap's country tint), useGlobeSearch (searching by country name even
 * before any photo/pin exists there) and live pin place names. A failed load
 * is retried while the component stays mounted (lib/countriesLoader.js).
 * @returns {object[]} geojson feature array, empty until loaded.
 */
export function useCountriesGeoJson() {
  const [countries, setCountries] = useState([]);

  useEffect(
    () =>
      subscribeCountries(setCountries, {
        load: loadCountries,
        onError: (err) => console.error("Failed to load countries, retrying", err),
      }),
    []
  );

  return countries;
}
