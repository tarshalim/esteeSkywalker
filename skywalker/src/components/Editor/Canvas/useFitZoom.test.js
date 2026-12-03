import { describe, expect, it } from "vitest";
import { clientToCanvasPoint, fitZoom } from "./useFitZoom";
import { DEFAULT_CANVAS_SIZE } from "../../../lib/canvasElements";

const PAGE = DEFAULT_CANVAS_SIZE.width; // 794

describe("fitZoom", () => {
  it("never upscales on wide screens", () => {
    expect(fitZoom(1280, PAGE)).toBe(1);
    expect(fitZoom(PAGE, PAGE)).toBe(1);
  });

  it("shrinks the page to exactly the container on tablets and phones", () => {
    // Widths of the reader's / editor's frame at common viewports, fractional as the CSS makes them.
    for (const width of [736.4, 704, 351, 315.8, 288]) {
      const zoom = fitZoom(width, PAGE);
      expect(zoom).toBeLessThan(1);
      expect(PAGE * zoom).toBeCloseTo(width, 9);
      expect(PAGE * zoom).toBeLessThanOrEqual(width + 1e-9);
    }
  });

  it("falls back to 1 for a hidden container or a bad page width", () => {
    expect(fitZoom(0, PAGE)).toBe(1);
    expect(fitZoom(Number.NaN, PAGE)).toBe(1);
    expect(fitZoom(375, 0)).toBe(1);
    expect(fitZoom(375, -794)).toBe(1);
    expect(fitZoom(375, undefined)).toBe(1);
  });
});

describe("clientToCanvasPoint", () => {
  it("undoes the zoom and the page offset", () => {
    const page = { getBoundingClientRect: () => ({ left: 20, top: 100 }) };
    const zoom = fitZoom(397, PAGE); // 0.5
    expect(clientToCanvasPoint(page, zoom, 20, 100)).toEqual({ x: 0, y: 0 });
    expect(clientToCanvasPoint(page, zoom, 417, 300)).toEqual({ x: 794, y: 400 });
  });
});
