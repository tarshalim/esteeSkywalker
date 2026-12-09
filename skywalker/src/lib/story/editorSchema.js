// The story editor's content model (Tiptap / ProseMirror), matching the story
// format (lib/story/storyFormat.js) node for node and attribute for attribute,
// so a story opened in the editor and saved again keeps everything. No React
// here: the editor adds its node views on top (components/StoryEditor), and
// tests build the schema from this list alone.
//
// Every extension used is MIT-licensed Tiptap open source.

import { Extension, Node } from "@tiptap/core";
import { Document } from "@tiptap/extension-document";
import StarterKit from "@tiptap/starter-kit";
import { TextAlign } from "@tiptap/extension-text-align";
import { UniqueID } from "@tiptap/extension-unique-id";
import { findFont } from "../canvasFonts";
import { backgroundCssText } from "./backgrounds";

/** Block types that carry a stable `id` (comment threads, decorations and layers hang on it). */
export const ID_TYPES = ["paragraph", "heading", "blockquote", "bulletList", "orderedList", "horizontalRule", "photo", "gallery", "video", "audio", "section", "highlightBox", "map"];

export const SAFE_LINK = /^(https?:|mailto:)/i;

// Attributes stored as JSON on a data attribute, so copy and paste inside the
// editor keeps every field of a photo, gallery, section…
const dataAttrs = (name, node) => ({ "data-story-node": name, "data-attrs": JSON.stringify(node.attrs) });
const parseAttrs = (el) => {
  try {
    return JSON.parse(el.getAttribute("data-attrs") || "{}");
  } catch {
    return {};
  }
};
const declare = (names) => Object.fromEntries(names.map((n) => [n, { default: null, rendered: false }]));

/** A photo, gallery, video, map or audio block: one piece, selected and moved as a whole. */
function mediaNode(name, attrs) {
  return Node.create({
    name,
    group: "block",
    atom: true,
    draggable: true,
    selectable: true,
    addAttributes: () => declare(attrs),
    parseHTML: () => [{ tag: `div[data-story-node="${name}"]`, getAttrs: parseAttrs }],
    renderHTML: ({ node }) => ["div", dataAttrs(name, node)],
  });
}

export const PHOTO_ATTRS = ["src", "alt", "caption", "size", "align", "aspect", "frame", "mediaMeta", "legacyBlockId", "aliasIds", "uploading"];
export const Photo = mediaNode("photo", PHOTO_ATTRS);
export const Gallery = mediaNode("gallery", ["origin", "collage"]);
export const Video = mediaNode("video", ["url", "startSec", "endSec", "caption", "mediaMeta", "legacyBlockId", "aliasIds", "uploading"]);
export const Audio = mediaNode("audio", ["element"]);
export const MapBlock = mediaNode("map", ["place", "caption"]);

/** A block that holds other blocks under a background: a full-width section, or a highlight box in the column. */
function containerNode(name, attrs, className) {
  return Node.create({
    name,
    group: "block",
    content: "block+",
    defining: true,
    isolating: false,
    draggable: true,
    addAttributes: () => declare(attrs),
    parseHTML: () => [{ tag: `div[data-story-node="${name}"]`, getAttrs: parseAttrs }],
    renderHTML: ({ node }) => ["div", { ...dataAttrs(name, node), class: className(node.attrs), style: backgroundCssText(node.attrs.background) }, 0],
  });
}

export const Section = containerNode("section", ["background"], () => "story-section story-editor-section");
export const CONTAINER_NODES = ["section", "highlightBox"];
export const HighlightBox = containerNode(
  "highlightBox",
  ["shape", "background", "border", "padding"],
  (a) => `story-highlight story-shape-${a.shape ?? "rounded"} story-pad-${a.padding ?? "md"}`
);

/**
 * The document carries the story's page (colour, texture) and decorations as
 * its own attributes, so changing them is an editor step like any other:
 * Ctrl+Z undoes a page colour or a layer change too.
 */
export const StoryDocument = Document.extend({
  addAttributes: () => ({
    page: { default: null, rendered: false },
    decorations: { default: null, rendered: false },
  }),
});

/** Heading font (the template typefaces, kept as heading styles). */
const HeadingFont = Extension.create({
  name: "headingFont",
  addGlobalAttributes: () => [
    {
      types: ["heading"],
      attributes: {
        font: {
          default: null,
          parseHTML: (el) => el.getAttribute("data-font"),
          renderHTML: (a) => (a.font ? { "data-font": a.font, style: `font-family:${findFont(a.font).family}` } : {}),
        },
      },
    },
  ],
});

export const MEDIA_NODES = [Photo, Gallery, Video, Audio, MapBlock];

/**
 * The extension list for the story schema. `mediaNodes` replaces the plain
 * media nodes with the editor's versions (same schema, plus node views);
 * `extra` adds editor-only pieces (the "/" menu, placeholder) that don't
 * change the schema.
 */
export function storyExtensions({ mediaNodes = MEDIA_NODES, containerNodes = null, extra = [] } = {}) {
  return [
    StoryDocument,
    StarterKit.configure({
      document: false,
      code: false,
      codeBlock: false,
      strike: false,
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        defaultProtocol: "https",
        isAllowedUri: (url) => SAFE_LINK.test(url),
        HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" },
      },
    }),
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    UniqueID.configure({ types: ID_TYPES, attributeName: "id" }),
    HeadingFont,
    ...mediaNodes,
    ...(containerNodes ?? [Section, HighlightBox]),
    ...extra,
  ];
}
