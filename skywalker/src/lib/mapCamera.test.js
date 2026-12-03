import { describe, expect, it } from "vitest";
import { altitudeToZoom, fitGlobeZoom, MAX_ZOOM, MIN_ZOOM, wrapLng, zoomToAltitude } from "./mapCamera";

describe("altitudeToZoom", () => {
  it("zooms in as altitude drops, smoothly across the blend band", () => {
    const altitudes = [5, 2.1, 1.5, 1.2, 0.9, 0.6, 0.45, 0.1, 0.01, 0.0005];
    const zooms = altitudes.map((a) => altitudeToZoom(a, 800));
    for (let i = 1; i < zooms.length; i += 1) expect(zooms[i]).toBeGreaterThan(zooms[i - 1]);
    // No jump at the blend edges.
    expect(Math.abs(altitudeToZoom(0.6001, 800) - altitudeToZoom(0.5999, 800))).toBeLessThan(0.01);
    expect(Math.abs(altitudeToZoom(1.5001, 800) - altitudeToZoom(1.4999, 800))).toBeLessThan(0.01);
  });

  it("frames the app's presets sensibly on an 800px stage", () => {
    // Default view: whole globe; fly-to (0.45): a region; search (0.35): closer.
    expect(altitudeToZoom(2.1, 800)).toBeGreaterThan(1.2);
    expect(altitudeToZoom(2.1, 800)).toBeLessThan(2.4);
    expect(altitudeToZoom(0.45, 800)).toBeGreaterThan(4);
    expect(altitudeToZoom(0.45, 800)).toBeLessThan(5.2);
    expect(altitudeToZoom(0.35, 800)).toBeGreaterThan(altitudeToZoom(0.45, 800));
  });

  it("clamps to the map's zoom range", () => {
    expect(altitudeToZoom(1e-9, 800)).toBe(MAX_ZOOM);
    expect(altitudeToZoom(1000, 800)).toBe(MIN_ZOOM);
    expect(Number.isFinite(altitudeToZoom(0, 0))).toBe(true);
  });
});

describe("zoomToAltitude", () => {
  it("round-trips with altitudeToZoom", () => {
    for (const a of [3, 2.1, 1, 0.7, 0.45, 0.05, 0.001]) {
      expect(zoomToAltitude(altitudeToZoom(a, 700), 700)).toBeCloseTo(a, 4);
    }
  });
});

describe("fitGlobeZoom", () => {
  it("is limited by the narrower side", () => {
    expect(fitGlobeZoom(390, 800)).toBeCloseTo(fitGlobeZoom(390, 2000), 6);
    expect(fitGlobeZoom(390, 800)).toBeLessThan(fitGlobeZoom(1200, 800));
  });

  it("keeps the whole globe on a 390px-wide phone", () => {
    const z = fitGlobeZoom(390, 844);
    const diameter = (512 * 2 ** z) / Math.PI;
    expect(diameter).toBeLessThanOrEqual(390);
  });
});

describe("wrapLng", () => {
  it("wraps into [-180, 180)", () => {
    expect(wrapLng(190)).toBe(-170);
    expect(wrapLng(-190)).toBe(170);
    expect(wrapLng(180)).toBe(-180);
    expect(wrapLng(45)).toBe(45);
  });
});
