import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock mode, whatever .env says; the live-sync broadcast isn't under test.
vi.mock(import("./supabase"), async (importOriginal) => ({ ...(await importOriginal()), supabase: null }));
vi.mock(import("./liveSync"), () => ({ notifyDataChanged: () => {} }));

const { TRIP_GONE, TRIP_PIN_GONE, deleteTrip, getTripById, getTrips, saveTrip } = await import("./tripStore");
const { createPin, deletePin } = await import("./pinStore");
const { getBlogById, upsertBlog } = await import("./blogStore");
const { MOCK_KEYS } = await import("./mockCascades");

// Vitest runs in node: a minimal in-memory localStorage.
beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
});

const stop = (locationName, startDate, endDate = startDate, extra = {}) => ({ locationName, startDate, endDate, lat: 30, lng: 104, ...extra });

async function newTrip(extra = {}) {
  const pin = await createPin({ title: "Chengdu", lat: 30.66, lng: 104.07 });
  const trip = await saveTrip({
    locationId: pin.id,
    title: "  Sichuan  ",
    startDate: "2026-10-01",
    endDate: "2026-10-10",
    companions: [{ startDate: "2026-10-02", endDate: "2026-10-04", names: [" Ana ", "Ana", ""] }],
    stops: [stop("Jiuzhaigou", "2026-10-05", "2026-10-08"), stop("Chengdu", "2026-10-01", "2026-10-04")],
    ...extra,
  });
  return { pin, trip };
}

describe("saveTrip (mock mode)", () => {
  it("creates a trip with its companions and stops, normalized", async () => {
    const { pin, trip } = await newTrip();
    expect(trip.id).toMatch(/^trip/);
    expect(trip.title).toBe("Sichuan");
    expect(trip.companions).toEqual([expect.objectContaining({ names: ["Ana"] })]);
    expect(trip.stops.map((s) => [s.locationName, s.sequenceOrder])).toEqual([
      ["Chengdu", 0],
      ["Jiuzhaigou", 1],
    ]);
    const stored = await getTripById(trip.id);
    expect(stored).toMatchObject({ locationId: pin.id, title: "Sichuan" });
    expect(stored.stops).toHaveLength(2);
  });

  it("an edit replaces the companions and stops wholesale and keeps createdAt", async () => {
    const { trip } = await newTrip();
    const saved = await saveTrip({ ...trip, companions: [], stops: [stop("Leshan", "2026-10-09")], createdAt: undefined });
    const stored = await getTripById(trip.id);
    expect(stored.companions).toEqual([]);
    expect(stored.stops.map((s) => s.locationName)).toEqual(["Leshan"]);
    expect(stored.createdAt).toBe(trip.createdAt);
    expect(saved.id).toBe(trip.id);
    expect(await getTrips()).toHaveLength(1);
  });

  it("a rejected save writes nothing", async () => {
    const { trip } = await newTrip();
    await expect(saveTrip({ ...trip, title: "Changed", stops: [stop("Out", "2026-11-01")] })).rejects.toThrow();
    const stored = await getTripById(trip.id);
    expect(stored.title).toBe("Sichuan");
    expect(stored.stops).toHaveLength(2);
  });

  it("saving an edit to a trip deleted elsewhere fails instead of re-creating it", async () => {
    const { trip } = await newTrip();
    await deleteTrip(trip.id);
    await expect(saveTrip({ ...trip, title: "Still here?" })).rejects.toThrow(TRIP_GONE);
    expect(await getTrips()).toEqual([]);
  });

  it("saving against a deleted pin fails with a readable error", async () => {
    const { pin, trip } = await newTrip();
    await deletePin(pin.id);
    await expect(saveTrip({ ...trip })).rejects.toThrow(TRIP_PIN_GONE);
    await expect(
      saveTrip({ locationId: pin.id, title: "New", startDate: "2026-10-01", endDate: "2026-10-02" })
    ).rejects.toThrow(TRIP_PIN_GONE);
    expect(await getTrips()).toEqual([]);
  });
});

