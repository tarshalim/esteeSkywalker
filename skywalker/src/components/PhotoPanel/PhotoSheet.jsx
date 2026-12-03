import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, motion, useDragControls, useMotionValue } from "framer-motion";
import { settleSnap, snapOffsets, stepSnap } from "./sheetSnap";

const SNAP_LABEL = { collapsed: "collapsed", half: "half open", full: "fully open" };
const SPRING = { type: "spring", stiffness: 420, damping: 42 };

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Phone bottom sheet: white, large rounded top corners, a drag handle and
 * three snap points (collapsed, half, full). It's dragged by its header
 * (handle, tabs, title), so the content below scrolls normally. `hidden`
 * slides it away entirely (e.g. while a location card is open).
 *
 * @param {"collapsed"|"half"|"full"} snap
 * @param {function} onSnapChange
 * @param {function(number)} onVisibleChange - visible height in px, every frame
 * @param {function(number)} onSettle - visible height once it comes to rest
 * @param {React.ReactNode} header
 * @param {function(number): React.ReactNode} children - gets the hidden
 *   bottom inset (px) so scroll content can pad itself to stay reachable
 */
export default function PhotoSheet({ snap, onSnapChange, hidden = false, onVisibleChange, onSettle, header, children, label }) {
  const sheetRef = useRef(null);
  const [height, setHeight] = useState(0);
  const y = useMotionValue(10000);
  const controls = useDragControls();
  const [inset, setInset] = useState(0);
  const offsets = snapOffsets(height);
  const target = hidden ? height : offsets[snap];

  useLayoutEffect(() => {
    const el = sheetRef.current;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Report the visible height as it moves (map controls ride on top of it).
  useEffect(() => {
    if (!height) return undefined;
    const report = (v) => onVisibleChange?.(Math.max(height - v, 0));
    report(y.get());
    return y.on("change", report);
  }, [y, height, onVisibleChange]);

  // Glide to the snap (or out of sight), then report how much map it covers.
  const onSettleRef = useRef(onSettle);
  onSettleRef.current = onSettle;
  useEffect(() => {
    if (!height) return undefined;
    setInset(target);
    const settled = () => onSettleRef.current?.(Math.max(height - target, 0));
    if (prefersReducedMotion() || y.get() > height) {
      y.set(target);
      settled();
      return undefined;
    }
    const animation = animate(y, target, { ...SPRING, onComplete: settled });
    return () => animation.stop();
  }, [target, height, y]);

  const onDragEnd = (_e, info) => {
    const next = settleSnap(y.get(), info.velocity.y, height);
    // Same snap as before: the effect won't re-run, so glide back here.
    if (next === snap) animate(y, offsets[next], SPRING);
    onSnapChange(next);
  };

  const onHandleKey = (e) => {
    if (e.key === "ArrowUp") onSnapChange(stepSnap(snap, 1));
    else if (e.key === "ArrowDown") onSnapChange(stepSnap(snap, -1));
    else return;
    e.preventDefault();
  };

  return (
    <motion.section
      ref={sheetRef}
      className="photo-sheet"
      aria-label={label}
      style={{ y }}
      drag={hidden ? false : "y"}
      dragControls={controls}
      dragListener={false}
      dragConstraints={{ top: 0, bottom: offsets.collapsed }}
      dragElastic={0.06}
      dragMomentum={false}
      onDragEnd={onDragEnd}
      inert={hidden || undefined}
    >
      <div className="photo-sheet-header" onPointerDown={(e) => controls.start(e)}>
        <button
          type="button"
          className="photo-sheet-handle"
          aria-label={`Photo panel, ${SNAP_LABEL[snap]}. Tap to resize, or use the up and down arrow keys.`}
          onClick={() => onSnapChange(snap === "full" ? "collapsed" : stepSnap(snap, 1))}
          onKeyDown={onHandleKey}
        >
          <span aria-hidden="true" />
        </button>
        {header}
      </div>
      <div className="photo-sheet-body">{children(inset)}</div>
    </motion.section>
  );
}
