import { describe, expect, it } from "vitest";
import {
  BACKGROUND_GRADIENTS,
  BACKGROUND_SOLIDS,
  COLLAGE_TEMPLATES,
  MAX_COLUMNS,
  applyTemplate,
  backgroundCss,
  createCollage,
  cycleSpan,
  detachTemplate,
  displayColumns,
  filledView,
  isFilled,
  naturalHeight,
  packGrid,
  photosUploadedPatch,
  removeItem,
  sameBackground,
  updateItem,
} from "./collage";
import { PAPER_GROUPS, PAPER_TEXTURES, findPaperStyle, paperBackground } from "./paperStyles";
import { SECTION_PADDINGS, SECTION_WIDTHS, activeSectionWidth, restyleSection, sectionWidth } from "./canvasSections";
import { createEmptyCanvasDoc, createSectionElement, createTextElement } from "./canvasElements";

const photo = (i) => ({ id: `p${i}`, src: `https://x/${i}.jpg`, caption: `c${i}`, aspect: 1, span: { col: 1, row: 1 } });
const withPhotos = (templateId, n) => applyTemplate({ version: 1, template: null, layout: { gap: 8, radius: 6, cellAspect: 1 }, items: Array.from({ length: n }, (_, i) => photo(i)) }, templateId);

/** Every cell of the packed grid is covered exactly once. */
function expectNoHoles(collage) {
  const { columns } = collage.layout;
  const { cells, rows } = packGrid(collage.items, columns);
  const hits = Array.from({ length: rows }, () => Array(columns).fill(0));
  for (const c of cells) {
    expect(c.col + c.w).toBeLessThanOrEqual(columns);
    for (let r = c.row; r < c.row + c.h; r++) for (let k = c.col; k < c.col + c.w; k++) hits[r][k] += 1;
  }
  expect(hits.flat().every((n) => n === 1)).toBe(true);
}

describe("collage templates", () => {
  it("every template, with its base slots and up to 9 extra photos, packs with no holes or overlaps", () => {
    for (const t of COLLAGE_TEMPLATES) {
      for (let n = t.slots; n <= t.slots + 9; n++) {
        const c = withPhotos(t.id, n);
        expect(c.template).toBe(t.id);
        expect(c.items).toHaveLength(n);
        if (c.layout.mode === "grid") expectNoHoles(c);
        expect(naturalHeight(c, 600)).toBeGreaterThanOrEqual(120);
      }
    }
  });

  it("a new collage has the template's open slots", () => {
    for (const t of COLLAGE_TEMPLATES) {
      const c = createCollage(t.id);
      expect(c.items).toHaveLength(t.slots);
      expect(c.items.some(isFilled)).toBe(false);
    }
  });

  it("switching templates keeps photos, captions and order, and drops open slots nobody needs", () => {
    let c = withPhotos("mosaic", 2); // 2 photos + 2 open slots
    expect(c.items).toHaveLength(4);
    c = applyTemplate(c, "split");
    expect(c.items.map((it) => it.id)).toEqual(["p0", "p1"]);
    expect(c.items.map((it) => it.caption)).toEqual(["c0", "c1"]);
    c = applyTemplate(c, "masonry");
    expect(c.items.slice(0, 2).map((it) => it.id)).toEqual(["p0", "p1"]);
    expect(c.items).toHaveLength(6);
    expect(c.layout.mode).toBe("masonry");
    expect(applyTemplate(c, "nope")).toBe(c);
  });

  it("readers never see open slots", () => {
    const c = withPhotos("hero-left", 1);
    expect(filledView(c).items.map((it) => it.id)).toEqual(["p0"]);
    const full = withPhotos("hero-left", 3);
    expect(filledView(full)).toBe(full);
  });

  it("removing a photo empties its slot at the base size, and drops the tile beyond it", () => {
    const base = withPhotos("balanced", 3);
    const emptied = removeItem(base, "p1");
    expect(emptied.items).toHaveLength(3);
    expect(isFilled(emptied.items[1])).toBe(false);
    expect(emptied.items[1].caption).toBe("");

    const grown = withPhotos("balanced", 5);
    const shrunk = removeItem(grown, "p4");
    expect(shrunk.items.map((it) => it.id)).toEqual(["p0", "p1", "p2", "p3"]);
    expectNoHoles(shrunk);
  });

  it("photos dropped on a collage fill the clicked slot first, then the others, then grow it", async () => {
    const c = createCollage("balanced");
    const slot = c.items[2].id;
    const results = ["a", "b", "c", "d"].map((n) => ({ url: `https://x/${n}.jpg`, file: null }));
    const patch = await photosUploadedPatch(results, { slotId: slot });
    const { collage, height } = patch({ width: 600, collage: c });
    expect(collage.items.map((it) => it.src)).toEqual(["https://x/b.jpg", "https://x/c.jpg", "https://x/a.jpg", "https://x/d.jpg"]);
    expect(height).toBe(naturalHeight(collage, 600));
    expectNoHoles(collage);
  });
});

