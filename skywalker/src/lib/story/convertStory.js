// Converts a classic story (free-positioned canvas, or the older block list)
// into the story format (lib/story/storyFormat.js), and lists everything the
// conversion loses or changes, for the conversion report.
//
// Pure and deterministic: the same input always gives the same story, with
// no random ids, so converting on display (no database write) and converting
// for real give identical results. Every classic piece keeps its id somewhere
// in the story (a block, a gallery photo or a decoration), so comment threads
// stay attached; a piece that can't be kept is listed as "lost" with its id.

import { BLOCK_KIND } from "../blocks";
import { importCanvasLayout } from "../canvasLayout";
import { DEFAULT_CANVAS_SIZE, ELEMENT_KIND } from "../canvasElements";
import { paintOrder } from "../canvasGroups";
import { findFont } from "../canvasFonts";
import { findPaperStyle } from "../paperStyles";
import { htmlToLines } from "./htmlToBlocks";
import { STORY_VERSION, createEmptyStory, isStory } from "./storyFormat";

/** Kinds that become decorations: placed on the page, not part of the reading flow. */
const DECORATION_KINDS = new Set([ELEMENT_KIND.STICKER, ELEMENT_KIND.DECOR, ELEMENT_KIND.DRAWING, ELEMENT_KIND.FRAME_STICKER]);
/** Text colours that were just the editor's default ink. */
const DEFAULT_INKS = new Set(["#1e293b", "#334155", "#0f172a", "#475569", "#000000"]);
const ROW_OVERLAP = 0.4; // share of the shorter piece two pieces must share vertically to sit in one row
const SECTION_FULL = 0.85; // a section box at least this share of the page wide stays a full-width section

const round3 = (v) => Math.round(v * 1000) / 1000;
/** A classic element without its page position and layer (kept as a decoration's or audio block's look). */
function withoutPlacement(el) {
  const rest = { ...el };
  for (const key of ["x", "y", "zIndex", "attachedTo"]) delete rest[key];
  return rest;
}
const box = (el) => ({ x: el.x, y: el.y, width: el.width, height: el.height });
const union = (boxes) => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) - x, height: Math.max(...boxes.map((b) => b.y + b.height)) - y };
};
const intersects = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const overlapArea = (a, b) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** Collects the "lost or changed" list. Same wording, same meaning: the report groups by `text`. */
function createLog() {
  const items = [];
  return {
    items,
    add(severity, text, ids = []) {
      items.push({ severity, text, ids: ids.filter(Boolean) });
    },
  };
}

// --- Text ---------------------------------------------------------------------

function withMark(content, mark) {
  return content.map((n) => (n.type === "text" && !(n.marks ?? []).some((m) => m.type === mark) ? { ...n, marks: [...(n.marks ?? []), { type: mark }] } : n));
}

/** The role a classic text box played, judged by its type size and weight. */
function textRole(el) {
  if (el.fontSize >= 30) return { heading: 1 };
  if (el.fontSize >= 23) return { heading: 2 };
  if (el.fontSize >= 20 && el.fontWeight >= 600) return { heading: 3 };
  return { heading: 0 };
}

/**
 * A text-bearing element's words as story blocks. The first block takes the
 * element's id; the rest `${id}_2`, `${id}_3`…
 * @returns {object[]} blocks
 */
