// Snap points of the phone bottom sheet, as the sheet's downward offset
// (translateY) inside a container `height` px tall: 0 = full.

export const SNAPS = ["collapsed", "half", "full"];
// Handle + tabs + date title stay visible when collapsed.
export const COLLAPSED_VISIBLE = 128;
// A fling faster than this (px/s) goes to the next snap in its direction.
const FLING_VELOCITY = 500;

/** { collapsed, half, full } offsets in px. */
export function snapOffsets(height) {
  const collapsed = Math.max(height - COLLAPSED_VISIBLE, 0);
  return { collapsed, half: Math.round(height * 0.5), full: 0 };
}

/**
 * The snap to settle on after a drag released at `offset` moving at
 * `velocity` (px/s, + is downward): a fling moves one step that way,
 * otherwise the nearest snap wins.
 */
export function settleSnap(offset, velocity, height) {
  const points = snapOffsets(height);
  const ordered = [...SNAPS].sort((a, b) => points[a] - points[b]); // full, half, collapsed
  if (Math.abs(velocity) > FLING_VELOCITY) {
    if (velocity > 0) return ordered.find((s) => points[s] > offset + 1) ?? "collapsed";
    return [...ordered].reverse().find((s) => points[s] < offset - 1) ?? "full";
  }
  return ordered.reduce((best, s) => (Math.abs(points[s] - offset) < Math.abs(points[best] - offset) ? s : best), ordered[0]);
}

/** The next snap for a keyboard step or a handle tap. */
export function stepSnap(current, direction) {
  const i = SNAPS.indexOf(current);
  return SNAPS[Math.min(Math.max(i + direction, 0), SNAPS.length - 1)];
}
