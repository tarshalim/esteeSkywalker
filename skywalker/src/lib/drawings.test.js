import { describe, expect, it } from "vitest";
import { PAD_SIZE, alphaBounds, appendPoint, cropBox, hasInk } from "./drawings";
import { ELEMENT_KIND, createDrawingElement, redrawPatch } from "./canvasElements";
import { fileKind } from "./storageUsage";

describe("appendPoint", () => {
  it("adds points, rounded and clamped to the pad", () => {
    let pts = appendPoint([], 10.04, 20.06);
    expect(pts).toEqual([10, 20.1]);
    pts = appendPoint(pts, -5, PAD_SIZE.height + 50);
    expect(pts).toEqual([10, 20.1, 0, PAD_SIZE.height]);
  });

  it("skips a sample too close to the last one, returning the same array", () => {
    const pts = appendPoint([], 100, 100);
    expect(appendPoint(pts, 100.5, 100.5)).toBe(pts);
    expect(appendPoint(pts, 103, 100)).toEqual([100, 100, 103, 100]);
  });
});

describe("hasInk", () => {
  it("needs a non-eraser stroke with a point", () => {
    expect(hasInk([])).toBe(false);
    expect(hasInk(undefined)).toBe(false);
    expect(hasInk([{ tool: "eraser", points: [1, 2, 3, 4] }])).toBe(false);
    expect(hasInk([{ tool: "pen", points: [] }])).toBe(false);
    expect(hasInk([{ tool: "pen", points: [5, 5] }])).toBe(true);
    expect(hasInk([{ tool: "highlighter", points: [5, 5, 9, 9] }])).toBe(true);
  });
});

describe("alphaBounds / cropBox", () => {
  const image = (w, h, inked) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (const [x, y, a = 255] of inked) data[(y * w + x) * 4 + 3] = a;
    return data;
  };

  it("finds the ink and ignores near-transparent pixels", () => {
    expect(alphaBounds(image(10, 10, []), 10, 10)).toBeNull();
    expect(alphaBounds(image(10, 10, [[3, 3, 4]]), 10, 10)).toBeNull();
    expect(alphaBounds(image(10, 10, [[2, 7], [6, 1]]), 10, 10)).toEqual({ minX: 2, minY: 1, maxX: 6, maxY: 7 });
  });

  it("pads the crop and keeps it inside the pad", () => {
    expect(cropBox({ minX: 100, minY: 200, maxX: 299, maxY: 249 })).toEqual({ x: 88, y: 188, width: 224, height: 74 });
    const edge = cropBox({ minX: 0, minY: 5, maxX: PAD_SIZE.width - 1, maxY: PAD_SIZE.height - 1 });
    expect(edge).toEqual({ x: 0, y: 0, width: PAD_SIZE.width, height: PAD_SIZE.height });
  });
});

describe("drawing elements", () => {
  const strokes = [{ tool: "pen", color: "#1e293b", size: 6, points: [10, 10, 50, 60] }];

  it("keeps a small doodle at its drawn size and shrinks a big one", () => {
    const small = createDrawingElement({ src: "a.png", strokes, inkWidth: 120, inkHeight: 80 });
    expect(small).toMatchObject({ kind: ELEMENT_KIND.DRAWING, width: 120, height: 80, src: "a.png", strokes, inkWidth: 120, inkHeight: 80 });
    const big = createDrawingElement({ src: "b.png", strokes, inkWidth: 800, inkHeight: 400 });
    expect([big.width, big.height]).toEqual([420, 210]);
    const tiny = createDrawingElement({ src: "c.png", strokes, inkWidth: 10, inkHeight: 30 });
    expect(Math.min(tiny.width, tiny.height)).toBeGreaterThanOrEqual(24);
    expect(JSON.parse(JSON.stringify(big))).toEqual(big); // survives save/load
  });

  it("redraws at the shown scale, centred where it was", () => {
    // Shown at half its drawn size.
    const el = { ...createDrawingElement({ src: "a.png", strokes, inkWidth: 200, inkHeight: 100 }), x: 300, y: 400, width: 100, height: 50 };
    const patch = redrawPatch(el, { src: "b.png", strokes: [], inkWidth: 400, inkHeight: 100 });
    expect(patch).toMatchObject({ src: "b.png", inkWidth: 400, inkHeight: 100, width: 200, height: 50 });
    expect(patch.x + patch.width / 2).toBe(el.x + el.width / 2);
    expect(patch.y + patch.height / 2).toBe(el.y + el.height / 2);
  });
});

describe("drawing uploads", () => {
  it("are counted as drawings in storage", () => {
    expect(fileKind("media", "image/png", "drawings/2026-12-04/x.png")).toBe("drawing");
  });
});
