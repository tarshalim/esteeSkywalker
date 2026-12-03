import { useRef } from "react";
import { isTap } from "../../../../lib/canvasTap";

/**
 * Press handlers for a control that fills an element (an empty slot's
 * placeholder). The press is NOT swallowed, so it still reaches CanvasElement
 * and selects or drags the element; `onTap` runs only when the press ended
 * without becoming a drag. The start point lives in a ref because selecting
 * the element re-renders this control between the press and the click.
 */
export function useTap(onTap) {
  const startRef = useRef(null);
  return {
    onPointerDown: (e) => {
      startRef.current = { x: e.clientX, y: e.clientY };
    },
    onClick: (e) => {
      const start = startRef.current;
      startRef.current = null;
      // Keyboard activation has no press and reports 0,0: always a tap.
      if (e.detail === 0 || isTap(start, { x: e.clientX, y: e.clientY })) onTap?.(e);
    },
  };
}
