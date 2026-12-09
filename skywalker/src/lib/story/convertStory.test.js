import { describe, expect, it } from "vitest";
import { convertBlocks, convertCanvas, storyForBlog } from "./convertStory";
import { storyIds, walkBlocks } from "./storyFormat";

const U = (name) => `https://example.supabase.co/storage/v1/object/public/media/${name}.jpg`;
const text = (id, html, x, y, width, height, extra = {}) => ({ id, kind: "text", html, x, y, width, height, rotation: 0, zIndex: 1, fontSize: 18, fontFamily: "sans", color: "#1e293b", ...extra });
const image = (id, x, y, width, height, extra = {}) => ({ id, kind: "image", src: U(id), x, y, width, height, rotation: 0, zIndex: 1, ...extra });
const sticker = (id, x, y, width, height, extra = {}) => ({ id, kind: "sticker", category: "art", stickerId: "cinematic-05", x, y, width, height, rotation: 0, zIndex: 1, ...extra });
const canvas = (elements, paper = { style: "clean", color: "#ffffff" }) => ({ version: 2, size: { width: 794, height: 1123 }, theme: { paper }, elements: elements.map((el, i) => ({ zIndex: i + 1, ...el })) });
const types = (story) => story.doc.content.map((b) => b.type);

describe("convertCanvas", () => {
  it("reads top to bottom, and photos side by side become one gallery keeping their ids", () => {
    const { story, changes } = convertCanvas(
      canvas([text("t1", "Intro", 64, 40, 660, 60), image("a", 17, 299, 344, 230), image("b", 391, 294, 350, 207), text("t2", "After", 64, 560, 660, 60)])
    );
    expect(types(story)).toEqual(["paragraph", "gallery", "paragraph"]);
    const gallery = story.doc.content[1];
    expect(gallery.attrs.id).toBe("g_a");
    expect(gallery.attrs.collage.items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(gallery.attrs.collage.items.map((i) => i.legacyBlockId)).toEqual(["a_img", "b_img"]);
    expect(changes.some((c) => c.text === "2 photos side by side became a gallery")).toBe(true);
  });

  it("is deterministic", () => {
    const c = canvas([text("t", "Hi<div>there</div>", 60, 40, 600, 80), image("p", 60, 200, 320, 220), sticker("s", 300, 180, 80, 80)]);
    expect(convertCanvas(c)).toEqual(convertCanvas(c));
  });

  it("puts a photo beside a long text after the paragraph level with it", () => {
    const html = ["one ".repeat(40), "two ".repeat(40), "three ".repeat(40), "four ".repeat(40)].map((p) => `<div>${p}</div>`).join("");
    const { story } = convertCanvas(canvas([text("long", html, 35, 0, 400, 1000), image("side", 458, 600, 320, 220)]));
    const order = story.doc.content.map((b) => b.attrs.id);
    expect(order.indexOf("side")).toBeGreaterThan(order.indexOf("long_2"));
    expect(order.indexOf("side")).toBeLessThan(order.length - 1);
  });

  it("turns a small text under a photo into its caption, keeping the text's id", () => {
    const { story } = convertCanvas(canvas([image("p", 64, 100, 666, 400), text("cap", "Permits sorted", 64, 510, 400, 24, { fontSize: 13, color: "#64748b" })]));
    expect(types(story)).toEqual(["photo"]);
    expect(story.doc.content[0].attrs).toMatchObject({ caption: "Permits sorted", aliasIds: ["cap"], size: "column" });
    expect(storyIds(story).has("cap")).toBe(true);
  });

  it("sizes and aligns photos by their share of the page", () => {
    const { story } = convertCanvas(canvas([image("small", 40, 0, 300, 200), image("wide", 20, 400, 757, 500), image("right", 380, 1000, 400, 300)]));
    expect(story.doc.content.map((b) => [b.attrs.id, b.attrs.size, b.attrs.align])).toEqual([
      ["small", "small", "left"],
      ["wide", "column", "center"],
      ["right", "medium", "right"],
    ]);
  });

  it("makes big text a heading, keeping its font", () => {
    const { story } = convertCanvas(canvas([text("h", "Letters from…", 64, 40, 600, 60, { fontSize: 40, fontFamily: "display", fontWeight: 700 })]));
    expect(story.doc.content[0]).toMatchObject({ type: "heading", attrs: { id: "h", level: 1, font: "display" } });
  });

  it("reports a body font, colour and label that can't be kept", () => {
    const { changes } = convertCanvas(canvas([text("t", "Hello", 64, 40, 600, 60, { fontFamily: "hand", color: "#b91c1c", highlight: "#ffffff" })]));
    const said = changes.map((c) => c.text);
    expect(said).toEqual(
      expect.arrayContaining([
        "Caveat font in a text box became normal text (fonts are kept on headings only)",
        "Text colour #b91c1c not kept; text colour is now set automatically for readability",
        "Coloured label behind a text box removed",
      ])
    );
  });

  it("anchors stickers to the block they sit on, in their classic layer order", () => {
    const { story } = convertCanvas(
      canvas([image("photo", 338, 1808, 423, 573), sticker("under", 400, 1900, 100, 100, { zIndex: 0 }), sticker("over", 74, 2182, 170, 478), sticker("over2", 312, 2323, 170, 154)])
    );
    expect(story.decorations.map((d) => d.id)).toEqual(["under", "over", "over2"]);
    const under = story.decorations[0];
    expect(under).toMatchObject({ anchor: "photo", plane: "behind" });
    expect(under.x).toBeCloseTo((400 - 338) / 423, 3);
    expect(story.decorations[1]).toMatchObject({ anchor: "photo", plane: "front" });
  });

  it("keeps a sticker laid on a gallery photo on that photo", () => {
    const { story } = convertCanvas(canvas([image("a", 20, 100, 360, 240), image("b", 410, 100, 360, 240), sticker("s", 600, 120, 60, 60, { attachedTo: "b" })]));
    expect(story.decorations[0]).toMatchObject({ anchor: "g_a", item: "b", plane: "front" });
  });

  it("turns a full-width section box into a section holding its pieces, and a narrow one into a highlight box", () => {
    const sec = { id: "sec", kind: "section", x: 40, y: 100, width: 714, height: 300, color: "#fbf5e6", texture: "canvas", radius: 18, rotation: 0 };
    const memo = { id: "memo", kind: "section", x: 64, y: 600, width: 300, height: 200, color: "#f8eed8", texture: "parchment", radius: 4, rotation: 0 };
    const { story } = convertCanvas(
      canvas([sec, text("in", "Inside", 64, 124, 600, 40, { attachedTo: "sec" }), memo, text("m", "Memo", 88, 624, 250, 40, { attachedTo: "memo" })])
    );
    expect(types(story)).toEqual(["section", "highlightBox"]);
    expect(story.doc.content[0].attrs.background).toEqual({ color: "#fbf5e6", texture: "canvas" });
    expect(story.doc.content[0].content[0].attrs.id).toBe("in");
    expect(story.doc.content[1].attrs.shape).toBe("rect");
  });

  it("maps the paper: white clean is the default page, textures are kept", () => {
    expect(convertCanvas(canvas([text("t", "x", 0, 0, 100, 20)])).story.page).toEqual({ color: null, texture: null });
    expect(convertCanvas(canvas([text("t", "x", 0, 0, 100, 20)], { style: "parchment", color: "#f1e3c3" })).story.page).toEqual({ color: "#f1e3c3", texture: "parchment" });
    expect(convertCanvas(canvas([text("t", "x", 0, 0, 100, 20)], { style: "colored", color: "#1e2229" })).story.page).toEqual({ color: "#1e2229", texture: null });
  });

  it("lists an empty text box as lost", () => {
    const { story, changes } = convertCanvas(canvas([text("empty", "<div><br></div>", 0, 0, 100, 40), text("t", "Words", 0, 100, 100, 40)]));
    expect(types(story)).toEqual(["paragraph"]);
    expect(changes).toContainEqual({ severity: "lost", text: "Empty text box removed", ids: ["empty"] });
  });

  it("turns notes and polaroids into a highlight box and a framed photo", () => {
    const note = { id: "n", kind: "note", variant: "heart", x: 64, y: 0, width: 240, height: 216, rotation: 4, paperColor: "#fbcfe8", html: "Best bite", fontFamily: "hand", fontSize: 22, tape: false };
    const pol = { id: "p", kind: "polaroid", x: 64, y: 400, width: 230, height: 280, rotation: -4, mediaSrc: U("p"), mediaType: "image", html: "Arrival", fontFamily: "hand" };
    const { story } = convertCanvas(canvas([note, pol]));
    expect(story.doc.content[0]).toMatchObject({ type: "highlightBox", attrs: { id: "n", background: { color: "#fbcfe8" } } });
    expect(story.doc.content[1]).toMatchObject({ type: "photo", attrs: { id: "p", src: U("p"), caption: "Arrival", frame: "print", legacyBlockId: "p_img" } });
  });
});

describe("convertBlocks", () => {
  it("keeps block ids and photo widths", () => {
    const { story } = convertBlocks([
      { id: "h", kind: "text", variant: "h1", html: "Title" },
      { id: "p", kind: "text", variant: "paragraph", html: "Body" },
      { id: "i", kind: "image", src: U("i"), caption: "Cap", width: 50 },
      { id: "v", kind: "video", url: "https://youtu.be/abc" },
    ]);
    expect(story.doc.content.map((b) => [b.type, b.attrs.id])).toEqual([
      ["heading", "h"],
      ["paragraph", "p"],
      ["photo", "i"],
      ["video", "v"],
    ]);
    expect(story.doc.content[2].attrs).toMatchObject({ size: "medium", caption: "Cap", legacyBlockId: "i" });
  });
});

describe("storyForBlog", () => {
  it("prefers a saved story, then the canvas, then blocks", () => {
    const saved = { version: 3, page: { color: null, texture: null }, doc: { type: "doc", content: [] }, decorations: [] };
    expect(storyForBlog({ story: saved, canvas: canvas([]) }).source).toBe("story");
    expect(storyForBlog({ canvas: canvas([text("t", "x", 0, 0, 10, 10)]) }).source).toBe("canvas");
    expect(storyForBlog({ blocks: [{ id: "b", kind: "text", html: "x" }] }).source).toBe("blocks");
    expect(storyForBlog({}).source).toBe("empty");
  });

  it("walks every block", () => {
    const { story } = storyForBlog({ canvas: canvas([text("t", "a<div>b</div>", 0, 0, 600, 40)]) });
    expect(walkBlocks(story.doc).map(({ node }) => node.attrs.id)).toEqual(["t", "t_2"]);
  });
});
