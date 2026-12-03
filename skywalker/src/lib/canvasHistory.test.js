import { describe, expect, it } from "vitest";
import { canRedo, canUndo, createHistory, pushHistory, redo, undo } from "./canvasHistory";
import {
  createEmptyCanvasDoc,
  createImageElement,
  createSectionElement,
  createTextElement,
  dockPatch,
  dockPayload,
  makeElementId,
  nextZIndex,
  withPaper,
} from "./canvasElements";
import { addBeneath, duplicateWithGroups, removeWithGroups, reorderWithinGroup, updateWithGroups, withAttachment } from "./canvasGroups";
import { fitSection, restyleSection } from "./canvasSections";
import { findLibraryItem } from "./scrapbookLibrary";
import { canvasReducer, createInitialState } from "../components/Editor/Canvas/canvasReducer";

describe("history stack", () => {
  it("undoes and redoes in order, and a new change clears the redo side", () => {
    let h = createHistory("a");
    h = pushHistory(h, "b");
    h = pushHistory(h, "c");
    h = undo(h);
    expect(h.present).toBe("b");
    h = undo(h);
    expect(h.present).toBe("a");
    expect(canUndo(h)).toBe(false);
    expect(undo(h)).toBe(h); // nothing left: same object
    h = redo(h);
    expect(h.present).toBe("b");
    h = pushHistory(h, "x");
    expect(canRedo(h)).toBe(false);
    expect(redo(h)).toBe(h);
    expect(undo(h).present).toBe("b");
  });

  it("keeps the newest 15 steps", () => {
    let h = createHistory(0);
    for (let i = 1; i <= 20; i += 1) h = pushHistory(h, i);
    expect(h.past).toEqual([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
    while (canUndo(h)) h = undo(h);
    expect(h.present).toBe(5);
  });
});

// Each helper mirrors the CanvasProvider action of the same name.
const commit = (state, fn, coalesce) => canvasReducer(state, { type: "COMMIT", fn, coalesce });
const A = {
  addElement: (s, el) => commit(s, (d) => ({ ...d, elements: [...d.elements, withAttachment(d.elements, { ...el, zIndex: nextZIndex(d.elements) })] })),
  addSection: (s, box) => commit(s, (d) => fitSection({ ...d, elements: addBeneath(d.elements, box) }, box.id)),
  updateSection: (s, id, patch, coalesce) => commit(s, (d) => restyleSection(d, id, patch), coalesce && `${id}:${coalesce}`),
  updateElement: (s, id, patch, coalesce) => commit(s, (d) => updateWithGroups(d, id, patch), coalesce && `${id}:${coalesce}`),
  deleteElement: (s, id) => commit(s, (d) => ({ ...d, elements: removeWithGroups(d.elements, id) })),
  dockInto: (s, sourceId, hostId) =>
    commit(s, (d) => {
      const source = d.elements.find((el) => el.id === sourceId);
      const host = d.elements.find((el) => el.id === hostId);
      const patch = source && host && dockPatch(host, dockPayload(source));
      if (!patch) return d;
      return { ...d, elements: removeWithGroups(updateWithGroups(d, hostId, patch).elements, sourceId) };
    }),
  duplicateElement: (s, id, newId) =>
    commit(s, (d) => {
      const elements = duplicateWithGroups(d.elements, id, newId);
      return elements === d.elements ? d : { ...d, elements };
    }),
  reorderLayer: (s, id, dir) =>
    commit(s, (d) => {
      const elements = reorderWithinGroup(d.elements, id, dir);
      return elements === d.elements ? d : { ...d, elements };
    }),
  setPaper: (s, patch) => commit(s, (d) => withPaper(d, patch), "style" in patch ? undefined : "paper:tint"),
};

const steps = (state) => state.history.past.length;

describe("undo and redo across every action type", () => {
  it("walks back through every step and forward again to the same docs", () => {
    const text = createTextElement({ x: 40, y: 40 });
    const photo = createImageElement({ x: 40, y: 600 });
    photo.src = "https://example.com/a.jpg";
    const polaroid = { ...findLibraryItem("polaroid").create(), x: 420, y: 600 };
    const box = createSectionElement({ x: 20, y: 1400 });
    const copyId = makeElementId();

    const script = [
      ["add text", (s) => A.addElement(s, text)],
      ["type (one step)", (s) => ["H", "Hi", "Hi!"].reduce((acc, html) => A.updateElement(acc, text.id, { html }, "text"), s)],
      ["move", (s) => A.updateElement(s, text.id, { x: 120, y: 80 })],
      ["resize", (s) => A.updateElement(s, text.id, { width: 300, height: 120 })],
      ["rotate", (s) => A.updateElement(s, text.id, { rotation: 15 })],
      ["nudge (one step)", (s) => [1, 2, 3].reduce((acc, i) => A.updateElement(acc, text.id, { x: 120 + i }, "nudge"), s)],
      ["add photo", (s) => A.addElement(s, photo)],
      ["add polaroid", (s) => A.addElement(s, polaroid)],
      ["send to back", (s) => A.reorderLayer(s, polaroid.id, "back")],
      ["dock photo into polaroid", (s) => A.dockInto(s, photo.id, polaroid.id)],
      ["duplicate", (s) => A.duplicateElement(s, text.id, copyId)],
      ["delete", (s) => A.deleteElement(s, copyId)],
      ["add section", (s) => A.addSection(s, box)],
      ["section colour", (s) => A.updateSection(s, box.id, { color: "#fde68a" }, "color")],
      ["paper tint drag (one step)", (s) => ["#fef3c7", "#fde68a", "#fcd34d"].reduce((acc, color) => A.setPaper(acc, { color }), s)],
    ];
    expect(script.length).toBeLessThanOrEqual(15); // all of it fits in the history

    let state = createInitialState(createEmptyCanvasDoc());
    const docs = [state.history.present];
    for (const [name, run] of script) {
      const before = steps(state);
      state = run(state);
      expect(steps(state), name).toBe(before + 1);
      expect(state.history.present, name).not.toBe(docs.at(-1));
      docs.push(state.history.present);
    }

    // Spot-check what the steps did.
    const end = state.history.present;
    expect(end.elements.find((el) => el.id === text.id)).toMatchObject({ html: "Hi!", x: 123, width: 300, rotation: 15 });
    expect(end.elements.some((el) => el.id === photo.id || el.id === copyId)).toBe(false);
    expect(end.elements.find((el) => el.id === polaroid.id).zIndex).toBeLessThan(end.elements.find((el) => el.id === text.id).zIndex);
    expect(end.theme.paper).toEqual({ style: "clean", color: "#fcd34d" });

    for (let i = docs.length - 2; i >= 0; i -= 1) {
      state = canvasReducer(state, { type: "UNDO" });
      expect(state.history.present, script[i]?.[0] ?? "start").toBe(docs[i]);
    }
    expect(canUndo(state.history)).toBe(false);
    for (let i = 1; i < docs.length; i += 1) {
      state = canvasReducer(state, { type: "REDO" });
      expect(state.history.present, script[i - 1][0]).toBe(docs[i]);
    }
    expect(canRedo(state.history)).toBe(false);
  });

  it("gives a re-pick of the current value no undo step", () => {
    const text = createTextElement({ x: 40, y: 40 });
    const box = createSectionElement({ x: 20, y: 1400 });
    let state = A.addSection(A.addElement(createInitialState(createEmptyCanvasDoc()), text), box);
    state = A.setPaper(state, { style: "grid", color: "#f8fafc" });
    const before = state;

    state = A.updateElement(state, text.id, { align: text.align, color: text.color });
    state = A.updateElement(state, text.id, (el) => ({ x: el.x }));
    state = A.updateElement(state, text.id, {});
    state = A.updateElement(state, "gone", { x: 5 }); // an upload landing after an undo
    state = A.updateSection(state, box.id, { color: box.color });
    state = A.setPaper(state, { style: "grid", color: "#f8fafc" });
    state = A.setPaper(state, { color: "#f8fafc" });
    state = A.reorderLayer(state, text.id, "front");
    state = A.dockInto(state, text.id, box.id);

    expect(state.history).toBe(before.history);
  });

  it("keeps a late upload from wiping the redo side", () => {
    const photo = createImageElement({ x: 40, y: 40 });
    let state = A.addElement(createInitialState(createEmptyCanvasDoc()), photo);
    state = canvasReducer(state, { type: "UNDO" });
    state = A.updateElement(state, photo.id, { src: "https://example.com/late.jpg" });
    expect(canRedo(state.history)).toBe(true);
    state = canvasReducer(state, { type: "REDO" });
    expect(state.history.present.elements.map((el) => el.id)).toEqual([photo.id]);
  });

  it("makes a paper style its own step, and a later tint drag another", () => {
    let state = createInitialState(createEmptyCanvasDoc());
    state = A.setPaper(state, { color: "#fef3c7" });
    state = A.setPaper(state, { color: "#fde68a" });
    state = A.setPaper(state, { style: "dots", color: "#ffffff" });
    state = A.setPaper(state, { color: "#e0f2fe" });
    state = A.setPaper(state, { color: "#bae6fd" });
    expect(steps(state)).toBe(3);
    state = canvasReducer(state, { type: "UNDO" });
    expect(state.history.present.theme.paper).toEqual({ style: "dots", color: "#ffffff" });
    state = canvasReducer(state, { type: "UNDO" });
    expect(state.history.present.theme.paper).toEqual({ style: "clean", color: "#fde68a" });
  });

  it("ends text editing on undo, and typing afterwards starts a new step", () => {
    const text = createTextElement({ x: 40, y: 40 });
    let state = A.addElement(createInitialState(createEmptyCanvasDoc()), text);
    state = canvasReducer(state, { type: "EDIT", id: text.id });
    state = A.updateElement(state, text.id, { html: "one" }, "text");
    state = canvasReducer(state, { type: "UNDO" });
    expect(state.ui.editingId).toBe(null);
    expect(state.ui.selectedId).toBe(text.id);
    state = A.updateElement(state, text.id, { html: "two" }, "text");
    state = A.updateElement(state, text.id, { html: "two!" }, "text");
    expect(steps(state)).toBe(2);
    expect(canRedo(state.history)).toBe(false);
  });
});
