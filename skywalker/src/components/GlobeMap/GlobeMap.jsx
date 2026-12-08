import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
// Vite's dependency pre-bundling moves maplibre-gl.mjs away from its worker,
// which breaks the library's own `new URL("./maplibre-gl-worker.mjs",
// import.meta.url)` lookup; hand it the emitted worker file instead.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useTheme } from "../../lib/theme";
import { angularDistanceDeg } from "../../lib/geo";
import { altitudeToZoom, fitGlobeZoom, MAX_ZOOM, MIN_ZOOM, wrapLng, zoomToAltitude } from "../../lib/mapCamera";
import { useCountriesGeoJson } from "../../hooks/useCountriesGeoJson";
import LoadingSpinner from "../LoadingSpinner/LoadingSpinner";
import { applyThemePaint, skyFor, STYLE_URL, themedStyle } from "./mapStyle";
import { paletteFor } from "./palette";
import {
  addOverlayLayers,
  applyOverlayPalette,
  LAYER,
  setArcs,
  setBasemapBorders,
  setCountries,
  setCountryFill,
  setPins,
  setVisible,
} from "./layers";
import {
  arcData,
  arcFeatures,
  combinePins,
  countryFeatures,
  countryFillExpression,
  pinFeatures,
  visitedCodes,
} from "./markers";
import { lngLatAtPoint, pointAtLngLat } from "./projection";
import {
  ensurePhotoMapLayers,
  applyPhotoMapPalette,
  setHeatmapVisible,
  setPhotoData,
  setSelectedDay,
  setSelectedPhotoPin,
} from "./photoMapLayers";
import { createDroppedPinElement } from "./droppedPin";
import { useAutoRotate } from "./useAutoRotate";
import { useMapInteractions } from "./useMapInteractions";
import { useMarkerAnimation } from "./useMarkerAnimation";
import "./GlobeMap.css";

setWorkerUrl(workerUrl);

const DEFAULT_VIEW = { lat: 15, lng: 95, altitude: 2.1 };
// Fly-to framing when the target doesn't carry its own altitude.
const FLY_TO_ALTITUDE = 0.45;
const VIEWPORT_DEBOUNCE_MS = 150;
const NONE = [];

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Visible bounds as plain numbers, longitudes wrapped; the whole world once it spans 360°. */
function boundsOf(map) {
  const b = map.getBounds();
  if (b.getEast() - b.getWest() >= 360) return { west: -180, south: b.getSouth(), east: 180, north: b.getNorth() };
  return { west: wrapLng(b.getWest()), south: b.getSouth(), east: wrapLng(b.getEast()), north: b.getNorth() };
}

/**
 * The globe: MapLibre with OpenFreeMap liberty (recoloured), globe
 * projection zoomed out, street map zoomed in. A view and event source
 * only; selection and data state live in the callers (GlobeExplorer, the
 * editor's picker, the Account preview), which load it through GlobeView.
 *
 * - `photos` (clustered into photo spots), `customPins` (locations; with
 *   `posts` they're red story pins) and `journeys` ([{ trip, pinId }]: a pin
 *   per placed stop, arcs between them) are the markers; `blogs` only mark
 *   countries as visited. `selected*` ids highlight one of each kind;
 *   `selectedTripId` lights one trip's route (the "Trips" view's stepper).
 * - Clicking a marker calls onPinClick / onCustomPinClick / onStopClick
 *   with it (null when it was already selected); an arc opens its first
 *   stop. `onSurfaceClick` ({lat, lng}), when given, takes clicks on the
 *   map itself (the add-stop prompt) and turns country selection off.
 * - `isPlacingPin`: the next click anywhere calls onPinDropAt; `pendingPin`
 *   shows the red dropped pin (pulsing when `suggested`). `lockRotation`
 *   stops panning (zoom still works) and `panOnly` keeps the grab cursor:
 *   the picker's Pin and Explore modes.
 * - Camera props and callbacks use {lat, lng, altitude} (globe radii;
 *   lib/mapCamera converts to zoom). `flyToTarget` re-flies for every new
 *   object; viewports also carry the real visible `bounds`.
 * - `ref` exposes coordsAtClientPoint(clientX, clientY) -> {lat,lng} | null
 *   (null off the globe or under another element) and clientPointOf(lat,
 *   lng) -> {x, y, visible}, `visible` false on the far side.
 * - `cooperativeGestures` (the homepage embed): ctrl/⌘ + scroll and two
 *   fingers move the map, so the page still scrolls past it.
 * - Journey arcs are drawn on the surface rather than lifted above it.
 * - `photoMap` (/globe, from usePhotoMap): heatmap of all photos (imported + site),
 *   the selected day's dots and a photo pin on the selected photo. A tap
 *   near a photo selects it. A fly target with `bounds` frames them;
 *   `keepZoom` moves without zooming.
 * - `cameraPadding` (a ref, { bottom }): map height covered by the photo
 *   sheet; fly-tos centre in what's still visible. `bottomInset` (px): the
 *   same, set when the sheet comes to rest; the map re-centres above it.
 */
