import { describe, expect, it } from "vitest";
import { averageBrightness, targetSize } from "./imageResize";

describe("background image preparation", () => {
  it("scales the longer side down to the limit and never enlarges", () => {
    expect(targetSize(4032, 3024)).toEqual({ width: 1920, height: 1440 });
    expect(targetSize(3000, 6000, 1000)).toEqual({ width: 500, height: 1000 });
    expect(targetSize(800, 600)).toEqual({ width: 800, height: 600 });
    expect(targetSize(0, 10)).toEqual({ width: 0, height: 0 });
  });

  it("measures average brightness, ignoring transparent pixels", () => {
    expect(averageBrightness(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255]))).toBe(0.5);
    expect(averageBrightness(new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 0]))).toBe(1);
    expect(averageBrightness(new Uint8ClampedArray([]))).toBe(0.5);
  });
});
