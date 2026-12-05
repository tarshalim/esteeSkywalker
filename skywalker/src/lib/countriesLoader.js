// Loads public/data/countries.geojson (Natural Earth 110m) for the globe's
// country tint, globe search, the editor's country picker and place names.
// One request is shared by every caller; a failure isn't cached, and the
// subscribers keep retrying (backing off, and at once when the browser comes
// back online), so a network blip doesn't leave the page without countries
// until a reload.

export const COUNTRIES_URL = "/data/countries.geojson";

const RETRY_BASE_MS = 2000;
const RETRY_MAX_MS = 30000;

/** Wait before retry number `attempt` (0-based): 2 s, 4 s, 8 s … capped at 30 s. */
export const retryDelayMs = (attempt) => Math.min(RETRY_BASE_MS * 2 ** attempt, RETRY_MAX_MS);

/**
 * A `load()` that fetches the countries once and shares the promise. It
 * rejects (and forgets the promise, so the next call fetches again) on a
 * network error, an HTTP error, a body that isn't JSON (an SPA fallback page)
 * or JSON that isn't a FeatureCollection.
 * @param {typeof fetch} [fetchImpl]
 * @returns {() => Promise<object[]>} resolves to the feature array
 */
export function createCountriesLoader(fetchImpl = (...args) => globalThis.fetch(...args)) {
  let promise = null;
  return function load() {
    if (!promise) {
      promise = Promise.resolve()
        .then(() => fetchImpl(COUNTRIES_URL))
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status} for ${COUNTRIES_URL}`);
          const geojson = await res.json();
          if (!Array.isArray(geojson?.features)) throw new Error(`${COUNTRIES_URL} has no features`);
          return geojson.features;
        });
      promise.catch(() => {
        promise = null;
      });
    }
    return promise;
  };
}

/**
 * Calls `onFeatures` once the countries load, retrying until they do (or
 * until unsubscribed). Only the first failure is reported to `onError`.
 * @returns {() => void} unsubscribe
 */
export function subscribeCountries(
  onFeatures,
  { load, onError = () => {}, win = globalThis.window, setTimer = setTimeout, clearTimer = clearTimeout } = {}
) {
  let stopped = false;
  let inFlight = false;
  let attempt = 0;
  let timer = null;

  const tryLoad = () => {
    if (stopped || inFlight) return;
    clearTimer(timer);
    timer = null;
    inFlight = true;
    load().then(
      (features) => {
        inFlight = false;
        if (stopped) return;
        win?.removeEventListener?.("online", tryLoad);
        onFeatures(features);
      },
      (err) => {
        inFlight = false;
        if (stopped) return;
        if (attempt === 0) onError(err);
        timer = setTimer(tryLoad, retryDelayMs(attempt++));
      }
    );
  };

  win?.addEventListener?.("online", tryLoad);
  tryLoad();

  return () => {
    stopped = true;
    clearTimer(timer);
    win?.removeEventListener?.("online", tryLoad);
  };
}
