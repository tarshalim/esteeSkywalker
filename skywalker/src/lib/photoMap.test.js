import { describe, expect, it } from "vitest";
import {
  boundsCenter,
  formatItemCount,
  formatPhotoDate,
  groupByDate,
  groupPlaces,
  parsePhotoCollection,
  photoBounds,
  photoSourceData,
  postForPhoto,
  UNNAMED_PLACE,
} from "./photoMap";

describe("groupPlaces", () => {
  const p = (id, placeName, lat, lng) => ({ id, placeName, lat, lng, takenAt: "2025-01-01" });

  it("groups by place, busiest first, newest photo as cover", () => {
    const places = groupPlaces([
      p("jb1", "Johor Bahru", 1.49, 103.74),
      p("sg1", "Singapore", 1.3, 103.8),
      p("sg2", "Singapore", 1.35, 103.85),
      p("sg3", "Singapore", 1.4, 103.9),
    ]);
    expect(places.map((x) => [x.name, x.count, x.cover.id])).toEqual([
      ["Singapore", 3, "sg1"],
      ["Johor Bahru", 1, "jb1"],
    ]);
    expect(places[0].lat).toBeCloseTo(1.35, 6);
    expect(places[0].lng).toBeCloseTo(103.85, 6);
  });

  it("uses the median so one stray photo doesn't move the place", () => {
    const [place] = groupPlaces([p("a", "X", 1, 100), p("b", "X", 1.1, 100.1), p("c", "X", 40, 140)]);
    expect(place.lat).toBeCloseTo(1.1, 6);
  });

  it("collects photos without a place name together and breaks ties A–Z", () => {
    const places = groupPlaces([p("1", "", 0, 0), p("2", "Beijing", 39.9, 116.4), p("3", "Anyang", 36.1, 114.4)]);
    expect(places.map((x) => x.name)).toEqual(["Anyang", "Beijing", UNNAMED_PLACE]);
  });
});

describe("postForPhoto", () => {
  const photo = { lat: 1.3, lng: 103.82, takenAt: "2025-04-23" };
  const posts = [
    { id: "jb", status: "published", startDate: "2025-04-20", endDate: "2025-04-25", location: { lat: 1.49, lng: 103.74 } },
    { id: "sg", status: "published", startDate: "2025-04-22", endDate: "2025-04-24", location: { lat: 1.29, lng: 103.85 } },
    { id: "draft", status: "draft", startDate: "2025-04-23", endDate: null, location: { lat: 1.3, lng: 103.82 } },
    { id: "kl", status: "published", startDate: "2025-04-23", endDate: null, location: { lat: 3.14, lng: 101.69 } },
    { id: "old", status: "published", startDate: "2024-01-01", endDate: "2024-01-02", location: { lat: 1.3, lng: 103.82 } },
  ];

  it("picks the nearest published post whose dates cover the photo's day", () => {
    expect(postForPhoto(photo, posts)).toBe("sg");
  });

  it("ignores drafts, other days and posts too far away", () => {
    expect(postForPhoto({ ...photo, takenAt: "2025-04-26" }, posts)).toBeNull();
    expect(postForPhoto({ lat: -33.9, lng: 151.2, takenAt: "2025-04-23" }, posts)).toBeNull();
    expect(postForPhoto(photo, [posts[2]])).toBeNull();
  });

  it("lets the import's explicit link win, if that post is published", () => {
    expect(postForPhoto({ ...photo, blogId: "jb" }, posts)).toBe("jb");
    expect(postForPhoto({ ...photo, blogId: "draft" }, posts)).toBeNull();
  });

  it("treats a post without an end date as a single day", () => {
    const one = [{ id: "day", status: "published", startDate: "2025-04-23", endDate: null, location: { lat: 1.3, lng: 103.82 } }];
    expect(postForPhoto(photo, one)).toBe("day");
    expect(postForPhoto({ ...photo, takenAt: "2025-04-24" }, one)).toBeNull();
  });
});

describe("formatItemCount", () => {
  it("pluralises with thousands separators", () => {
    expect(formatItemCount(1)).toBe("1 item");
    expect(formatItemCount(23030)).toBe("23,030 items");
  });
});

const feature = (id, lng, lat, takenAt, extra = {}) => ({
  type: "Feature",
  geometry: { type: "Point", coordinates: [lng, lat] },
  properties: { id, takenAt, placeName: "Singapore", ...extra },
});

