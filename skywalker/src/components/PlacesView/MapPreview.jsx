import { useEffect, useRef, useState } from "react";
import { Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { useTheme } from "../../lib/theme";
import { applyThemePaint, STYLE_URL, themedStyle } from "../GlobeMap/mapStyle";

// Same worker fix as GlobeMap (this chunk can load on its own).
setWorkerUrl(workerUrl);

// A region around the place, like a phone photo map's Places card.
const PREVIEW_ZOOM = 4.6;

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function pinElement() {
  const el = document.createElement("div");
  el.className = "places-preview-pin";
  el.innerHTML = '<span class="places-preview-pin-photo"><img alt="" /></span>';
  return el;
}

/**
 * The Places screen's map card: a still, flat map (the globe's colours)
 * around `place`, with a round photo pin on it. Not interactive; the map
 * credits stay visible as required.
 */
export default function MapPreview({ place }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const originalLayersRef = useRef(null);
  const [status, setStatus] = useState("loading");
  const { theme } = useTheme();
  const mountRef = useRef({ place, theme });

  useEffect(() => {
    const { place: first, theme: firstTheme } = mountRef.current;
    let map;
    try {
      map = new MapLibreMap({
        container: containerRef.current,
        center: [first?.lng ?? 103.8, first?.lat ?? 1.35],
        zoom: PREVIEW_ZOOM,
        interactive: false,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        attributionControl: { compact: false },
      });
    } catch (err) {
      console.error("Failed to create the map preview", err);
      setStatus("error");
      return undefined;
    }
    mapRef.current = map;
    map.setStyle(STYLE_URL, {
      transformStyle: (_previous, next) => {
        originalLayersRef.current = next.layers;
        return themedStyle(next, firstTheme);
      },
    });
    map.once("load", () => setStatus("ready"));
    map.on("error", (e) => {
      console.error("Map preview error", e.error ?? e);
      if (!map.isStyleLoaded()) setStatus((s) => (s === "ready" ? s : "error"));
    });
    markerRef.current = new Marker({ element: pinElement(), anchor: "bottom" });
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      markerRef.current?.remove();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // Follow the highlighted place.
  useEffect(() => {
    const map = mapRef.current;
    const marker = markerRef.current;
    if (!map || !marker || !place) return;
    marker.setLngLat([place.lng, place.lat]).addTo(map);
    map.getCanvas().setAttribute("aria-label", `Map around ${place.name}`);
    const img = marker.getElement().querySelector("img");
    if (img.getAttribute("src") !== place.cover.thumbnailUrl) img.src = place.cover.thumbnailUrl;
    map.easeTo({ center: [place.lng, place.lat], zoom: PREVIEW_ZOOM, duration: prefersReducedMotion() ? 0 : 600 });
  }, [place]);

  useEffect(() => {
    const map = mapRef.current;
    if (status === "ready" && map && originalLayersRef.current) applyThemePaint(map, originalLayersRef.current, theme);
  }, [status, theme]);

  return (
    <div className="places-preview">
      <div ref={containerRef} className="places-preview-map" />
      {status === "error" && <p className="places-preview-error">Map preview unavailable.</p>}
    </div>
  );
}
