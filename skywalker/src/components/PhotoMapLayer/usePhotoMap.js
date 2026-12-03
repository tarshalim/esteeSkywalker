import { useCallback, useEffect, useMemo, useState } from "react";
import { boundsCenter, groupByDate, groupPlaces, parsePhotoCollection, photoBounds, photoSourceData } from "../../lib/photoMap";
import { mergePhotoSets } from "../../lib/sitePhotos";

const DATA_URL = "/photo-map/photos.geojson";
const NO_PHOTOS = [];

async function loadCollection() {
  const res = await fetch(DATA_URL);
  // A single-page-app fallback (dev server, rewrites on the host) answers a
  // missing file with index.html and a 200: that's "not published" too.
  const isHtml = (res.headers.get("content-type") ?? "").includes("text/html");
  const missing = res.status === 404 || (res.ok && isHtml);
  if (res.ok && !missing) return { collection: await res.json(), sample: false };
  // Nothing published yet: in development, show the sample so the map works
  // straight away. The sample module is never part of a production build.
  if (missing && import.meta.env.DEV) {
    const { loadSamplePhotoMap } = await import("../../dev/samplePhotoMap");
    return { collection: await loadSamplePhotoMap(), sample: true };
  }
  if (missing) return { collection: { type: "FeatureCollection", features: [] }, sample: false };
  throw new Error(`Photo map request failed (${res.status})`);
}

/**
 * The photo map's data and selection, for /globe: the imported photos, which
 * day and photo are selected, whether the heatmap shows, the places, and
 * the place the sheet is filtered to (`gridDates` / `gridByDate`).
 *
 * One dataset: the photos published by the import script plus `sitePhotos`
 * (gallery uploads and photos in published posts, lib/sitePhotos). Site
 * photos show at once; imported ones join when their file has loaded.
 *
 * `status`: "off" (not enabled) | "loading" | "ready" | "empty" | "error"
 * ("error" only when the import file failed and there's nothing else to show).
 * `sample`: true when the imported part is the dev sample.
 */
export function usePhotoMap(enabled, sitePhotos = NO_PHOTOS) {
  const [state, setState] = useState({ status: enabled ? "loading" : "off", photos: [], sample: false, error: null });
  const [selectedPhotoId, setSelectedPhotoId] = useState(null);
  const [selectedDate, setSelectedDate] = useState(null);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, status: "loading", error: null }));
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    loadCollection()
      .then(({ collection, sample }) => {
        if (cancelled) return;
        const photos = parsePhotoCollection(collection);
        // Shown in the map's credits (e.g. "Place names: GeoNames (CC BY 4.0)").
        const credit = typeof collection.meta?.credit === "string" ? collection.meta.credit : "";
        setState({ status: photos.length ? "ready" : "empty", photos, sample, credit, error: null });
      })
      .catch((error) => {
        console.error("Failed to load the photo map", error);
        if (!cancelled) setState({ status: "error", photos: [], sample: false, error });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, attempt]);

  // Imported + site photos, newest day first.
  const site = enabled ? sitePhotos : NO_PHOTOS;
  const photos = useMemo(() => mergePhotoSets(state.photos, site), [state.photos, site]);
  const status =
    state.status === "off"
      ? "off"
      : photos.length
        ? "ready"
        : state.status === "ready"
          ? "empty"
          : state.status;
  const sourceData = useMemo(() => photoSourceData(photos), [photos]);
  const { byDate, dates } = useMemo(() => groupByDate(photos), [photos]);
  const photosById = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  const selectedPhoto = selectedPhotoId ? photosById.get(selectedPhotoId) ?? null : null;

  // Places, and the one the sheet is filtered to (null: everywhere).
  const places = useMemo(() => groupPlaces(photos), [photos]);
  const [place, setPlace] = useState(null);
  const gridPhotos = useMemo(
    () => (place ? places.find((p) => p.name === place)?.photos ?? [] : photos),
    [place, places, photos]
  );
  const { byDate: gridByDate, dates: gridDates } = useMemo(() => groupByDate(gridPhotos), [gridPhotos]);

  /** Select a photo (its day comes with it), or clear with null. */
  const selectPhoto = useCallback((photo) => {
    setSelectedPhotoId(photo?.id ?? null);
    if (photo) setSelectedDate(photo.takenAt);
  }, []);

  /** Select a day (within the place filter); its first photo becomes the pin. */
  const selectDate = useCallback(
    (date) => {
      setSelectedDate(date);
      setSelectedPhotoId(date ? gridByDate.get(date)?.[0]?.id ?? null : null);
    },
    [gridByDate]
  );

  /** A fly target framing a day's photos (bounds, plus a centre for globes without fitBounds). */
  const targetForDate = useCallback(
    (date) => {
      const bounds = photoBounds(gridByDate.get(date) ?? []);
      return bounds ? { ...boundsCenter(bounds), altitude: 0.3, bounds } : null;
    },
    [gridByDate]
  );

  /**
   * Show one place: filter the sheet to it, select its newest photo, and
   * return a fly target framing it.
   */
  const focusPlace = useCallback(
    (name) => {
      const found = places.find((p) => p.name === name);
      if (!found) return null;
      setPlace(name);
      setSelectedPhotoId(found.cover.id);
      setSelectedDate(found.cover.takenAt);
      const bounds = photoBounds(found.photos);
      return bounds ? { ...boundsCenter(bounds), altitude: 0.3, bounds } : null;
    },
    [places]
  );
  const clearPlace = useCallback(() => setPlace(null), []);

  /** Where "recenter" goes: the selected day's photos, else all of them. */
  const recenterTarget = useCallback(() => {
    if (selectedDate) return targetForDate(selectedDate);
    const bounds = photoBounds(photos);
    return bounds ? { ...boundsCenter(bounds), altitude: 0.3, bounds } : null;
  }, [selectedDate, targetForDate, photos]);

  const photoById = useCallback((id) => photosById.get(id) ?? null, [photosById]);

  return useMemo(
    () => ({
      ...state,
      // The merged set and its status, not just the imported part.
      photos,
      status,
      sourceData,
      byDate,
      dates,
      selectedDate,
      selectedPhoto,
      showHeatmap,
      setShowHeatmap,
      selectPhoto,
      selectDate,
      recenterTarget,
      targetForDate,
      photoById,
      reload,
      places,
      place,
      gridDates,
      gridByDate,
      focusPlace,
      clearPlace,
    }),
    [
      places,
      place,
      gridDates,
      gridByDate,
      focusPlace,
      clearPlace,
      state,
      photos,
      status,
      sourceData,
      byDate,
      dates,
      selectedDate,
      selectedPhoto,
      showHeatmap,
      selectPhoto,
      selectDate,
      recenterTarget,
      targetForDate,
      photoById,
      reload,
    ]
  );
}
