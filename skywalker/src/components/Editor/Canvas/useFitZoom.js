import { useLayoutEffect, useState } from "react";

/**
 * Scale that fits a `pageWidth`-wide page into `containerWidth` (never upscales).
 * Falls back to 1 when either width isn't a positive number (a hidden container, a bad doc size).
 */
export function fitZoom(containerWidth, pageWidth) {
  if (!(containerWidth > 0) || !(pageWidth > 0)) return 1;
  return Math.min(1, containerWidth / pageWidth);
}

/**
 * Scale factor that fits a fixed-width page into its container (never upscales).
 * Uses the container's fractional content width: `clientWidth` rounds, so a
 * 315.8 px box reads as 316 and the scaled page would poke out by a sub-pixel.
 */
export function useFitZoom(containerRef, pageWidth) {
  const [zoom, setZoom] = useState(1);

  useLayoutEffect(() => {
    const node = containerRef.current;
    if (!node) return undefined;
    // Computed width is the unscaled content box, unlike getBoundingClientRect under a transformed ancestor.
    setZoom(fitZoom(parseFloat(getComputedStyle(node).width), pageWidth));
    const observer = new ResizeObserver(([entry]) => setZoom(fitZoom(entry.contentRect.width, pageWidth)));
    observer.observe(node);
    return () => observer.disconnect();
  }, [containerRef, pageWidth]);

  return zoom;
}

/** Client (screen) point → unscaled page point. */
export function clientToCanvasPoint(pageEl, zoom, clientX, clientY) {
  const rect = pageEl.getBoundingClientRect();
  return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
}