function textBlocks(el, log, { html = el.html, label = "text box" } = {}) {
  const { lines, dropped } = htmlToLines(html);
  for (const what of dropped) log.add("changed", `Dropped ${what}`, [el.id]);
  if (lines.length === 0) return [];
  const textAlign = el.align === "center" || el.align === "right" ? el.align : null;
  const bold = (el.fontWeight ?? 400) >= 600;
  const italic = el.fontStyle === "italic";
  const font = el.fontFamily && el.fontFamily !== "sans" ? el.fontFamily : null;
  const role = textRole(el);
  let n = 0;
  const nextId = () => (n++ === 0 ? el.id : `${el.id}_${n}`);

  if (el.color && !DEFAULT_INKS.has(el.color.toLowerCase())) {
    log.add("changed", `Text colour ${el.color} not kept; text colour is now set automatically for readability`, [el.id]);
  }
  if (el.highlight) log.add("lost", `Coloured label behind a ${label} removed`, [el.id]);

  if (role.heading) {
    // One heading, its lines joined by line breaks.
    const content = lines.flatMap((line, i) => (i === 0 ? line.content : [{ type: "hardBreak" }, ...line.content]));
    if (italic) log.add("changed", "Italic heading is now upright", [el.id]);
    return [{ type: "heading", attrs: { id: nextId(), level: role.heading, textAlign, font }, content }];
  }

  if (font) log.add("changed", `${findFont(font).label} font in a ${label} became normal text (fonts are kept on headings only)`, [el.id]);
  if (el.fontSize && (el.fontSize < 15 || el.fontSize > 21)) log.add("changed", `Text size ${el.fontSize}px is now the standard size`, [el.id]);
  const quote = italic && el.fontSize >= 20;

  const blocks = [];
  let list = null;
  for (const line of lines) {
    let content = bold ? withMark(line.content, "bold") : line.content;
    if (italic && !quote) content = withMark(content, "italic");
    if (line.tag === "ul" || line.tag === "ol") {
      const type = line.tag === "ul" ? "bulletList" : "orderedList";
      if (list?.type !== type) {
        list = { type, attrs: { id: nextId() }, content: [] };
        blocks.push(list);
      }
      list.content.push({ type: "listItem", content: [{ type: "paragraph", content }] });
      continue;
    }
    list = null;
    if (line.tag === "quote") blocks.push({ type: "blockquote", attrs: { id: nextId() }, content: [{ type: "paragraph", content }] });
    else if (line.tag.startsWith("h")) blocks.push({ type: "heading", attrs: { id: nextId(), level: Number(line.tag[1]), textAlign, font: null }, content });
    else blocks.push({ type: "paragraph", attrs: { id: nextId(), textAlign }, content });
  }
  if (quote) {
    return [{ type: "blockquote", attrs: { id: blocks[0].attrs.id }, content: blocks.map((b, i) => (i === 0 ? { ...b, attrs: { ...b.attrs, id: `${el.id}_q` } } : b)) }];
  }
  return blocks;
}

/** Plain caption text from classic rich text. */
function plainCaption(html) {
  return htmlToLines(html)
    .lines.map((line) => line.content.map((n) => (n.type === "text" ? n.text : " ")).join(""))
    .join(" ")
    .trim();
}

// --- Media --------------------------------------------------------------------

/** Width preset and alignment for a piece `width` wide at `x`, inside a parent `parentWidth` wide. */
function sizeAndAlign(el, parentX, parentWidth) {
  const share = el.width / parentWidth;
  const size = share >= 0.75 ? "column" : share >= 0.48 ? "medium" : "small";
  const centre = (el.x - parentX + el.width / 2) / parentWidth;
  const align = size === "column" ? "center" : centre < 0.4 ? "left" : centre > 0.6 ? "right" : "center";
  return { size, align };
}

function photoBlock(el, { id = el.id, src, mediaMeta = el.mediaMeta ?? null, caption = "", frame = null, parent, log }) {
  if (el.rotation) log.add("changed", `Tilt (${el.rotation}°) removed from a photo`, [el.id]);
  return {
    type: "photo",
    attrs: {
      id,
      src: src ?? "",
      alt: "",
      caption,
      ...sizeAndAlign(el, parent.x, parent.width),
      aspect: round3(el.height / Math.max(1, el.width)),
      frame,
      // Only metadata that still describes this very photo (lib/mediaMeta.js) travels with it.
      mediaMeta: mediaMeta && mediaMeta.src === src ? mediaMeta : null,
      legacyBlockId: src ? `${el.id}_img` : null,
    },
  };
}

function videoBlock(el, url, caption = "") {
  return {
    type: "video",
    attrs: {
      id: el.id,
      url: url ?? "",
      startSec: el.startSec ?? null,
      endSec: el.endSec ?? null,
      caption,
      mediaMeta: el.mediaMeta && el.mediaMeta.src === url ? el.mediaMeta : null,
      legacyBlockId: url ? `${el.id}_vid` : null,
    },
  };
}

