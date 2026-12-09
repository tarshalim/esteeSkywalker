import { describe, expect, it } from "vitest";
import { AA_BODY, contrastRatio } from "./contrast";
import { PAGE_COLOURS, PAGE_TEXTURES, normalizeHex, readability } from "./pageColours";

describe("page colours", () => {
  it("every palette colour and texture keeps text readable (WCAG AA) with its automatic ink", () => {
    for (const c of PAGE_COLOURS.filter((p) => p.color)) {
      const r = readability(c.color);
      expect(r.warning, c.label).toBeNull();
      expect(contrastRatio(r.ink, c.color)).toBeGreaterThanOrEqual(AA_BODY);
    }
    for (const t of PAGE_TEXTURES) expect(readability(t.color).warning, t.label).toBeNull();
  });

  it("warns on a custom colour no ink can read on", () => {
    expect(readability("#808080").warning).toMatch(/hard to read/);
    expect(readability("#ffffff").warning).toBeNull();
    expect(readability(null)).toEqual({ ink: null, ratio: null, warning: null });
  });

  it("reads typed colours", () => {
    expect(normalizeHex("FAB")).toBe("#ffaabb");
    expect(normalizeHex("#1E2229")).toBe("#1e2229");
    expect(normalizeHex("blue")).toBeNull();
  });
});
