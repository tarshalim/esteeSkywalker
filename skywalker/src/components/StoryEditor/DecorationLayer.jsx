import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { RotateCw, Trash2 } from "lucide-react";
import { CONTENT_BY_KIND } from "../Editor/Canvas/elementRegistry";
import { LAYER_ACTIONS, layerDirectionForKey } from "../Editor/Canvas/layerActions";
import { findBlock } from "../../lib/story/editorCommands";
import { canMoveLayer, decorationLabel, hiddenOnPhones, moveLayer, removeDecoration, updateDecoration } from "../../lib/story/decorations";

/** Where each decoration's anchor is on screen, relative to `container`, plus what it is (for the phone rule). */
function measureAnchors(editor, container, decorations) {
  const out = new Map();
  if (!editor || !container) return out;
  const base = container.getBoundingClientRect();
  for (const deco of decorations) {
    const hit = findBlock(editor.state.doc, deco.anchor);
    if (!hit) continue;
    let el = editor.view.nodeDOM(hit.pos);
    if (!(el instanceof Element)) continue;
    let anchorAspect = hit.node.type.name === "photo" ? hit.node.attrs.aspect || 0.66 : null;
    if (deco.item && hit.node.type.name === "gallery") {
      const items = (hit.node.attrs.collage?.items ?? []).filter((it) => it.src);
      const index = items.findIndex((it) => it.id === deco.item);
      const tile = el.querySelectorAll(".story-node-gallery > *")[index];
      if (tile) el = tile;
      anchorAspect = hit.node.attrs.collage?.layout?.cellAspect ?? 1;
    } else if (hit.node.type.name === "photo") {
      el = el.querySelector(".story-anchor") ?? el;
    }
    const r = el.getBoundingClientRect();
    out.set(deco.id, { left: r.left - base.left, top: r.top - base.top, width: r.width, height: r.height, type: deco.item ? "photo" : hit.node.type.name, anchorAspect });
  }
  return out;
}