/** Two or more photos side by side as one gallery; each photo keeps its id. */
function galleryFromRow(images, log) {
  const items = images.map((el) => ({
    id: el.id,
    src: el.src ?? "",
    caption: "",
    aspect: round3(el.width / Math.max(1, el.height)),
    span: { col: 1, row: 1 },
    mediaMeta: el.mediaMeta && el.mediaMeta.src === el.src ? el.mediaMeta : null,
    legacyBlockId: el.src ? `${el.id}_img` : null,
  }));
  const cellAspect = round3(images.reduce((sum, el) => sum + el.height / Math.max(1, el.width), 0) / images.length);
  log.add("changed", `${images.length} photos side by side became a gallery`, images.map((el) => el.id));
  for (const el of images) if (el.rotation) log.add("changed", `Tilt (${el.rotation}°) removed from a photo`, [el.id]);
  return {
    type: "gallery",
    attrs: {
      id: `g_${images[0].id}`,
      origin: "row",
      collage: { version: 1, template: null, layout: { mode: "grid", columns: Math.min(images.length, 4), gap: 8, radius: 12, cellAspect }, items },
    },
  };
}

// --- Layout -------------------------------------------------------------------

/**
 * Groups pieces into rows: a piece sharing enough height with the current row
 * joins it. Rows read top to bottom, pieces in a row left to right.
 */
function rowsOf(items) {
  const rows = [];
  for (const el of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row) {
      const shared = Math.min(row.bottom, el.y + el.height) - Math.max(row.top, el.y);
      const shortest = Math.min(el.height, ...row.items.map((r) => r.height));
      if (shared >= ROW_OVERLAP * shortest) {
        row.items.push(el);
        row.bottom = Math.max(row.bottom, el.y + el.height);
        continue;
      }
    }
    rows.push({ items: [el], top: el.y, bottom: el.y + el.height });
  }
  for (const row of rows) row.items.sort((a, b) => a.x - b.x || a.y - b.y);
  return rows;
}

/**
 * Converts the flow pieces of one container (the page, or one section) into
 * blocks, recording each source element's block and box for decorations.
 * `parent` is the container's box in canvas px.
 */
function flowBlocks(items, ctx, parent) {
  const { log, anchorOf } = ctx;
  const out = [];

  // A small line of text right under a photo is that photo's caption.
  const captions = new Map(); // media id → caption element
  const media = items.filter((el) => el.kind === ELEMENT_KIND.IMAGE || el.kind === ELEMENT_KIND.VIDEO);
  for (const el of items) {
    if (el.kind !== ELEMENT_KIND.TEXT || el.fontSize > 15) continue;
    const text = plainCaption(el.html);
    if (!text || text.length > 200) continue;
    const host = media.find((m) => {
      const below = el.y - (m.y + m.height);
      const shared = Math.min(el.x + el.width, m.x + m.width) - Math.max(el.x, m.x);
      return below >= -10 && below <= 40 && shared >= el.width * 0.5 && !captions.has(m.id);
    });
    if (host) captions.set(host.id, el);
  }
  const captionIds = new Set([...captions.values()].map((el) => el.id));

  const flow = items.filter((el) => !captionIds.has(el.id));
  for (const row of rowsOf(flow)) {
    const pieces = row.items;
    const ids = pieces.map((el) => el.id);
    const images = pieces.filter((el) => el.kind === ELEMENT_KIND.IMAGE);
    if (pieces.length >= 2 && images.length === pieces.length && !pieces.some((el) => captions.has(el.id))) {
      const gallery = galleryFromRow(pieces, log);
      out.push(gallery);
      const rowBox = union(pieces.map(box));
      for (const el of pieces) anchorOf.set(el.id, { anchor: gallery.attrs.id, item: el.id, box: box(el), paint: ctx.paint(el), galleryBox: rowBox });
      continue;
    }

    // One tall text with photos beside it: each photo goes after the
    // paragraph level with its top.
    const texts = pieces.filter((el) => el.kind === ELEMENT_KIND.TEXT);
    const others = pieces.filter((el) => el.kind !== ELEMENT_KIND.TEXT);
    if (texts.length === 1 && others.length > 0 && texts[0].height > 1.6 * Math.max(...others.map((el) => el.height))) {
      const text = texts[0];
      const blocks = pieceBlocks(text, ctx, parent, captions);
      const weights = blocks.map((b) => JSON.stringify(b).length);
      const total = weights.reduce((a, b) => a + b, 0) || 1;
      const placed = blocks.map((b) => [b]);
      for (const el of [...others].sort((a, b) => a.y - b.y)) {
        const target = (el.y - text.y) / Math.max(1, text.height);
        let acc = 0;
        let at = blocks.length - 1;
        for (let i = 0; i < blocks.length; i++) {
          acc += weights[i] / total;
          if (acc >= target) {
            at = i;
            break;
          }
        }
        placed[Math.max(0, at)].push(...pieceBlocks(el, ctx, parent, captions));
        log.add("changed", `A piece beside the text now follows paragraph ${Math.max(0, at) + 1}`, [el.id]);
      }
      out.push(...placed.flat());
      continue;
    }

    if (pieces.length >= 2) {
      const overlapping = pieces.some((a, i) => pieces.slice(i + 1).some((b) => intersects(a, b)));
      log.add("changed", overlapping ? "Overlapping pieces are now one after another" : "Side-by-side pieces are now one after another (left one first)", ids);
    }
    for (const el of pieces) out.push(...pieceBlocks(el, ctx, parent, captions));
  }
  return out;
}

