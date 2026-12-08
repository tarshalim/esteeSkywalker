import { useEffect, useRef, useState } from "react";
import { moveRect, resizeRect } from "../../lib/cropRect";
import "./PhotoCropper.css";

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
const HANDLE_LABELS = { n: "top", s: "bottom", e: "right", w: "left", nw: "top-left", ne: "top-right", sw: "bottom-left", se: "bottom-right" };

/**
 * An interactive crop box over a whole (uncropped) image: drag inside the
 * box to move it, drag an edge or corner to resize it; the area outside is
 * dimmed. Pointer events with capture, so mouse, pen and touch all work
 * and a drag that leaves the box keeps going. Controlled: `rect` is
 * { x, y, w, h } in fractions of the image (lib/cropRect).
 *
 * Keyboard: arrows move the box, Shift+arrows resize it from the
 * bottom-right corner, Enter applies, Escape cancels.
 *
 * @param {{
 *   src: string,
 *   rect: { x: number, y: number, w: number, h: number },
 *   onChange: (rect: object) => void,
 *   onApply?: () => void,
 *   onCancel?: () => void,
 *   onError?: () => void,
 * }} props
 */
export default function PhotoCropper({ src, rect, onChange, onApply, onCancel, onError }) {
  const frameRef = useRef(null);
  const dragRef = useRef(null); // { pointerId, handle | "move", startX, startY, startRect }
  const [natural, setNatural] = useState(null); // { w, h } of the image
  const [frame, setFrame] = useState(null); // { w, h } of the space available
  const [dragging, setDragging] = useState(false);

  // Fit the image (contained, never cropped) into whatever space the picker gives.
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return undefined;
    const measure = () => setFrame({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = natural && frame ? Math.min(frame.w / natural.w, frame.h / natural.h) : 0;
  const stage = scale > 0 ? { width: natural.w * scale, height: natural.h * scale } : null;

  const onPointerDown = (e) => {
    if (!stage || (e.pointerType === "mouse" && e.button !== 0)) return;
    const handle = e.target.closest("[data-handle]")?.dataset.handle ?? (e.target.closest(".photo-cropper-box") ? "move" : null);
    if (!handle) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { pointerId: e.pointerId, handle, startX: e.clientX, startY: e.clientY, startRect: rect };
    setDragging(true);
  };

  const onPointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !stage) return;
    const dx = (e.clientX - drag.startX) / stage.width;
    const dy = (e.clientY - drag.startY) / stage.height;
    onChange(drag.handle === "move" ? moveRect(drag.startRect, dx, dy) : resizeRect(drag.startRect, drag.handle, dx, dy));
  };

  const endDrag = (e) => {
    if (dragRef.current?.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  };

  const onKeyDown = (e) => {
    const step = e.altKey ? 0.002 : 0.01;
    const arrows = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (arrows[e.key]) {
      e.preventDefault();
      const [dx, dy] = arrows[e.key];
      onChange(e.shiftKey ? resizeRect(rect, "se", dx, dy) : moveRect(rect, dx, dy));
    } else if (e.key === "Enter") {
      e.preventDefault();
      onApply?.();
    } else if (e.key === "Escape") {
      // Leave crop mode only: the upload dialog and the photo stay.
      e.preventDefault();
      e.stopPropagation();
      onCancel?.();
    }
  };

  const pct = (v) => `${v * 100}%`;
  const boxStyle = { left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) };
  const cropW = natural ? Math.round(rect.w * natural.w) : null;
  const cropH = natural ? Math.round(rect.h * natural.h) : null;

  return (
    // Clicks stay here, so the picker under it doesn't reopen the file dialog.
    <div className="photo-cropper" onClick={(e) => e.stopPropagation()}>
      <div ref={frameRef} className="photo-cropper-frame">
        {/* Hidden until measured; its natural size sets the stage's aspect ratio. */}
        <img
          src={src}
          alt=""
          hidden
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onError={onError}
        />
        {stage && (
          <div
            className={`photo-cropper-stage ${dragging ? "is-dragging" : ""}`}
            style={stage}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            <img className="photo-cropper-image" src={src} alt="Photo being cropped" draggable={false} />
            <div className="photo-cropper-shade" aria-hidden="true">
              <div className="photo-cropper-hole" style={boxStyle} />
            </div>
            <div
              className="photo-cropper-box"
              style={boxStyle}
              role="group"
              tabIndex={0}
              aria-label={`Crop area${cropW ? `, ${cropW} × ${cropH} pixels` : ""}. Drag to move; drag an edge or corner to resize. Arrow keys move, Shift+arrows resize, Enter applies, Escape cancels.`}
              onKeyDown={onKeyDown}
            >
              <span className="photo-cropper-grid" aria-hidden="true" />
              {HANDLES.map((h) => (
                <span
                  key={h}
                  data-handle={h}
                  className={`photo-cropper-handle photo-cropper-handle--${h}`}
                  title={`Resize from the ${HANDLE_LABELS[h]}`}
                />
              ))}
              {cropW && (
                <span className="photo-cropper-size" aria-hidden="true">
                  {cropW} × {cropH}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
