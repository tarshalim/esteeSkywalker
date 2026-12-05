import { describe, expect, it } from "vitest";
import { sortPostsByJourney, validateTrip } from "./hierarchy";

describe("sortPostsByJourney", () => {
  const ids = (posts) => posts.map((p) => p.id);

  it("orders by date, not by when the post was written", () => {
    const posts = [
      { id: "late", startDate: "2026-10-22", trackX: 1900 },
      { id: "early", startDate: "2026-10-15", trackX: 2900 },
    ];
    expect(ids(sortPostsByJourney(posts))).toEqual(["early", "late"]);
  });

  it("reads startDate over a stale postDate, and falls back to the legacy fields", () => {
    const posts = [
      { id: "a", startDate: "2026-10-20", postDate: "2026-10-01" },
      { id: "b", date: "2026-10-10" },
    ];
    expect(ids(sortPostsByJourney(posts))).toEqual(["b", "a"]);
  });

  it("breaks same-day ties by stop order, then trail position", () => {
    const trip = {
      stops: [
        { id: "s2", startDate: "2026-10-08", sequenceOrder: 1 },
        { id: "s1", startDate: "2026-10-08", sequenceOrder: 0 },
      ],
    };
    const posts = [
      { id: "at-s2", startDate: "2026-10-08", stopId: "s2", trackX: 100 },
      { id: "second", startDate: "2026-10-08", stopId: "s1", trackX: 300 },
      { id: "first", startDate: "2026-10-08", stopId: "s1", trackX: 200 },
    ];
    expect(ids(sortPostsByJourney(posts, trip))).toEqual(["first", "second", "at-s2"]);
  });

  it("keeps a sane order with a missing or broken date", () => {
    const posts = [
      { id: "dated", startDate: "2026-10-08" },
      { id: "broken", startDate: "not a date", trackX: 2 },
      { id: "none", trackX: 1 },
    ];
    expect(ids(sortPostsByJourney(posts))).toEqual(["none", "broken", "dated"]);
  });

  it("does not mutate its input", () => {
    const posts = [{ id: "b", startDate: "2026-10-09" }, { id: "a", startDate: "2026-10-08" }];
    sortPostsByJourney(posts);
    expect(ids(posts)).toEqual(["b", "a"]);
  });
});

// validateTrip is the client copy of the server's trip rules. Each case names
// the trigger or constraint it mirrors, so a save is refused with this text
// before the RPC call instead of the raw database error.

const trip = (extra = {}) => ({
  title: "Sichuan",
  startDate: "2026-10-01",
  endDate: "2026-10-10",
  companions: [],
  stops: [],
  ...extra,
});
const stop = (startDate, endDate = startDate, extra = {}) => ({ locationName: "Chengdu", startDate, endDate, ...extra });
const companion = (startDate, endDate = startDate, names = ["Ana"]) => ({ startDate, endDate, names });

describe("validateTrip mirrors the trip bounds triggers", () => {
  it("accepts stops and companions on the trip's first and last days (bounds are inclusive)", () => {
    expect(
      validateTrip(trip({ stops: [stop("2026-10-01", "2026-10-10")], companions: [companion("2026-10-01", "2026-10-10")] }))
    ).toBeNull();
  });

  it("check_trip_stop_bounds: a stop starting before or ending after the trip", () => {
    expect(validateTrip(trip({ stops: [stop("2026-09-30", "2026-10-02")] }))).toBe("Chengdu: dates must fall within the trip");
    expect(validateTrip(trip({ stops: [stop("2026-10-09", "2026-10-11")] }))).toBe("Chengdu: dates must fall within the trip");
  });

  it("check_trip_companion_bounds: companions outside the trip", () => {
    expect(validateTrip(trip({ companions: [companion("2026-09-30", "2026-10-02", ["Ana", "Bo"])] }))).toBe(
      "Ana, Bo: dates must fall within the trip"
    );
    expect(validateTrip(trip({ companions: [companion("2026-10-10", "2026-10-11")] }))).toBe("Ana: dates must fall within the trip");
  });

  it("check_trip_shrink: narrowing the trip's dates while its stops or companions stay put", () => {
    const saved = trip({ stops: [stop("2026-10-08", "2026-10-10")], companions: [companion("2026-10-01")] });
    expect(validateTrip(saved)).toBeNull();
    expect(validateTrip({ ...saved, endDate: "2026-10-09" })).toBe("Chengdu: dates must fall within the trip");
    expect(validateTrip({ ...saved, startDate: "2026-10-02" })).toBe("Ana: dates must fall within the trip");
    // Shrinking and moving the stop in the same save is fine (the server's check is deferred to commit).
    expect(validateTrip({ ...saved, endDate: "2026-10-09", stops: [stop("2026-10-08", "2026-10-09")] })).toBeNull();
  });

  it("check_trip_shrink with the stops hidden (My Stories edit): names the stop's dates and where to fix it", () => {
    const saved = trip({ stops: [stop("2026-10-08", "2026-10-10")] });
    const msg = validateTrip({ ...saved, endDate: "2026-10-09" }, { stopsHidden: true });
    // The date text follows the runtime locale, so only its presence is checked.
    expect(msg).toMatch(/^Chengdu \(.*8.*10.*\) is outside these dates\./);
    expect(msg).toContain("from the trip's pin on the globe");
    expect(validateTrip(saved, { stopsHidden: true })).toBeNull();
  });

  it("the date-range and name constraints", () => {
    expect(validateTrip(trip({ endDate: "2026-09-30" }))).toBe("The trip can't end before it starts");
    expect(validateTrip(trip({ stops: [stop("2026-10-05", "2026-10-04")] }))).toBe("Chengdu: the end date is before the start date");
    expect(validateTrip(trip({ companions: [companion("2026-10-05", "2026-10-04")] }))).toBe("Ana: the end date is before the start date");
    expect(validateTrip(trip({ stops: [stop("2026-10-05", "2026-10-05", { locationName: "  " })] }))).toBe(
      "Stop 1: give it a place name"
    );
  });

  it("trip_stops_coords_check: both coordinates or neither, and on the globe", () => {
    expect(validateTrip(trip({ stops: [stop("2026-10-05", "2026-10-05", { lat: 30 })] }))).toBe(
      "Chengdu: enter both latitude and longitude, or neither"
    );
    expect(validateTrip(trip({ stops: [stop("2026-10-05", "2026-10-05", { lat: 91, lng: 0 })] }))).toBe(
      "Chengdu: those coordinates aren't on the globe"
    );
    expect(validateTrip(trip({ stops: [stop("2026-10-05", "2026-10-05", { lat: 90, lng: -180 })] }))).toBeNull();
  });
});
