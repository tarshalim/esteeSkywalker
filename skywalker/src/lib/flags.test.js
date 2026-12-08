import { describe, expect, it } from "vitest";
import { countryNameOf, flagUrl } from "./flags";

describe("flagUrl", () => {
  it("finds a bundled flag for an ISO code in either case", () => {
    expect(flagUrl("NP")).toMatch(/np\.svg/);
    expect(flagUrl("np")).toBe(flagUrl("NP"));
  });

  it("returns null when there is no flag, so the card shows a globe", () => {
    expect(flagUrl("")).toBeNull();
    expect(flagUrl(undefined)).toBeNull();
    expect(flagUrl("QQ")).toBeNull();
  });
});

describe("countryNameOf", () => {
  it("names a country from its code", () => {
    expect(countryNameOf("KG")).toBe("Kyrgyzstan");
  });

  it("gives an empty name for a missing code", () => {
    expect(countryNameOf("")).toBe("");
  });
});
