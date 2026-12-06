import { beforeEach, describe, expect, it, vi } from "vitest";

// Supabase mode: what saveTrip sends to the save_trip RPC.
const calls = vi.hoisted(() => []);
vi.mock(import("./supabase"), async (importOriginal) => ({
  ...(await importOriginal()),
  supabase: { rpc: async (name, args) => (calls.push({ name, args }), { data: args.trip, error: null }) },
}));
vi.mock(import("./liveSync"), () => ({ notifyDataChanged: () => {} }));

const { saveTrip } = await import("./tripStore");

const base = { locationId: "pin-1", title: "Kyoto", startDate: "2026-10-01", endDate: "2026-10-09" };

describe("saveTrip → save_trip", () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it("creates with is_new: true, so an id clash can't overwrite another trip", async () => {
    const trip = await saveTrip(base);
    expect(calls).toHaveLength(1);
    expect(calls[0].name).toBe("save_trip");
    expect(calls[0].args.is_new).toBe(true);
    expect(calls[0].args.trip.id).toBe(trip.id);
  });

  it("edits with is_new: false, so a trip deleted elsewhere isn't re-created", async () => {
    await saveTrip({ ...base, id: "trip-1" });
    expect(calls[0].args.is_new).toBe(false);
    expect(calls[0].args.trip.id).toBe("trip-1");
    // Companions and stops go as their own arguments, not inside `trip`.
    expect(calls[0].args.trip).not.toHaveProperty("stops");
    expect(calls[0].args).toHaveProperty("stops");
  });
});
