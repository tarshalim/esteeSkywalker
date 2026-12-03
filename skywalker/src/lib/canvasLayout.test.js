import { describe, expect, it } from "vitest";
import { exportCanvasLayout, importCanvasLayout } from "./canvasLayout";
import { canvasHeight } from "./canvasElements";
import { paintOrder } from "./canvasGroups";

// What the editor holds: zIndex only ranks siblings, so values repeat across
// groups and have gaps, and the array order isn't the paint order.
function editorDoc() {
  return {
    size: { width: 794, height: 1123 },
    theme: { paper: { style: "grid", color: "#fef3c7" }, palette: ["#111111"] },
    elements: [
      { id: "txt", kind: "text", x: 40, y: 1300, width: 300, height: 90, rotation: -6, zIndex: 7, html: "<b>Hi</b> there", fontSize: 22 },
      { id: "sticker", kind: "sticker", x: 500, y: 140, width: 80, height: 80, rotation: 15, zIndex: 2, attachedTo: "polaroid", emoji: "🌸" },
      { id: "collage", kind: "collage", x: 60, y: 80, width: 600, height: 400, rotation: 0, zIndex: 1, items: [{ id: "i1", src: "https://x/a.jpg" }] },
      { id: "polaroid", kind: "polaroid", x: 420, y: 100, width: 200, height: 240, rotation: 4, zIndex: 3, attachedTo: "collage", mediaSrc: "https://x/b.jpg" },
      { id: "caption", kind: "text", x: 80, y: 420, width: 200, height: 40, rotation: 0, zIndex: 1, attachedTo: "collage", html: "cap" },
      { id: "section", kind: "section", x: 0, y: 600, width: 794, height: 300, rotation: 0, zIndex: 0, color: "#e0f2fe", texture: "linen" },
      { id: "decor", kind: "decor", x: -30, y: 590, width: 120, height: 30, rotation: 0, zIndex: 9, blend: true },
    ],
  };
}

// The post is stored as JSON (Supabase jsonb, or localStorage in mock mode).
const saveAndLoad = (doc) => importCanvasLayout(JSON.parse(JSON.stringify(exportCanvasLayout(doc))));
const strip = (el) => {
  const rest = { ...el };
  delete rest.zIndex;
  return rest;
};

describe("canvas layout save → load", () => {
  it("gives the reader the same pieces, paint order, page size and paper the editor showed", () => {
    const doc = editorDoc();
    const loaded = saveAndLoad(doc);

    expect(paintOrder(loaded.elements).map((el) => el.id)).toEqual(paintOrder(doc.elements).map((el) => el.id));
    const before = new Map(doc.elements.map((el) => [el.id, { attachedTo: null, ...strip(el) }]));
    for (const el of loaded.elements) expect(strip(el)).toEqual(before.get(el.id));
    expect(canvasHeight(loaded)).toBe(canvasHeight(doc));
    expect(loaded.size).toEqual(doc.size);
    expect(loaded.theme.paper).toEqual(doc.theme.paper);
  });

  it("stores zIndex as the absolute paint position, and reopening and saving again changes nothing", () => {
    const loaded = saveAndLoad(editorDoc());
    expect(loaded.elements.map((el) => el.zIndex)).toEqual(loaded.elements.map((_, i) => i + 1));
    expect(paintOrder(loaded.elements)).toEqual(loaded.elements);
    expect(saveAndLoad(loaded)).toEqual(loaded);
  });

  it("reads a JSON string, fills missing transforms and paper, and drops a dangling host without losing the piece", () => {
    const raw = JSON.stringify({
      size: { width: 794 },
      theme: { paper: { style: "dots" } },
      elements: [
        { id: "a", kind: "image", src: "https://x/c.jpg" },
        { id: "b", kind: "sticker", x: 10, y: 20, width: 50, height: 50, attachedTo: "gone" },
        { kind: "text" },
        null,
      ],
    });
    const loaded = importCanvasLayout(raw);
    expect(loaded.size).toEqual({ width: 794, height: 1123 });
    expect(loaded.theme.paper).toEqual({ style: "dots", color: "#ffffff" });
    expect(loaded.elements.map((el) => el.id)).toEqual(["a", "b"]);
    expect(loaded.elements[0]).toMatchObject({ x: 0, y: 0, width: 100, height: 100, rotation: 0 });
    expect(loaded.elements[1].attachedTo).toBeNull();
  });

  it("returns null for anything that isn't a layout, so the reader falls back to blocks", () => {
    for (const raw of [null, undefined, "", "not json", "{}", { elements: "x" }, 42]) expect(importCanvasLayout(raw)).toBeNull();
  });
});