export default function GlobeMap({
  ref,
  photos = NONE,
  customPins = NONE,
  journeys = NONE,
  blogs = NONE,
  selectedCountryCode = null,
  selectedLocationId = null,
  selectedCustomPinId = null,
  selectedStopId = null,
  selectedTripId = null,
  showPhotoSpots = true,
  labelMode = "hover",
  showBorders = true,
  showGrid = false,
  showAtmosphere = true,
  autoRotate = true,
  markerScale = 1,
  initialView = DEFAULT_VIEW,
  fitInitialView = true,
  isPlacingPin = false,
  lockRotation = false,
  panOnly = false,
  pendingPin = null,
  flyToTarget = null,
  cooperativeGestures = false,
  photoMap = null,
  cameraPadding = null,
  bottomInset = 0,
  onViewportChange = null,
  onCameraChange = null,
  onCountryClick,
  onCountryHover,
  onPinClick,
  onPinHover,
  onCustomPinClick,
  onStopClick = null,
  onSurfaceClick = null,
  onPinDropAt,
  loading = false,
  loadingLabel = "Loading globe…",
}) {
  const wrapperRef = useRef(null);
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  // liberty's untouched layers, the base every theme repaint resolves against.
  const originalLayersRef = useRef(null);
  const [status, setStatus] = useState("loading"); // "loading" | "ready" | "error"
  const [stageHeight, setStageHeight] = useState(600);
  const { theme } = useTheme();
  const palette = paletteFor(theme);
  const countries = useCountriesGeoJson();

  // Mount-time values and the latest callbacks, read from inside map events.
  const mountRef = useRef({ initialView, fitInitialView, flyToTarget, theme, showAtmosphere, palette, cooperativeGestures });
  const callbacksRef = useRef({ onViewportChange, onCameraChange });
  callbacksRef.current = { onViewportChange, onCameraChange };
  // The fly target already applied (the mount one counts), so it isn't re-flown.
  const flownRef = useRef(flyToTarget);

  const pointOfView = useCallback((map, withBounds = false) => {
    const { lat, lng } = map.getCenter();
    const pov = { lat, lng: wrapLng(lng), altitude: zoomToAltitude(map.getZoom(), map.getContainer().clientHeight) };
    return withBounds ? { ...pov, bounds: boundsOf(map) } : pov;
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const mount = mountRef.current;
    const { clientWidth: width, clientHeight: height } = container;
    const target = mount.flyToTarget;
    const view = target
      ? { lat: target.lat, lng: target.lng, altitude: target.altitude ?? FLY_TO_ALTITUDE }
      : mount.initialView;
    let zoom = altitudeToZoom(view.altitude, height);
    if (!target && mount.fitInitialView) zoom = Math.min(zoom, fitGlobeZoom(width, height));

    let map;
    try {
      map = new MapLibreMap({
        container,
        center: [view.lng, view.lat],
        zoom,
        minZoom: MIN_ZOOM,
        maxZoom: MAX_ZOOM,
        maxPitch: 0,
        // 3x phone screens: draw at 2x. Over twice fewer pixels for the
        // heatmap and tiles, hardly visible on a map.
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        cooperativeGestures: mount.cooperativeGestures,
        // OpenFreeMap / OpenMapTiles / OpenStreetMap credit is required by
        // their licences: always shown as a small line, no "i" toggle.
        attributionControl: { compact: false },
      });
    } catch (err) {
      // No WebGL (old device, blocked GPU) throws here.
      console.error("Failed to create the map", err);
      setStatus("error");
      return undefined;
    }
    mapRef.current = map;
    map.getCanvas().setAttribute("aria-label", "Interactive globe map");

    // North stays up and the camera looks straight down, like the old globe.
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.touchPitch.disable();
    map.keyboard.disableRotation();

    map.setStyle(STYLE_URL, {
      transformStyle: (_previous, next) => {
        originalLayersRef.current = next.layers;
        return {
          ...themedStyle(next, mount.theme),
          projection: { type: "globe" },
          sky: skyFor(mount.theme, mount.showAtmosphere),
        };
      },
    });

    let viewportTimer = 0;
    const reportViewport = () => callbacksRef.current.onViewportChange?.(pointOfView(map, true));
    map.on("move", () => {
      callbacksRef.current.onCameraChange?.(pointOfView(map));
      clearTimeout(viewportTimer);
      viewportTimer = setTimeout(reportViewport, VIEWPORT_DEBOUNCE_MS);
    });
    map.once("load", () => {
      addOverlayLayers(map, mount.palette);
      setStatus("ready");
      reportViewport();
      callbacksRef.current.onCameraChange?.(pointOfView(map));
    });
    map.on("error", (e) => {
      console.error("Map error", e.error ?? e);
      // Only a style that never arrived is fatal; a stray tile error isn't.
      if (!map.isStyleLoaded()) setStatus((s) => (s === "ready" ? s : "error"));
    });

    // The stage resizes without a window resize (side panel, sheet, dialogs).
    const observer = new ResizeObserver(() => {
      map.resize();
      setStageHeight(container.clientHeight);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      clearTimeout(viewportTimer);
      mapRef.current = null;
      map.remove();
    };
  }, [pointOfView]);

  const isReady = status === "ready";

  // --- Data ------------------------------------------------------------------

  const selection = useMemo(
    () => ({ selectedLocationId, selectedCustomPinId, selectedStopId, selectedTripId }),
    [selectedLocationId, selectedCustomPinId, selectedStopId, selectedTripId]
  );
  // Photo spots can be hidden (the "Trips" view) while photos still tint their countries.
  const pins = useMemo(
    () => combinePins(showPhotoSpots ? photos : NONE, customPins, journeys),
    [showPhotoSpots, photos, customPins, journeys]
  );
  const arcs = useMemo(() => arcData(journeys), [journeys]);
  const visited = useMemo(() => visitedCodes(photos, blogs), [photos, blogs]);
  const photoCountByCountry = useMemo(() => {
    const counts = new Map();
    for (const p of photos) if (p.countryCode) counts.set(p.countryCode, (counts.get(p.countryCode) ?? 0) + 1);
    return counts;
  }, [photos]);

  useEffect(() => {
    if (isReady) setCountries(mapRef.current, countryFeatures(countries));
  }, [isReady, countries]);

  useEffect(() => {
    if (isReady) setCountryFill(mapRef.current, countryFillExpression(visited, selectedCountryCode, palette));
  }, [isReady, visited, selectedCountryCode, palette]);

  useEffect(() => {
    if (!isReady) return;
    const { features, icons } = pinFeatures(pins, selection, palette, stageHeight);
    setPins(mapRef.current, features, icons);
  }, [isReady, pins, selection, palette, stageHeight]);

  useEffect(() => {
    if (isReady) setArcs(mapRef.current, arcFeatures(arcs, pins, selection));
  }, [isReady, arcs, pins, selection]);

  // --- Photo map (/globe only) ----------------------------------------------

  const photoSource = photoMap?.sourceData ?? null;
  const hasPhotoMap = Boolean(photoSource?.features.length);
  const heatmapOn = hasPhotoMap && photoMap.showHeatmap;
  const selectedPhoto = photoMap?.selectedPhoto ?? null;
  const selectedDay = photoMap?.selectedDate ?? null;

  // The photo layers are added with the first photos, carrying their credit.
  const [photoLayers, setPhotoLayers] = useState(false);
  const photoCredit = photoMap?.credit ?? "";
  // Only the initial dot colour; theme changes go through applyPhotoMapPalette.
  const paletteRef = useRef(palette);
  paletteRef.current = palette;
  useEffect(() => {
    if (!isReady || !hasPhotoMap) return;
    ensurePhotoMapLayers(mapRef.current, paletteRef.current, photoCredit);
    setPhotoData(mapRef.current, photoSource);
    setPhotoLayers(true);
  }, [isReady, hasPhotoMap, photoSource, photoCredit]);
  useEffect(() => {
    if (isReady) setHeatmapVisible(mapRef.current, heatmapOn);
  }, [isReady, heatmapOn, photoLayers]);
  useEffect(() => {
    if (isReady) setSelectedDay(mapRef.current, selectedDay);
  }, [isReady, selectedDay, photoLayers]);
  useEffect(() => {
    if (isReady) setSelectedPhotoPin(mapRef.current, selectedPhoto);
  }, [isReady, selectedPhoto, photoLayers]);

  useMarkerAnimation(mapRef, {
    ready: isReady,
    palette,
    animateArcs: arcs.length > 0,
  });

  // --- Display settings and theme -------------------------------------------

  // Theme and atmosphere apply in place: no style reload, overlays survive.
  useEffect(() => {
    const map = mapRef.current;
    if (!isReady || !map || !originalLayersRef.current) return;
    applyThemePaint(map, originalLayersRef.current, theme);
    applyOverlayPalette(map, palette);
    applyPhotoMapPalette(map, palette);
    map.setSky(skyFor(theme, showAtmosphere));
  }, [isReady, theme, palette, showAtmosphere]);

  useEffect(() => {
    const map = mapRef.current;
    if (!isReady || !map) return;
    setBasemapBorders(map, showBorders);
    setVisible(map, LAYER.graticule, showGrid);
    setVisible(map, LAYER.labels, labelMode === "always");
  }, [isReady, showBorders, showGrid, labelMode]);

  // Picker "Pin" mode: the globe holds still (zoom still works).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (lockRotation) map.dragPan.disable();
    else map.dragPan.enable();
  }, [lockRotation, status]);

  useAutoRotate(mapRef, isReady && autoRotate);

  // --- Camera ----------------------------------------------------------------

  // The phone sheet came to rest covering `bottomInset` px: centre the map in
  // what's left, and pull a zoomed-out globe back so it still fits there.
  useEffect(() => {
    const map = mapRef.current;
    if (!isReady || !map) return undefined;
    const apply = () => {
      const { clientWidth, clientHeight } = map.getContainer();
      const covered = Math.min(bottomInset, clientHeight * 0.75);
      const zoom = map.getZoom() < 3 ? Math.min(map.getZoom(), fitGlobeZoom(clientWidth, clientHeight - covered)) : map.getZoom();
      map.easeTo({ padding: { top: 0, left: 0, right: 0, bottom: covered }, zoom, duration: prefersReducedMotion() ? 0 : 400 });
    };
    // Never cut a flight short (e.g. to a place picked in Places while the
    // sheet slides back): re-centre once the camera is at rest.
    if (!map.isMoving()) {
      apply();
      return undefined;
    }
    map.once("moveend", apply);
    return () => map.off("moveend", apply);
  }, [isReady, bottomInset]);

  // A new target object re-flies, even to the same spot. MapLibre's flyTo
  // pulls out and back in on long hops by itself; a grab cancels it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget || flownRef.current === flyToTarget) return;
    flownRef.current = flyToTarget;
    const { clientWidth, clientHeight } = map.getContainer();
    // Whatever covers the map's bottom (the photo sheet): centre in the rest.
    const covered = Math.min(cameraPadding?.current?.bottom ?? 0, clientHeight * 0.75);
    let zoom = flyToTarget.keepZoom
      ? map.getZoom()
      : altitudeToZoom(flyToTarget.altitude ?? FLY_TO_ALTITUDE, clientHeight - covered);
    // "Whole globe": pull back further if needed so it fits a narrow stage.
    if (flyToTarget.fitGlobe) zoom = Math.min(zoom, fitGlobeZoom(clientWidth, clientHeight - covered));
    const center = [flyToTarget.lng, flyToTarget.lat];
    const padding = { top: 0, left: 0, right: 0, bottom: covered };
    // Recenter / a day: frame a set of photos rather than a point.
    if (flyToTarget.bounds) {
      const edge = Math.min(64, clientWidth / 8, (clientHeight - covered) / 8);
      map.fitBounds(flyToTarget.bounds, {
        padding: { top: edge, left: edge, right: edge, bottom: edge + covered },
        maxZoom: 15,
        duration: prefersReducedMotion() ? 0 : 1400,
        essential: true,
      });
      return;
    }
    if (prefersReducedMotion()) {
      map.jumpTo({ center, zoom, padding });
      return;
    }
    const from = map.getCenter();
    const arcDeg = angularDistanceDeg(from.lat, from.lng, flyToTarget.lat, flyToTarget.lng);
    map.flyTo({ center, zoom, padding, duration: Math.min(Math.max(700 + arcDeg * 9, 900), 2200), essential: true });
  }, [flyToTarget, status, cameraPadding]);

  // --- Dropped pin -------------------------------------------------------------

  // The red pin anchored where a pin was dropped, clicked, searched or located.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pendingPin) return undefined;
    const marker = new Marker({ element: createDroppedPinElement(pendingPin), anchor: "center" })
      .setLngLat([pendingPin.lng, pendingPin.lat])
      .addTo(map);
    return () => marker.remove();
  }, [pendingPin]);

  // --- Interaction -------------------------------------------------------------

  const handlersRef = useRef(null);
  handlersRef.current = {
    pins,
    arcs,
    visited,
    photoCountByCountry,
    selectedCountryCode,
    isPlacingPin,
    photoMap: hasPhotoMap ? photoMap : null,
    onPinDropAt,
    onSurfaceClick,
    onCountryClick,
    onCountryHover,
    onPinHover,
    // Clicking the selected pin again deselects it (null).
    onPointClick: (d) => {
      if (d.kind === "stop") onStopClick?.(d.id === selectedStopId ? null : d);
      else if (d.kind === "custom") onCustomPinClick(d.id === selectedCustomPinId ? null : d);
      else onPinClick(d.id === selectedLocationId ? null : d);
    },
    // An arc opens the stop its leg starts from.
    onArcClick: (d) => {
      const stop = pins.find((p) => p.id === `stop:${d.tripId}:${d.from.id}`);
      if (stop) onStopClick?.(stop.id === selectedStopId ? null : stop);
    },
  };
  useMapInteractions(mapRef, isReady, handlersRef);

  useImperativeHandle(
    ref,
    () => ({
      coordsAtClientPoint(clientX, clientY) {
        const map = mapRef.current;
        const wrapper = wrapperRef.current;
        if (!map || !wrapper) return null;
        // Only count points where the globe is actually the topmost thing —
        // not under the search bar, a popover, or scrolled off-screen.
        if (!wrapper.contains(document.elementFromPoint(clientX, clientY))) return null;
        const rect = map.getContainer().getBoundingClientRect();
        return lngLatAtPoint(map, clientX - rect.left, clientY - rect.top);
      },
      clientPointOf(lat, lng) {
        const map = mapRef.current;
        if (!map) return null;
        const rect = map.getContainer().getBoundingClientRect();
        const { x, y, visible } = pointAtLngLat(map, lat, lng);
        return { x: rect.left + x, y: rect.top + y, visible };
      },
    }),
    []
  );

  const isThumbnail = markerScale > 1;
  return (
    <div
      ref={wrapperRef}
      className={`globe-map globe-map--${theme}${isPlacingPin ? " is-placing-pin" : ""}${panOnly ? " is-pan-only" : ""}`}
    >
      <div ref={containerRef} className="globe-map-canvas" />
      {status !== "error" && (!isReady || loading) && (
        <LoadingSpinner
          overlay
          size={isThumbnail ? "sm" : "lg"}
          label={isThumbnail ? null : loadingLabel}
          tone={theme === "dark" ? "light" : undefined}
        />
      )}
      {status === "error" && (
        <div className="globe-map-error" role="alert">
          The map couldn&rsquo;t load. Check your connection and reload the page.
        </div>
      )}
    </div>
  );
}
