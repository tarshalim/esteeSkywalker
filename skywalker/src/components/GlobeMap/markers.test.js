import { afterEach, describe, expect, it, vi } from "vitest";
import {
  arcData,
  arcFeatures,
  combinePins,
  countryFillExpression,
  countryTooltip,
  DOT_SIZE,
  PHOTO_PIN_SIZE,
  pinFeatures,
  pinImage,
  pinTooltip,
  visitedCodes,
} from "./markers";
import { paletteFor } from "./palette";

const palette = paletteFor("light");
const NONE = { selectedLocationId: null, selectedCustomPinId: null, selectedStopId: null };

const photos = [
  { id: "p1", lat: 1.3, lng: 103.8, locationName: "Singapore", countryCode: "SG" },
  { id: "p2", lat: 1.301, lng: 103.801, locationName: "Singapore", countryCode: "SG" },
];
const trip = {
  id: "t1",
  title: "Andes <3",
  stops: [
    { id: "s1", order: 1, lat: -33.4, lng: -70.6, locationName: "Santiago", country: "Chile", startDate: "2025-01-01", endDate: "2025-01-03" },
    { id: "s2", order: 2, lat: -13.5, lng: -71.9, locationName: "Cusco", country: "Peru", startDate: "2025-01-04", endDate: "2025-01-08" },
  ],
  posts: [],
};
const customPins = [
  { id: "c1", lat: 48.85, lng: 2.35, title: "Paris", posts: [] },
  { id: "c2", lat: 35.7, lng: 139.7, title: "Tokyo", posts: [{ id: "b1" }, { id: "b2" }] },
  { id: "home", lat: -33.4, lng: -70.6, title: "Chile", posts: [] },
];
const journeys = [{ trip, pinId: "home" }];

describe("combinePins", () => {
  it("clusters photos and adds custom and stop pins", () => {
    const pins = combinePins(photos, customPins, journeys);
    expect(pins.filter((p) => p.kind === "photo")).toHaveLength(1);
    expect(pins.filter((p) => p.kind === "custom")).toHaveLength(3);
    const stops = pins.filter((p) => p.kind === "stop");
    expect(stops.map((s) => s.order)).toEqual([1, 2]);
  });
});

describe("pinFeatures", () => {
  const pins = combinePins(photos, customPins, journeys);

  const iconOf = (features, id) => features[pins.findIndex((p) => p.id === id)].properties;
  const specOf = (icons, name) => icons.find((i) => i.name === name);

  it("draws every unselected marker as a centred dot, photo spots in dark grey", () => {
    const { features, icons } = pinFeatures(pins, NONE, palette, 800);
    for (const f of features) expect(f.properties.anchor).toBe("center");
    const photoSpot = features.find((f) => f.properties.kind === "photo").properties;
    expect(specOf(icons, photoSpot.icon)).toMatchObject({ type: "dot", color: palette.photoDot, diameter: DOT_SIZE.photo });
  });

  it("gives story pins the red colour and a bigger dot", () => {
    const { features, icons } = pinFeatures(pins, NONE, palette, 800);
    const tokyo = specOf(icons, iconOf(features, "c2").icon);
    const paris = specOf(icons, iconOf(features, "c1").icon);
    expect(tokyo.color).toBe(palette.blogPin);
    expect(paris.color).toBe(palette.customPin);
    expect(tokyo.diameter).toBeGreaterThan(paris.diameter);
  });

  it("turns the selected spot with a picture into a round photo pin on its pointer tip", () => {
    const withPhoto = combinePins([{ ...photos[0], thumbUrl: "https://cdn/t.jpg" }], [], []);
    const selection = { ...NONE, selectedLocationId: withPhoto[0].id };
    const { features, icons } = pinFeatures(withPhoto, selection, palette, 800);
    expect(features[0].properties).toMatchObject({ anchor: "bottom", sort: 2 });
    expect(specOf(icons, features[0].properties.icon)).toEqual({
      name: features[0].properties.icon,
      type: "photo",
      url: "https://cdn/t.jpg",
      diameter: PHOTO_PIN_SIZE,
    });
  });

  it("keeps a selected pin with no picture a bigger highlighted dot, drawn on top", () => {
    const { features, icons } = pinFeatures(pins, { ...NONE, selectedCustomPinId: "c1" }, palette, 800);
    const paris = iconOf(features, "c1");
    expect(specOf(icons, paris.icon)).toMatchObject({ type: "dot", color: palette.customPinSelected, diameter: DOT_SIZE.selected });
    expect(paris.sort).toBe(2);
  });

  it("numbers stops of a multi-stop trip and needs one image per look", () => {
    const { features, icons } = pinFeatures(pins, NONE, palette, 800);
    const stopIcons = features.filter((f) => f.properties.kind === "stop").map((f) => f.properties.icon);
    expect(stopIcons[0].endsWith("|1")).toBe(true);
    expect(stopIcons[1].endsWith("|2")).toBe(true);
    expect(new Set(icons.map((i) => i.name)).size).toBe(icons.length);
    for (const f of features) expect(icons.some((i) => i.name === f.properties.icon)).toBe(true);
  });

  it("shrinks markers a little on a thumbnail stage, but not below 70%", () => {
    const big = pinFeatures(pins, NONE, palette, 800).features[0].properties.size;
    const small = pinFeatures(pins, NONE, palette, 100).features[0].properties.size;
    expect(small / big).toBeCloseTo(0.7, 5);
  });
});

