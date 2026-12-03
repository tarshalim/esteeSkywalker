import { describe, expect, it } from "vitest";
import { pageClipPath } from "./canvasClip";

const PAGE = 794;

function polygon(clip) {
  const nums = clip.match(/-?\d+(\.\d+)?/g).map(Number);
  const pts = [];
  for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  return pts;
}

// Ray casting; the clip polygons are convex quads.
function inside(pts, [x, y]) {
  let hit = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

// Where a point of the element's own (unrotated) frame lands on the page.
function toPage({ x, y, width: w, height: h, rotation = 0 }, [lx, ly]) {
  const r = (rotation * Math.PI) / 180;
  const dx = lx - w / 2;
  const dy = ly - h / 2;
  return [x + w / 2 + dx * Math.cos(r) - dy * Math.sin(r), y + h / 2 + dx * Math.sin(r) + dy * Math.cos(r)];
}

// Every sampled point of the element is kept exactly when it lands on the page.
function expectCutAtPageEdge(el) {
  const clip = pageClipPath(el, PAGE);
  expect(clip).toMatch(/^polygon\(/);
  const pts = polygon(clip);
  let kept = 0;
  let cut = 0;
  for (let i = 1; i < 20; i++) {
    for (let j = 1; j < 20; j++) {
      const local = [(el.width * i) / 20, (el.height * j) / 20];
      const [px, py] = toPage(el, local);
      if (Math.min(Math.abs(px), Math.abs(px - PAGE), Math.abs(py)) < 1) continue; // on the edge itself
      const onPage = px > 0 && px < PAGE && py > 0;
      expect(inside(pts, local)).toBe(onPage);
      if (onPage) kept++;
      else cut++;
    }
  }
  expect(kept).toBeGreaterThan(0);
  expect(cut).toBeGreaterThan(0);
}

describe("pageClipPath", () => {
  it("leaves a piece that's wholly on the page alone, including one touching the edges or far down the page", () => {
    expect(pageClipPath({ x: 10, y: 10, width: 200, height: 100, rotation: 0 }, PAGE)).toBeNull();
    expect(pageClipPath({ x: 0, y: 0, width: PAGE, height: 300, rotation: 0 }, PAGE)).toBeNull();
    expect(pageClipPath({ x: 300, y: 5000, width: 200, height: 100, rotation: 30 }, PAGE)).toBeNull();
    expect(pageClipPath({ x: 300, y: 300, width: 100, height: 100 }, PAGE)).toBeNull(); // no rotation stored
  });

  it("cuts a piece hanging off the left, right or top edge exactly at the edge", () => {
    expectCutAtPageEdge({ x: -60, y: 200, width: 200, height: 100, rotation: 0 });
    expectCutAtPageEdge({ x: PAGE - 50, y: 200, width: 200, height: 100, rotation: 0 });
    expectCutAtPageEdge({ x: 200, y: -40, width: 200, height: 100, rotation: 0 });
    expectCutAtPageEdge({ x: -100, y: -60, width: 200, height: 100, rotation: 0 }); // a corner
  });

  it("follows the rotation, including a piece whose unrotated box fits but whose turned corners stick out", () => {
    expectCutAtPageEdge({ x: -40, y: 300, width: 240, height: 120, rotation: 25 });
    expectCutAtPageEdge({ x: PAGE - 150, y: -30, width: 180, height: 180, rotation: -135 });
    const turned = { x: 2, y: 300, width: 60, height: 300, rotation: 90 };
    expect(turned.x).toBeGreaterThanOrEqual(0); // unrotated, it fits
    expectCutAtPageEdge(turned);
  });
});
