// What the rest of the app reads out of a post's content, for every format:
// the story (lib/story/storyFormat.js) when the post has one, else the
// classic canvas. For a post without a story, every function here returns
// exactly what the code that predates the story format returned.
//
//   storyToBlocks      the derived `blocks` list saved with a post (Gallery
//                      media, search, excerpts read it)
//   postPhotoSources   every photo URL in a post, with its metadata (photo map)
//   postMediaPoints    GPS points of a post's photos and clips (place matching)

import { BLOCK_KIND } from "../blocks";
import { ELEMENT_KIND } from "../canvasElements";
import { hasCoords } from "../geo";
import { mediaSourceOf, mediaTypeOf, readMediaMeta } from "../mediaMeta";
import { isStory, walkBlocks } from "./storyFormat";

const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const MARK_TAGS = { bold: "b", italic: "i", underline: "u" };

/** Inline story content as simple HTML (b, i, u, a, br), escaped. */
export function inlineToHtml(content = []) {
  return content
    .map((node) => {
      if (node.type === "hardBreak") return "<br>";
      if (node.type !== "text") return "";
      let html = escapeHtml(node.text ?? "");
      for (const mark of node.marks ?? []) {
        if (MARK_TAGS[mark.type]) html = `<${MARK_TAGS[mark.type]}>${html}</${MARK_TAGS[mark.type]}>`;
        else if (mark.type === "link" && /^(https?:|mailto:)/i.test(mark.attrs?.href ?? "")) html = `<a href="${escapeHtml(mark.attrs.href)}">${html}</a>`;
      }
      return html;
    })
    .join("");
}

/** Photo or clip a decoration shows (a filled frame sticker), as { src, type, meta }. */
function decorationMedia(deco) {
  const el = deco.element ?? {};
  const src = mediaSourceOf(el);
  return src ? { src, type: mediaTypeOf(el), meta: readMediaMeta({ ...el, kind: el.kind }) } : null;
}

const TEXT_VARIANT = { 1: "h1", 2: "h2", 3: "h2" };

/**
 * The derived block list for a story, in reading order. Converted photos keep
 * the block id the classic canvas gave them (`legacyBlockId`), so a Gallery
 * item's id doesn't change when its post is converted. A decoration's photo
 * follows the block it's placed on.
 */
export function storyToBlocks(story) {
  if (!isStory(story)) return [];
  const decosByAnchor = new Map();
  for (const deco of story.decorations ?? []) {
    if (!decosByAnchor.has(deco.anchor)) decosByAnchor.set(deco.anchor, []);
    decosByAnchor.get(deco.anchor).push(deco);
  }
  const blocks = [];
  const emitDecorations = (anchorId) => {
    for (const deco of decosByAnchor.get(anchorId) ?? []) {
      const media = decorationMedia(deco);
      if (media?.type === "image") blocks.push({ id: `${deco.id}_img`, kind: BLOCK_KIND.IMAGE, src: media.src, caption: "", width: 100 });
      if (media?.type === "video") blocks.push({ id: `${deco.id}_vid`, kind: BLOCK_KIND.VIDEO, url: media.src, width: 100 });
    }
  };

  for (const { node, parents } of walkBlocks(story.doc)) {
    const a = node.attrs ?? {};
    const inList = parents.some((p) => p.type === "listItem");
    const inQuote = parents.some((p) => p.type === "blockquote");
    switch (node.type) {
      case "paragraph":
      case "heading": {
        const html = inlineToHtml(node.content);
        if (html) {
          const variant = node.type === "heading" ? TEXT_VARIANT[a.level] ?? "h2" : inQuote ? "quote" : "paragraph";
          blocks.push({ id: a.id ?? `${parents.at(-1)?.attrs?.id ?? "p"}_${blocks.length}`, kind: BLOCK_KIND.TEXT, variant, html: inList ? `• ${html}` : html, placeholder: "" });
        }
        break;
      }
      case "photo":
        if (a.src) blocks.push({ id: a.legacyBlockId ?? `${a.id}_img`, kind: BLOCK_KIND.IMAGE, src: a.src, caption: a.caption ?? "", width: 100 });
        break;
      case "gallery":
        for (const item of a.collage?.items ?? []) {
          if (item.src) blocks.push({ id: item.legacyBlockId ?? `${a.id}_${item.id}`, kind: BLOCK_KIND.IMAGE, src: item.src, caption: item.caption ?? "", width: 100 });
        }
        break;
      case "video":
        if (a.url) blocks.push({ id: a.legacyBlockId ?? `${a.id}_vid`, kind: BLOCK_KIND.VIDEO, url: a.url, width: 100 });
        break;
      default:
        break;
    }
    if (a.id) emitDecorations(a.id);
  }
  return blocks;
}

