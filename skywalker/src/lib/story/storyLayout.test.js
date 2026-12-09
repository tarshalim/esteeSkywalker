import { afterEach, describe, expect, it, vi } from "vitest";
import { chooseStoryLayout } from "./storyLayout";

const canvas = (elements) => ({ version: 2, size: { width: 794, height: 1123 }, theme: { paper: { style: "clean", color: "#ffffff" } }, elements });
const text = (id, html, y) => ({ id, kind: "text", html, x: 64, y, width: 600, height: 60, rotation: 0, zIndex: 1, fontSize: 18, fontFamily: "sans" });
const post = (status = "published", extra = {}) => ({ id: "p", status, canvas: canvas([text("t", "Hello there", 0)]), blocks: [], ...extra });
const ON = { published: true, drafts: true };

afterEach(() => vi.restoreAllMocks());

describe("chooseStoryLayout", () => {
  it("keeps classic stories classic until their group is switched on", () => {
    expect(chooseStoryLayout(post(), { display: { published: false, drafts: false } })).toMatchObject({ mode: "classic", story: null });
    expect(chooseStoryLayout(post("draft"), { display: { published: true, drafts: false } }).mode).toBe("classic");
    expect(chooseStoryLayout(post(), { display: { published: true, drafts: false } }).mode).toBe("story");
  });

  it("has gate A open (published) and gate B closed (drafts) by default", () => {
    expect(chooseStoryLayout(post()).mode).toBe("story");
    expect(chooseStoryLayout(post("draft")).mode).toBe("classic");
  });

  it("lets an owner preview the new layout early", () => {
    const layout = chooseStoryLayout(post("draft"), { preferNew: true });
    expect(layout.mode).toBe("story");
    expect(layout.story.doc.content[0].attrs.id).toBe("t");
  });

  it("always shows a story saved in the new format", () => {
    const story = { version: 3, page: { color: null, texture: null }, doc: { type: "doc", content: [] }, decorations: [] };
    expect(chooseStoryLayout(post("published", { story }))).toMatchObject({ mode: "story", story });
  });

  it("falls back to classic when a check fails", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    // A comment on a sticker can't be opened in the new layout, so the story stays classic.
    const sticker = { id: "s", kind: "sticker", category: "art", stickerId: "x", x: 64, y: 0, width: 50, height: 50, rotation: 0, zIndex: 2 };
    const blog = post("published", { canvas: canvas([text("t", "Hello there", 0), sticker]) });
    expect(chooseStoryLayout(blog, { display: ON, threadIds: ["s"] })).toMatchObject({ mode: "classic", reason: "checks failed: Comment threads" });
    expect(chooseStoryLayout(blog, { display: ON }).mode).toBe("story");
  });

  it("falls back to classic when converting throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const blog = post("published", { canvas: canvas([{ ...text("t", "x", 0), get html() { throw new Error("bad"); } }]) });
    expect(chooseStoryLayout(blog, { display: ON })).toMatchObject({ mode: "classic", reason: "conversion failed" });
  });
});
