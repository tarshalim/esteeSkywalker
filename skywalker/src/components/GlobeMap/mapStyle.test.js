import { describe, expect, it } from "vitest";
import { resolveThemePaint, skyFor, themedStyle } from "./mapStyle";

const LAYERS = [
  { id: "background", type: "background", paint: { "background-color": "#f8f4f0" } },
  { id: "water", type: "fill", paint: { "fill-color": "rgb(158,189,255)" } },
  { id: "label_city", type: "symbol", paint: { "text-color": "#000", "text-halo-color": "#fff" } },
  { id: "road_minor", type: "line", paint: { "line-color": "#fff" } },
  { id: "unrelated_layer", type: "line", paint: { "line-color": "red" } },
];
const STYLE = { version: 8, sources: {}, layers: LAYERS };

const lookup = (paint) => new Map(paint.map(([id, prop, value]) => [`${id}.${prop}`, value]));

describe("resolveThemePaint", () => {
  it("recolours land and water for the light theme", () => {
    const paint = lookup(resolveThemePaint(LAYERS, "light"));
    expect(paint.get("background.background-color")).toBe("#dcefdc");
    expect(paint.get("water.fill-color")).toBe("#94d4f0");
  });

  it("restores liberty's value for properties only the other theme touches", () => {
    // Dark overrides the label halo and minor roads; light leaves them as liberty had them.
    const light = lookup(resolveThemePaint(LAYERS, "light"));
    expect(light.get("label_city.text-halo-color")).toBe("#fff");
    expect(light.get("road_minor.line-color")).toBe("#fff");
    const dark = lookup(resolveThemePaint(LAYERS, "dark"));
    expect(dark.get("label_city.text-halo-color")).toBe("#0f172a");
    expect(dark.get("road_minor.line-color")).toBe("#2f3b4a");
  });

  it("never touches layers no rule matches", () => {
    const ids = resolveThemePaint(LAYERS, "dark").map(([id]) => id);
    expect(ids).not.toContain("unrelated_layer");
  });

  it("treats an unknown theme as light", () => {
    expect(resolveThemePaint(LAYERS, "sepia")).toEqual(resolveThemePaint(LAYERS, "light"));
  });
});

describe("themedStyle", () => {
  it("bakes the theme in without mutating the original", () => {
    const out = themedStyle(STYLE, "dark");
    expect(out.layers.find((l) => l.id === "water").paint["fill-color"]).toBe("#0f2c48");
    expect(LAYERS.find((l) => l.id === "water").paint["fill-color"]).toBe("rgb(158,189,255)");
    expect(out.layers.find((l) => l.id === "unrelated_layer")).toBe(LAYERS[4]);
  });
});

describe("skyFor", () => {
  it("turns the atmosphere glow off when the setting is off", () => {
    expect(skyFor("light", false)["atmosphere-blend"]).toBe(0);
    expect(skyFor("dark", true)["atmosphere-blend"]).not.toBe(0);
  });
});
