// Checks that converting a classic story to the story format keeps what the
// rest of the app depends on. Each check runs the app's own code (Gallery
// media, photo map points) on the post as stored today and as it would be
// stored once converted, and compares the two.
//
//   comments  every classic piece id is still in the story, unless the
//             conversion lists it as lost; ids with comments or reactions
//             must survive on something readers can comment on (not a decoration)
//   gallery   the Gallery shows the same photos and videos (same ids, URLs)
//   photoMap  the photo map shows the same points (URL, place, date)
//   layers    decorations keep their classic bottom-to-top order
//   words     no words are lost

import { importCanvasLayout } from "../canvasLayout";
import { ELEMENT_KIND } from "../canvasElements";
import { paintOrder } from "../canvasGroups";
import { collectMedia } from "../media";
import { sitePhotoPoints } from "../sitePhotos";
import { htmlPlainText } from "./htmlToBlocks";
import { commentableIds, inlineText, storyIds, walkBlocks } from "./storyFormat";
import { storyToBlocks } from "./storyMedia";

const DECORATION_KINDS = new Set([ELEMENT_KIND.STICKER, ELEMENT_KIND.DECOR, ELEMENT_KIND.DRAWING, ELEMENT_KIND.FRAME_STICKER]);

/** The post as stored after a conversion: the story, a block list derived from it, the classic canvas kept. */
export function convertedRecord(blog, story) {
  return { ...blog, story, blocks: storyToBlocks(story) };
}

// Gallery and photo map only show published posts; drafts are checked as if published.
const asPublished = (blog) => ({ ...blog, status: "published" });

