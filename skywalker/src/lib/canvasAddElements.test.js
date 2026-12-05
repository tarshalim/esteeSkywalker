import { describe, expect, it } from "vitest";
import {
  DEFAULT_CANVAS_SIZE,
  ELEMENT_KIND,
  createCollageElement,
  createDrawingElement,
  createEmptyCanvasDoc,
  createImageElement,
  createSectionElement,
  createTextElement,
  createVideoElement,
  hasText,
  mediaSlot,
  nextZIndex,
} from "./canvasElements";
import { SCRAPBOOK_LIBRARY, findLibraryItem } from "./scrapbookLibrary";
import { addBeneath, withAttachment } from "./canvasGroups";
import { fitSection } from "./canvasSections";
import { canvasReducer, createInitialState } from "../components/Editor/Canvas/canvasReducer";
import { canUndo } from "./canvasHistory";

// What the add menu can put on the page. Quick actions build their element in
// ScrapbookCanvas (text/image/video/section) or the collage picker; everything
// else comes from the scrapbook library.
const QUICK_ADD = {
  text: () => createTextElement(),
  image: () => createImageElement(),
  video: () => createVideoElement(),
  collage: () => createCollageElement(),
  section: () => createSectionElement(),
  // The drawing pad's export, as ScrapbookCanvas.saveDrawing places it.
  drawing: () => createDrawingElement({ src: "data:image/png;base64,", strokes: [{ tool: "pen", color: "#1e293b", size: 6, points: [10, 10] }], inkWidth: 60, inkHeight: 40 }),
};
const libraryItems = SCRAPBOOK_LIBRARY.flatMap((section) => section.items);
const firstOfKind = (kind, test = () => true) => libraryItems.map((item) => item.create()).find((el) => el.kind === kind && test(el));

// The element types BUG-FIX §1.3 lists, mapped to how each one is added.
const LISTED_TYPES = {
  text: QUICK_ADD.text,
  note: () => findLibraryItem("note-sticky").create(),
  image: QUICK_ADD.image,
  polaroid: () => findLibraryItem("polaroid").create(),
  collage: QUICK_ADD.collage,
  sticker: () => firstOfKind(ELEMENT_KIND.STICKER, (el) => el.category === "emoji"),
  "frame-sticker": () => firstOfKind(ELEMENT_KIND.FRAME_STICKER),
  decor: () => findLibraryItem("decor-washi-stripe").create(),
  section: QUICK_ADD.section,
  viewfinder: () => findLibraryItem("viewfinder-viewfinder").create(),
  video: QUICK_ADD.video,
  audio: () => findLibraryItem("audio-vinyl").create(),
  "audio-player": () => findLibraryItem("audio-cassette").create(),
  "music-card": () => findLibraryItem("audio-card").create(),
};

// Mirrors CanvasProvider.addElement / addSection.
function add(state, element) {
  const fn =
    element.kind === ELEMENT_KIND.SECTION
      ? (d) => fitSection({ ...d, elements: addBeneath(d.elements, element) }, element.id)
      : (d) => ({ ...d, elements: [...d.elements, withAttachment(d.elements, { ...element, zIndex: nextZIndex(d.elements) })] });
  return canvasReducer(canvasReducer(state, { type: "COMMIT", fn }), { type: "SELECT", id: element.id });
}

const KINDS = new Set(Object.values(ELEMENT_KIND));

describe("adding every element type", () => {
  it("reaches every listed type from the add menu", () => {
    for (const [name, make] of Object.entries(LISTED_TYPES)) {
      const el = make();
      expect(el, name).toBeTruthy();
      expect(KINDS.has(el.kind), `${name} → ${el.kind}`).toBe(true);
    }
    // The three music skins are the audio kind's widget styles.
    expect(LISTED_TYPES["music-card"]().widgetStyle).toBe("card");
    expect(["cassette", "vinyl"]).toContain(LISTED_TYPES["audio-player"]().widgetStyle);
  });

  it("offers every element kind somewhere in the menu", () => {
    const offered = new Set([...Object.values(QUICK_ADD), ...libraryItems.map((i) => i.create)].map((make) => make().kind));
    expect([...KINDS].filter((k) => !offered.has(k))).toEqual([]);
  });

  it("makes a well-formed, fresh element for every menu entry", () => {
    const makers = [...Object.entries(QUICK_ADD), ...libraryItems.map((i) => [i.id, i.create])];
    const ids = new Set();
    for (const [name, make] of makers) {
      const a = make();
      const b = make();
      expect(a.id, name).not.toBe(b.id); // each add is its own element
      expect(a, name).not.toBe(b);
      ids.add(a.id);
      expect(KINDS.has(a.kind), name).toBe(true);
      for (const key of ["x", "y", "width", "height", "rotation", "zIndex"]) expect(Number.isFinite(a[key]), `${name}.${key}`).toBe(true);
      // Thin ribbons keep their art's proportions (a 640×67 strip comes in 220×23).
      expect(Math.min(a.width, a.height), name).toBeGreaterThan(0);
      expect(Math.max(a.width, a.height), name).toBeGreaterThanOrEqual(24); // CanvasElement's MIN_SIZE
      expect(a.width, name).toBeLessThanOrEqual(DEFAULT_CANVAS_SIZE.width);
      expect(a.locked, name).toBe(false);
      expect(JSON.parse(JSON.stringify(a)), name).toEqual(a); // survives save/load as JSON
    }
    expect(ids.size).toBe(makers.length);
  });

  it("gives text and empty media slots to the kinds that have them", () => {
    for (const name of ["text", "note", "polaroid", "viewfinder"]) expect(hasText(LISTED_TYPES[name]()), name).toBe(true);
    for (const name of ["image", "video", "polaroid", "note", "viewfinder", "frame-sticker"]) {
      const slot = mediaSlot(LISTED_TYPES[name]());
      expect(slot, name).toBeTruthy();
      expect(slot.filled, name).toBe(false);
    }
    expect(LISTED_TYPES.collage().collage.items.length).toBeGreaterThan(0);
  });

  it("adds each one as a selected element on top, one undo step each", () => {
    let state = createInitialState(createEmptyCanvasDoc());
    const added = [];
    for (const [name, make] of Object.entries(LISTED_TYPES)) {
      if (name === "section") continue; // a section goes beneath; checked below
      const el = make();
      const before = state.history.past.length;
      state = add(state, el);
      added.push(el.id);
      expect(state.history.past.length, name).toBe(before + 1);
      expect(state.ui.selectedId, name).toBe(el.id);
      const doc = state.history.present;
      const placed = doc.elements.find((e) => e.id === el.id);
      expect(placed.zIndex, name).toBe(Math.max(...doc.elements.map((e) => e.zIndex)));
    }
    expect(state.history.present.elements.map((e) => e.id)).toEqual(added);
    expect(canUndo(state.history)).toBe(true);

    // Undoing every add empties the page again.
    for (let i = 0; i < added.length; i += 1) state = canvasReducer(state, { type: "UNDO" });
    expect(state.history.present.elements).toEqual([]);
  });

  it("lays a section box beneath the page's content", () => {
    let state = add(createInitialState(createEmptyCanvasDoc()), LISTED_TYPES.text());
    const section = LISTED_TYPES.section();
    state = add(state, section);
    const { elements } = state.history.present;
    expect(elements.some((e) => e.id === section.id)).toBe(true);
    const placed = elements.find((e) => e.id === section.id);
    expect(placed.zIndex).toBeLessThan(Math.max(...elements.filter((e) => e.id !== section.id).map((e) => e.zIndex)));
    expect(state.ui.selectedId).toBe(section.id);
  });
});