describe("collage layout controls", () => {
  it("shows the column count in whole columns and keeps it when detaching", () => {
    for (const t of COLLAGE_TEMPLATES) {
      const c = withPhotos(t.id, t.slots);
      const shown = displayColumns(c);
      expect(Number.isInteger(shown)).toBe(true);
      expect(shown).toBeGreaterThanOrEqual(1);
      expect(shown).toBeLessThanOrEqual(MAX_COLUMNS);
      const detached = detachTemplate(c);
      expect(detached.template).toBeNull();
      expect(detached.layout.columns).toBe(shown);
      expect(displayColumns(detached)).toBe(shown);
      if (detached.layout.mode === "grid") expectNoHoles(detached);
    }
  });

  it("resizing a tile detaches the template and cycles 1×1 → 2×1 → 1×2 → 2×2", () => {
    let c = updateItem(detachTemplate(withPhotos("balanced", 3)), "p0", { span: { col: 1, row: 1 } });
    const spans = [];
    for (let i = 0; i < 4; i++) {
      c = cycleSpan(c, "p0");
      spans.push(c.items[0].span);
    }
    expect(spans).toEqual([{ col: 2, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 2 }, { col: 1, row: 1 }]);
    expect(cycleSpan(withPhotos("hero-left", 3), "p0").template).toBeNull();
    expect(cycleSpan(c, "missing")).toBe(c);
  });

  it("caption edits change only that tile", () => {
    const c = withPhotos("split", 2);
    const next = updateItem(c, "p1", { caption: "Hi" });
    expect(next.items[1].caption).toBe("Hi");
    expect(next.items[0]).toBe(c.items[0]);
  });
});

describe("collage backgrounds", () => {
  it("solids are plain colours and gradients are linear-gradients", () => {
    for (const p of BACKGROUND_SOLIDS) expect(backgroundCss(p)).toBe(p.color);
    for (const p of BACKGROUND_GRADIENTS) expect(backgroundCss(p)).toBe(`linear-gradient(${p.angle}deg, ${p.color}, ${p.color2})`);
    expect(backgroundCss()).toBe("#ffffff");
  });

  it("each preset matches only itself, and a missing background is white", () => {
    const all = [...BACKGROUND_SOLIDS, ...BACKGROUND_GRADIENTS];
    for (const a of all) for (const b of all) expect(sameBackground(a, b)).toBe(a === b);
    expect(sameBackground(undefined, { color: "#ffffff" })).toBe(true);
    expect(sameBackground({ color: "#fde2cf", color2: "#f9c5d1" }, { color: "#fde2cf", color2: "#f9c5d1", angle: 135 })).toBe(true);
  });
});

