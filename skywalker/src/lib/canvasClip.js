// The published page (CanvasReadOnlyView) clips everything to the paper, but
// the editor lets a piece hang off the left, right or top edge (a drag keeps
// only 40 px on the page). This gives the editor the same cut, as a clip-path
// for the piece's content in its own (unrotated) frame, so what the author
// sees is what readers get. The page grows downward to fit its pieces
// (canvasHeight), so the bottom edge is never a cut.

const round = (v) => Math.round(v * 100) / 100;

/**
 * CSS `clip-path` that keeps only the on-page part of an element (x, y,
 * width, height, rotation about its centre), or null when it lies wholly on
 * a page `pageWidth` wide.
 */
export function pageClipPath({ x, y, width: w, height: h, rotation = 0 }, pageWidth) {
  const r = ((rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const cx = x + w / 2;
  const cy = y + h / 2;
  // Half extents of the rotated box's axis-aligned bounds.
  const hx = (Math.abs(w * cos) + Math.abs(h * sin)) / 2;
  const hy = (Math.abs(w * sin) + Math.abs(h * cos)) / 2;
  const EPS = 0.01;
  if (cx - hx >= -EPS && cx + hx <= pageWidth + EPS && cy - hy >= -EPS) return null;

  const bottom = cy + hy + 10; // anywhere below the piece's lowest point
  // Page point → the element's local frame: undo the rotation about the centre.
  const toLocal = (px, py) => {
    const dx = px - cx;
    const dy = py - cy;
    return [round(dx * cos + dy * sin + w / 2), round(-dx * sin + dy * cos + h / 2)];
  };
  const corners = [toLocal(0, 0), toLocal(pageWidth, 0), toLocal(pageWidth, bottom), toLocal(0, bottom)];
  return `polygon(${corners.map(([lx, ly]) => `${lx}px ${ly}px`).join(", ")})`;
}
