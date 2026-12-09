import { describe, expect, it } from "vitest";
import { AA_BODY, DARK_INK, LIGHT_INK, contrastRatio, readableInk } from "./contrast";

describe("contrast", () => {
  it("measures the WCAG ratio", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(contrastRatio("#fff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrastRatio("nope", "#ffffff")).toBeNull();
  });

  it("picks dark ink on light pages and light ink on dark ones, passing AA", () => {
    for (const bg of ["#ffffff", "#fbf5e6", "#fde2e4", "#f1e3c3", "#c9a87c"]) {
      expect(readableInk(bg)).toBe(DARK_INK);
      expect(contrastRatio(DARK_INK, bg)).toBeGreaterThanOrEqual(AA_BODY);
    }
    for (const bg of ["#1e2229", "#2f2f33", "#0f172a"]) {
      expect(readableInk(bg)).toBe(LIGHT_INK);
      expect(contrastRatio(LIGHT_INK, bg)).toBeGreaterThanOrEqual(AA_BODY);
    }
    expect(readableInk(null)).toBeNull();
  });
});
