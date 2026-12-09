import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { Node as PMNode } from "@tiptap/pm/model";
import { canvasToBlocks } from "../canvasConvert";
import { BUILT_IN_TEMPLATES } from "../templates";
import { convertCanvas } from "./convertStory";
import { storyExtensions } from "./editorSchema";
import { canRestoreClassic, cleanEditorDoc, editorDocFromStory, restoreClassicPayload, storyFromEditor, storySavePayload } from "./storySave";

const U = (name) => `https://example.supabase.co/storage/v1/object/public/media/${name}.jpg`;
const canvas = {
  version: 2,
  size: { width: 794, height: 1123 },
  theme: { paper: { style: "parchment", color: "#f1e3c3" } },
  elements: [
    { id: "t", kind: "text", html: 'Hi <b>there</b> <a href="https://x.com">link</a><div>Next</div>', x: 64, y: 0, width: 600, height: 60, rotation: 0, zIndex: 1, fontSize: 18, fontFamily: "sans" },
    { id: "h", kind: "text", html: "Title", x: 64, y: 80, width: 600, height: 60, rotation: 0, zIndex: 2, fontSize: 40, fontFamily: "display", fontWeight: 700 },
    { id: "a", kind: "image", src: U("a"), x: 20, y: 200, width: 360, height: 240, rotation: 0, zIndex: 3, mediaMeta: { src: U("a"), lat: 1.3, lng: 103.8 } },
    { id: "b", kind: "image", src: U("b"), x: 410, y: 200, width: 360, height: 240, rotation: 0, zIndex: 4 },
    { id: "s", kind: "sticker", category: "art", stickerId: "x", x: 300, y: 180, width: 60, height: 60, rotation: 10, zIndex: 5 },
  ],
};
const classic = { id: "p", title: "Trip", status: "published", canvas, blocks: canvasToBlocks(canvas) };

/** Drops attributes that are null/undefined, so "missing" and "null" compare equal. */
function normalize(node) {
  if (Array.isArray(node)) return node.map(normalize);
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (v === null || v === undefined) continue;
    out[k] = normalize(v);
  }
  return out;
}

const schema = getSchema(storyExtensions());
const roundTrip = (doc) => cleanEditorDoc(PMNode.fromJSON(schema, doc).toJSON());

describe("the editor schema keeps every story intact", () => {
  it("round-trips a converted story through the editor model", () => {
    const { story } = convertCanvas(canvas);
    expect(normalize(roundTrip(story.doc))).toEqual(normalize(story.doc));
  });

  it.each(BUILT_IN_TEMPLATES.map((t) => [t.id, t]))("round-trips built-in template %s", (_id, tpl) => {
    const { story } = convertCanvas(tpl.canvas);
    expect(normalize(roundTrip(story.doc))).toEqual(normalize(story.doc));
  });
});

describe("page and decorations travel as document attributes", () => {
  it("round-trips a story's page and decorations through the editor document", () => {
    const { story } = convertCanvas(canvas);
    expect(story.page.texture).toBe("parchment");
    expect(story.decorations).toHaveLength(1);
    const json = PMNode.fromJSON(schema, editorDocFromStory(story)).toJSON();
    const back = storyFromEditor(null, json);
    expect(back.page).toEqual(story.page);
    expect(back.decorations).toEqual(story.decorations);
    expect(back.doc).not.toHaveProperty("attrs");
    expect(normalize(back.doc)).toEqual(normalize(story.doc));
  });
});

describe("cleanEditorDoc", () => {
  it("keeps only the link address, drops upload state, local previews and trailing blank lines", () => {
    const doc = cleanEditorDoc({
      type: "doc",
      content: [
        { type: "paragraph", attrs: { id: "p1", textAlign: null }, content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "https://a.b", target: "_blank", rel: "noopener", class: null } }] }] },
        { type: "photo", attrs: { id: "ph", src: "blob:http://localhost/123", uploading: true } },
        { type: "paragraph", attrs: { id: "p2", textAlign: null } },
      ],
    });
    expect(doc.content).toHaveLength(2);
    expect(doc.content[0].content[0].marks).toEqual([{ type: "link", attrs: { href: "https://a.b" } }]);
    expect(doc.content[1].attrs).toEqual({ id: "ph", src: "" });
  });
});

describe("storySavePayload", () => {
  const { story } = convertCanvas(canvas);
  it("never sends the classic canvas, derives blocks, and dates the first conversion", () => {
    const payload = storySavePayload(classic, { title: "  Trip ", story }, "2026-12-09T00:00:00Z");
    expect(payload).not.toHaveProperty("canvas");
    expect(payload).toMatchObject({ id: "p", title: "Trip", storyConvertedAt: "2026-12-09T00:00:00Z", storySavedAt: "2026-12-09T00:00:00Z" });
    expect(payload.blocks.filter((b) => b.kind === "image").map((b) => b.id)).toEqual(["a_img", "b_img"]);
    expect(payload).not.toHaveProperty("status");
  });

  it("keeps the first conversion date on later saves, and only changes status when asked", () => {
    const saved = { ...classic, story, storyConvertedAt: "2026-12-01T00:00:00Z" };
    const payload = storySavePayload(saved, { title: "", story, status: "published" }, "2026-12-09T00:00:00Z");
    expect(payload).not.toHaveProperty("storyConvertedAt");
    expect(payload).toMatchObject({ title: "Untitled Blog Post", status: "published" });
  });

  it("makes a new story without an id or conversion date", () => {
    const payload = storySavePayload(null, { title: "New", story: storyFromEditor(null, { type: "doc", content: [] }) });
    expect(payload).not.toHaveProperty("id");
    expect(payload).not.toHaveProperty("storyConvertedAt");
  });
});

describe("restore classic layout", () => {
  const { story } = convertCanvas(canvas);
  it("is offered only when a classic page is kept", () => {
    expect(canRestoreClassic({ ...classic, story })).toBe(true);
    expect(canRestoreClassic(classic)).toBe(false);
    expect(canRestoreClassic({ id: "n", story })).toBe(false);
  });

  it("removes the story, keeps it as a backup and re-derives blocks from the classic page", () => {
    const payload = restoreClassicPayload({ ...classic, story, blocks: [] }, "2026-12-09T00:00:00Z");
    expect(payload).toMatchObject({ id: "p", story: null, storyBackup: story, storyBackupAt: "2026-12-09T00:00:00Z" });
    expect(payload.blocks).toEqual(classic.blocks);
    expect(() => restoreClassicPayload(classic)).toThrow();
  });
});