/** A photo or video that absorbed a caption text box keeps that box's id, so its comments stay attached. */
const withAliases = (block, captionEl) => (captionEl ? { ...block, attrs: { ...block.attrs, aliasIds: [captionEl.id] } } : block);

/** The blocks for one flow piece (a section brings its own contents). */
function pieceBlocks(el, ctx, parent, captions) {
  const { log, anchorOf, childrenOf } = ctx;
  const remember = (blocks, anchorId = blocks[0]?.attrs?.id) => {
    if (anchorId) anchorOf.set(el.id, { anchor: anchorId, item: null, box: box(el), paint: ctx.paint(el) });
    return blocks;
  };
  const captionEl = captions.get(el.id);
  const caption = captionEl ? plainCaption(captionEl.html) : "";
  if (captionEl) {
    log.add("changed", "Text under a photo became its caption", [captionEl.id]);
    // The caption's own id stays findable for comments: it points at the photo.
    anchorOf.set(captionEl.id, { anchor: el.id, item: null, box: box(captionEl), paint: ctx.paint(captionEl), alias: true });
  }

  switch (el.kind) {
    case ELEMENT_KIND.TEXT: {
      const blocks = textBlocks(el, log);
      if (blocks.length === 0) log.add("lost", "Empty text box removed", [el.id]);
      return remember(blocks);
    }
    case ELEMENT_KIND.IMAGE:
      if (!el.src) log.add("info", "Empty photo slot kept (readers don't see it)", [el.id]);
      return remember([withAliases(photoBlock(el, { src: el.src, caption, parent, log }), captionEl)]);
    case ELEMENT_KIND.VIDEO:
      return remember([withAliases(videoBlock(el, el.url, caption), captionEl)]);
    case ELEMENT_KIND.VIEWFINDER:
      log.add("changed", "Camcorder frame removed; the clip is a plain video", [el.id]);
      return remember([videoBlock(el, el.url, plainCaption(el.html))]);
    case ELEMENT_KIND.POLAROID: {
      const text = plainCaption(el.html);
      if (el.rotation) log.add("changed", `Tilt (${el.rotation}°) removed from a polaroid`, [el.id]);
      if (el.mediaType === "video") {
        log.add("changed", "Polaroid with a clip became a plain video", [el.id]);
        return remember([videoBlock(el, el.mediaSrc, text)]);
      }
      log.add("info", "Polaroid shown as a photo in a print frame", [el.id]);
      return remember([photoBlock({ ...el, rotation: 0 }, { src: el.mediaSrc, caption: text, frame: "print", parent, log })]);
    }
    case ELEMENT_KIND.NOTE: {
      const content = [];
      if (el.mediaSrc) {
        if (el.mediaType === "video") {
          const video = videoBlock(el, el.mediaSrc);
          content.push({ ...video, attrs: { ...video.attrs, id: `${el.id}_media` } });
        } else {
          content.push(photoBlock({ ...el, rotation: 0 }, { id: `${el.id}_media`, src: el.mediaSrc, parent: { x: el.x, width: el.width }, log }));
        }
      }
      content.push(...textBlocks({ ...el, id: `${el.id}_text`, fontSize: 18 }, log, { label: "note" }));
      if (el.variant === "heart" || el.variant === "star") log.add("changed", `${el.variant === "heart" ? "Heart" : "Star"}-shaped note became a rounded box`, [el.id]);
      if (el.rotation) log.add("changed", `Tilt (${el.rotation}°) removed from a note`, [el.id]);
      if (el.tape) log.add("lost", "Tape strip on a note removed", [el.id]);
      if (content.length === 0) {
        log.add("lost", "Empty note removed", [el.id]);
        return [];
      }
      log.add("info", "Note became a highlight box", [el.id]);
      return remember([{ type: "highlightBox", attrs: { id: el.id, shape: "rounded", background: { color: el.paperColor ?? "#fef08a" }, border: null, padding: "md" }, content }]);
    }
    case ELEMENT_KIND.COLLAGE:
      return remember([{ type: "gallery", attrs: { id: el.id, origin: "collage", collage: el.collage } }]);
    case ELEMENT_KIND.AUDIO:
      return remember([{ type: "audio", attrs: { id: el.id, element: withoutPlacement(el) } }]);
    case ELEMENT_KIND.SECTION: {
      const kids = childrenOf(el.id);
      const inner = { x: el.x, width: el.width };
      const content = flowBlocks(kids, ctx, inner);
      const full = el.width >= SECTION_FULL * ctx.pageWidth;
      if (el.rotation) log.add("changed", `Tilt (${el.rotation}°) removed from a section box`, [el.id]);
      const background = { color: el.color ?? null, texture: el.texture && el.texture !== "clean" ? el.texture : null };
      if (full) {
        log.add("info", "Section box became a full-width section", [el.id]);
        return remember([{ type: "section", attrs: { id: el.id, background }, content }]);
      }
      log.add("changed", "Narrow section box became a highlight box across the text column", [el.id]);
      return remember([{ type: "highlightBox", attrs: { id: el.id, shape: (el.radius ?? 0) >= 10 ? "rounded" : "rect", background, border: null, padding: el.padding ?? "md" }, content }]);
    }
    default:
      log.add("lost", `A "${el.kind}" piece has no equivalent and was left out`, [el.id]);
      return [];
  }
}

