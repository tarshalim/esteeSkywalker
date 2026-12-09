// Section and highlight-box operations: duplicate (with fresh block ids) and
// unwrap (its blocks stay where it was). ProseMirror-level, testable without a browser.

/** A node's JSON with every block id removed, so the editor gives the copy new ones. */
export function withoutIds(json) {
  const out = { ...json };
  if (out.attrs && "id" in out.attrs) out.attrs = { ...out.attrs, id: null };
  if (out.attrs?.aliasIds) out.attrs = { ...out.attrs, aliasIds: null };
  if (out.attrs?.collage?.items) out.attrs = { ...out.attrs, collage: { ...out.attrs.collage, items: out.attrs.collage.items.map((it, i) => ({ ...it, id: `${it.id}-copy-${i}-${Date.now().toString(36)}` })) } };
  if (out.content) out.content = out.content.map(withoutIds);
  return out;
}

/** Transaction putting a copy of the block at `pos` right after it. */
export function duplicateTr(state, pos) {
  const node = state.doc.nodeAt(pos);
  if (!node) return null;
  const copy = state.schema.nodeFromJSON(withoutIds(node.toJSON()));
  return state.tr.insert(pos + node.nodeSize, copy).scrollIntoView();
}

/** Transaction replacing the section/box at `pos` with the blocks inside it. */
export function unwrapTr(state, pos) {
  const node = state.doc.nodeAt(pos);
  if (!node || !node.type.spec.content) return null;
  return state.tr.replaceWith(pos, pos + node.nodeSize, node.content).scrollIntoView();
}
