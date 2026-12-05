import { useEffect, useRef, useState } from "react";
import { Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { STYLE_URL, themedStyle } from "../GlobeMap/mapStyle";

// Same worker fix as GlobeMap (this chunk loads on its own, when Info opens).
setWorkerUrl(workerUrl);

// Town-level: about 50 km across the panel, so the soft circle reads as
// "around here", never as an exact spot.
const INFO_ZOOM = 9;
// The viewer and its Info panel are always dark.
const THEME = "dark";

function areaElement() {
  const el = document.createElement("div");
  el.className = "photo-viewer-map-area";
  return el;
}

/**
 * The Info panel's small map: still, flat, the app's own map style, centred
 * on the published (already rounded) point with a soft area marker. Not
 * interactive; the map credits stay visible as required.
 * @param {{ point: {lat:number,lng:number}, label: string }} props
 */
export default function PhotoInfoMap({ point, label }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerRef = useRef(null);
  const [status, setStatus] = useState("loading");
  const firstPointRef = useRef(point);

  useEffect(() => {
    const first = firstPointRef.current;
    let map;
    try {
      map = new MapLibreMap({
        container: containerRef.current,
        center: [first.lng, first.lat],
        zoom: INFO_ZOOM,
        interactive: false,
        pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
        attributionControl: { compact: false },
      });
    } catch (err) {
      console.error("Failed to create the photo map", err);
      setStatus("error");
      return undefined;
    }
    mapRef.current = map;
    map.setStyle(STYLE_URL, { transformStyle: (_previous, next) => themedStyle(next, THEME) });
    map.once("load", () => setStatus("ready"));
    map.on("error", (e) => {
      console.error("Photo map error", e.error ?? e);
      if (!map.isStyleLoaded()) setStatus((s) => (s === "ready" ? s : "error"));
    });
    markerRef.current = new Marker({ element: areaElement(), anchor: "center" }).setLngLat([first.lng, first.lat]).addTo(map);
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);
    return () => {
      observer.disconnect();
      markerRef.current?.remove();
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // Paging photos with Info open: jump, don't fly.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.jumpTo({ center: [point.lng, point.lat], zoom: INFO_ZOOM });
    markerRef.current?.setLngLat([point.lng, point.lat]);
  }, [point.lat, point.lng]);

  return (
    <div className="photo-viewer-map" role="img" aria-label={`Map around ${label}`}>
      <div ref={containerRef} className="photo-viewer-map-canvas" />
      {status === "error" && <p className="photo-viewer-map-error">Map unavailable.</p>}
    </div>
  );
}