// --- Canvas -------------------------------------------------------------------

/** Converts a classic canvas (stored JSON or doc) to a story. */
export function convertCanvas(rawCanvas) {
  const canvas = importCanvasLayout(rawCanvas);
  if (!canvas) return { story: createEmptyStory(), changes: [] };
  const log = createLog();
  const pageWidth = canvas.size?.width ?? DEFAULT_CANVAS_SIZE.width;
  const elements = canvas.elements;
  const byId = new Map(elements.map((el) => [el.id, el]));
  const painted = paintOrder(elements);
  const paintIndex = new Map(painted.map((el, i) => [el.id, i]));

  // A piece is a decoration if it's decorative by kind, or laid on top of a
  // photo, collage, polaroid or note (a caption overlay, a sticker on a print).
  const hostOf = (el) => byId.get(el.attachedTo) ?? null;
  const isDecoration = (el) => DECORATION_KINDS.has(el.kind) || (hostOf(el) && hostOf(el).kind !== ELEMENT_KIND.SECTION && el.kind !== ELEMENT_KIND.SECTION);
  const flowParent = (el) => (hostOf(el)?.kind === ELEMENT_KIND.SECTION ? el.attachedTo : null);
  const childrenOf = (id) => elements.filter((el) => !isDecoration(el) && flowParent(el) === id);

  const ctx = { log, anchorOf: new Map(), childrenOf, pageWidth, paint: (el) => paintIndex.get(el.id) ?? 0 };
  const content = flowBlocks(childrenOf(null), ctx, { x: 0, width: pageWidth });

  // Decorations, bottom to top exactly as the classic page painted them.
  const decorations = [];
  const textBoxes = elements.filter((el) => !isDecoration(el) && el.kind === ELEMENT_KIND.TEXT).map(box);
  const anchorFor = (el) => {
    // On a host: that host's block (a host that is itself a decoration lends its own anchor).
    for (let host = hostOf(el), guard = 0; host && guard < elements.length; host = hostOf(host), guard++) {
      const a = ctx.anchorOf.get(host.id);
      if (a) return a;
    }
    // Otherwise the block it sits on, else the nearest one above or below.
    const c = { x: el.x + el.width / 2, y: el.y + el.height / 2 };
    const candidates = [...ctx.anchorOf.values()].filter((a) => !a.alias);
    const inside = candidates.filter((a) => c.x >= a.box.x && c.x <= a.box.x + a.box.width && c.y >= a.box.y && c.y <= a.box.y + a.box.height);
    if (inside.length) return inside.sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0];
    const dist = (a) => Math.max(0, a.box.y - c.y, c.y - (a.box.y + a.box.height));
    return candidates.sort((a, b) => dist(a) - dist(b) || a.paint - b.paint)[0] ?? null;
  };

  for (const el of painted) {
    if (!isDecoration(el)) continue;
    const a = anchorFor(el);
    if (!a) {
      log.add("lost", "Decoration on a page with no text or photos removed", [el.id]);
      continue;
    }
    const ref = a.box;
    const element = withoutPlacement(el);
    decorations.push({
      id: el.id,
      anchor: a.anchor,
      item: a.item ?? null,
      plane: paintIndex.get(el.id) > a.paint ? "front" : "behind",
      x: round3((el.x - ref.x) / Math.max(1, ref.width)),
      y: round3((el.y - ref.y) / Math.max(1, ref.height)),
      w: round3(el.width / Math.max(1, ref.width)),
      aspect: round3(el.height / Math.max(1, el.width)),
      rotation: el.rotation ?? 0,
      element,
    });
    if (el.kind === ELEMENT_KIND.TEXT) log.add("info", "Text laid over a photo kept as a decoration", [el.id]);
    const covers = textBoxes.some((t) => overlapArea(t, box(el)) > 0.1 * el.width * el.height);
    if (covers) log.add("info", "Decoration overlaps text, so it is hidden on phones", [el.id]);
  }

  // Page colour and paper.
  const paper = canvas.theme?.paper ?? {};
  const style = paper.style ?? "clean";
  const color = (paper.color ?? findPaperStyle(style).color).toLowerCase();
  const page = { color: style === "clean" && color === "#ffffff" ? null : color, texture: style === "clean" || style === "colored" ? null : style };
  if (page.texture) log.add("info", `${findPaperStyle(style).label} paper kept as the page texture`);
  else if (page.color) log.add("info", `Page colour ${page.color} kept`);

  return { story: { version: STORY_VERSION, page, doc: { type: "doc", content }, decorations }, changes: log.items };
}

