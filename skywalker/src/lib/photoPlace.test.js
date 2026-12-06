import { beforeEach, describe, expect, it, vi } from "vitest";
import { areaLabel, photoArea, publicPhoto } from "./photoPlace";
import { sitePhotoPoints } from "./sitePhotos";
import { openMediaLabel } from "./media";

vi.mock(import("./supabase"), async (importOriginal) => ({ ...(await importOriginal()), supabase: null }));
vi.mock(import("./liveSync"), () => ({ notifyDataChanged: () => {} }));

const FREE_TEXT = /Botanic|Cluny|jetty|Street|Bukit Timah/;

describe("areaLabel / photoArea", () => {
  it("joins city and country without repeats", () => {
    expect(areaLabel("Kyoto", "Japan")).toBe("Kyoto, Japan");
    expect(areaLabel("Singapore", "Singapore")).toBe("Singapore");
    expect(areaLabel("", "Japan")).toBe("Japan");
  });

  it("never returns the free-text locationName of an uncleaned item", () => {
    expect(photoArea({ locationName: "Botanic Gardens", countryName: "Singapore" })).toBe("Singapore");
    expect(photoArea({ locationName: "Botanic Gardens", city: "Singapore" })).toBe("Singapore");
    expect(photoArea({ locationName: "Botanic Gardens" })).toBe("");
    expect(photoArea(null)).toBe("");
  });

  it("trusts locationName only on cleaned items", () => {
    expect(photoArea({ placeLevel: "area", locationName: "Kyoto", countryName: "Japan" })).toBe("Kyoto");
  });
});

describe("publicPhoto", () => {
  const pinsById = new Map([["pin-1", { id: "pin-1", city: "Kyoto" }]]);
  const postsById = new Map([["post-1", { id: "post-1", city: "Osaka" }]]);

  it("uses the item's city, then its post's, then its pin's, else the country", () => {
    const base = { locationName: "Cluny Road jetty", countryName: "Japan", pinId: "pin-1" };
    expect(publicPhoto({ ...base, city: "Nara" }, { pinsById, postsById }).locationName).toBe("Nara");
    expect(publicPhoto({ ...base, blogId: "post-1" }, { pinsById, postsById }).locationName).toBe("Osaka");
    expect(publicPhoto(base, { pinsById, postsById }).locationName).toBe("Kyoto");
    expect(publicPhoto({ ...base, pinId: null }, { pinsById }).locationName).toBe("Japan");
  });

  it("marks the item as area-level and leaves no free text in what's shown", () => {
    const item = publicPhoto({ locationName: "12 Some Street", countryName: "Japan", type: "image", timestamp: "2025-04-23" });
    expect(item.placeLevel).toBe("area");
    expect(openMediaLabel(item)).toMatch(/^Open photo from Japan, /);
    expect(openMediaLabel(item)).not.toMatch(FREE_TEXT);
  });
});

describe("site photos on the globe", () => {
  it("never use a post's waypoint name", () => {
    const post = { id: "p", status: "published", startDate: "2025-04-23", countryName: "Singapore", coverImage: "https://x/c.jpg", location: { name: "Bukit Timah", lat: 1.35, lng: 103.77 } };
    expect(sitePhotoPoints({ blogs: [post] })[0].placeName).toBe("Singapore");
    expect(sitePhotoPoints({ blogs: [{ ...post, city: "Singapore" }] })[0].placeName).toBe("Singapore");
    expect(sitePhotoPoints({ blogs: [{ ...post, countryName: "" }] })[0].placeName).toBe("");
  });
});

describe("photoStore.getPhotos (mock mode)", () => {
  // Vitest runs in node: a minimal in-memory localStorage, as in tripStore.test.
  beforeEach(() => {
    const store = new Map();
    globalThis.localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
  });

  it("returns area-level places: the upload's city, else its pin's, else the country", async () => {
    const { createPhoto, getPhotos } = await import("./photoStore");
    const { createPin } = await import("./pinStore");
    const pin = await createPin({ lat: 35.01, lng: 135.77, title: "Philosopher's Path", countryCode: "JP", countryName: "Japan", city: "Kyoto" });
    const created = await createPhoto({ url: "data:image/png;base64,AA", timestamp: "2025-04-23", locationName: "Ginkaku-ji east gate", city: "Kyoto", countryName: "Japan" });
    expect(created.locationName).toBe("Kyoto");
    await createPhoto({ url: "data:image/png;base64,AB", timestamp: "2025-04-24", locationName: "Hotel room 12", countryName: "Japan", pinId: pin.id });
    await createPhoto({ url: "data:image/png;base64,AC", timestamp: "2025-04-25", locationName: "Our street", countryName: "Japan" });

    const shown = (await getPhotos()).map((p) => p.locationName).sort();
    expect(shown).toEqual(["Japan", "Kyoto", "Kyoto"]);
    expect(JSON.stringify((await getPhotos()).map(photoArea))).not.toMatch(/gate|Hotel|street/);
  });
});
