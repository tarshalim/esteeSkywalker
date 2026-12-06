import { describe, expect, it } from "vitest";
import { mergePhotoSets, sitePhotoPoints } from "./sitePhotos";

const U = (name) => `https://x.supabase.co/storage/v1/object/public/media/2026-11-01/${name}.jpeg`;

const pins = [{ id: "pin-sg", lat: 1.29, lng: 103.85, title: "Singapore", city: "Singapore" }];
const trips = [
  { id: "trip-jb", locationId: "pin-sg", stops: [{ id: "stop-jb", lat: 1.4655, lng: 103.7578, locationName: "Johor Bahru" }] },
];
const post = (over) => ({
  id: "walk",
  status: "published",
  title: "Rainy walk",
  startDate: "2025-04-23",
  city: "Singapore",
  location: { name: "Bukit Timah", lat: 1.3521, lng: 103.7764 },
  canvas: { elements: [] },
  blocks: [],
  ...over,
});

describe("sitePhotoPoints", () => {
  it("collects cover, block, canvas, polaroid and collage photos of published posts", () => {
    const points = sitePhotoPoints({
      blogs: [
        post({
          coverImage: U("cover"),
          blocks: [{ kind: "image", src: U("block") }, { kind: "text", text: "hi" }],
          canvas: {
            elements: [
              { kind: "image", src: U("canvas") },
              { kind: "polaroid", mediaSrc: U("polaroid"), mediaType: "image" },
              { kind: "polaroid", mediaSrc: U("clip"), mediaType: "video" },
              { kind: "collage", collage: { items: [{ src: U("tile1") }, { src: "" }, { src: U("tile2") }] } },
              { kind: "sticker", src: "/scrapbook/cute/heart.svg" },
            ],
          },
        }),
        post({ id: "draft", status: "draft", coverImage: U("secret") }),
      ],
    });
    expect(points.map((p) => p.imageUrl.match(/(\w+)\.jpeg$/)[1])).toEqual(["cover", "block", "canvas", "polaroid", "tile1", "tile2"]);
    for (const p of points) expect(p).toMatchObject({ takenAt: "2025-04-23", source: "Blog post", blogId: "walk", placeName: "Singapore" });
  });

  it("uses a photo's own GPS and date when its canvas metadata has them", () => {
    const [p] = sitePhotoPoints({
      blogs: [
        post({
          canvas: {
            elements: [{ kind: "image", src: U("gps"), mediaMeta: { src: U("gps"), lat: 1.30123, lng: 103.8456, dateTaken: "2025-04-22" } }],
          },
        }),
      ],
    });
    expect(p).toMatchObject({ lat: 1.3, lng: 103.85, takenAt: "2025-04-22" });
  });

  it("falls back from the post's spot to its trip stop, the trip's pin, then its pin", () => {
    const at = (over) => sitePhotoPoints({ blogs: [post({ coverImage: U("c"), ...over })], pins, trips })[0];
    expect(at({})).toMatchObject({ lat: 1.35, lng: 103.78 });
    expect(at({ location: { name: "x", lat: null, lng: null }, tripId: "trip-jb", stopId: "stop-jb" })).toMatchObject({ lat: 1.47, lng: 103.76 });
    expect(at({ location: null, tripId: "trip-jb" })).toMatchObject({ lat: 1.29, lng: 103.85 });
    expect(at({ location: null, pinId: "pin-sg" })).toMatchObject({ lat: 1.29, lng: 103.85 });
    expect(at({ location: null })).toBeUndefined(); // nowhere to put it: left out
  });

  it("counts a file used twice once, with the gallery upload winning", () => {
    const points = sitePhotoPoints({
      galleryItems: [{ id: "g1", type: "image", url: U("shared"), lat: 1.31, lng: 103.81, timestamp: "2025-04-23T00:00:00Z", locationName: "Holland Village", blogId: "walk" }],
      blogs: [post({ coverImage: U("shared"), canvas: { elements: [{ kind: "image", src: U("shared") }] } })],
    });
    expect(points).toHaveLength(1);
    // The typed "Holland Village" is never shown: the post's city is.
    expect(points[0]).toMatchObject({ id: "site:g1", lat: 1.31, placeName: "Singapore", source: "Blog post", blogId: "walk" });
  });

  it("labels gallery uploads outside posts and skips videos", () => {
    const points = sitePhotoPoints({
      galleryItems: [
        { id: "g2", type: "image", url: U("solo"), lat: 1.3, lng: 103.8, timestamp: "2025-01-02", locationName: "Marina jetty", countryName: "Singapore" },
        { id: "v1", type: "video", url: U("movie"), lat: 1.3, lng: 103.8, timestamp: "2025-01-02" },
      ],
    });
    expect(points).toEqual([
      { id: "site:g2", imageUrl: U("solo"), thumbnailUrl: U("solo"), lat: 1.3, lng: 103.8, takenAt: "2025-01-02", placeName: "Singapore", source: "Gallery upload" },
    ]);
  });
});

describe("mergePhotoSets", () => {
  it("joins imported and site photos, newest day first, keeping each set's order within a day", () => {
    const imported = [
      { id: "a", takenAt: "2025-04-23" },
      { id: "b", takenAt: "2024-01-01" },
    ];
    const site = [
      { id: "site:1", takenAt: "2025-04-23" },
      { id: "site:2", takenAt: "2025-05-01" },
    ];
    expect(mergePhotoSets(imported, site).map((p) => p.id)).toEqual(["site:2", "a", "site:1", "b"]);
  });

  it("never repeats an id", () => {
    expect(mergePhotoSets([{ id: "x", takenAt: "2025-01-01" }], [{ id: "x", takenAt: "2025-01-01" }])).toHaveLength(1);
  });
});
