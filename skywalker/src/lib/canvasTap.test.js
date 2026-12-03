import { describe, expect, it } from "vitest";
import { DRAG_THRESHOLD, isTap } from "./canvasTap";

describe("isTap", () => {
  it("counts a press that stayed put as a tap", () => {
    expect(isTap({ x: 10, y: 10 }, { x: 10, y: 10 })).toBe(true);
    expect(isTap({ x: 10, y: 10 }, { x: 12, y: 12 })).toBe(true);
  });

  it("counts a press that travelled the drag threshold as a drag, in any direction", () => {
    expect(isTap({ x: 10, y: 10 }, { x: 10 + DRAG_THRESHOLD, y: 10 })).toBe(false);
    expect(isTap({ x: 10, y: 10 }, { x: 10, y: 10 - DRAG_THRESHOLD })).toBe(false);
    expect(isTap({ x: 0, y: 0 }, { x: 120, y: -80 })).toBe(false);
  });

  it("treats a click with no recorded press (keyboard) as a tap", () => {
    expect(isTap(null, { x: 0, y: 0 })).toBe(true);
  });
});
