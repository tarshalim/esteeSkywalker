import { describe, expect, it } from "vitest";
import { collectPoints, formatPlan, planRounding } from "./coordinates.mjs";

const rows = {
  locations: [{ id: "pin1", name: "Marina", lat: 1.283456, lng: 103.860789, data: {} }],
  blogs: [
    { id: "b1", status: "published", data: { title: "Rainy walk", location: { name: "Bukit", lat: 1.35, lng: 103.82 } } },
    { id: "b2", status: "draft", data: { title: "Home cooking", location: { name: "Home", lat: 1.30412, lng: 103.83377 } } },
    { id: "b3", status: "published", data: { title: "No place", location: { name: "x", lat: null, lng: null } } },
  ],
  tripStops: [{ id: "s1", location_name: "Kunming", latitude: 25.0389, longitude: 102.7183 }],
  galleryItems: [],
};
const home = { name: "Home", lat: 1.3041, lng: 103.8338, radiusKm: 1 };

describe("collectPoints", () => {
  it("finds every stored point, skipping posts without one", () => {
    expect(collectPoints(rows).map((p) => `${p.table}:${p.id}`)).toEqual(["locations:pin1", "blogs:b1", "blogs:b2", "trip_stops:s1"]);
    expect(collectPoints(rows).find((p) => p.id === "b2").label).toBe("Home cooking (draft)");
  });
});

describe("planRounding", () => {
  const plan = planRounding(collectPoints(rows), [home]);
  const byId = Object.fromEntries(plan.map((p) => [p.id, p]));

  it("rounds to 2 decimals and measures the move", () => {
    expect(byId.pin1).toMatchObject({ status: "round", newLat: 1.28, newLng: 103.86 });
    expect(byId.pin1.shiftM).toBeGreaterThan(300);
    expect(byId.pin1.shiftM).toBeLessThan(800);
    expect(byId.s1).toMatchObject({ status: "round", newLat: 25.04, newLng: 102.72 });
  });

  it("leaves already-rounded points alone", () => {
    expect(byId.b1).toMatchObject({ status: "unchanged", shiftM: 0 });
  });

  it("never touches a point inside a hidden zone", () => {
    expect(byId.b2).toMatchObject({ status: "in-zone", zone: "Home" });
    expect(byId.b2.newLat).toBeUndefined();
  });

  it("previews without printing any coordinate", () => {
    const text = formatPlan(plan);
    expect(text).toMatch(/To round: 2/);
    expect(text).toMatch(/inside a hidden zone: 1/);
    expect(text).not.toMatch(/\d+\.\d{2,}/);
  });
});
