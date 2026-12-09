import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { storyExtensions } from "./editorSchema";
import { findBlock, hasPendingUploads, moveBlockTr, patchBlockTr, removeBlockTr } from "./editorCommands";

const schema = getSchema(storyExtensions());
const p = (id, text) => ({ type: "paragraph", attrs: { id }, content: [{ type: "text", text }] });
const photo = (id, extra = {}) => ({ type: "photo", attrs: { id, src: "https://x/y.jpg", ...extra } });
const state = (content) => EditorState.create({ schema, doc: schema.nodeFromJSON({ type: "doc", content }) });
const ids = (s) => s.doc.toJSON().content.map((n) => n.attrs.id);

describe("block commands", () => {
  it("moves a block up and down among its siblings, and not past the ends", () => {
    let s = state([p("a", "A"), photo("ph"), p("b", "B")]);
    s = s.apply(moveBlockTr(s, findBlock(s.doc, "ph").pos, -1));
    expect(ids(s)).toEqual(["ph", "a", "b"]);
    expect(moveBlockTr(s, findBlock(s.doc, "ph").pos, -1)).toBeNull();
    s = s.apply(moveBlockTr(s, findBlock(s.doc, "ph").pos, 1));
    s = s.apply(moveBlockTr(s, findBlock(s.doc, "ph").pos, 1));
    expect(ids(s)).toEqual(["a", "b", "ph"]);
    expect(s.selection.node?.attrs.id).toBe("ph");
  });

  it("patches a block's attributes by id outside the undo history", () => {
    const s = state([photo("ph", { uploading: true, src: "blob:local" })]);
    const tr = patchBlockTr(s, "ph", { src: "https://cdn/a.jpg", uploading: null });
    expect(tr.getMeta("addToHistory")).toBe(false);
    const next = s.apply(tr);
    expect(next.doc.firstChild.attrs).toMatchObject({ id: "ph", src: "https://cdn/a.jpg", uploading: null });
    expect(patchBlockTr(s, "gone", { src: "x" })).toBeNull();
  });

  it("removes a block by id and spots pending uploads", () => {
    const s = state([p("a", "A"), photo("ph", { uploading: true })]);
    expect(hasPendingUploads(s.doc)).toBe(true);
    const next = s.apply(removeBlockTr(s, "ph"));
    expect(ids(next)).toEqual(["a"]);
    expect(hasPendingUploads(next.doc)).toBe(false);
    const g = state([{ type: "gallery", attrs: { id: "g", collage: { items: [{ id: "i", src: "blob:x", uploading: true }] } } }]);
    expect(hasPendingUploads(g.doc)).toBe(true);
  });
});
