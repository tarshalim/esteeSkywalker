// Editor operations on whole blocks, by block id. ProseMirror-level and free
// of React, so they work the same from a toolbar button, a keyboard shortcut
// or a finished upload, and can be tested without a browser.

import { NodeSelection } from "@tiptap/pm/state";

/** The position and node of the block with `id`, or null. */
export function findBlock(doc, id) {
  let found = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs?.id === id) {
      found = { node, pos };
      return false;
    }
    return true;
  });
  return found;
}

/**
 * Transaction moving the block at `pos` one place up (dir -1) or down (+1)
 * among its siblings, keeping it selected; null at either end.
 */
export function moveBlockTr(state, pos, dir) {
  const node = state.doc.nodeAt(pos);
  if (!node) return null;
  const $pos = state.doc.resolve(pos);
  const index = $pos.index();
  const parent = $pos.parent;
  const target = index + dir;
  if (target < 0 || target >= parent.childCount) return null;
  const sibling = parent.child(target);
  const tr = state.tr;
  let newPos;
  if (dir < 0) {
    newPos = pos - sibling.nodeSize;
    tr.delete(pos, pos + node.nodeSize).insert(newPos, node);
  } else {
    const after = pos + node.nodeSize + sibling.nodeSize;
    tr.insert(after, node).delete(pos, pos + node.nodeSize);
    newPos = after - node.nodeSize;
  }
  if (NodeSelection.isSelectable(node)) tr.setSelection(NodeSelection.create(tr.doc, newPos));
  return tr.scrollIntoView();
}

/**
 * Transaction merging `patch` into the attrs of the block with `id`, or null
 * if it's gone (deleted while its upload was running). Not an undo step of
 * its own: an upload finishing shouldn't be something Ctrl+Z takes back.
 */
export function patchBlockTr(state, id, patch, { history = false } = {}) {
  const hit = findBlock(state.doc, id);
  if (!hit) return null;
  const attrs = { ...hit.node.attrs, ...(typeof patch === "function" ? patch(hit.node.attrs) : patch) };
  const tr = state.tr.setNodeMarkup(hit.pos, undefined, attrs);
  if (!history) tr.setMeta("addToHistory", false);
  return tr;
}

/** Transaction removing the block with `id` (a failed upload), or null. */
export function removeBlockTr(state, id) {
  const hit = findBlock(state.doc, id);
  if (!hit) return null;
  return state.tr.delete(hit.pos, hit.pos + hit.node.nodeSize).setMeta("addToHistory", false);
}

/** True while any photo, gallery photo or video in the doc is still uploading. */
export function hasPendingUploads(doc) {
  let pending = false;
  doc.descendants((node) => {
    if (pending) return false;
    if (node.attrs?.uploading) pending = true;
    if (node.type.name === "gallery" && (node.attrs.collage?.items ?? []).some((it) => it.uploading)) pending = true;
    return !pending;
  });
  return pending;
}