describe("pinImage", () => {
  it("uses a photo spot's first photo, skipping videos without a poster", () => {
    const spot = { kind: "photo", photos: [{ type: "video", url: "v.mp4" }, { type: "image", url: "full.jpg", thumbUrl: "t.jpg" }] };
    expect(pinImage(spot)).toBe("t.jpg");
  });

  it("prefers a place's post cover, then its photos, then a trip cover", () => {
    const base = { kind: "custom", posts: [], photos: [], trips: [] };
    expect(pinImage(base)).toBeNull();
    expect(pinImage({ ...base, trips: [{ coverImage: "trip.jpg" }] })).toBe("trip.jpg");
    expect(pinImage({ ...base, photos: [{ type: "image", url: "p.jpg" }], trips: [{ coverImage: "trip.jpg" }] })).toBe("p.jpg");
    expect(pinImage({ ...base, posts: [{}, { coverImage: "post.jpg" }], photos: [{ type: "image", url: "p.jpg" }] })).toBe("post.jpg");
  });

  it("uses a stop's post cover only", () => {
    expect(pinImage({ kind: "stop", posts: [] })).toBeNull();
    expect(pinImage({ kind: "stop", posts: [{ coverImage: "c.jpg" }] })).toBe("c.jpg");
  });
});

describe("arcFeatures", () => {
  const pins = combinePins(photos, customPins, journeys);
  const arcs = arcData(journeys);

  it("draws one leg per pair of placed stops", () => {
    expect(arcs).toHaveLength(1);
    expect(arcFeatures(arcs, pins, NONE)[0].geometry.coordinates.length).toBeGreaterThan(2);
  });

  it("lights every arc with nothing selected and dims others' arcs when a pin is", () => {
    expect(arcFeatures(arcs, pins, NONE)[0].properties.lit).toBe(true);
    expect(arcFeatures(arcs, pins, { ...NONE, selectedCustomPinId: "c1" })[0].properties.lit).toBe(false);
    expect(arcFeatures(arcs, pins, { ...NONE, selectedCustomPinId: "home" })[0].properties.lit).toBe(true);
  });

  it("lights only the trip picked in Trips view", () => {
    expect(arcFeatures(arcs, pins, { ...NONE, selectedTripId: arcs[0].tripId })[0].properties.lit).toBe(true);
    expect(arcFeatures(arcs, pins, { ...NONE, selectedTripId: "other" })[0].properties.lit).toBe(false);
  });
});

describe("countries", () => {
  it("collects visited codes from photos and posts", () => {
    expect([...visitedCodes(photos, [{ countryCode: "JP" }, {}])].sort()).toEqual(["JP", "SG"]);
  });

  it("colours selected over visited and stays valid when empty", () => {
    expect(countryFillExpression(new Set(), null, palette)).toBe("rgba(0, 0, 0, 0)");
    const expr = countryFillExpression(new Set(["SG", "JP"]), "SG", palette);
    expect(expr).toEqual(["match", ["get", "code"], "SG", palette.selectedColor, ["JP"], palette.visitedColor, "rgba(0, 0, 0, 0)"]);
  });
});

describe("tooltips", () => {
  it("escapes user text", () => {
    const html = pinTooltip({ kind: "custom", title: "<img src=x onerror=alert(1)>", posts: [] });
    expect(html).not.toContain("<img");
    expect(countryTooltip("A&B", 0)).toContain("A&#38;B");
    expect(countryTooltip("Japan", 1)).toContain("1 photo<");
  });
});

describe("pinImage with web copies on", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("loads an uploaded cover's 480 copy: the pin is 64px", () => {
    vi.stubEnv("VITE_WEB_COPIES", "on");
    const cover = "https://x.supabase.co/storage/v1/object/public/media/2026-10-22/y.jpeg";
    expect(pinImage({ kind: "stop", posts: [{ coverImage: cover }] })).toBe(`${cover}.w480`);
    expect(pinImage({ kind: "stop", posts: [{ coverImage: "https://example.com/y.jpg" }] })).toBe("https://example.com/y.jpg");
  });
});
