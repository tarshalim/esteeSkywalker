import { describe, expect, it } from "vitest";
import { changedElsewhere, clearJournal, isOffline, journalKey, moveJournal, readJournal, restoreOffer, writeJournal } from "./autosave";

function memoryStore() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map };
}
const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
const doc = (text) => ({ type: "doc", content: [{ type: "paragraph", attrs: { id: "p" }, content: [{ type: "text", text }] }] });

describe("journal", () => {
  it("keeps, reads, moves and clears unsaved work", () => {
    const store = memoryStore();
    expect(writeJournal(journalKey(null), { title: "T", details: {}, doc: doc("a"), baseUpdatedAt: null }, store)).toBe(true);
    expect(readJournal("skywalker.storyJournal.new", store)).toMatchObject({ title: "T", doc: doc("a") });
    moveJournal(journalKey(null), journalKey("abc"), store);
    expect(readJournal(journalKey(null), store)).toBeNull();
    expect(readJournal(journalKey("abc"), store).keptAt).toBeTruthy();
    clearJournal(journalKey("abc"), store);
    expect(readJournal(journalKey("abc"), store)).toBeNull();
  });

  it("never throws when storage is blocked or holds junk", () => {
    expect(writeJournal("k", { doc: doc("a") }, blocked)).toBe(false);
    expect(readJournal("k", blocked)).toBeNull();
    expect(() => clearJournal("k", blocked)).not.toThrow();
    const store = memoryStore();
    store.setItem("k", "{not json");
    expect(readJournal("k", store)).toBeNull();
  });
});

describe("restoreOffer", () => {
  const current = { title: "T", details: { a: 1 }, doc: doc("saved") };
  it("offers kept work only when it differs, and flags it when the story was saved elsewhere since", () => {
    expect(restoreOffer(null, current)).toBeNull();
    expect(restoreOffer({ ...current, keptAt: "x" }, current)).toBeNull();
    expect(restoreOffer({ ...current, doc: doc("typed"), keptAt: "x", baseUpdatedAt: "1" }, current, "1")).toEqual({ keptAt: "x", stale: false });
    expect(restoreOffer({ ...current, doc: doc("typed"), keptAt: "x", baseUpdatedAt: "1" }, current, "2")).toEqual({ keptAt: "x", stale: true });
  });
});

describe("connection and conflicts", () => {
  it("tells a lost connection from a refusal", () => {
    expect(isOffline(new TypeError("Failed to fetch"))).toBe(true);
    expect(isOffline(new Error("new row violates row-level security policy"))).toBe(false);
  });
  it("spots a story changed elsewhere", () => {
    expect(changedElsewhere({ updatedAt: "2" }, { updatedAt: "1" })).toBe(true);
    expect(changedElsewhere({ updatedAt: "1" }, { updatedAt: "1" })).toBe(false);
    expect(changedElsewhere(null, { updatedAt: "1" })).toBe(false);
  });
});
