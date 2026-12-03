import { describe, expect, it } from "vitest";
import { duplicateWithGroups, layerPosition, paintOrder, removeWithGroups, reorderWithinGroup, updateWithGroups, withAttachment } from "./canvasGroups";

const el = (id, zIndex, attachedTo = null) => ({ id, kind: "text", x: 0, y: 0, width: 10, height: 10, rotation: 0, zIndex, attachedTo });
const order = (elements) => paintOrder(elements).map((e) => e.id);

// a < b < c at the top level; host carries x < y.
const page = () => [el("a", 1), el("b", 2), el("host", 3), el("x", 4, "host"), el("y", 5, "host"), el("c", 6)];

describe("reorderWithinGroup", () => {
  it("brings forward and sends backward one step", () => {
    expect(order(reorderWithinGroup(page(), "a", "up"))).toEqual(["b", "a", "host", "x", "y", "c"]);
    expect(order(reorderWithinGroup(page(), "c", "down"))).toEqual(["a", "b", "c", "host", "x", "y"]);
  });

  it("brings to front and sends to back", () => {
    expect(order(reorderWithinGroup(page(), "a", "front"))).toEqual(["b", "host", "x", "y", "c", "a"]);
    expect(order(reorderWithinGroup(page(), "c", "back"))).toEqual(["c", "a", "b", "host", "x", "y"]);
  });

  it("keeps overlays above their host", () => {
    expect(order(reorderWithinGroup(page(), "y", "back"))).toEqual(["a", "b", "host", "y", "x", "c"]);
    expect(order(reorderWithinGroup(page(), "host", "front"))).toEqual(["a", "b", "c", "host", "x", "y"]);
  });

  it("returns the same array when nothing moves", () => {
    const els = page();
    expect(reorderWithinGroup(els, "c", "front")).toBe(els);
    expect(reorderWithinGroup(els, "a", "down")).toBe(els);
    expect(reorderWithinGroup(els, "missing", "up")).toBe(els);
  });

  it("only rewrites the zIndex of siblings, as integers", () => {
    const els = page();
    const next = reorderWithinGroup(els, "a", "front");
    expect(next.find((e) => e.id === "x")).toBe(els.find((e) => e.id === "x"));
    next.forEach((e) => expect(Number.isInteger(e.zIndex)).toBe(true));
  });

  it("separates siblings that share a zIndex", () => {
    const els = [el("a", 1), el("b", 1), el("c", 1)];
    expect(order(reorderWithinGroup(els, "a", "front")).at(-1)).toBe("a");
  });
});

describe("layerPosition", () => {
  it("reports whether an element can move up or down in its group", () => {
    expect(layerPosition(page(), "a")).toEqual({ canRaise: true, canLower: false });
    expect(layerPosition(page(), "c")).toEqual({ canRaise: false, canLower: true });
    expect(layerPosition(page(), "y")).toEqual({ canRaise: false, canLower: true });
  });
});

// Real boxes for the geometry tests: a collage C (0,0 400×400) carrying a polaroid P, a loose text T.
const box = (id, kind, x, y, width, height, zIndex, attachedTo = null) => ({ id, kind, x, y, width, height, rotation: 0, zIndex, attachedTo });
const board = () => ({
  elements: [
    box("C", "collage", 0, 0, 400, 400, 1),
    box("T", "text", 600, 600, 40, 20, 2),
    box("P", "polaroid", 100, 100, 100, 120, 3, "C"),
    box("cap", "text", 130, 180, 40, 20, 4, "P"),
  ],
});
const find = (doc, id) => doc.elements.find((e) => e.id === id);

