import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eraser, Highlighter, Loader2, PenTool, Trash2, Undo2, X } from "lucide-react";
import { DRAWING_TOOLS, DRAW_COLORS, DRAW_SIZES, PAD_SIZE, appendPoint, exportDrawing, hasInk, renderStrokes, uploadDrawing } from "../../../lib/drawings";
import { errorMessage } from "../../../lib/errors";

const TOOL_ICONS = { pen: PenTool, highlighter: Highlighter, eraser: Eraser };

/**
 * Modal drawing pad for hand-drawn stickers. Strokes are recorded in PAD_SIZE
 * space; Save exports them cropped to the ink, uploads the PNG and calls
 * `onSave({ src, strokes, inkWidth, inkHeight })`. It stays open (with the
 * error) if that fails. `initialStrokes` reopens an existing drawing.
 */
export default function DrawingPad({ initialStrokes: initialProp, onSave, onClose }) {
  const canvasRef = useRef(null);
  const [initialStrokes] = useState(() => initialProp ?? []); // what was opened, to tell whether anything changed
  const [strokes, setStrokes] = useState(initialStrokes);
  const [redo, setRedo] = useState([]);
  const [tool, setTool] = useState("pen");
  const [color, setColor] = useState(DRAW_COLORS[0]);
  const [size, setSize] = useState(DRAW_SIZES.default);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const liveRef = useRef(null); // the stroke being drawn: { pointerId, stroke }
  const backdropDownRef = useRef(false);
  const [, setTick] = useState(0); // repaint while a stroke is live (it lives in a ref, not state)
  const dirty = strokes !== initialStrokes;

  // Paint every committed stroke plus the live one; the backing store follows the screen's pixel ratio.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== PAD_SIZE.width * dpr) {
      canvas.width = PAD_SIZE.width * dpr;
      canvas.height = PAD_SIZE.height * dpr;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, PAD_SIZE.width, PAD_SIZE.height);
    renderStrokes(ctx, liveRef.current ? [...strokes, liveRef.current.stroke] : strokes);
  });

  const padPoint = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * PAD_SIZE.width, ((e.clientY - r.top) / r.height) * PAD_SIZE.height];
  };

  const onPointerDown = (e) => {
    if (saving || liveRef.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    liveRef.current = { pointerId: e.pointerId, stroke: { tool, color, size, points: appendPoint([], ...padPoint(e)) } };
    setTick((n) => n + 1);
  };

  const onPointerMove = (e) => {
    const live = liveRef.current;
    if (!live || live.pointerId !== e.pointerId) return;
    // Coalesced events keep fast pen strokes smooth where the browser offers them.
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    let points = live.stroke.points;
    for (const ev of events.length ? events : [e]) points = appendPoint(points, ...padPoint(ev));
    if (points === live.stroke.points) return;
    live.stroke = { ...live.stroke, points };
    setTick((n) => n + 1);
  };

  const endStroke = (e) => {
    const live = liveRef.current;
    if (!live || live.pointerId !== e.pointerId) return;
    liveRef.current = null;
    setStrokes((s) => [...s, live.stroke]);
    setRedo([]);
  };

  const undo = () => {
    if (!strokes.length) return;
    setRedo((r) => [strokes[strokes.length - 1], ...r]);
    setStrokes((s) => s.slice(0, -1));
  };
  const redoStroke = () => {
    if (!redo.length) return;
    setStrokes((s) => [...s, redo[0]]);
    setRedo((r) => r.slice(1));
  };

  const close = () => {
    if (saving) return;
    if (dirty && hasInk(strokes) && !window.confirm("Discard this drawing?")) return;
    onClose();
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const exported = await exportDrawing(strokes);
      if (!exported) {
        setError("Draw something first, or close the pad.");
        return;
      }
      const src = await uploadDrawing(exported.blob);
      onSave({ src, strokes, inkWidth: exported.width, inkHeight: exported.height });
    } catch (err) {
      console.error(err);
      setError(`Couldn't save the drawing: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  };

  // The pad owns the keyboard while it's open (the canvas editor ignores keys then).
  useEffect(() => {
    const onKey = (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) redoStroke();
        else undo();
      } else if (mod && key === "y") {
        e.preventDefault();
        redoStroke();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toolBtn = (id) => {
    const Icon = TOOL_ICONS[id];
    const active = tool === id;
    return (
      <button
        key={id}
        type="button"
        aria-pressed={active}
        title={DRAWING_TOOLS[id].label}
        className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium ${active ? "bg-blue-500/30 text-white" : "text-slate-300 hover:bg-slate-800"}`}
        onClick={() => setTool(id)}
      >
        <Icon size={16} /> <span className="hidden sm:inline">{DRAWING_TOOLS[id].label}</span>
      </button>
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-2 sm:p-4"
      // Only a click that starts and ends on the backdrop closes: not a stroke that strays off the pad.
      onPointerDown={(e) => (backdropDownRef.current = e.target === e.currentTarget)}
      onClick={(e) => {
        if (e.target === e.currentTarget && backdropDownRef.current) close();
        backdropDownRef.current = false;
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Drawing pad"
        className="flex max-h-full w-full max-w-[840px] flex-col gap-2 overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-3 text-white shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Draw a sticker</h3>
          <button type="button" onClick={close} className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {Object.keys(DRAWING_TOOLS).map(toolBtn)}
          <span className="mx-1 h-5 w-px bg-slate-700" aria-hidden="true" />
          <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Ink color">
            {DRAW_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={`Color ${c}`}
                disabled={tool === "eraser"}
                className={`h-6 w-6 rounded-full border-2 disabled:opacity-30 ${color === c ? "border-white" : "border-slate-600"}`}
                style={{ background: c }}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          <label className="ml-1 flex items-center gap-2 text-[12px] text-slate-300">
            Size
            <input
              type="range"
              min={DRAW_SIZES.min}
              max={DRAW_SIZES.max}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="w-24"
              aria-label="Brush size"
            />
            <span
              className="inline-block shrink-0 rounded-full"
              style={{
                width: Math.min(size * DRAWING_TOOLS[tool].widthScale, 28),
                height: Math.min(size * DRAWING_TOOLS[tool].widthScale, 28),
                background: tool === "eraser" ? "transparent" : color,
                opacity: DRAWING_TOOLS[tool].alpha,
                border: tool === "eraser" ? "1px dashed #94a3b8" : undefined,
              }}
              aria-hidden="true"
            />
          </label>
        </div>

        {/* Checkerboard behind the canvas: what stays transparent on the page shows as squares here. */}
        <div
          className="relative w-full overflow-hidden rounded-xl border border-slate-700"
          style={{
            aspectRatio: `${PAD_SIZE.width} / ${PAD_SIZE.height}`,
            backgroundColor: "#ffffff",
            backgroundImage: "linear-gradient(45deg,#eef2f7 25%,transparent 25%,transparent 75%,#eef2f7 75%),linear-gradient(45deg,#eef2f7 25%,transparent 25%,transparent 75%,#eef2f7 75%)",
            backgroundSize: "24px 24px",
            backgroundPosition: "0 0, 12px 12px",
          }}
        >
          <canvas
            ref={canvasRef}
            className="absolute inset-0 h-full w-full touch-none"
            style={{ cursor: "crosshair" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endStroke}
            onPointerCancel={endStroke}
            onLostPointerCapture={endStroke}
          />
          {!hasInk(strokes) && !liveRef.current && (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-400">
              Draw with your mouse, finger or pen. Only the ink is kept.
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="text-[12px] text-rose-300">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-1">
          <button type="button" className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-slate-300 hover:bg-slate-800 disabled:opacity-35" onClick={undo} disabled={!strokes.length || saving} title="Undo stroke (Ctrl+Z)">
            <Undo2 size={15} /> Undo
          </button>
          <button
            type="button"
            className="flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12px] text-slate-300 hover:bg-slate-800 disabled:opacity-35"
            onClick={() => {
              setRedo([]);
              setStrokes([]);
            }}
            disabled={!strokes.length || saving}
          >
            <Trash2 size={15} /> Clear
          </button>
          <span className="flex-1" />
          <button type="button" className="h-9 rounded-lg px-3 text-[13px] text-slate-300 hover:bg-slate-800" onClick={close} disabled={saving}>
            Cancel
          </button>
          <button
            type="button"
            className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-500 px-4 text-[13px] font-semibold text-white hover:bg-blue-400 disabled:opacity-40"
            onClick={save}
            disabled={saving || !hasInk(strokes) || (!dirty && initialStrokes.length > 0)}
          >
            {saving && <Loader2 size={14} className="animate-spin" />}
            {saving ? "Saving…" : initialStrokes.length ? "Save changes" : "Add to page"}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
