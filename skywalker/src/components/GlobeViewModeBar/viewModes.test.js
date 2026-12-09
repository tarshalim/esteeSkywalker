import { describe, expect, it } from "vitest";
import { GRID_MODE, STANDALONE_MODES, isViewMode, modeLayers, tripFlyTarget, tripsOnGlobe } from "./viewModes";

const stop = (id, lat, lng, startDate = "2024-01-01") => ({ id, lat, lng, startDate, endDate: startDate, locationName: id });
const trip = (id, startDate, stops) => ({ id, title: id, startDate, stops, posts: [] });

describe("modes", () => {
  it("knows its modes", () => {
    expect(isViewMode("trips")).toBe(true);
    expect(isViewMode("nope")).toBe(false);
  });

  it("offers Grid on /globe only, as a view rather than a map mode", () => {
    expect(STANDALONE_MODES).toEqual(["all", "trips", "places", GRID_MODE]);
    // Restoring a saved map mode never lands on Grid: it lives in the URL.
    expect(isViewMode(GRID_MODE)).toBe(false);
  });

  it("splits routes from places", () => {
    expect(modeLayers("all")).toEqual({ showRoutes: true, showPlaces: true, showPhotoSpots: true });
    expect(modeLayers("trips")).toEqual({ showRoutes: true, showPlaces: false, showPhotoSpots: false });
    expect(modeLayers("places")).toEqual({ showRoutes: false, showPlaces: true, showPhotoSpots: true });
  });
});

describe("tripsOnGlobe", () => {
  it("lists placed trips once, newest first", () => {
    const old = trip("old", "2022-05-01", [stop("a", 1, 1)]);
    const recent = trip("recent", "2024-05-01", [stop("b", 2, 2), stop("c", 3, 3)]);
    const unplaced = trip("unplaced", "2025-01-01", [{ id: "x", lat: null, lng: null }]);
    const list = tripsOnGlobe([
      { trip: old, pinId: "p1" },
      { trip: recent, pinId: "p2" },
      { trip: recent, pinId: "p2" },
      { trip: unplaced, pinId: "p3" },
    ]);
    expect(list.map((t) => t.trip.id)).toEqual(["recent", "old"]);
    expect(list[0].stops).toHaveLength(2);
    expect(list[0].stops[0].pinId).toBe("p2");
  });

  it("lists a trip with no itinerary stops by its published stories' places", () => {
    const post = (id, lat, startDate, status = "published") => ({
      id, status, startDate, endDate: null, location: { name: id, lat, lng: 100 }, countryName: "", countryCode: "",
    });
    const storiesOnly = {
      ...trip("stories", "2024-03-01", []),
      posts: [post("later", 20, "2024-03-05"), post("first", 10, "2024-03-02"), post("draft", 30, "2024-03-03", "draft")],
    };
    const noLocation = { ...trip("bare", "2024-04-01", []), posts: [{ id: "x", status: "published", location: { name: "" } }] };
    const list = tripsOnGlobe([{ trip: storiesOnly, pinId: "p1" }, { trip: noLocation, pinId: "p2" }]);
    expect(list.map((t) => t.trip.id)).toEqual(["stories"]);
    expect(list[0].stops.map((s) => s.locationName)).toEqual(["first", "later"]);
    expect(list[0].stops[0]).toMatchObject({ stopId: null, order: 1, stopCount: 2, posts: [storiesOnly.posts[1]] });
  });
});

describe("tripFlyTarget", () => {
  it("flies to a single stop as a point", () => {
    const target = tripFlyTarget([{ lat: 10, lng: 20 }]);
    expect(target).toMatchObject({ lat: 10, lng: 20 });
    expect(target.bounds).toBeUndefined();
  });

  it("frames a route", () => {
    expect(tripFlyTarget([{ lat: 0, lng: 10 }, { lat: 20, lng: 30 }]).bounds).toEqual([[10, 0], [30, 20]]);
  });

  it("frames a route across the antimeridian the short way", () => {
    const target = tripFlyTarget([{ lat: 0, lng: 170 }, { lat: 10, lng: -170 }]);
    expect(target.bounds).toEqual([[170, 0], [190, 10]]);
    expect(target.lng).toBe(-180);
  });

  it("has nothing to frame without stops", () => {
    expect(tripFlyTarget([])).toBeNull();
  });
});
