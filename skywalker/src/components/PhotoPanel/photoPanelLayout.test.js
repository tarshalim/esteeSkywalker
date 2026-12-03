import { describe, expect, it } from "vitest";
import { buildGridRows, COLUMNS, DATE_ROW_HEIGHT, GAP, rowIndexAt, scrollTopFor, visibleRange } from "./photoGridLayout";
import { COLLAPSED_VISIBLE, settleSnap, snapOffsets, stepSnap } from "./sheetSnap";

const photos = (date, n) => Array.from({ length: n }, (_, i) => ({ id: `${date}-${i}`, takenAt: date }));
const byDate = new Map([
  ["2025-04-23", photos("2025-04-23", 6)],
  ["2025-04-20", photos("2025-04-20", 4)],
]);
const dates = ["2025-04-23", "2025-04-20"];

describe("buildGridRows", () => {
  it("lays out a date row then rows of four square tiles per day", () => {
    const width = 4 * 90 + 3 * GAP;
    const { rows, height, tile } = buildGridRows(dates, byDate, width);
    expect(tile).toBe(90);
    expect(rows.map((r) => (r.kind === "date" ? r.date : r.photos.length))).toEqual(["2025-04-23", 4, 2, "2025-04-20", 4]);
    expect(rows[1].top).toBe(DATE_ROW_HEIGHT);
    expect(rows[2].top).toBe(DATE_ROW_HEIGHT + tile + GAP);
    expect(height).toBe(2 * DATE_ROW_HEIGHT + 3 * (tile + GAP));
    expect(rows.filter((r) => r.kind === "photos").every((r) => r.photos.length <= COLUMNS)).toBe(true);
  });

  it("copes with no width yet", () => {
    expect(buildGridRows(dates, byDate, 0).tile).toBeGreaterThan(0);
  });
});

describe("rowIndexAt / visibleRange", () => {
  const { rows } = buildGridRows(dates, byDate, 4 * 90 + 3 * GAP);

  it("finds the row under a scroll position", () => {
    expect(rowIndexAt(rows, 0)).toBe(0);
    expect(rowIndexAt(rows, DATE_ROW_HEIGHT + 1)).toBe(1);
    expect(rowIndexAt(rows, 1e6)).toBe(rows.length - 1);
    expect(rowIndexAt([], 10)).toBe(-1);
  });

  it("only includes rows near the viewport", () => {
    const many = buildGridRows(
      Array.from({ length: 300 }, (_, i) => `d${String(i).padStart(3, "0")}`),
      new Map(Array.from({ length: 300 }, (_, i) => [`d${String(i).padStart(3, "0")}`, photos(`d${i}`, 40)])),
      400
    ).rows;
    const [first, last] = visibleRange(many, 20000, 700, 300);
    expect(last - first).toBeLessThan(20);
    expect(many[first].top).toBeLessThanOrEqual(20000 - 300);
  });
});

describe("scrollTopFor", () => {
  const { rows, tile } = buildGridRows(dates, byDate, 4 * 90 + 3 * GAP);

  it("scrolls to a day's date row", () => {
    expect(scrollTopFor(rows, "2025-04-20")).toBe(DATE_ROW_HEIGHT * 1 + 2 * (tile + GAP));
    expect(scrollTopFor(rows, "1999-01-01")).toBeNull();
  });

  it("brings a photo below the fold into view", () => {
    const dateTop = scrollTopFor(rows, "2025-04-23");
    expect(scrollTopFor(rows, "2025-04-23", "2025-04-23-5", 1000)).toBe(dateTop);
    expect(scrollTopFor(rows, "2025-04-23", "2025-04-23-5", 100)).toBe(rows[2].top - DATE_ROW_HEIGHT);
  });
});

describe("sheet snaps", () => {
  it("places collapsed, half and full", () => {
    expect(snapOffsets(800)).toEqual({ collapsed: 800 - COLLAPSED_VISIBLE, half: 400, full: 0 });
  });

  it("settles on the nearest snap when released slowly", () => {
    expect(settleSnap(380, 0, 800)).toBe("half");
    expect(settleSnap(60, 0, 800)).toBe("full");
    expect(settleSnap(700, 0, 800)).toBe("collapsed");
  });

  it("moves one snap in the direction of a fling", () => {
    // From just above half, a downward fling lands on half; from just below, on collapsed.
    expect(settleSnap(390, 900, 800)).toBe("half");
    expect(settleSnap(410, 900, 800)).toBe("collapsed");
    expect(settleSnap(410, -900, 800)).toBe("half");
    expect(settleSnap(390, -900, 800)).toBe("full");
    expect(settleSnap(0, -900, 800)).toBe("full");
    expect(settleSnap(672, 900, 800)).toBe("collapsed");
  });

  it("steps with the keyboard", () => {
    expect(stepSnap("half", 1)).toBe("full");
    expect(stepSnap("half", -1)).toBe("collapsed");
    expect(stepSnap("full", 1)).toBe("full");
  });
});
