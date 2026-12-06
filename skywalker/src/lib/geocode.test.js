import { afterEach, describe, expect, it, vi } from "vitest";
import { searchPlaces } from "./geocode";

const feature = (properties, lng = 103.86, lat = 1.28) => ({ properties, geometry: { coordinates: [lng, lat] } });

describe("searchPlaces", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("gives each result its locality as `city`, never a park or street label", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          features: [
            feature({ name: "Gardens by the Bay", osm_value: "park", city: "Singapore", country: "Singapore" }),
            feature({ name: "Gion", osm_value: "suburb", city: "Kyoto", country: "Japan" }),
            feature({ name: "Hallstatt", osm_value: "village", country: "Austria" }),
            feature({ name: "Some Street", osm_value: "residential", country: "Nowhere" }),
          ],
        }),
      }))
    );
    const results = await searchPlaces("unique query for this test");
    expect(results.map((r) => r.city)).toEqual(["Singapore", "Kyoto", "Hallstatt", ""]);
    expect(results[0].label).toBe("Gardens by the Bay");
  });
});
