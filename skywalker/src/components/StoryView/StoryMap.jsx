import { useMemo } from "react";
import GlobeView from "../GlobeView/GlobeView";
import ErrorBoundary from "../ErrorBoundary/ErrorBoundary";

const NO_ITEMS = [];
const noop = () => {};
// About a city's width on screen (altitude is in globe radii, lib/mapCamera.js).
const CITY_ALTITUDE = 0.012;

/**
 * A story's map block: one marker at the chosen place on the app's own map.
 * Loads only when it nears the screen; page scrolling passes over it.
 * Places are stored rounded (~1 km), like everything public.
 */
export default function StoryMap({ place }) {
  const pins = useMemo(() => (place ? [{ id: "story-map-place", lat: place.lat, lng: place.lng, title: place.name }] : NO_ITEMS), [place]);
  const view = useMemo(() => (place ? { lat: place.lat, lng: place.lng, altitude: CITY_ALTITUDE } : null), [place]);
  if (!place) return null;
  return (
    <div className="story-map" role="img" aria-label={`Map of ${place.name}`}>
      <ErrorBoundary fallback={<div className="story-map-fallback">{place.name}</div>}>
        <GlobeView
          deferUntilVisible
          photos={NO_ITEMS}
          customPins={pins}
          selectedCountryCode={null}
          selectedLocationId={null}
          selectedCustomPinId={null}
          labelMode="always"
          showBorders
          showGrid={false}
          showAtmosphere={false}
          autoRotate={false}
          markerScale={6}
          initialView={view}
          // Start at the place itself, not zoomed out to fit the whole globe.
          fitInitialView={false}
          isPlacingPin={false}
          cooperativeGestures
          onViewportChange={noop}
          onCountryClick={noop}
          onCountryHover={noop}
          onPinClick={noop}
          onPinHover={noop}
          onCustomPinClick={noop}
          onPinDropAt={noop}
        />
      </ErrorBoundary>
    </div>
  );
}