describe("parsePhotoCollection", () => {
  it("builds image URLs from the id and meta, newest day first", () => {
    const photos = parsePhotoCollection({
      type: "FeatureCollection",
      meta: { imageBase: "/pm/img/", thumbBase: "/pm/t/", ext: "webp" },
      features: [feature("a", 103.82, 1.35, "2024-01-02"), feature("b", 103.83, 1.36, "2025-04-23", { caption: "Rain" })],
    });
    expect(photos.map((p) => p.id)).toEqual(["b", "a"]);
    expect(photos[0]).toEqual({
      id: "b",
      imageUrl: "/pm/img/b.webp",
      thumbnailUrl: "/pm/t/b.webp",
      lat: 1.36,
      lng: 103.83,
      takenAt: "2025-04-23",
      placeName: "Singapore",
      caption: "Rain",
    });
  });

  it("keeps the source and post link the import wrote", () => {
    const [p] = parsePhotoCollection({
      type: "FeatureCollection",
      features: [feature("s", 1, 1, "2025-01-01", { source: "NAS", blogId: "kyoto-trip" })],
    });
    expect(p).toMatchObject({ source: "NAS", blogId: "kyoto-trip" });
  });

  it("keeps explicit URLs and capture order within a day", () => {
    const photos = parsePhotoCollection({
      type: "FeatureCollection",
      features: [
        feature("x", 1, 1, "2025-01-01", { imageUrl: "blob:x", thumbnailUrl: "blob:tx" }),
        feature("y", 1, 1, "2025-01-01"),
      ],
    });
    expect(photos.map((p) => p.id)).toEqual(["x", "y"]);
    expect(photos[0].thumbnailUrl).toBe("blob:tx");
    expect(photos[1].thumbnailUrl).toBe("/photo-map/thumb/y.webp");
  });

  it("skips malformed and duplicate features, including any with a time", () => {
    const photos = parsePhotoCollection({
      type: "FeatureCollection",
      features: [
        feature("ok", 103.8, 1.3, "2025-04-23"),
        feature("ok", 103.8, 1.3, "2025-04-23"),
        feature("", 103.8, 1.3, "2025-04-23"),
        feature("time", 103.8, 1.3, "2025-04-23T09:41:00"),
        feature("far", 200, 1.3, "2025-04-23"),
        { type: "Feature", geometry: { type: "LineString", coordinates: [] }, properties: { id: "line", takenAt: "2025-04-23" } },
        null,
      ],
    });
    expect(photos.map((p) => p.id)).toEqual(["ok"]);
  });

  it("rejects something that isn't a feature collection", () => {
    expect(() => parsePhotoCollection({ photos: [] })).toThrow(/FeatureCollection/);
  });
});

describe("photoSourceData", () => {
  it("carries only the index and day", () => {
    const data = photoSourceData([{ id: "a", lat: 1, lng: 2, takenAt: "2025-01-01" }]);
    expect(data.features[0]).toEqual({
      type: "Feature",
      properties: { i: 0, d: "2025-01-01" },
      geometry: { type: "Point", coordinates: [2, 1] },
    });
  });
});

describe("groupByDate", () => {
  it("groups photos and lists days newest first", () => {
    const { byDate, dates } = groupByDate([
      { id: "1", takenAt: "2024-05-01" },
      { id: "2", takenAt: "2025-04-23" },
      { id: "3", takenAt: "2024-05-01" },
    ]);
    expect(dates).toEqual(["2025-04-23", "2024-05-01"]);
    expect(byDate.get("2024-05-01").map((p) => p.id)).toEqual(["1", "3"]);
  });
});

describe("formatPhotoDate", () => {
  it("formats like the photo map title", () => {
    expect(formatPhotoDate("2025-04-23")).toBe("23 Apr 2025");
    expect(formatPhotoDate("2025-09-01")).toBe("1 Sep 2025");
    expect(formatPhotoDate("nope")).toBe("");
  });
});

describe("photoBounds", () => {
  it("boxes the photos", () => {
    expect(photoBounds([{ lat: 1.3, lng: 103.7 }, { lat: 1.5, lng: 103.9 }])).toEqual([
      [103.7, 1.3],
      [103.9, 1.5],
    ]);
    expect(photoBounds([])).toBeNull();
  });

  it("goes the short way across the antimeridian", () => {
    const b = photoBounds([{ lat: 0, lng: 179 }, { lat: 0, lng: -179 }]);
    expect(b).toEqual([
      [179, 0],
      [181, 0],
    ]);
    expect(boundsCenter(b).lng).toBeCloseTo(-180, 6);
  });
});

describe("parsePhotoCollection web copies", () => {
  const feature = (id) => ({ type: "Feature", geometry: { type: "Point", coordinates: [103.85, 1.29] }, properties: { id, takenAt: "2025-04-23" } });

  it("points at the import's 480/960 copies when its meta lists those widths", () => {
    const [photo] = parsePhotoCollection({ type: "FeatureCollection", meta: { widths: [480, 960, 1600] }, features: [feature("a")] });
    expect(photo.imageUrl).toBe("/photo-map/img/a.webp");
    expect(photo.webCopies).toEqual({ w480: "/photo-map/img/a.w480.webp", w960: "/photo-map/img/a.w960.webp" });
    expect(photo.thumbnailUrl).toBe("/photo-map/thumb/a.webp");
  });

  it("has none for an older import", () => {
    const [photo] = parsePhotoCollection({ type: "FeatureCollection", features: [feature("a")] });
    expect(photo.webCopies).toBeUndefined();
  });
});