/** One decoration on the editor page; the selected one can be moved, resized, rotated and layered. */
function DecorationItem({ deco, box, selected, decorations, onSelect, onCommit, onPreview }) {
  const Content = CONTENT_BY_KIND[deco.element?.kind];
  const drag = useRef(null);
  const width = deco.w * box.width;
  const height = width * deco.aspect;
  const left = box.left + deco.x * box.width;
  const top = box.top + deco.y * box.height;
  const phoneHidden = hiddenOnPhones(deco, box.type, box.anchorAspect);
  if (!Content) return null;

  const start = (mode) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect(deco.id);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { mode, x0: e.clientX, y0: e.clientY, deco, cx: left + width / 2, cy: top + height / 2, rect: e.currentTarget.closest(".deco-layer")?.getBoundingClientRect() };
  };
  const patchFor = (e) => {
    const d = drag.current;
    if (!d) return null;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    if (d.mode === "move") return { x: d.deco.x + dx / box.width, y: d.deco.y + dy / box.height };
    if (d.mode === "resize") return { w: Math.max(0.04, Math.min(1.5, d.deco.w + dx / box.width)) };
    if (d.mode === "rotate" && d.rect) {
      const angle = (Math.atan2(e.clientY - (d.rect.top + d.cy), e.clientX - (d.rect.left + d.cx)) * 180) / Math.PI + 90;
      return { rotation: Math.round(((angle + 540) % 360) - 180) };
    }
    return null;
  };
  const onMove = (e) => {
    const p = patchFor(e);
    if (p) onPreview(deco.id, p);
  };
  const onUp = (e) => {
    const p = patchFor(e);
    drag.current = null;
    onPreview(deco.id, null);
    if (p) onCommit(updateDecoration(decorations, deco.id, p));
  };

  const onKeyDown = (e) => {
    const dir = layerDirectionForKey(e);
    if (dir) {
      e.preventDefault();
      return onCommit(moveLayer(decorations, deco.id, dir));
    }
    const step = e.shiftKey ? 0.05 : 0.01;
    const nudge = { ArrowLeft: { x: deco.x - step }, ArrowRight: { x: deco.x + step }, ArrowUp: { y: deco.y - step }, ArrowDown: { y: deco.y + step } }[e.key];
    if (nudge) {
      e.preventDefault();
      onCommit(updateDecoration(decorations, deco.id, nudge));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onCommit(removeDecoration(decorations, deco.id));
    } else if (e.key === "Escape") {
      onSelect(null);
    }
  };

  return (
    <div
      className={`deco-item${selected ? " is-selected" : ""}${deco.plane === "behind" ? " is-behind" : ""}`}
      style={{ left, top, width, height, transform: deco.rotation ? `rotate(${deco.rotation}deg)` : undefined }}
      role="button"
      tabIndex={deco.plane === "behind" && !selected ? -1 : 0}
      aria-label={`${decorationLabel(deco)}${selected ? ", selected" : ""}. Arrow keys move it; Delete removes it.`}
      aria-pressed={selected}
      onPointerDown={start("move")}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onKeyDown={onKeyDown}
      onFocus={() => onSelect(deco.id)}
    >
      <div className="deco-content" aria-hidden="true">
        <Content element={{ ...deco.element, id: deco.id, width, height }} editable={false} zoom={1} />
      </div>
      {selected && (
        <>
          <span className="deco-handle deco-resize" onPointerDown={start("resize")} onPointerMove={onMove} onPointerUp={onUp} aria-hidden="true" />
          <span className="deco-handle deco-rotate" onPointerDown={start("rotate")} onPointerMove={onMove} onPointerUp={onUp} aria-hidden="true">
            <RotateCw size={12} />
          </span>
          <div className="deco-bar" role="toolbar" aria-label="Decoration tools" onPointerDown={(e) => e.stopPropagation()}>
            {LAYER_ACTIONS.map((a) => (
              <button
                key={a.direction}
                type="button"
                className="block-bar-btn"
                aria-label={`${a.label} (${a.shortcut})`}
                title={`${a.label} (${a.shortcut})`}
                disabled={!canMoveLayer(decorations, deco.id, a.direction)}
                onClick={() => onCommit(moveLayer(decorations, deco.id, a.direction))}
              >
                <a.Icon size={15} aria-hidden="true" />
              </button>
            ))}
            <button type="button" className="block-bar-btn" aria-label="Delete decoration" title="Delete (Del)" onClick={() => onCommit(removeDecoration(decorations, deco.id))}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
            {phoneHidden && <span className="deco-badge">Hidden on phones</span>}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The decorations of the story being edited, drawn behind and in front of
 * the text at their anchors' live positions (so they follow reflowing text
 * and loading photos). Changes go through `onChange(next)` (one undo step).
 */
export default function DecorationLayer({ editor, container, decorations, selectedId, onSelect, onChange }) {
  const [boxes, setBoxes] = useState(() => new Map());
  const [preview, setPreview] = useState(null); // { id, patch } while dragging
  const frame = useRef(0);

  const measure = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => setBoxes(measureAnchors(editor, container, decorations)));
  }, [editor, container, decorations]);

  useLayoutEffect(() => {
    setBoxes(measureAnchors(editor, container, decorations));
  }, [editor, container, decorations]);

  useEffect(() => {
    if (!editor || !container) return undefined;
    editor.on("transaction", measure);
    window.addEventListener("resize", measure);
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    const doc = container.querySelector(".ProseMirror");
    if (doc) ro.observe(doc);
    // Photos finishing loading change heights without resizing the container's width.
    container.addEventListener("load", measure, true);
    return () => {
      cancelAnimationFrame(frame.current);
      editor.off("transaction", measure);
      window.removeEventListener("resize", measure);
      ro.disconnect();
      container.removeEventListener("load", measure, true);
    };
  }, [editor, container, measure]);

  if (!decorations?.length) return null;
  const shown = decorations.map((d) => (preview?.id === d.id ? { ...d, ...preview.patch } : d));
  const render = (plane) =>
    shown
      .filter((d) => (d.plane === "behind") === (plane === "behind") && boxes.has(d.id))
      .map((d) => (
        <DecorationItem
          key={d.id}
          deco={d}
          box={boxes.get(d.id)}
          selected={selectedId === d.id}
          decorations={decorations}
          onSelect={onSelect}
          onCommit={onChange}
          onPreview={(id, patch) => setPreview(patch ? { id, patch } : null)}
        />
      ));
  return (
    <>
      <div className="deco-layer deco-layer--behind">{render("behind")}</div>
      <div className="deco-layer deco-layer--front">{render("front")}</div>
    </>
  );
}