// The store-level calls that stand in for the cascade_trip_location and
// cascade_blog_trip triggers in mock mode (BUG-FIX §1.6).
describe("cascades through the stores (mock mode)", () => {
  const seedPhotos = (rows) => localStorage.setItem(MOCK_KEYS.photos, JSON.stringify(rows));
  const photo = (id) => JSON.parse(localStorage.getItem(MOCK_KEYS.photos)).find((p) => p.id === id);

  it("moving a trip to another pin takes its posts and photos, and nothing else", async () => {
    const { pin, trip } = await newTrip();
    const other = await createPin({ title: "Chongqing", lat: 29.56, lng: 106.55 });
    await upsertBlog({ title: "Pandas", startDate: "2026-10-02", pinId: pin.id, tripId: trip.id });
    await upsertBlog({ title: "Loose", startDate: "2026-10-02", pinId: pin.id, tripId: null });
    seedPhotos([
      { id: "in-trip", blogId: "pandas", tripId: trip.id, pinId: pin.id },
      { id: "trip-only", blogId: null, tripId: trip.id, pinId: pin.id },
      { id: "loose", blogId: "loose", tripId: null, pinId: pin.id },
    ]);

    await saveTrip({ ...trip, locationId: other.id });

    expect(await getBlogById("pandas")).toMatchObject({ pinId: other.id, tripId: trip.id });
    expect(await getBlogById("loose")).toMatchObject({ pinId: pin.id, tripId: null });
    expect(photo("in-trip")).toMatchObject({ pinId: other.id, tripId: trip.id });
    expect(photo("trip-only")).toMatchObject({ pinId: other.id, tripId: trip.id });
    expect(photo("loose")).toMatchObject({ pinId: pin.id, tripId: null });

    // An edit that keeps the pin moves nothing.
    seedPhotos([{ id: "stray", blogId: null, tripId: trip.id, pinId: "elsewhere" }]);
    await saveTrip({ ...trip, locationId: other.id, title: "Renamed" });
    expect(photo("stray").pinId).toBe("elsewhere");
  });

  it("a post moved to another trip, or out of one, takes its attached photos", async () => {
    const { pin, trip } = await newTrip();
    const other = await createPin({ title: "Chongqing", lat: 29.56, lng: 106.55 });
    const { trip: second } = await newTrip({ locationId: other.id, title: "Chongqing" });
    await upsertBlog({ title: "Hotpot", startDate: "2026-10-02", pinId: pin.id, tripId: trip.id });
    seedPhotos([
      { id: "attached", blogId: "hotpot", tripId: trip.id, pinId: pin.id },
      { id: "sibling", blogId: null, tripId: trip.id, pinId: pin.id },
    ]);

    await upsertBlog({ id: "hotpot", pinId: other.id, tripId: second.id });
    expect(photo("attached")).toMatchObject({ tripId: second.id, pinId: other.id });
    expect(photo("sibling")).toMatchObject({ tripId: trip.id, pinId: pin.id });

    // Out of any trip: the photos stay with the post, at its own pin.
    await upsertBlog({ id: "hotpot", pinId: pin.id, tripId: null });
    expect(photo("attached")).toMatchObject({ tripId: null, pinId: pin.id });
  });

  it("deleting a trip drops its stops and companions and unfiles its posts and photos", async () => {
    const { pin, trip } = await newTrip();
    const other = await createPin({ title: "Chongqing", lat: 29.56, lng: 106.55 });
    const { trip: kept } = await newTrip({ locationId: other.id, title: "Chongqing" });
    const stopId = trip.stops[0].id;
    await upsertBlog({ title: "Pandas", startDate: "2026-10-02", pinId: pin.id, tripId: trip.id, stopId });
    await upsertBlog({ title: "Elsewhere", startDate: "2026-10-02", pinId: other.id, tripId: null });
    await upsertBlog({ title: "Kept", startDate: "2026-10-02", pinId: other.id, tripId: kept.id });
    seedPhotos([
      { id: "attached", blogId: "pandas", tripId: trip.id, pinId: pin.id },
      { id: "trip-only", blogId: null, tripId: trip.id, pinId: pin.id },
      { id: "foreign-post", blogId: "elsewhere", tripId: trip.id, pinId: pin.id },
      { id: "other-trip", blogId: null, tripId: kept.id, pinId: other.id },
    ]);

    await deleteTrip(trip.id);

    // Stops and companions live inside the trip (ON DELETE CASCADE in Supabase).
    expect(await getTripById(trip.id)).toBeNull();
    expect((await getTrips()).map((t) => t.id)).toEqual([kept.id]);
    // Posts stay at the trip's pin, out of the trip.
    expect(await getBlogById("pandas")).toMatchObject({ pinId: pin.id, tripId: null });
    expect(await getBlogById("kept")).toMatchObject({ pinId: other.id, tripId: kept.id });
    expect(photo("attached")).toMatchObject({ tripId: null, pinId: pin.id });
    expect(photo("trip-only")).toMatchObject({ tripId: null, pinId: pin.id });
    // Attached to a post outside the trip: joins its post, like sync_gallery_item_hierarchy.
    expect(photo("foreign-post")).toMatchObject({ tripId: null, pinId: other.id });
    expect(photo("other-trip")).toMatchObject({ tripId: kept.id, pinId: other.id });

    await expect(deleteTrip(trip.id)).resolves.toBe(true);
  });
});
