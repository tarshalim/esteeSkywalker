import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ChevronLeft } from "lucide-react";
import { formatItemCount } from "../../lib/photoMap";
import GlobeMenu from "../GlobeControls/GlobeMenu";
import MapPreview from "./MapPreview";
import "../GlobeControls/GlobeControls.css";
import "./PlacesView.css";

/**
 * The Places screen (/globe?view=places): "Places" with back and menu
 * buttons, a rounded map card with a photo pin, and every place as a row
 * (square thumbnail, name, item count). Full screen on phones; over the
 * photo side panel on desktop, so the globe stays in view. Picking a place
 * calls `onSelect(place)`; hovering or focusing one moves the map card.
 */
export default function PlacesView({ places, onBack, onSelect, menuItems = null }) {
  const [highlighted, setHighlighted] = useState(places[0] ?? null);
  const headingRef = useRef(null);

  // Focus starts on the heading; Esc goes back.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  return (
    <motion.section
      className="places-view"
      aria-labelledby="places-view-title"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 16 }}
      transition={{ duration: 0.2 }}
    >
      <header className="places-view-header">
        <button type="button" className="globe-control" onClick={onBack} aria-label="Back to the map" title="Back">
          <ChevronLeft size={22} strokeWidth={2.25} aria-hidden="true" />
        </button>
        <h1 id="places-view-title" ref={headingRef} tabIndex={-1}>
          Places
        </h1>
        {menuItems?.length ? <GlobeMenu items={menuItems} /> : <span className="places-view-header-gap" />}
      </header>

      {places.length === 0 ? (
        <p className="places-view-empty">No places yet. Photos published to the photo map are grouped here by place.</p>
      ) : (
        <>
          <MapPreview place={highlighted} />
          <ul className="places-view-list">
            {places.map((place) => (
              <li key={place.name}>
                <button
                  type="button"
                  className={`places-view-item${place === highlighted ? " is-highlighted" : ""}`}
                  onClick={() => onSelect(place)}
                  onMouseEnter={() => setHighlighted(place)}
                  onFocus={() => setHighlighted(place)}
                >
                  <img src={place.cover.thumbnailUrl} alt="" loading="lazy" decoding="async" />
                  <span className="places-view-item-text">
                    <span className="places-view-item-name">{place.name}</span>
                    <span className="places-view-item-count">{formatItemCount(place.count)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </motion.section>
  );
}
