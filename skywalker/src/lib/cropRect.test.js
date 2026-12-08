import { describe, expect, it } from "vitest";
import { FULL_RECT, cropPixels, croppedFileType, isCroppable, isFullRect, moveRect, resizeRect } from "./cropRect";

const close = (rect, expected) => {
  for (const k of ["x", "y", "w", "h"]) expect(rect[k]).toBeCloseTo(expected[k], 6);
};

describe("moveRect", () => {
  it("moves inside the image", () => {
    close(moveRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 0.1, -0.1), { x: 0.3, y: 0.1, w: 0.5, h: 0.5 });
  });
  it("stops at the edges without changing size", () => {
    close(moveRect({ x: 0.2, y: 0.2, w: 0.5, h: 0.5 }, 1, -1), { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  });
});

describe("resizeRect", () => {
  const rect = { x: 0.2, y: 0.2, w: 0.6, h: 0.6 };
  it("drags a corner, keeping the opposite corner fixed", () => {
    close(resizeRect(rect, "se", 0.1, 0.1), { x: 0.2, y: 0.2, w: 0.7, h: 0.7 });
    close(resizeRect(rect, "nw", 0.1, 0.1), { x: 0.3, y: 0.3, w: 0.5, h: 0.5 });
  });
  it("drags an edge on one axis only", () => {
    close(resizeRect(rect, "e", 0.1, 0.3), { x: 0.2, y: 0.2, w: 0.7, h: 0.6 });
    close(resizeRect(rect, "n", 0.3, -0.1), { x: 0.2, y: 0.1, w: 0.6, h: 0.7 });
  });
  it("stays inside the image", () => {
    close(resizeRect(rect, "nw", -1, -1), { x: 0, y: 0, w: 0.8, h: 0.8 });
    close(resizeRect(rect, "se", 1, 1), { x: 0.2, y: 0.2, w: 0.8, h: 0.8 });
  });
  it("never shrinks below the minimum or flips", () => {
    close(resizeRect(rect, "e", -1, 0, 0.05), { x: 0.2, y: 0.2, w: 0.05, h: 0.6 });
    close(resizeRect(rect, "n", 0, 1, 0.05), { x: 0.2, y: 0.75, w: 0.6, h: 0.05 });
  });
});

describe("isFullRect", () => {
  it("treats a missing or whole-image rect as no crop", () => {
    expect(isFullRect(null)).toBe(true);
    expect(isFullRect(FULL_RECT)).toBe(true);
    expect(isFullRect({ x: 0.001, y: 0, w: 0.999, h: 1 })).toBe(true);
    expect(isFullRect({ x: 0.1, y: 0, w: 0.9, h: 1 })).toBe(false);
  });
});

describe("cropPixels", () => {
  it("maps fractions to whole source pixels", () => {
    expect(cropPixels({ x: 0.25, y: 0.5, w: 0.5, h: 0.25 }, 4000, 3000)).toEqual({ sx: 1000, sy: 1500, sw: 2000, sh: 750 });
  });
  it("is at least one pixel and inside the image", () => {
    expect(cropPixels({ x: 1, y: 1, w: 0, h: 0 }, 10, 10)).toEqual({ sx: 9, sy: 9, sw: 1, sh: 1 });
  });
});

describe("croppedFileType", () => {
  it("keeps JPEG, PNG and WebP", () => {
    expect(croppedFileType({ type: "image/png", name: "map.png" })).toEqual({ type: "image/png", name: "map-cropped.png" });
    expect(croppedFileType({ type: "image/jpeg", name: "IMG_1.JPG" })).toEqual({ type: "image/jpeg", name: "IMG_1-cropped.jpg" });
  });
  it("writes anything else as JPEG", () => {
    expect(croppedFileType({ type: "image/heic", name: "IMG_2.HEIC" })).toEqual({ type: "image/jpeg", name: "IMG_2-cropped.jpg" });
  });
});

describe("isCroppable", () => {
  it("allows still images only", () => {
    expect(isCroppable({ type: "image/jpeg" })).toBe(true);
    expect(isCroppable({ type: "image/gif" })).toBe(false);
    expect(isCroppable({ type: "video/mp4" })).toBe(false);
    expect(isCroppable(null)).toBe(false);
  });
});