describe("updateWithGroups: move, resize, rotate", () => {
  it("moving a host carries its children and grandchildren", () => {
    const next = updateWithGroups(board(), "C", { x: 50, y: -20 });
    expect(find(next, "P")).toMatchObject({ x: 150, y: 80, attachedTo: "C" });
    expect(find(next, "cap")).toMatchObject({ x: 180, y: 160, attachedTo: "P" });
    expect(find(next, "T")).toEqual(find(board(), "T"));
  });

  it("resizing a host keeps children at the same relative spot without stretching them", () => {
    const next = updateWithGroups(board(), "C", { width: 800, height: 800 });
    // P's centre (150,160) scales to (300,320); its own size is unchanged.
    expect(find(next, "P")).toMatchObject({ x: 250, y: 260, width: 100, height: 120 });
  });

  it("rotating a host turns its children with it, and rotating back restores them", () => {
    const turned = updateWithGroups(board(), "C", { rotation: 90 });
    expect(find(turned, "P").rotation).toBe(90);
    expect(find(turned, "cap").rotation).toBe(90);
    const back = updateWithGroups(turned, "C", { rotation: 0 });
    for (const id of ["P", "cap"]) expect(find(back, id)).toMatchObject({ x: find(board(), id).x, y: find(board(), id).y, rotation: 0 });
  });

  it("a non-geometry edit and a missing id leave attachments alone", () => {
    const doc = board();
    expect(updateWithGroups(doc, "nope", { x: 1 })).toBe(doc);
    expect(find(updateWithGroups(doc, "T", { text: "hi" }), "T").attachedTo).toBeNull();
  });
});

describe("updateWithGroups: grouping by drop", () => {
  it("dropping a piece over an overlay attaches it to the topmost host and paints it on top", () => {
    // T (top level, painted above C's whole group) dropped over P on C: it used to
    // attach to C and sink beneath P, because P's zIndex beat T's.
    const next = updateWithGroups(board(), "T", { x: 130, y: 120 });
    expect(find(next, "T").attachedTo).toBe("P");
    expect(order(next.elements).at(-1)).toBe("T");
  });

  it("dropping onto a collage outside its overlays joins the collage, above its overlays", () => {
    const next = updateWithGroups(board(), "T", { x: 300, y: 320 });
    expect(find(next, "T").attachedTo).toBe("C");
    expect(order(next.elements)).toEqual(["C", "P", "cap", "T"]);
  });

  it("dragging a piece off its host ungroups it and lifts it to the top", () => {
    const next = updateWithGroups(board(), "P", { x: 700, y: 700 });
    expect(find(next, "P").attachedTo).toBeNull();
    expect(find(next, "cap").attachedTo).toBe("P"); // its own caption goes with it
    expect(order(next.elements).slice(-2)).toEqual(["P", "cap"]);
  });

  it("doesn't attach to a host painted above it, or to something it carries", () => {
    const doc = { elements: [box("N", "note", 0, 0, 100, 100, 5), box("T", "text", 300, 300, 20, 20, 1)] };
    expect(find(updateWithGroups(doc, "T", { x: 40, y: 40 }), "T").attachedTo).toBeNull();
    const carried = updateWithGroups(board(), "P", { x: 500, y: 500 }); // cap rides along
    expect(find(carried, "P").attachedTo).toBeNull();
  });

  it("a big piece isn't carried by a smaller base, but any piece joins a collage", () => {
    const doc = { elements: [box("S", "sticker", 0, 0, 50, 50, 1), box("N", "note", 300, 300, 200, 200, 2)] };
    doc.elements[0].category = "art";
    expect(find(updateWithGroups(doc, "N", { x: -75, y: -75 }), "N").attachedTo).toBeNull();
  });

  it("a new piece added over an overlay attaches to it", () => {
    expect(withAttachment(board().elements, { ...box("new", "text", 130, 120, 40, 20, 9), attachedTo: undefined }).attachedTo).toBe("P");
    expect(withAttachment(board().elements, { ...box("new", "text", 900, 900, 40, 20, 9), attachedTo: undefined }).attachedTo).toBeNull();
  });
});

describe("removeWithGroups / duplicateWithGroups", () => {
  it("deleting a host deletes everything on it", () => {
    expect(removeWithGroups(board().elements, "C").map((e) => e.id)).toEqual(["T"]);
  });

  it("duplicating a host copies its subtree with fresh ids, offset and on top", () => {
    const els = duplicateWithGroups(board().elements, "P", "P2");
    const copy = els.find((e) => e.id === "P2");
    const capCopy = els.find((e) => e.attachedTo === "P2");
    expect(copy).toMatchObject({ x: 124, y: 124, attachedTo: "C" });
    expect(capCopy).toMatchObject({ x: 154, y: 204, kind: "text" });
    expect(capCopy.id).not.toBe("cap");
    expect(els).toHaveLength(6);
  });
});
