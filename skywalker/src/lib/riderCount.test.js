import { describe, expect, it } from "vitest";
import { MAX_RIDERS, nextRiderCount, parseRiderCount } from "./riderCount";

describe("rider count", () => {
  it("shows the whole group unless a valid count was saved", () => {
    expect(MAX_RIDERS).toBe(3);
    expect(parseRiderCount(null)).toBe(3);
    expect(parseRiderCount("0")).toBe(3);
    expect(parseRiderCount("4")).toBe(3);
    expect(parseRiderCount("1.5")).toBe(3);
    expect(parseRiderCount("junk")).toBe(3);
    expect(parseRiderCount("1")).toBe(1);
    expect(parseRiderCount("2")).toBe(2);
  });

  it("cycles 1 → 2 → 3 → 1", () => {
    expect([1, 2, 3].map(nextRiderCount)).toEqual([2, 3, 1]);
  });
});
