import { useEffect } from "react";
import { wrapLng } from "../../lib/mapCamera";

// About the old globe's pace (OrbitControls autoRotateSpeed 0.8 ≈ 4.8°/s).
const DEG_PER_SECOND = 4;
// Only spin a globe, not a street map.
const MAX_ROTATE_ZOOM = 4;
// Rotation picks up again this long after the last touch, drag or wheel.
const RESUME_AFTER_MS = 1500;

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Slowly turns the globe eastward while `enabled`, zoomed out and left alone.
 * Any user gesture or camera flight pauses it; it never fights the user.
 * Off entirely for reduced motion.
 *
 * @param {React.RefObject<import("maplibre-gl").Map|null>} mapRef
 * @param {boolean} enabled
 */
export function useAutoRotate(mapRef, enabled) {
  useEffect(() => {
    const map = mapRef.current;
    if (!enabled || !map || prefersReducedMotion()) return undefined;

    let frame = 0;
    let last = 0;
    let pausedUntil = 0;
    const container = map.getCanvasContainer();
    const pause = () => {
      pausedUntil = performance.now() + RESUME_AFTER_MS;
    };
    const events = ["pointerdown", "pointermove", "wheel", "touchstart", "keydown"];
    // pointermove only counts while a button is held (a drag), not a hover.
    const onEvent = (e) => {
      if (e.type === "pointermove" && !e.buttons) return;
      pause();
    };
    for (const type of events) container.addEventListener(type, onEvent, { passive: true });

    const step = (now) => {
      const dt = Math.min((now - (last || now)) / 1000, 0.1);
      last = now;
      if (now > pausedUntil && !map.isMoving() && map.getZoom() < MAX_ROTATE_ZOOM) {
        const { lng, lat } = map.getCenter();
        map.setCenter([wrapLng(lng - DEG_PER_SECOND * dt), lat]);
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(frame);
      for (const type of events) container.removeEventListener(type, onEvent);
    };
  }, [mapRef, enabled]);
}
