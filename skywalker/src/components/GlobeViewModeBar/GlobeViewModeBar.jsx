import { useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, LayoutGrid, Layers, MapPin, Route, Ticket } from "lucide-react";
import { formatDateRange } from "../../lib/dateFilters";
import { VIEW_MODES } from "./viewModes";
import "./GlobeViewModeBar.css";

const MODE_META = {
  all: { label: "All", icon: Layers, hint: "Places, trips and photos together" },
  trips: { label: "Trips", icon: Route, hint: "Trip routes, one journey at a time" },
  places: { label: "Places", icon: MapPin, hint: "Every place you've pinned, without routes" },
  grid: { label: "Grid", icon: LayoutGrid, hint: "Every photo, newest first" },
};

const rise = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: 8 },
  transition: { duration: 0.18 },
};

/**
 * The globe's viewing options, a frosted segmented pill centred along the
 * bottom of the stage: All (overview), Trips (routes only) and Places (pins
 * only). In Trips view a stepper above it pages through the trips on the
 * globe: the arrows frame each route, the middle opens its story card.
 *
 * On /globe a fourth option, Grid, swaps the map for every photo in a grid.
 *
 * @param {"all"|"trips"|"places"|"grid"} mode
 * @param {string[]} modes - the options offered, in order (default: the map modes)
 * @param {function(string)} onModeChange
 * @param {{ trip: object }[]} trips - from tripsOnGlobe
 * @param {?string} activeTripId - the trip the stepper is on (null: none yet)
 * @param {function(number)} onStep - -1 / +1
 * @param {function(object)} onOpenTrip - an entry of `trips`
 */
export default function GlobeViewModeBar({ mode, modes = VIEW_MODES, onModeChange, trips, activeTripId, onStep, onOpenTrip }) {
  const groupRef = useRef(null);
  const index = trips.findIndex((t) => t.trip.id === activeTripId);
  const active = index >= 0 ? trips[index] : null;

  // Radio-group keys: arrows move (and select) along the pill.
  const handleKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = modes[(modes.indexOf(mode) + step + modes.length) % modes.length];
    onModeChange(next);
    groupRef.current?.querySelector(`[data-mode="${next}"]`)?.focus();
  };

  return (
    <div className="globe-view-modes" data-tour="view-modes">
      <AnimatePresence initial={false}>
        {mode === "trips" && (
          <motion.div {...rise} key="stepper" className="globe-view-stepper" aria-label="Trips on the globe" role="group">
            {trips.length === 0 ? (
              <span className="globe-view-stepper-empty">No trips on the globe yet</span>
            ) : (
              <>
                <button type="button" className="globe-view-step" onClick={() => onStep(-1)} aria-label="Previous trip" title="Previous trip">
                  <ChevronLeft size={18} strokeWidth={2.25} aria-hidden="true" />
                </button>
                {active ? (
                  <button
                    type="button"
                    className="globe-view-trip"
                    onClick={() => onOpenTrip(active)}
                    title={`Open ${active.trip.title}`}
                  >
                    <Ticket size={15} strokeWidth={2.25} aria-hidden="true" className="globe-view-trip-icon" />
                    <span className="globe-view-trip-text">
                      <span className="globe-view-trip-title">{active.trip.title || "Untitled trip"}</span>
                      <span className="globe-view-trip-meta">
                        {[formatDateRange(active.trip.startDate, active.trip.endDate), `${index + 1}/${trips.length}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </button>
                ) : (
                  <button type="button" className="globe-view-trip" onClick={() => onStep(1)}>
                    <span className="globe-view-trip-text">
                      <span className="globe-view-trip-title">
                        {trips.length} trip{trips.length === 1 ? "" : "s"}
                      </span>
                      <span className="globe-view-trip-meta">Step through them</span>
                    </span>
                  </button>
                )}
                <button type="button" className="globe-view-step" onClick={() => onStep(1)} aria-label="Next trip" title="Next trip">
                  <ChevronRight size={18} strokeWidth={2.25} aria-hidden="true" />
                </button>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div ref={groupRef} className="globe-view-mode-bar" role="radiogroup" aria-label="View the globe by" onKeyDown={handleKeyDown}>
        {modes.map((id) => {
          const { label, icon: Icon, hint } = MODE_META[id];
          const checked = id === mode;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              data-mode={id}
              data-tour={id === "grid" ? "globe-grid" : undefined}
              className={`globe-view-mode${checked ? " is-active" : ""}`}
              onClick={() => onModeChange(id)}
              title={hint}
            >
              {checked && (
                <motion.span layoutId="globe-view-mode-thumb" className="globe-view-mode-thumb" transition={{ type: "spring", stiffness: 500, damping: 38 }} />
              )}
              <Icon size={15} strokeWidth={2.25} aria-hidden="true" className="globe-view-mode-icon" />
              <span className="globe-view-mode-label">{label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
