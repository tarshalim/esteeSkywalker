import { beforeEach, describe, expect, it, vi } from "vitest";
import { distanceKm } from "./geo";

// Mock mode, whatever .env says; the live-sync broadcast isn't under test.
vi.mock(import("./supabase"), async (importOriginal) => ({ ...(await importOriginal()), supabase: null }));
vi.mock(import("./liveSync"), () => ({ notifyDataChanged: () => {} }));

const { autoPinFor, buildStoryPins, createPin, deletePin, getPins, isShownByStop, materializePin, pinPlaceFields, pinsNear } =
  await import("./pinStore");

// Vitest runs in node: a minimal in-memory localStorage.
beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
});

// 1° of latitude ≈ 111.2 km, so 0.2° ≈ 22.2 km (inside the 25 km merge
// radius) and 0.25° ≈ 27.8 km (outside).
const here = { lat: 35, lng: 135 };
const pin = (id, dLat, extra = {}) => ({ id, title: id, lat: here.lat + dLat, lng: here.lng, ...extra });

describe("pinsNear", () => {
  it("returns pins within 25 km, nearest first, with their distance", () => {
    const result = pinsNear([pin("far", 0.2), pin("out", 0.25), pin("near", 0.1), pin("on", 0)], here);
    expect(result.map((p) => p.id)).toEqual(["on", "near", "far"]);
    expect(result[0].distanceKm).toBe(0);
    expect(result[1].distanceKm).toBeCloseTo(11.12, 1);
    expect(result[2].distanceKm).toBeCloseTo(22.24, 1);
  });

  it("includes a pin exactly on the radius", () => {
    const edge = pin("edge", 0.3);
    expect(pinsNear([edge], here, distanceKm(edge, here)).map((p) => p.id)).toEqual(["edge"]);
  });

  it("honours a custom radius", () => {
    expect(pinsNear([pin("a", 0.1), pin("b", 0.2)], here, 15).map((p) => p.id)).toEqual(["a"]);
  });

  it("measures across the antimeridian", () => {
    const east = { id: "east", lat: 0, lng: 179.9 };
    const result = pinsNear([east], { lat: 0, lng: -179.95 });
    expect(result.map((p) => p.id)).toEqual(["east"]);
    expect(result[0].distanceKm).toBeCloseTo(16.68, 1);
  });

  it("skips virtual story-pins and pins without coordinates", () => {
    const candidates = [
      pin("virtual", 0, { virtual: true }),
      { id: "nolat", title: "x", lat: null, lng: 135 },
      { id: "nan", title: "x", lat: NaN, lng: 135 },
      pin("real", 0.05),
    ];
    expect(pinsNear(candidates, here).map((p) => p.id)).toEqual(["real"]);
  });

  it("keeps lat/lng 0 as real coordinates", () => {
    expect(pinsNear([{ id: "null-island", lat: 0, lng: 0 }], { lat: 0, lng: 0.1 }).map((p) => p.id)).toEqual(["null-island"]);
  });

  it("returns nothing for a point without coordinates", () => {
    const candidates = [pin("a", 0)];
    expect(pinsNear(candidates, null)).toEqual([]);
    expect(pinsNear(candidates, undefined)).toEqual([]);
    expect(pinsNear(candidates, { lat: 35 })).toEqual([]);
  });

  it("doesn't mutate the candidates", () => {
    const candidates = [pin("b", 0.2), pin("a", 0.1)];
    const before = structuredClone(candidates);
    pinsNear(candidates, here);
    expect(candidates).toEqual(before);
  });
});

describe("autoPinFor", () => {
  it("files under the nearest pin in range", () => {
    expect(autoPinFor([pin("far", 0.2), pin("near", 0.1)], here)).toBe("near");
  });

  it('is "new" when no pin is in range', () => {
    expect(autoPinFor([pin("out", 0.25)], here)).toBe("new");
    expect(autoPinFor([], here)).toBe("new");
  });

  it("never picks a virtual story-pin", () => {
    expect(autoPinFor([pin("virtual", 0, { virtual: true })], here)).toBe("new");
  });

  it('is "new" without coordinates (callers gate on coords first)', () => {
    expect(autoPinFor([pin("a", 0)], null)).toBe("new");
  });
});