/** Photos of a story with their metadata, in reading order (decoration photos after their block). */
function storyPhotoSources(story) {
  const decosByAnchor = new Map();
  for (const deco of story.decorations ?? []) {
    if (!decosByAnchor.has(deco.anchor)) decosByAnchor.set(deco.anchor, []);
    decosByAnchor.get(deco.anchor).push(deco);
  }
  const found = [];
  for (const { node } of walkBlocks(story.doc)) {
    const a = node.attrs ?? {};
    if (node.type === "photo" && a.src) found.push({ src: a.src, meta: a.mediaMeta?.src === a.src ? a.mediaMeta : null });
    if (node.type === "gallery") for (const item of a.collage?.items ?? []) if (item.src) found.push({ src: item.src, meta: item.mediaMeta?.src === item.src ? item.mediaMeta : null });
    for (const deco of decosByAnchor.get(a.id) ?? []) {
      const media = decorationMedia(deco);
      if (media?.type === "image") found.push({ src: media.src, meta: media.meta });
    }
  }
  return found;
}

/** The classic canvas's photos, exactly as the photo map has always read them. */
function canvasPhotoSources(canvas) {
  const found = [];
  for (const el of canvas?.elements ?? []) {
    if (el?.kind === ELEMENT_KIND.COLLAGE) {
      for (const item of el.collage?.items ?? []) found.push({ src: item?.src, meta: null });
    } else if (mediaTypeOf(el) === "image") {
      found.push({ src: mediaSourceOf(el), meta: readMediaMeta(el) });
    }
  }
  return found;
}

/**
 * Every photo source in a post, in the order the photo map takes them: cover,
 * the derived block list, then the story (or classic canvas) with metadata.
 * Callers filter for real URLs and drop repeats.
 */
export function postPhotoSources(post) {
  const found = [{ src: post.coverImage, meta: null }];
  for (const block of post.blocks ?? []) if (block?.kind === BLOCK_KIND.IMAGE) found.push({ src: block.src, meta: null });
  found.push(...(isStory(post.story) ? storyPhotoSources(post.story) : canvasPhotoSources(post.canvas)));
  return found;
}

/** GPS points of the photos and clips in a post (story first, else classic canvas). */
export function postMediaPoints(blog) {
  const points = [];
  const add = (meta) => {
    if (hasCoords(meta)) points.push({ lat: meta.lat, lng: meta.lng });
  };
  if (isStory(blog.story)) {
    const decosByAnchor = new Map();
    for (const deco of blog.story.decorations ?? []) {
      if (!decosByAnchor.has(deco.anchor)) decosByAnchor.set(deco.anchor, []);
      decosByAnchor.get(deco.anchor).push(deco);
    }
    for (const { node } of walkBlocks(blog.story.doc)) {
      const a = node.attrs ?? {};
      const src = node.type === "video" ? a.url : a.src;
      if ((node.type === "photo" || node.type === "video") && a.mediaMeta?.src === src) add(a.mediaMeta);
      if (node.type === "gallery") for (const item of a.collage?.items ?? []) if (item.mediaMeta?.src === item.src) add(item.mediaMeta);
      for (const deco of decosByAnchor.get(a.id) ?? []) add(decorationMedia(deco)?.meta);
    }
    return points;
  }
  for (const element of blog.canvas?.elements ?? []) add(readMediaMeta(element));
  return points;
}
