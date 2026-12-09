// Decorations: stickers, tapes, stamps, drawings and framed photos placed on
// a story, each anchored to one block (and to one photo of a gallery), so it
// moves and scales with that block. Pure functions over the story's
// `decorations` array, which is kept bottom-to-top.
//
// The story's own text and photos are one layer in that stack: decorations
// with `plane: "behind"` sit under it, `plane: "front"` over it. The four
// layer moves (bring to front, bring forward, send backward, send to back)
// and the Layers list work on the whole stack, so moving past the story
// layer switches a decoration between behind and in front.

import { makeElementId } from "../canvasElements";

export const CONTENT_LAYER = "content";

/** Block types that are (or hold) text: a decoration on one would cover words on a phone. */
const TEXT_TYPES = new Set(["paragraph", "heading", "blockquote", "bulletList", "orderedList", "section", "highlightBox"]);

/** The stack bottom to top: behind decorations, the story layer, front decorations. */
export function layerStack(decorations = []) {
  const behind = decorations.filter((d) => d.plane === "behind");
  const front = decorations.filter((d) => d.plane !== "behind");
  return [...behind, CONTENT_LAYER, ...front];
}

/** Decorations back from a stack: order and plane follow each one's place relative to the story layer. */
function fromStack(stack) {
  const at = stack.indexOf(CONTENT_LAYER);
  return stack.filter((x) => x !== CONTENT_LAYER).map((d) => ({ ...d, plane: stack.indexOf(d) < at ? "behind" : "front" }));
}

/** What the Layers list shows, top first (like a design tool's layer panel). */
export function layerList(decorations = []) {
  return layerStack(decorations).reverse();
}

/**
 * `id` moved through the stack: "front" / "back" to the top or bottom,
 * "up" / "down" one step (the story layer counts as a step). The same array
 * when nothing changes.
 */
export function moveLayer(decorations, id, direction) {
  const stack = layerStack(decorations);
  const from = stack.findIndex((x) => x !== CONTENT_LAYER && x.id === id);
  if (from < 0) return decorations;
  const to = { front: stack.length - 1, back: 0, up: from + 1, down: from - 1 }[direction];
  if (to === undefined || to < 0 || to >= stack.length || to === from) return decorations;
  const [item] = stack.splice(from, 1);
  stack.splice(to, 0, item);
  return fromStack(stack);
}

/** `id` dropped at `index` of the Layers list (top first), for drag to reorder. */
export function moveLayerTo(decorations, id, index) {
  const list = layerList(decorations);
  const from = list.findIndex((x) => x !== CONTENT_LAYER && x.id === id);
  if (from < 0) return decorations;
  const [item] = list.splice(from, 1);
  list.splice(Math.max(0, Math.min(index, list.length)), 0, item);
  return fromStack(list.reverse());
}

/** Whether a move in `direction` would change anything (to disable buttons at the ends). */
export function canMoveLayer(decorations, id, direction) {
  const stack = layerStack(decorations);
  const at = stack.findIndex((x) => x !== CONTENT_LAYER && x.id === id);
  if (at < 0) return false;
  return direction === "front" || direction === "up" ? at < stack.length - 1 : at > 0;
}

/**
 * A new decoration on top of everything, anchored to block `anchor` (and
 * gallery photo `item`), near its top-right corner.
 */
export function newDecoration(element, anchor, item = null) {
  // The element keeps its look; its page position is replaced by the anchor.
  const rest = { ...element };
  for (const key of ["x", "y", "zIndex", "attachedTo"]) delete rest[key];
  return {
    id: makeElementId(),
    anchor,
    item,
    plane: "front",
    x: 0.78,
    y: -0.06,
    w: Math.min(0.3, Math.max(0.08, (element.width ?? 120) / 740)),
    aspect: Math.round(((element.height ?? 100) / Math.max(1, element.width ?? 100)) * 1000) / 1000,
    rotation: element.rotation ?? 0,
    element: rest,
  };
}

export const addDecoration = (decorations, deco) => [...(decorations ?? []), deco];
export const updateDecoration = (decorations, id, patch) => (decorations ?? []).map((d) => (d.id === id ? { ...d, ...patch } : d));
export const removeDecoration = (decorations, id) => (decorations ?? []).filter((d) => d.id !== id);

const KIND_LABELS = { sticker: "Sticker", decor: "Decoration", drawing: "Drawing", frameSticker: "Photo frame", text: "Text label", note: "Note", polaroid: "Polaroid", viewfinder: "Video frame", audio: "Music card" };
const DECOR_LABELS = { washi: "Washi tape", stamp: "Stamp", badge: "Badge", paperclip: "Paperclip", pushpin: "Push pin" };

/** A decoration's name in the Layers list and for screen readers. */
export function decorationLabel(deco) {
  const el = deco?.element ?? {};
  if (el.kind === "sticker" && el.category === "art") return "Sticker";
  if (el.kind === "decor") return DECOR_LABELS[(el.decorId ?? "").split("-")[0]] ?? "Decoration";
  return KIND_LABELS[el.kind] ?? "Decoration";
}

/**
 * The phone rule: on screens under 640px, a decoration is hidden when it
 * could cover text, that is when it's anchored to text, or when it sticks out
 * of its photo, gallery or map by more than a tenth (onto the text around
 * it). Decorations that stay on their photo just scale down with it.
 * `anchorAspect` is the anchor's height / width when known (photos).
 */
export function hiddenOnPhones(deco, anchorType, anchorAspect = null) {
  if (!anchorType || TEXT_TYPES.has(anchorType)) return true;
  const out = 0.1;
  if (deco.x < -out || deco.x + deco.w > 1 + out || deco.y < -out) return true;
  if (anchorAspect) {
    const h = (deco.w * deco.aspect) / anchorAspect;
    if (deco.y + h > 1 + out) return true;
  }
  return false;
}