describe("isShownByStop", () => {
  const storyPin = (stops, extra = {}) => ({ ...pin("loc", 0), trips: [{ id: "t", stops }], ...extra });

  it("is true when a trip stop sits within 25 km of the pin", () => {
    expect(isShownByStop(storyPin([{ lat: 35.1, lng: 135 }]))).toBe(true);
  });

  it("is false when every stop is further away or unplaced", () => {
    expect(isShownByStop(storyPin([{ lat: 35.25, lng: 135 }, { lat: null, lng: null }]))).toBe(false);
  });

  it("is false for a trip with no stops, or no trips", () => {
    expect(isShownByStop({ ...pin("loc", 0), trips: [{ id: "t" }] })).toBe(false);
    expect(isShownByStop({ ...pin("loc", 0), trips: [] })).toBe(false);
  });

  it("is false for a virtual pin", () => {
    expect(isShownByStop(storyPin([{ lat: 35, lng: 135 }], { virtual: true }))).toBe(false);
  });

  it("counts a stop read from the trip's stories", () => {
    const story = { id: "s", status: "published", startDate: "2024-01-01", location: { name: "Kyoto", lat: 35.05, lng: 135 } };
    expect(isShownByStop({ ...pin("loc", 0), trips: [{ id: "t", stops: [], posts: [story] }] })).toBe(true);
  });
});

describe("materializePin", () => {
  // Each test uses its own blog id: the shared-pin memo outlives a test.
  let n = 0;
  const virtualPin = () => {
    const blogId = `post-${++n}`;
    return { id: `blog:${blogId}`, blogId, lat: 35, lng: 135, title: "Kyoto", placeName: "Kyoto", virtual: true };
  };

  it("returns a real pin as is, without linking anything", async () => {
    const real = { ...pin("real", 0), trips: [] };
    const link = vi.fn();
    expect(await materializePin(real, link)).toBe(real);
    expect(link).not.toHaveBeenCalled();
    expect(await getPins()).toEqual([]);
  });

  it("creates the pin at the post's spot and files the post under it", async () => {
    const story = virtualPin();
    const link = vi.fn(async () => {});
    const created = await materializePin(story, link);
    expect(created).toMatchObject({ lat: 35, lng: 135, title: "Kyoto", placeName: "Kyoto" });
    expect(created.virtual).toBeUndefined();
    expect(link).toHaveBeenCalledWith([story.blogId], created);
    expect(await getPins()).toEqual([created]);
  });

  it("creates one pin for a double click", async () => {
    const story = virtualPin();
    const link = vi.fn(async () => {});
    const [a, b] = await Promise.all([materializePin(story, link), materializePin(story, link)]);
    expect(a.id).toBe(b.id);
    expect(await getPins()).toHaveLength(1);
  });

  it("reuses the pin when called again before the virtual pin is gone", async () => {
    const story = virtualPin();
    const link = async () => {};
    const first = await materializePin(story, link);
    expect((await materializePin(story, link)).id).toBe(first.id);
    expect(await getPins()).toHaveLength(1);
  });

  it("reuses the pin on a retry after linking the post failed", async () => {
    const story = virtualPin();
    await expect(materializePin(story, async () => Promise.reject(new Error("offline")))).rejects.toThrow("offline");
    const link = vi.fn(async () => {});
    const pinAfterRetry = await materializePin(story, link);
    expect(await getPins()).toEqual([pinAfterRetry]);
    expect(link).toHaveBeenCalledWith([story.blogId], pinAfterRetry);
  });

  it("creates a fresh pin when the earlier one was deleted since", async () => {
    const story = virtualPin();
    const link = async () => {};
    const first = await materializePin(story, link);
    await deletePin(first.id);
    const second = await materializePin(story, link);
    expect(second.id).not.toBe(first.id);
    expect(await getPins()).toEqual([second]);
  });

  it("doesn't reuse the pin of a deleted post for a new post with the same id elsewhere", async () => {
    const link = async () => {};
    const old = virtualPin();
    const first = await materializePin(old, link);
    // The post is deleted (its pin stays) and a new post gets the same slug id, 500 km away.
    const reborn = { ...old, lat: old.lat + 4.5, title: "Sendai", placeName: "Sendai" };
    const second = await materializePin(reborn, link);
    expect(second.id).not.toBe(first.id);
    expect(second).toMatchObject({ lat: reborn.lat, lng: reborn.lng, title: "Sendai" });
    expect(await getPins()).toHaveLength(2);
  });

  it("still reuses the pin when the post is within the merge radius of it", async () => {
    const link = async () => {};
    const story = virtualPin();
    const first = await materializePin(story, link);
    const second = await materializePin({ ...story, lat: story.lat + 0.1 }, link); // ~11 km
    expect(second.id).toBe(first.id);
  });

  it("keeps different posts apart", async () => {
    const link = async () => {};
    const a = await materializePin(virtualPin(), link);
    const b = await materializePin(virtualPin(), link);
    expect(a.id).not.toBe(b.id);
  });
});

