import { useCallback, useEffect, useRef } from "react";
import "./PanelResizer.css";

const STORAGE_KEY = "skywalker-photo-panel-width";
const MIN_WIDTH = 300;
const MAX_SHARE = 0.6; // of the parent's width
const KEY_STEP = 24;

const clampWidth = (w, parentWidth) => Math.round(Math.min(Math.max(w, MIN_WIDTH), Math.max(parentWidth * MAX_SHARE, MIN_WIDTH)));

function readSaved() {
  try {
    const v = Number(window.localStorage.getItem(STORAGE_KEY));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}

function save(width) {
  try {
    if (width == null) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, String(Math.round(width)));
  } catch {
    // Storage blocked: the width just lasts this visit.
  }
}

/**
 * Vertical drag bar between the globe and the photo side panel (desktop).
 * Drag it, or use ← / → when focused, to give either side more room;
 * double-click or Enter resets. The width is a CSS variable,
 * `--photo-panel-width`, on the parent (.globe-explorer), remembered across
 * visits. Phones use the bottom sheet's handle instead.
 */
export default function PanelResizer({ label = "Resize photo panel" }) {
  const barRef = useRef(null);
  const dragRef = useRef(null); // { right, width } of the parent while dragging
  const frameRef = useRef(0);

  const parent = () => barRef.current?.parentElement ?? null;

  const apply = useCallback((width) => {
    const el = barRef.current?.parentElement;
    if (!el) return;
    if (width == null) {
      el.style.removeProperty("--photo-panel-width");
      barRef.current.removeAttribute("aria-valuenow");
    } else {
      el.style.setProperty("--photo-panel-width", `${width}px`);
      barRef.current.setAttribute("aria-valuenow", String(width));
    }
  }, []);

  const currentWidth = () => barRef.current?.nextElementSibling?.getBoundingClientRect().width ?? 400;

  useEffect(() => {
    const saved = readSaved();
    const el = barRef.current?.parentElement;
    if (saved && el) apply(clampWidth(saved, el.getBoundingClientRect().width));
    return () => cancelAnimationFrame(frameRef.current);
  }, [apply]);

  const widthAt = (clientX) => clampWidth(dragRef.current.right - clientX, dragRef.current.width);

  const onPointerDown = (e) => {
    if (e.button !== 0) return;
    const el = parent();
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = { right: rect.right, width: rect.width };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onPointerMove = (e) => {
    if (!dragRef.current) return;
    const width = widthAt(e.clientX);
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => apply(width));
  };

  const onPointerUp = (e) => {
    if (!dragRef.current) return;
    const width = widthAt(e.clientX);
    dragRef.current = null;
    apply(width);
    save(width);
  };

  const reset = () => {
    apply(null);
    save(null);
  };

  const onKeyDown = (e) => {
    const el = parent();
    if (!el) return;
    let width;
    if (e.key === "ArrowLeft") width = currentWidth() + KEY_STEP;
    else if (e.key === "ArrowRight") width = currentWidth() - KEY_STEP;
    else if (e.key === "Enter") {
      e.preventDefault();
      reset();
      return;
    } else return;
    e.preventDefault();
    width = clampWidth(width, el.getBoundingClientRect().width);
    apply(width);
    save(width);
  };

  return (
    <div
      ref={barRef}
      className="panel-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={MIN_WIDTH}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={reset}
      onKeyDown={onKeyDown}
    >
      <span className="panel-resizer-grip" aria-hidden="true" />
    </div>
  );
}
