import { describe, expect, it } from "vitest";
import { MORE_STORIES_LIMIT, rankRelatedStories, relatedness, storyFooter, tripNeighbours } from "./relatedStories";

const story = (id, fields = {}) => ({ id, status: "published", startDate: "2024-01-01", ...fields });
const ids = (list) => list.map((s) => s.id);

describe("rankRelatedStories: ranking", () => {
  const current = story("me", { tripId: "t1", countryCode: "CN", city: "Chengdu", vibes: ["calm", "food"], startDate: "2026-10-20" });

  it("ranks same trip, then country, then place, then vibes, then year, then newest", () => {
    const stories = [
      story("newest-unrelated", { startDate: "2027-05-01" }),
      story("same-year", { startDate: "2026-01-01" }),
      story("one-vibe", { vibes: ["calm"] }),
      story("two-vibes", { vibes: ["food", "calm"] }),
      story("same-place-other-country", { city: "chengdu", countryCode: "FR" }),
      story("same-country", { countryCode: "CN" }),
      story("same-country-and-place", { countryCode: "CN", city: "Chengdu" }),
      story("same-trip", { tripId: "t1" }),
    ];
    expect(ids(rankRelatedStories(current, stories, { limit: 10 }))).toEqual([
      "same-trip",
      "same-country-and-place",
      "same-country",
      "same-place-other-country",
      "two-vibes",
      "one-vibe",
      "same-year",
      "newest-unrelated",
    ]);
  });

  it("breaks ties newest first, then by when the story was written", () => {
    const stories = [
      story("old", { countryCode: "CN", startDate: "2020-01-01" }),
      story("new", { countryCode: "CN", startDate: "2022-01-01" }),
      story("new-written-later", { countryCode: "CN", startDate: "2022-01-01", createdAt: "2026-01-02T00:00:00Z" }),
    ];
    expect(ids(rankRelatedStories({ id: "me", countryCode: "CN" }, stories))).toEqual(["new-written-later", "new", "old"]);
  });

  it("uses the pin as the place when either story has no city", () => {
    const me = { id: "me", pinId: "p1" };
    expect(relatedness(me, { id: "a", pinId: "p1" })[2]).toBe(1);
    expect(relatedness(me, { id: "b", pinId: "p2" })[2]).toBe(0);
    expect(relatedness({ id: "me" }, { id: "c" })[2]).toBe(0);
  });

  it("does not match a story with no trip, country or date to others missing them too", () => {
    expect(relatedness({ id: "me", startDate: null }, { id: "x", startDate: null })).toEqual([0, 0, 0, 0, 0]);
  });
});

describe("rankRelatedStories: exclusion", () => {
  const current = story("me", { countryCode: "CN" });

  it("never returns the current story, drafts, private or unknown-status stories", () => {
    const stories = [
      story("me", { countryCode: "CN" }),
      story("draft", { status: "draft", countryCode: "CN" }),
      story("no-status", { status: undefined }),
      story("private", { status: "private" }),
      story("ok"),
    ];
    expect(ids(rankRelatedStories(current, stories))).toEqual(["ok"]);
  });

  it("never repeats a story, even if the list does", () => {
    const stories = [story("a"), story("a"), story("b")];
    expect(ids(rankRelatedStories(current, stories))).toEqual(["a", "b"]);
  });

  it("leaves out anything in `exclude`", () => {
    expect(ids(rankRelatedStories(current, [story("a"), story("b")], { exclude: ["a"] }))).toEqual(["b"]);
  });

  it("shows at most six", () => {
    const stories = Array.from({ length: 10 }, (_, i) => story(`s${i}`));
    expect(rankRelatedStories(current, stories)).toHaveLength(MORE_STORIES_LIMIT);
    expect(MORE_STORIES_LIMIT).toBe(6);
  });
});

