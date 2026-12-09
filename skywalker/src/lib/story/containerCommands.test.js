import { describe, expect, it } from "vitest";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { storyExtensions } from "./editorSchema";
import { findBlock } from "./editorCommands";
import { duplicateTr, unwrapTr, withoutIds } from "./containerCommands";

const schema = getSchema(storyExtensions());
const p = (id, text) => ({ type: "paragraph", attrs: { id }, content: [{ type: "text", text }] });
const state = (content) => EditorState.create({ schema, doc: schema.nodeFromJSON({ type: "doc", content }) });
const top = (s) => s.doc.toJSON().content.map((n) => `${n.type}:${n.attrs?.id ?? "-"}`);

describe("section commands", () => {
  const doc = [p("a", "A"), { type: "section", attrs: { id: "sec", background: { color: "#fbf5e6" } }, content: [p("b", "B"), p("c", "C")] }, p("d", "D")];

  it("unwraps a section, keeping its blocks in place", () => {
    let s = state(doc);
    s = s.apply(unwrapTr(s, findBlock(s.doc, "sec").pos));
    expect(top(s)).toEqual(["paragraph:a", "paragraph:b", "paragraph:c", "paragraph:d"]);
  });

  it("duplicates a section right after itself, its copies without the original ids", () => {
    let s = state(doc);
    s = s.apply(duplicateTr(s, findBlock(s.doc, "sec").pos));
    const json = s.doc.toJSON().content;
    expect(json.map((n) => n.type)).toEqual(["paragraph", "section", "section", "paragraph"]);
    expect(json[2].attrs.background).toEqual({ color: "#fbf5e6" });
    expect(json[2].attrs.id).not.toBe("sec");
    expect(json[2].content.map((n) => n.attrs.id)).not.toContain("b");
  });

  it("strips ids deeply", () => {
    const out = withoutIds({ type: "section", attrs: { id: "s" }, content: [{ type: "photo", attrs: { id: "p", aliasIds: ["x"] } }] });
    expect(out.attrs.id).toBeNull();
    expect(out.content[0].attrs).toEqual({ id: null, aliasIds: null });
  });
});
