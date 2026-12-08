import { describe, expect, it } from "vitest";
import { joinNames, travellerNames, tripCountryCodes } from "./tripPass";

describe("joinNames", () => {
  it("reads naturally for any count", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["Alex"])).toBe("Alex");
    expect(joinNames(["Alex", "Sarah"])).toBe("Alex & Sarah");
    expect(joinNames(["Alex", "Sarah", "Ben"])).toBe("Alex, Sarah & Ben");
  });
});

describe("travellerNames", () => {
  it("puts authors first, then companions, each once", () => {
    expect(travellerNames(["Alex", "alex", ""], ["Sarah", "ALEX", " Ben "])).toEqual(["Alex", "Sarah", "Ben"]);
  });
});

describe("tripCountryCodes", () => {
  it("uses the stops' countries in order, once each", () => {
    const trip = { stops: [{ countryCode: "pt" }, { countryCode: "ES" }, { countryCode: "PT" }] };
    expect(tripCountryCodes(trip, [{ countryCode: "FR" }])).toEqual(["PT", "ES"]);
  });
  it("falls back to other places when the stops name no country", () => {
    expect(tripCountryCodes({ stops: [{}] }, [{ countryCode: "jp" }, {}, { countryCode: "XYZ" }])).toEqual(["JP"]);
  });
});