describe("rankRelatedStories: fallback", () => {
  it("fills the row with the latest stories when nothing is related", () => {
    const current = story("me", { countryCode: "NP", startDate: "2026-12-01" });
    const stories = [story("a", { startDate: "2019-01-01" }), story("b", { startDate: "2023-01-01" }), story("c", { startDate: "2021-01-01" })];
    expect(ids(rankRelatedStories(current, stories))).toEqual(["b", "c", "a"]);
  });

  it("puts related stories first and tops up with the latest", () => {
    const current = story("me", { countryCode: "NP" });
    const stories = [story("latest", { startDate: "2030-01-01" }), story("nepal", { countryCode: "NP", startDate: "2000-01-01" })];
    expect(ids(rankRelatedStories(current, stories))).toEqual(["nepal", "latest"]);
  });

  it("is empty when the site has only this story", () => {
    expect(rankRelatedStories(story("me"), [story("me")])).toEqual([]);
    expect(rankRelatedStories(story("me"), [])).toEqual([]);
    expect(rankRelatedStories(story("me"), undefined)).toEqual([]);
  });
});

describe("tripNeighbours", () => {
  const trip = { id: "t", stops: [] };
  const inTrip = [
    story("d3", { tripId: "t", startDate: "2026-10-03" }),
    story("d1", { tripId: "t", startDate: "2026-10-01" }),
    story("d2", { tripId: "t", startDate: "2026-10-02" }),
    story("draft", { tripId: "t", startDate: "2026-10-02", status: "draft" }),
    story("other-trip", { tripId: "x", startDate: "2026-10-02" }),
  ];

  it("is null for a story with no trip", () => {
    expect(tripNeighbours(story("solo"), inTrip, null)).toBeNull();
  });

  it("gives the previous and next story in trip order, skipping drafts", () => {
    expect(tripNeighbours(inTrip[2], inTrip, trip)).toMatchObject({ prev: { id: "d1" }, next: { id: "d3" }, position: 2, total: 3 });
  });

  it("has no previous at the start and no next at the end", () => {
    expect(tripNeighbours(inTrip[1], inTrip, trip)).toMatchObject({ prev: null, next: { id: "d2" }, position: 1 });
    expect(tripNeighbours(inTrip[0], inTrip, trip)).toMatchObject({ prev: { id: "d2" }, next: null, position: 3 });
  });

  it("follows the trip's stop order for stories on the same day", () => {
    const stopTrip = { stops: [{ id: "s2", startDate: "2026-10-01", sequenceOrder: 1 }, { id: "s1", startDate: "2026-10-01", sequenceOrder: 0 }] };
    const sameDay = [story("at-s2", { tripId: "t", startDate: "2026-10-01", stopId: "s2", trackX: 1 }), story("at-s1", { tripId: "t", startDate: "2026-10-01", stopId: "s1", trackX: 2 })];
    expect(tripNeighbours(sameDay[0], sameDay, stopTrip)).toMatchObject({ prev: { id: "at-s1" }, next: null });
  });

  it("handles a trip of one story", () => {
    const only = story("only", { tripId: "t" });
    expect(tripNeighbours(only, [only], trip)).toEqual({ prev: null, next: null, position: 1, total: 1 });
    // ...even if the list doesn't include the page's own story.
    expect(tripNeighbours(only, [], trip)).toEqual({ prev: null, next: null, position: 1, total: 1 });
  });
});

describe("storyFooter", () => {
  it("does not repeat the trip's previous/next in More stories", () => {
    const stories = [
      story("a", { tripId: "t", startDate: "2026-10-01" }),
      story("b", { tripId: "t", startDate: "2026-10-02" }),
      story("c", { tripId: "t", startDate: "2026-10-03" }),
      story("d", { tripId: "t", startDate: "2026-10-04" }),
      story("elsewhere", { startDate: "2020-01-01" }),
    ];
    const { journey, more } = storyFooter(stories[1], stories, { stops: [] });
    expect([journey.prev.id, journey.next.id]).toEqual(["a", "c"]);
    expect(ids(more)).toEqual(["d", "elsewhere"]);
  });

  it("has no journey for a story outside a trip, and nothing on a one-story site", () => {
    expect(storyFooter(story("me"), [story("me")])).toEqual({ journey: null, more: [] });
  });

  it("can leave More stories empty when the trip's neighbours are the only other stories", () => {
    const stories = [story("a", { tripId: "t", startDate: "2026-10-01" }), story("b", { tripId: "t", startDate: "2026-10-02" })];
    expect(storyFooter(stories[0], stories, null).more).toEqual([]);
  });
});
