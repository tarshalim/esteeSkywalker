import { describe, expect, it } from "vitest";
import { gridImage, groupByMonth, tripIdOf, tripsWithPhotos } from "./photoTiles";

describe("groupByMonth", () => {
  it("puts the newest month first and newest photo first within it", () => {
    const groups = groupByMonth([
      { id: "a", timestamp: "2026-10-03" },
      { id: "b", timestamp: "2026-12-07T09:00:00Z" },
      { id: "c", timestamp: "2026-12-01" },
    ]);
    expect(groups.map((g) => g.label)).toEqual(["December 2026", "October 2026"]);
    expect(groups[0].items.map((p) => p.id)).toEqual(["b", "c"]);
  });

  it("keeps photos with no date, last, under Undated", () => {
    const groups = groupByMonth([{ id: "x" }, { id: "y", timestamp: "not a date" }, { id: "z", timestamp: "2025-01-02" }]);
    expect(groups.map((g) => g.label)).toEqual(["January 2025", "Undated"]);
    expect(groups[1].items.map((p) => p.id)).toEqual(["x", "y"]);
  });

  it("returns no groups for no photos", () => {
    expect(groupByMonth([])).toEqual([]);
  });
});

describe("gridImage", () => {
  it("uses the web copies once they exist", () => {
    const item = { url: "o.jpg", thumbUrl: "t.jpg", webCopies: { w480: "o.w480.jpg", w960: "o.w960.jpg" } };
    expect(gridImage(item)).toEqual({ src: "o.w480.jpg", srcSet: "o.w480.jpg 480w, o.w960.jpg 960w" });
    expect(gridImage({ url: "o.jpg", webCopies: { w480: "o.w480.jpg" } })).toEqual({ src: "o.w480.jpg" });
  });

  it("falls back to the thumbnail, then the image itself", () => {
    expect(gridImage({ url: "o.jpg", thumbUrl: "t.jpg" })).toEqual({ src: "t.jpg" });
    expect(gridImage({ url: "o.jpg" })).toEqual({ src: "o.jpg" });
  });

  it("never loads a video file into a tile", () => {
    expect(gridImage({ type: "video", url: "v.mp4", thumbUrl: "v.mp4" })).toEqual({ src: null });
    expect(gridImage({ type: "video", url: "v.mp4", thumbUrl: "poster.jpg" })).toEqual({ src: "poster.jpg" });
  });
});

describe("trips", () => {
  const blogsById = new Map([["b1", { id: "b1", tripId: "t2" }]]);

  it("takes a photo's own trip, else its story's", () => {
    expect(tripIdOf({ tripId: "t1" }, blogsById)).toBe("t1");
    expect(tripIdOf({ blogId: "b1" }, blogsById)).toBe("t2");
    expect(tripIdOf({}, blogsById)).toBeNull();
  });

  it("lists trips with photos newest first, keeping the chosen one", () => {
    const trips = [
      { id: "t1", startDate: "2025-01-01" },
      { id: "t2", startDate: "2026-01-01" },
      { id: "t3", startDate: "2024-01-01" },
    ];
    const items = [{ tripId: "t1" }, { blogId: "b1" }];
    expect(tripsWithPhotos(items, trips, blogsById).map((t) => t.id)).toEqual(["t2", "t1"]);
    expect(tripsWithPhotos(items, trips, blogsById, "t3").map((t) => t.id)).toEqual(["t2", "t1", "t3"]);
  });
});
