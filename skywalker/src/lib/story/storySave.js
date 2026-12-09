// What the story editor writes. Pure functions; the editor passes the result
// to blogStore.upsertBlog, which merges it into the stored post.
//
// Data safety:
// - A save never sends `canvas`, so the classic page stays in the record
//   untouched as the backup of a story converted from it.
// - The first save in the new format stamps `storyConvertedAt` (the 30-day
//   minimum before any classic data may be removed counts from it).
// - "Restore classic layout" removes `story` and keeps it as `storyBackup`, so
//   the restore can itself be undone.
// - The derived `blocks` list is rewritten from whichever layout is current,
//   so the Gallery and search keep reading the right photos and words.

import { canvasToBlocks } from "../canvasConvert";
import { importCanvasLayout } from "../canvasLayout";
import { STORY_VERSION, isStory } from "./storyFormat";
import { storyToBlocks } from "./storyMedia";

export const UNTITLED = "Untitled Blog Post";

const TRANSIENT_ATTRS = new Set(["uploading"]);

function cleanMarks(marks) {
  const out = (marks ?? [])
    .filter((m) => m?.type)
    .map((m) => (m.type === "link" ? { type: "link", attrs: { href: m.attrs?.href ?? "" } } : { type: m.type }));
  return out.length ? out : undefined;
}

function cleanNode(node) {
  if (node.type === "text") {
    const marks = cleanMarks(node.marks);
    return marks ? { type: "text", text: node.text, marks } : { type: "text", text: node.text };
  }
  const out = { type: node.type };
  if (node.attrs) {
    const attrs = {};
    for (const [key, value] of Object.entries(node.attrs)) if (!TRANSIENT_ATTRS.has(key)) attrs[key] = value;
    // A photo still uploading has only a local preview address: never save that.
    if (node.type === "photo" && typeof attrs.src === "string" && attrs.src.startsWith("blob:")) attrs.src = "";
    if (node.type === "gallery" && attrs.collage?.items) {
      attrs.collage = {
        ...attrs.collage,
        items: attrs.collage.items
          .filter((item) => !(typeof item.src === "string" && item.src.startsWith("blob:")))
          .map((item) => {
            const rest = { ...item };
            delete rest.uploading;
            return rest;
          }),
      };
    }
    out.attrs = attrs;
  }
  if (node.content) out.content = node.content.map(cleanNode);
  return out;
}

const isEmptyParagraph = (node) => node?.type === "paragraph" && !(node.content ?? []).length;

/** The editor's JSON as a story doc: link marks reduced to their address, upload state dropped, trailing blank lines removed. */
export function cleanEditorDoc(json) {
  const content = (json?.content ?? []).map(cleanNode);
  while (content.length && isEmptyParagraph(content.at(-1))) content.pop();
  return { type: "doc", content };
}

/** The editor's document for a story: its blocks, with the page and decorations as document attributes. */
export function editorDocFromStory(story) {
  return {
    type: "doc",
    attrs: { page: story?.page ?? { color: null, texture: null }, decorations: story?.decorations ?? [] },
    content: story?.doc?.content ?? [],
  };
}

/** The story to save: the edited blocks, page and decorations (`base` fills in what the editor doesn't hold). */
export function storyFromEditor(base, docJson) {
  return {
    version: STORY_VERSION,
    page: docJson?.attrs?.page ?? base?.page ?? { color: null, texture: null },
    doc: cleanEditorDoc(docJson),
    decorations: docJson?.attrs?.decorations ?? base?.decorations ?? [],
  };
}

/**
 * The fields a story-editor save sends. `prev` is the stored post (null for a
 * new one); `status` changes only when given (Publish).
 */
export function storySavePayload(prev, { title, story, status }, now = new Date().toISOString()) {
  const payload = {
    title: title.trim() || UNTITLED,
    story,
    blocks: storyToBlocks(story),
    storySavedAt: now,
  };
  if (prev?.id) payload.id = prev.id;
  if (status) payload.status = status;
  if (prev && !isStory(prev.story) && importCanvasLayout(prev.canvas)) payload.storyConvertedAt = prev.storyConvertedAt ?? now;
  return payload;
}

/** Whether a post saved in the new format still has its classic page to go back to. */
export function canRestoreClassic(blog) {
  return isStory(blog?.story) && Boolean(importCanvasLayout(blog?.canvas));
}

/** The fields that put a post back on its classic page, keeping the new-format version as a backup. */
export function restoreClassicPayload(blog, now = new Date().toISOString()) {
  if (!canRestoreClassic(blog)) throw new Error("This story has no classic page to go back to.");
  return {
    id: blog.id,
    story: null,
    storyBackup: blog.story,
    storyBackupAt: now,
    blocks: canvasToBlocks(importCanvasLayout(blog.canvas)),
  };
}