// --- Older block list ---------------------------------------------------------

const VARIANT_TEXT = { h1: { fontSize: 36 }, h2: { fontSize: 26 }, quote: { fontSize: 22, fontStyle: "italic" }, paragraph: { fontSize: 18 } };

/** Converts the pre-canvas block list (lib/blocks.js) to a story; ids stay the block ids. */
export function convertBlocks(blocks = []) {
  const log = createLog();
  const content = [];
  const parent = { x: 0, width: 100 };
  for (const block of blocks ?? []) {
    if (!block) continue;
    if (block.kind === BLOCK_KIND.TEXT || block.kind === BLOCK_KIND.TEXTBOX) {
      const style = VARIANT_TEXT[block.variant] ?? VARIANT_TEXT.paragraph;
      const out = textBlocks({ id: block.id, html: block.html, fontFamily: "sans", fontWeight: block.variant?.startsWith("h") ? 700 : 400, ...style }, log);
      if (block.kind === BLOCK_KIND.TEXTBOX && (block.width ?? 100) < 100) log.add("changed", "Narrow text box now spans the text column", [block.id]);
      if (out.length === 0) log.add("lost", "Empty text removed", [block.id]);
      content.push(...out);
    } else if (block.kind === BLOCK_KIND.IMAGE && block.src) {
      const width = Number.isFinite(block.width) ? Math.min(100, Math.max(25, block.width)) : 100;
      const photo = photoBlock({ id: block.id, x: (100 - width) / 2, width, height: width * 0.6, rotation: 0 }, { src: block.src, caption: block.caption ?? "", parent, log });
      content.push({ ...photo, attrs: { ...photo.attrs, legacyBlockId: block.id } });
    } else if (block.kind === BLOCK_KIND.VIDEO && block.url) {
      content.push({ type: "video", attrs: { id: block.id, url: block.url, startSec: null, endSec: null, caption: "", legacyBlockId: block.id } });
    } else {
      log.add("lost", `An empty or unknown "${block.kind}" block was left out`, [block.id]);
    }
  }
  return { story: { ...createEmptyStory(), doc: { type: "doc", content } }, changes: log.items };
}

/**
 * The story a post shows: its saved story, else its classic canvas or block
 * list converted. `source` says which.
 * @returns {{ story: object, changes: object[], source: "story"|"canvas"|"blocks"|"empty" }}
 */
export function storyForBlog(blog) {
  if (isStory(blog?.story)) return { story: blog.story, changes: [], source: "story" };
  if (importCanvasLayout(blog?.canvas)) return { ...convertCanvas(blog.canvas), source: "canvas" };
  if ((blog?.blocks ?? []).length > 0) return { ...convertBlocks(blog.blocks), source: "blocks" };
  return { story: createEmptyStory(), changes: [], source: "empty" };
}