describe("paper styles", () => {
  it("every style has a unique id, a hex tint and a background", () => {
    const styles = PAPER_GROUPS.flatMap((g) => g.styles);
    expect(new Set(styles.map((s) => s.id)).size).toBe(styles.length);
    for (const s of styles) {
      expect(s.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(findPaperStyle(s.id)).toBe(s);
      const bg = paperBackground({ style: s.id, color: "#123456" });
      expect(bg.backgroundColor).toBe("#123456");
      expect(typeof bg.backgroundImage).toBe("string");
      if (bg.backgroundImage !== "none") expect(bg.backgroundSize.split(",").length).toBe(bg.backgroundImage.split(/,\s*(?=url\(|repeating-|linear-|radial-)/).length);
    }
  });

  it("falls back to clean white for a missing or unknown paper", () => {
    expect(paperBackground(undefined)).toEqual({ backgroundColor: "#ffffff", backgroundImage: "none", backgroundSize: undefined });
    expect(findPaperStyle("gone").id).toBe("clean");
    expect(paperBackground({ style: "gone" }).backgroundImage).toBe("none");
  });

  it("section textures leave out 'colored' and call clean 'Smooth'", () => {
    expect(PAPER_TEXTURES.some((t) => t.id === "colored")).toBe(false);
    expect(PAPER_TEXTURES.find((t) => t.id === "clean").label).toBe("Smooth");
  });
});

describe("section styles", () => {
  const docWith = (...elements) => ({ ...createEmptyCanvasDoc(), elements });

  it("a new section matches the full-width preset and medium padding", () => {
    const doc = createEmptyCanvasDoc();
    const box = createSectionElement({ x: 40, y: 40 });
    expect(activeSectionWidth(box, doc.size.width)).toBe("full");
    expect(SECTION_PADDINGS.find((p) => p.id === box.padding).px).toBe(24);
  });

  it("each width preset resizes the box and is then shown as active", () => {
    const box = createSectionElement({ id: "s", x: 40, y: 40, zIndex: 1 });
    let doc = docWith(box);
    for (const w of SECTION_WIDTHS) {
      doc = restyleSection(doc, "s", { widthPreset: w.id });
      const s = doc.elements[0];
      expect(s.width).toBe(sectionWidth(w.id, doc.size.width));
      expect(s.x + s.width).toBeLessThanOrEqual(doc.size.width);
      expect(activeSectionWidth(s, doc.size.width)).toBe(w.id);
    }
  });

  it("narrowing a box keeps its text inside the padding, and more padding grows it", () => {
    const box = createSectionElement({ id: "s", x: 40, y: 40, zIndex: 1 });
    const text = { ...createTextElement({ id: "t", x: 64, y: 64, width: 600, height: 40, zIndex: 2 }), attachedTo: "s" };
    let doc = restyleSection(docWith(box, text), "s", { widthPreset: "compact" });
    let [s, t] = doc.elements;
    expect(t.attachedTo).toBe("s");
    expect(t.x).toBeGreaterThanOrEqual(s.x + 24);
    expect(t.x + t.width).toBeLessThanOrEqual(s.x + s.width - 24);

    doc = restyleSection(doc, "s", { padding: "lg" });
    [s, t] = doc.elements;
    expect(t.x).toBeGreaterThanOrEqual(s.x + 32);
    expect(s.y + s.height).toBeGreaterThanOrEqual(t.y + t.height + 32);
  });

  it("a colour or texture change touches only the box, and re-picking it changes nothing", () => {
    const box = createSectionElement({ id: "s", x: 40, y: 40, zIndex: 1 });
    const doc = docWith(box);
    const next = restyleSection(doc, "s", { color: "#d7eee2", texture: "linen" });
    expect(next.elements[0]).toMatchObject({ color: "#d7eee2", texture: "linen", width: box.width, height: box.height });
    expect(restyleSection(next, "s", { color: "#d7eee2" })).toBe(next);
    expect(restyleSection(doc, "missing", { color: "#000000" })).toBe(doc);
  });
});
