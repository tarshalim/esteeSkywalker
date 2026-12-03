import { useEffect } from "react";
import { dashedGradient, solidGradient } from "./geometry";
import { LAYER } from "./layers";

// Same timing as the old globe: dashes cross a whole leg every 3.2 s.
const ARC_PERIOD_MS = 3200;
// Repainting a layer re-renders the map; 30 fps is plenty for this.
const FRAME_MS = 1000 / 30;

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Animates journey arcs: dashes travelling from each leg's start to its end.
 * Runs only while there are arcs; a still gradient for reduced motion.
 */
export function useMarkerAnimation(mapRef, { ready, palette, animateArcs }) {
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return undefined;

    if (prefersReducedMotion() || !animateArcs) {
      map.setPaintProperty(LAYER.arcsLit, "line-gradient", solidGradient(palette.arcFrom, palette.arcTo));
      return undefined;
    }

    let frame = 0;
    let last = 0;
    const step = (now) => {
      frame = requestAnimationFrame(step);
      if (now - last < FRAME_MS) return;
      last = now;
      const phase = (now % ARC_PERIOD_MS) / ARC_PERIOD_MS;
      map.setPaintProperty(LAYER.arcsLit, "line-gradient", dashedGradient(palette.arcFrom, palette.arcTo, phase));
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [mapRef, ready, palette, animateArcs]);
}
