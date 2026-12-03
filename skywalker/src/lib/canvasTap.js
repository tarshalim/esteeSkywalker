// When a press on a canvas element counts as a tap rather than a drag.
// CanvasElement starts a move once the pointer travels this far, so a control
// inside an element (an empty photo slot, an empty music player) uses the same
// rule to tell "open the picker" from "I just moved this".

/** Screen px a press must travel before it becomes a drag. */
export const DRAG_THRESHOLD = 4;

/**
 * True when a click at `end` finishes a press that began at `start` without
 * becoming a drag. A click with no recorded press (keyboard Enter/Space) is a tap.
 */
export function isTap(start, end) {
  if (!start) return true;
  return Math.hypot(end.x - start.x, end.y - start.y) < DRAG_THRESHOLD;
}
