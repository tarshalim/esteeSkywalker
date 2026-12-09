import { describe, expect, it } from "vitest";
import { detailsFromBlog, detailsPayload, detailsProblem, placeChanged, resolvePin, withPlace, withStop, withTrip } from "./storyDetails";

const blog = {
  id: "b",
  title: "Lake",
  location: { name: "Gokyo", lat: 27.95, lng: 86.69 },
  countryCode: "NP",
  countryName: "Nepal",
  city: "Gokyo",
  pinId: "pin-hub",
  tripId: "",
  startDate: "2026-12-07",
  endDate: "2026-12-09",
  excerpt: "Up high",
  vibes: ["nature"],
};
const pins = [{ id: "pin-near", lat: 27.951, lng: 86.691, title: "Gokyo" }];
const trip = { id: "t1", locationId: "pin-trip", startDate: "2026-12-01", endDate: "2026-12-20", stops: [{ id: "s1", startDate: "2026-12-05", endDate: "2026-12-05", lat: 27.7, lng: 86.7, locationName: "Namche", country: "Nepal", countryCode: "NP" }] };

describe("story details", () => {
  it("reads a stored story's details", () => {
    expect(detailsFromBlog(blog)).toMatchObject({ place: { name: "Gokyo", coords: { lat: 27.95, lng: 86.69 } }, countryCode: "NP", startDate: "2026-12-07", endDate: "2026-12-09", excerpt: "Up high" });
  });

  it("fills country and city from a picked place", () => {
    const countries = [{ properties: { ISO_A2: "JP", ADMIN: "Japan" }, geometry: { type: "Polygon", coordinates: [[[135, 34], [136, 34], [136, 36], [135, 36], [135, 34]]] } }];
    const d = withPlace(detailsFromBlog(null), { lat: 35, lng: 135.7, label: "Gion", placeName: "Kyoto, Japan" }, countries);
    expect(d.place).toEqual({ name: "Gion", coords: { lat: 35, lng: 135.7 }, label: "Kyoto, Japan" });
    expect(d.city).toBe("Kyoto");
  });

  it("takes a trip's dates, and a stop's dates and place", () => {
    const d = withTrip(detailsFromBlog(blog), trip);
    expect(d).toMatchObject({ tripId: "t1", startDate: "2026-12-01", endDate: "2026-12-20" });
    const s = withStop(d, trip, "s1");
    expect(s).toMatchObject({ stopId: "s1", startDate: "2026-12-05", endDate: "", place: { name: "Namche", coords: { lat: 27.7, lng: 86.7 } } });
    expect(withTrip(d, null)).toMatchObject({ tripId: "", stopId: "" });
  });

  it("checks dates, trip bounds and what publishing needs", () => {
    expect(detailsProblem({ ...detailsFromBlog(blog), endDate: "2026-12-01" })).toMatch(/before the start/);
    expect(detailsProblem({ ...detailsFromBlog(blog), startDate: "2027-01-01", endDate: "" }, { trip })).toMatch(/within the trip/);
    expect(detailsProblem({ ...detailsFromBlog(null), countryCode: "" }, { forPublish: true })).toMatch(/Choose a place/);
    expect(detailsProblem(detailsFromBlog(blog), { forPublish: true })).toBeNull();
  });
});

describe("resolvePin", () => {
  const loaded = detailsFromBlog(blog);
  it("keeps the story's pin when its place didn't change", () => {
    expect(resolvePin(loaded, { pins, prevPinId: "pin-hub", placeChanged: placeChanged(loaded, loaded) })).toEqual({ pinId: "pin-hub", needsNewPin: false });
  });
  it("files under the trip's pin inside a trip", () => {
    expect(resolvePin(loaded, { pins, trip, prevPinId: "pin-hub" })).toEqual({ pinId: "pin-trip", needsNewPin: false });
  });
  it("joins the nearest pin for a new place, or asks for a new one", () => {
    expect(resolvePin(loaded, { pins, prevPinId: "pin-hub", placeChanged: true })).toEqual({ pinId: "pin-near", needsNewPin: false });
    const far = withPlace(loaded, { lat: 10, lng: 10, label: "Elsewhere" });
    expect(resolvePin(far, { pins, prevPinId: "pin-hub", placeChanged: placeChanged(far, loaded) })).toEqual({ pinId: null, needsNewPin: true });
  });
  it("never pins a story that was deliberately left off the globe, but does pin a pending draft", () => {
    expect(resolvePin(loaded, { pins, prevPinId: null, placeChanged: false })).toEqual({ pinId: null, needsNewPin: false });
    expect(resolvePin(loaded, { pins, prevPinId: null, placeChanged: false, pinPending: true })).toEqual({ pinId: "pin-near", needsNewPin: false });
  });
  it("has no pin without a spot", () => {
    const none = withPlace(loaded, null);
    expect(resolvePin(none, { pins, placeChanged: true })).toEqual({ pinId: null, needsNewPin: false });
  });
});

describe("detailsPayload", () => {
  it("rounds the place for the public record and clears a stale legacy audio field", () => {
    const d = withPlace(detailsFromBlog(blog), { lat: 27.951234567, lng: 86.691234567, label: "Gokyo Ri" });
    const p = detailsPayload(d);
    expect(p.location).toMatchObject({ name: "Gokyo Ri", approx: false });
    expect(p).toMatchObject({ countryCode: "NP", startDate: "2026-12-07", endDate: "2026-12-09", audioUrl: "", excerpt: "Up high" });
  });
});
