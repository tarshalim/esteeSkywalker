import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, Crosshair, Earth } from "lucide-react";
import GlobeMenu from "./GlobeMenu";
import "./GlobeControls.css";

const pop = {
  initial: { opacity: 0, scale: 0.8 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 0.8 },
  transition: { duration: 0.18 },
};

/**
 * Frosted round buttons floating over the globe, as on a phone photo map:
 * back (top left), whole-globe zoom-out under it once zoomed in, a "…" menu
 * (top right) and recenter (bottom right). Each is shown only when its
 * handler is given.
 *
 * @param {?function} onBack
 * @param {boolean} zoomedIn - shows the zoom-out button
 * @param {function} onZoomOut
 * @param {?object[]} menuItems - see GlobeMenu
 * @param {boolean} menuHidden - e.g. while the location card covers the top right
 * @param {?function} onRecenter
 */
export default function GlobeControls({ onBack = null, zoomedIn, onZoomOut, menuItems = null, menuHidden = false, onRecenter = null }) {
  return (
    <>
      <div className="globe-controls-column is-top-left">
        {onBack && (
          <button type="button" className="globe-control" onClick={onBack} aria-label="Back" title="Back">
            <ChevronLeft size={22} strokeWidth={2.25} aria-hidden="true" />
          </button>
        )}
        <AnimatePresence>
          {zoomedIn && (
            <motion.button
              {...pop}
              key="zoom-out"
              type="button"
              className="globe-control"
              onClick={onZoomOut}
              aria-label="Zoom out to the whole globe"
              title="Show the whole globe"
              whileTap={{ scale: 0.92 }}
            >
              <Earth size={20} strokeWidth={2.25} aria-hidden="true" />
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {menuItems?.length > 0 && !menuHidden && (
        <div className="globe-controls-column is-top-right">
          <GlobeMenu items={menuItems} />
        </div>
      )}

      {onRecenter && (
        <div className="globe-controls-column is-bottom-right">
          <button type="button" className="globe-control" onClick={onRecenter} aria-label="Recenter on photos" title="Recenter on photos">
            <Crosshair size={21} strokeWidth={2.25} aria-hidden="true" />
          </button>
        </div>
      )}
    </>
  );
}
