import { describe, expect, it } from "vitest";
import { CONTENT_LAYER, addDecoration, canMoveLayer, hiddenOnPhones, layerList, moveLayer, moveLayerTo, newDecoration, removeDecoration, updateDecoration } from "./decorations";

const d = (id, plane = "front") => ({ id, plane, anchor: "p", x: 0.5, y: 0.1, w: 0.2, aspect: 1 });
const order = (decos) => decos.map((x) => `${x.id}:${x.plane[0]}`).join(" ");
const list = (decos) => layerList(decos).map((x) => (x === CONTENT_LAYER ? "STORY" : x.id)).join(" ");

describe("layer order", () => {
  const decos = [d("b1", "behind"), d("f1"), d("f2")];

  it("lists the stack top first, with the story layer between behind and front", () => {
    expect(list(decos)).toBe("f2 f1 STORY b1");
  });

  it("brings to front and sends to back across the story layer", () => {
    expect(order(moveLayer(decos, "b1", "front"))).toBe("f1:f f2:f b1:f");
    expect(order(moveLayer(decos, "f2", "back"))).toBe("f2:b b1:b f1:f");
  });

  it("steps forward and backward one place, the story layer counting as a step", () => {
    expect(order(moveLayer(decos, "f1", "up"))).toBe("b1:b f2:f f1:f");
    expect(order(moveLayer(decos, "f1", "down"))).toBe("b1:b f1:b f2:f");
    expect(order(moveLayer(decos, "b1", "up"))).toBe("b1:f f1:f f2:f");
  });

  it("does nothing at the ends, and says so for the buttons", () => {
    expect(moveLayer(decos, "f2", "front")).toBe(decos);
    expect(moveLayer(decos, "b1", "back")).toBe(decos);
    expect(canMoveLayer(decos, "f2", "up")).toBe(false);
    expect(canMoveLayer(decos, "f2", "down")).toBe(true);
    expect(canMoveLayer(decos, "b1", "back")).toBe(false);
    expect(canMoveLayer(decos, "missing", "up")).toBe(false);
  });

  it("drops a layer anywhere in the list (drag to reorder)", () => {
    expect(list(moveLayerTo(decos, "b1", 0))).toBe("b1 f2 f1 STORY");
    expect(list(moveLayerTo(decos, "f2", 3))).toBe("f1 STORY b1 f2");
  });
});

describe("adding, changing, removing", () => {
  it("adds a new decoration on top, anchored, with the element's shape", () => {
    const deco = newDecoration({ kind: "sticker", width: 120, height: 60, x: 5, y: 5, zIndex: 3, rotation: 8 }, "photo-1", "item-2");
    expect(deco).toMatchObject({ anchor: "photo-1", item: "item-2", plane: "front", aspect: 0.5, rotation: 8 });
    expect(deco.element).not.toHaveProperty("x");
    const decos = addDecoration([d("a")], deco);
    expect(decos.at(-1)).toBe(deco);
    expect(updateDecoration(decos, deco.id, { x: 0.1 }).at(-1).x).toBe(0.1);
    expect(removeDecoration(decos, deco.id)).toHaveLength(1);
  });
});

describe("phone rule", () => {
  it("hides decorations on text, and ones sticking out of their photo; keeps ones on the photo", () => {
    expect(hiddenOnPhones(d("x"), "paragraph")).toBe(true);
    expect(hiddenOnPhones({ ...d("x"), x: 0.5, w: 0.2, y: 0.1 }, "photo", 0.66)).toBe(false);
    expect(hiddenOnPhones({ ...d("x"), x: 0.95, w: 0.3 }, "photo", 0.66)).toBe(true);
    expect(hiddenOnPhones({ ...d("x"), y: 0.9, w: 0.3, aspect: 1 }, "photo", 0.66)).toBe(true);
    expect(hiddenOnPhones({ ...d("x"), y: -0.06 }, "gallery")).toBe(false);
  });
});
