import { describe, expect, it } from "vitest";
import { dashedGradient, graticuleFeatures, greatCircleCoords, parseColor, solidGradient } from "./geometry";

describe("greatCircleCoords", () => {
  it("starts and ends at the two points", () => {
    const coords = greatCircleCoords({ lat: 1.35, lng: 103.8 }, { lat: 35.7, lng: 139.7 }, 32);
    expect(coords).toHaveLength(33);
    expect(coords[0][0]).toBeCloseTo(103.8, 6);
    expect(coords[0][1]).toBeCloseTo(1.35, 6);
    expect(coords[32][0]).toBeCloseTo(139.7, 6);
    expect(coords[32][1]).toBeCloseTo(35.7, 6);
  });

  it("stays continuous across the antimeridian", () => {
    const coords = greatCircleCoords({ lat: -36.8, lng: 174.8 }, { lat: 21.3, lng: -157.8 }, 40);
    for (let i = 1; i < coords.length; i += 1) {
      expect(Math.abs(coords[i][0] - coords[i - 1][0])).toBeLessThan(10);
    }
    // Ends at Honolulu's longitude, unwrapped past 180.
    expect(coords.at(-1)[0]).toBeCloseTo(-157.8 + 360, 6);
  });
});

describe("graticuleFeatures", () => {
  it("draws 24 meridians and 11 parallels", () => {
    expect(graticuleFeatures()).toHaveLength(35);
  });
});

describe("parseColor", () => {
  it("reads hex and rgba", () => {
    expect(parseColor("#fff")).toEqual([255, 255, 255, 1]);
    expect(parseColor("#1e40af")).toEqual([30, 64, 175, 1]);
    expect(parseColor("rgba(225, 29, 72, 0.9)")).toEqual([225, 29, 72, 0.9]);
    expect(parseColor("rgb(1,2,3)")).toEqual([1, 2, 3, 1]);
  });
});

const stopsOf = (expr) => {
  const flat = expr.slice(3);
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i], flat[i + 1]]);
  return out;
};
const alphaOf = (c) => Number(c.slice(c.lastIndexOf(",") + 1, -1));

describe("dashedGradient", () => {
  it("is a valid interpolate over line-progress with ascending stops in [0, 1]", () => {
    for (const phase of [0, 0.13, 0.5, 0.61, 0.99]) {
      const expr = dashedGradient("rgba(225, 29, 72, 0.9)", "rgba(245, 158, 11, 0.9)", phase);
      expect(expr.slice(0, 3)).toEqual(["interpolate", ["linear"], ["line-progress"]]);
      const stops = stopsOf(expr);
      expect(stops[0][0]).toBe(0);
      expect(stops.at(-1)[0]).toBe(1);
      for (let i = 1; i < stops.length; i += 1) expect(stops[i][0]).toBeGreaterThan(stops[i - 1][0]);
    }
  });

  it("puts gaps where the pattern says, moving with the phase", () => {
    // Phase 0: dash on [0, 0.5), gap on [0.5, 0.62).
    const at = (expr, p) => {
      const stops = stopsOf(expr);
      const i = stops.findIndex(([pos]) => pos > p);
      return alphaOf(stops[Math.max(i - 1, 0)][1]);
    };
    const still = dashedGradient("#ff0000", "#0000ff", 0);
    expect(at(still, 0.25)).toBeGreaterThan(0);
    expect(at(still, 0.56)).toBe(0);
    const moved = dashedGradient("#ff0000", "#0000ff", 0.3);
    expect(at(moved, 0.1)).toBeGreaterThan(0); // (0.1 − 0.3) mod 0.62 = 0.42 < 0.5: a dash
    expect(at(moved, 0.85)).toBe(0); // (0.85 − 0.3) mod 0.62 = 0.55 ≥ 0.5: a gap
  });
});

describe("solidGradient", () => {
  it("runs from one colour to the other", () => {
    const expr = solidGradient("#ff0000", "#0000ff");
    expect(stopsOf(expr)).toEqual([
      [0, "rgba(255, 0, 0, 1)"],
      [1, "rgba(0, 0, 255, 1)"],
    ]);
  });
});