function words(text) {
  return (text ?? "")
    .toLowerCase()
    .split(/[\s\u200b\ufeff]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
}

/** Words missing from `after` that were in `before`, counting repeats. */
function missingWords(before, after) {
  const counts = new Map();
  for (const w of after) counts.set(w, (counts.get(w) ?? 0) + 1);
  const missing = [];
  for (const w of before) {
    const n = counts.get(w) ?? 0;
    if (n > 0) counts.set(w, n - 1);
    else missing.push(w);
  }
  return missing;
}

function classicWords(blog) {
  const canvas = importCanvasLayout(blog.canvas);
  if (canvas) return canvas.elements.flatMap((el) => words(htmlPlainText(el.html)));
  return (blog.blocks ?? []).flatMap((b) => [...words(htmlPlainText(b.html)), ...words(b.caption)]);
}

function storyWords(story) {
  const out = [];
  for (const { node } of walkBlocks(story.doc)) {
    if (node.type === "paragraph" || node.type === "heading") out.push(...words(inlineText(node)));
    if (node.attrs?.caption) out.push(...words(node.attrs.caption));
    if (node.type === "gallery") for (const item of node.attrs.collage?.items ?? []) out.push(...words(item.caption));
  }
  for (const deco of story.decorations ?? []) out.push(...words(htmlPlainText(deco.element?.html)));
  return out;
}

function classicIds(blog) {
  const canvas = importCanvasLayout(blog.canvas);
  if (canvas) return canvas.elements.map((el) => el.id);
  return (blog.blocks ?? []).map((b) => b?.id).filter(Boolean);
}

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
const sameOrder = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * @param {object} blog the stored post (or template), classic format
 * @param {{ story: object, changes: object[] }} conversion convertCanvas/storyForBlog result
 * @param {{ threadIds?: Iterable<string> }} [options] section ids that have comments or reactions
 * @returns {{ ok: boolean, checks: { key: string, label: string, ok: boolean, detail: string }[] }}
 */
export function checkConversion(blog, conversion, { threadIds = [] } = {}) {
  const { story, changes } = conversion;
  const after = convertedRecord(blog, story);
  const checks = [];

  // Comment threads.
  const kept = storyIds(story);
  const listedLost = new Set(changes.filter((c) => c.severity === "lost").flatMap((c) => c.ids));
  const ids = classicIds(blog);
  const unlisted = ids.filter((id) => !kept.has(id) && !listedLost.has(id));
  const threaded = [...new Set(threadIds)].filter((id) => ids.includes(id));
  // A thread must land somewhere a reader can open it: not on a decoration.
  const commentable = commentableIds(story);
  const orphanedThreads = threaded.filter((id) => !commentable.has(id));
  checks.push({
    key: "comments",
    label: "Comment threads",
    ok: unlisted.length === 0 && orphanedThreads.length === 0,
    detail:
      orphanedThreads.length > 0
        ? `${plural(orphanedThreads.length, "piece")} with comments would lose them: ${orphanedThreads.join(", ")}`
        : unlisted.length > 0
        ? `${plural(unlisted.length, "piece id")} missing without explanation: ${unlisted.join(", ")}`
        : threaded.length > 0
        ? `All ${plural(threaded.length, "piece")} with comments keep their id`
        : `All ${plural(ids.length - listedLost.size, "piece id")} kept (no comments yet)`,
  });

  // Gallery.
  const galleryKey = (m) => `${m.id}|${m.type}|${m.url}`;
  const gBefore = collectMedia([], [asPublished(blog)]).map(galleryKey);
  const gAfter = collectMedia([], [asPublished(after)]).map(galleryKey);
  const gOk = sameSet(gBefore, gAfter);
  checks.push({
    key: "gallery",
    label: "Gallery",
    ok: gOk,
    detail: !gOk
      ? `Before ${gBefore.length}, after ${gAfter.length}. Missing: ${gBefore.filter((k) => !gAfter.includes(k)).map((k) => k.split("|")[0]).join(", ") || "none"}; new: ${gAfter.filter((k) => !gBefore.includes(k)).map((k) => k.split("|")[0]).join(", ") || "none"}`
      : sameOrder(gBefore, gAfter)
      ? `Same ${plural(gBefore.length, "item")}, same order`
      : `Same ${plural(gBefore.length, "item")}; their order in this story changes`,
  });

  // Photo map.
  const pointKey = (p) => `${p.imageUrl}|${p.lat}|${p.lng}|${p.takenAt}|${p.placeName}`;
  const pBefore = sitePhotoPoints({ blogs: [asPublished(blog)] });
  const pAfter = sitePhotoPoints({ blogs: [asPublished(after)] });
  const kb = pBefore.map(pointKey);
  const ka = pAfter.map(pointKey);
  const pOk = sameSet(kb, ka);
  checks.push({
    key: "photoMap",
    label: "Photo map",
    ok: pOk,
    detail: !pOk
      ? `Before ${kb.length}, after ${ka.length} points; ${kb.filter((k) => !ka.includes(k)).length} would move or disappear`
      : sameOrder(kb, ka)
      ? `Same ${plural(kb.length, "point")}`
      : `Same ${plural(kb.length, "point")} (their numbering within this story changes; nothing stores it)`,
  });

  // Decoration layer order.
  const canvas = importCanvasLayout(blog.canvas);
  const decoIds = new Set((story.decorations ?? []).map((d) => d.id));
  const classicOrder = canvas ? paintOrder(canvas.elements).map((el) => el.id).filter((id) => decoIds.has(id)) : [];
  const storyOrder = (story.decorations ?? []).map((d) => d.id);
  const decoKinds = canvas ? canvas.elements.filter((el) => DECORATION_KINDS.has(el.kind)).length : 0;
  checks.push({
    key: "layers",
    label: "Decoration layers",
    ok: sameOrder(classicOrder, storyOrder),
    detail: storyOrder.length === 0 ? (decoKinds ? "Decorations listed as lost" : "No decorations") : sameOrder(classicOrder, storyOrder) ? `${plural(storyOrder.length, "decoration")} in the same order` : "Order differs from the classic page",
  });

  // Words.
  const missing = missingWords(classicWords(blog), storyWords(story));
  checks.push({
    key: "words",
    label: "Words",
    ok: missing.length === 0,
    detail: missing.length === 0 ? "No words lost" : `${plural(missing.length, "word")} missing: ${missing.slice(0, 12).join(", ")}${missing.length > 12 ? "…" : ""}`,
  });

  return { ok: checks.every((c) => c.ok), checks };
}

/** The "lost or changed" list grouped by wording, most serious first. */
export function groupChanges(changes) {
  const order = { lost: 0, changed: 1, info: 2 };
  const groups = new Map();
  for (const c of changes) {
    const key = `${c.severity}|${c.text}`;
    if (!groups.has(key)) groups.set(key, { severity: c.severity, text: c.text, count: 0, ids: [] });
    const g = groups.get(key);
    g.count += 1;
    g.ids.push(...c.ids);
  }
  return [...groups.values()].sort((a, b) => order[a.severity] - order[b.severity]);
}