describe("pinPlaceFields (drop pin → name it on /globe)", () => {
  // A 10°×10° "Japan" square around `here`.
  const JAPAN = {
    type: "Feature",
    properties: { ISO_A2: "JP", NAME: "Japan", CONTINENT: "Asia" },
    geometry: { type: "Polygon", coordinates: [[[130, 30], [140, 30], [140, 40], [130, 40], [130, 30]]] },
  };

  it("takes the country from the polygon and the city from the reverse-geocoded name", () => {
    expect(pinPlaceFields(here, "Kyoto, Japan", [JAPAN])).toEqual({ countryCode: "JP", countryName: "Japan", city: "Kyoto" });
  });

  it("keeps the country without a city for a country-only fallback name", () => {
    expect(pinPlaceFields(here, "Japan", [JAPAN])).toEqual({ countryCode: "JP", countryName: "Japan", city: "" });
  });

  it("gives a pin at sea no country and no city", () => {
    expect(pinPlaceFields({ lat: 20, lng: -40 }, "North Atlantic Ocean", [JAPAN])).toEqual({
      countryCode: "",
      countryName: "",
      city: "",
    });
  });

  it("uses a search pick's locality, never its label (a park or a street)", () => {
    expect(pinPlaceFields(here, "Philosopher's Path, Japan", [JAPAN], "Kyoto").city).toBe("Kyoto");
    expect(pinPlaceFields(here, "Philosopher's Path, Japan", [JAPAN], "").city).toBe("");
  });

  it("never reads a coordinates label as a city", () => {
    expect(pinPlaceFields(here, "35.00°N, 135.00°E", [])).toEqual({ countryCode: "", countryName: "", city: "" });
  });

  it("copes with no name and no country polygons yet", () => {
    expect(pinPlaceFields(here, null, [])).toEqual({ countryCode: "", countryName: "", city: "" });
  });

  it("round-trips through createPin, so the pin is placed by the globe's place filter", async () => {
    const created = await createPin({ ...here, title: "Best pho", placeName: "Kyoto, Japan", ...pinPlaceFields(here, "Kyoto, Japan", [JAPAN]) });
    const [stored] = await getPins();
    expect(stored).toEqual(created);
    expect(stored).toMatchObject({ placeName: "Kyoto, Japan", countryCode: "JP", countryName: "Japan", city: "Kyoto" });
  });

  it("gives a pin materialized from an unpinned post that post's country and city", async () => {
    const blog = {
      id: "place-fields-post",
      title: "Kyoto",
      status: "published",
      countryCode: "JP",
      countryName: "Japan",
      city: "Kyoto",
      location: { name: "Kyoto, Japan", ...here },
    };
    const [story] = buildStoryPins([], [blog]);
    const created = await materializePin(story, async () => {});
    expect(created).toMatchObject({ countryCode: "JP", countryName: "Japan", city: "Kyoto" });
  });
});

describe("deletePin (mock mode)", () => {
  const read = (key) => JSON.parse(localStorage.getItem(key) ?? "[]");
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

  it("unfiles its posts and photos, drops its trips, and a post with coordinates comes back as a virtual pin", async () => {
    const { MOCK_KEYS } = await import("./mockCascades");
    const doomed = await createPin({ ...here, title: "Kyoto" });
    const other = await createPin({ lat: 10, lng: 10, title: "Elsewhere" });
    write(MOCK_KEYS.trips, [
      { id: "t1", locationId: doomed.id },
      { id: "t2", locationId: other.id },
    ]);
    const post = (id, extra) => ({ id, status: "published", location: { name: id, ...here }, ...extra });
    write(MOCK_KEYS.blogs, [
      post("loose", { pinId: doomed.id, tripId: null }),
      post("in-trip", { pinId: doomed.id, tripId: "t1" }),
      { id: "no-coords", status: "published", pinId: doomed.id, tripId: null },
      post("kept", { pinId: other.id, tripId: "t2" }),
    ]);
    write(MOCK_KEYS.photos, [{ id: "p1", blogId: "in-trip", tripId: "t1", pinId: doomed.id }]);

    await deletePin(doomed.id);

    const pinsLeft = await getPins();
    expect(pinsLeft.map((p) => p.id)).toEqual([other.id]);
    expect(read(MOCK_KEYS.trips).map((t) => t.id)).toEqual(["t2"]);
    const blogs = read(MOCK_KEYS.blogs);
    for (const id of ["loose", "in-trip", "no-coords"]) {
      expect(blogs.find((b) => b.id === id)).toMatchObject({ pinId: null, tripId: null });
    }
    expect(blogs.find((b) => b.id === "kept")).toMatchObject({ pinId: other.id, tripId: "t2" });
    expect(read(MOCK_KEYS.photos)[0]).toMatchObject({ pinId: null, tripId: null, blogId: "in-trip" });

    const storyPins = buildStoryPins(pinsLeft, blogs, () => true, { trips: read(MOCK_KEYS.trips) });
    expect(storyPins.filter((p) => p.virtual).map((p) => p.blogId).sort()).toEqual(["in-trip", "loose"]);
    expect(storyPins.find((p) => p.id === other.id).posts.map((b) => b.id)).toEqual(["kept"]);
  });
});
