// The story format (version 3): a flowing document instead of the classic
// free-positioned canvas (lib/canvasLayout.js). Stored with a post as
// `blog.story`; the classic `blog.canvas` stays in the record untouched, as
// the backup "Restore classic layout" goes back to.
//
// {
//   version: 3,
//   page: { color: null | "#rrggbb", texture: null | paper style id },
//   doc: { type: "doc", content: [block, …] },        // ProseMirror/Tiptap JSON
//   decorations: [decoration, …],                     // bottom-to-top layer order
// }
//
// `page.color` null is the default page, which follows the app theme; a
// chosen colour stays as chosen. Textures are the paper styles of
// lib/paperStyles.js.
//
// Blocks (every block carries `attrs.id`; ids converted from a classic
// canvas are the canvas element ids, so comment threads stay attached):
//   paragraph   { id, textAlign }                       inline content
//   heading     { id, level 1–3, textAlign, font }      inline content; font is a
//                                                       canvasFonts id or null
//   blockquote  { id }                                  paragraphs
//   bulletList / orderedList { id } → listItem → paragraphs
//   horizontalRule { id }
//   photo       { id, src, alt, caption, size, align, aspect, frame, mediaMeta, legacyBlockId, aliasIds }
//               aliasIds: ids of classic pieces merged into this one (a caption text box)
//   gallery     { id, origin, collage }                 collage: lib/collage.js shape;
//                                                       items may carry mediaMeta/legacyBlockId
//   video       { id, url, startSec, endSec, caption, legacyBlockId }
//   audio       { id, element }                         the classic audio element's fields
//   section     { id, background }                      blocks; full width
//   highlightBox { id, shape, background, border, padding }  blocks; inside the column
//
// Inline: text (marks bold, italic, underline, link{href}) and hardBreak.
//
// A decoration sits on the page above or below the story's text and photos
// (`plane`), placed relative to one block (`anchor`, and `item` for one
// photo of a gallery), so it moves and scales with that block:
//   { id, anchor, item, plane: "front"|"behind", x, y, w, aspect, rotation, element }
// x, y, w are fractions of the anchor's box (x/y of its top-left corner);
// `aspect` is height/width; `element` is the classic element it renders as.

export const STORY_VERSION = 3;

export const PHOTO_SIZES = ["small", "medium", "column", "wide", "full"];
export const ALIGNS = ["left", "center", "right"];

export function createEmptyStory() {
  return {
    version: STORY_VERSION,
    page: { color: null, texture: null },
    doc: { type: "doc", content: [] },
    decorations: [],
  };
}

/** True for a stored story this code understands. */
export function isStory(value) {
  return Boolean(value && typeof value === "object" && value.version === STORY_VERSION && value.doc?.type === "doc" && Array.isArray(value.doc.content));
}

/** Node types whose content is other blocks. */
const CONTAINERS = new Set(["section", "highlightBox", "blockquote", "bulletList", "orderedList", "listItem"]);

/**
 * Every block in document order, containers before their contents, with the
 * chain of containers it sits in.
 * @returns {{ node: object, parents: object[] }[]}
 */
export function walkBlocks(doc) {
  const out = [];
  const visit = (nodes, parents) => {
    for (const node of nodes ?? []) {
      if (!node || node.type === "text" || node.type === "hardBreak") continue;
      out.push({ node, parents });
      if (CONTAINERS.has(node.type)) visit(node.content, [...parents, node]);
    }
  };
  visit(doc?.content, []);
  return out;
}

/** Plain text of a block's inline content (hard breaks as spaces). */
export function inlineText(node) {
  let text = "";
  for (const child of node?.content ?? []) {
    if (child.type === "text") text += child.text ?? "";
    else if (child.type === "hardBreak") text += " ";
    else text += inlineText(child);
  }
  return text;
}

/**
 * Ids a reader can comment on in the story view: blocks, gallery photos and
 * the ids a block took over (`aliasIds`). Decorations aren't commentable.
 */
export function commentableIds(story) {
  const ids = storyIds(story);
  for (const deco of story?.decorations ?? []) ids.delete(deco.id);
  return ids;
}

/** Every id used in a story: blocks, gallery photos and decorations. */
export function storyIds(story) {
  const ids = new Set();
  for (const { node } of walkBlocks(story?.doc)) {
    if (node.attrs?.id) ids.add(node.attrs.id);
    for (const alias of node.attrs?.aliasIds ?? []) ids.add(alias);
    if (node.type === "gallery") for (const item of node.attrs?.collage?.items ?? []) if (item.id) ids.add(item.id);
  }
  for (const deco of story?.decorations ?? []) ids.add(deco.id);
  return ids;
}
