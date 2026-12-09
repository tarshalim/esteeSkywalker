import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { ArrowLeft, ChevronLeft, ChevronRight } from "lucide-react";
import MediaView from "../MediaView/MediaView";
import { formatDate } from "../../lib/dateFilters";
import PhotoLightboxActions from "./PhotoLightboxActions";
import PhotoInfoPanel from "./PhotoInfoPanel";
import "./PhotoLightbox.css";
import { photoArea } from "../../lib/photoPlace";
import { useHideTabBar } from "../../lib/tabBar";
import { fittingCopyUrl } from "../../lib/webCopies";

const FOCUSABLE = 'button, a[href], [tabindex]:not([tabindex="-1"]), video[controls], iframe';

// A horizontal swipe this far (px), or this fast (px/s), changes photo.
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 400;
// A touch that moves less than this (px) and lifts within TAP_MS is a tap.
const TAP_SLOP = 10;
const TAP_MS = 500;
// How long the controls stay after the last mouse movement / tap.
const HIDE_AFTER_MOUSE_MS = 2500;
const HIDE_AFTER_TAP_MS = 4000;

const canHover = () => window.matchMedia?.("(hover: hover)").matches ?? false;
const isNarrow = () => window.matchMedia?.("(max-width: 767px)").matches ?? false;

/**
 * Full-screen media viewer (image or video), shared by the Gallery page,
 * Trip detail and the globe. Black, edge to edge: the whole photo, as large
 * as the screen allows. Portaled to <body> so it covers TopNav.
 *
 * The controls (back, date, Download, Info, arrows) fade in on mouse
 * movement or keyboard focus and out again; on phones a tap shows or hides
 * them. With `photos` (the list it was opened from) and `onNavigate`, it
 * steps through them: arrows, ← / →, or a swipe. Esc closes Info, then the
 * viewer. `photo.blog` (or `photo.blogId`) links Info to its post.
 */
export default function PhotoLightbox({ photo, onClose, photos = null, onNavigate = null }) {
  // Full screen: the phone's tab bar steps aside while it's open.
  useHideTabBar();
  const [infoOpen, setInfoOpen] = useState(false);
  const [chrome, setChrome] = useState(true);
  const infoId = useId();
  const rootRef = useRef(null);
  const hideTimer = useRef(0);
  const press = useRef(null);

  const index = photos && onNavigate ? photos.findIndex((p) => p.id === photo.id) : -1;
  const prev = index > 0 ? photos[index - 1] : null;
  const next = index >= 0 && index < photos.length - 1 ? photos[index + 1] : null;
  const go = useCallback((target) => target && onNavigate?.(target), [onNavigate]);

  // --- Controls: fade in, then out -----------------------------------------
  const scheduleHide = useCallback((ms) => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      // A keyboard-focused control, or one under the mouse, stays visible.
      const focused = document.activeElement;
      if (focused?.closest?.(".photo-viewer-chrome") && root.contains(focused) && focused.matches(":focus-visible")) return;
      if (canHover() && root.querySelector(".photo-viewer-chrome:hover")) return;
      setChrome(false);
    }, ms);
  }, []);
  const showChrome = useCallback(
    (ms = HIDE_AFTER_MOUSE_MS) => {
      setChrome(true);
      scheduleHide(ms);
    },
    [scheduleHide]
  );
  useEffect(() => {
    showChrome();
    return () => clearTimeout(hideTimer.current);
  }, [showChrome]);

  const onPointerMove = (e) => {
    if (e.pointerType === "mouse") showChrome();
  };
  const onFocus = (e) => {
    if (e.target.closest?.(".photo-viewer-chrome") && e.target.matches(":focus-visible")) showChrome();
  };

  // Phones: a tap on the photo shows or hides the controls (or closes Info).
  const onStagePointerDown = (e) => {
    press.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, type: e.pointerType };
  };
  const onStagePointerUp = (e) => {
    const p = press.current;
    press.current = null;
    if (!p || p.type === "mouse") return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > TAP_SLOP || e.timeStamp - p.t > TAP_MS) return;
    if (e.target.closest?.("video, iframe")) return; // the video's own controls
    if (infoOpen && isNarrow()) {
      setInfoOpen(false);
      return;
    }
    if (chrome) {
      clearTimeout(hideTimer.current);
      setChrome(false);
    } else {
      showChrome(HIDE_AFTER_TAP_MS);
    }
  };

  // --- Focus, keys, page scroll ----------------------------------------------
  // Focus moves into the dialog and back to whatever opened it on close.
  useEffect(() => {
    const opener = document.activeElement;
    rootRef.current?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, []);

  // The page behind doesn't scroll (or show a scrollbar) while it's open.
  useEffect(() => {
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = before;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        if (infoOpen) setInfoOpen(false);
        else onClose();
      } else if (e.key === "ArrowLeft") go(prev);
      else if (e.key === "ArrowRight") go(next);
      else if (e.key === "Tab") {
        // Keep Tab inside the dialog (it's modal).
        const root = rootRef.current;
        const focusables = [...(root?.querySelectorAll(FOCUSABLE) ?? [])].filter((el) => !el.disabled && el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const outside = !root.contains(document.activeElement) || document.activeElement === root;
        if (e.shiftKey && (document.activeElement === first || outside)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || outside)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, go, prev, next, infoOpen]);

  // Neighbours load in the background, so a swipe lands on a ready photo.
  useEffect(() => {
    for (const p of [prev, next]) {
      // The copy that fills the screen, as MediaView will ask for it.
      if (p && p.type !== "video" && p.url) new Image().src = fittingCopyUrl(p.url, window.innerWidth);
    }
  }, [prev, next]);

  // Swipe only on photos: a video's own controls need horizontal drags.
  const swipeable = photo.type !== "video" && Boolean(prev || next);
  const onDragEnd = (_e, { offset, velocity }) => {
    if (offset.x < -SWIPE_DISTANCE || velocity.x < -SWIPE_VELOCITY) go(next);
    else if (offset.x > SWIPE_DISTANCE || velocity.x > SWIPE_VELOCITY) go(prev);
  };

  const date = photo.timestamp ? formatDate(photo.timestamp, "long") : "";
  const area = photoArea(photo);
  const label = area || (photo.type === "video" ? "Video" : "Photo");

  return createPortal(
    <motion.div
      ref={rootRef}
      className={`photo-viewer${chrome ? " is-chrome" : ""}${infoOpen ? " is-info-open" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={area ? `Photo: ${area}` : "Photo"}
      tabIndex={-1}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onPointerMove={onPointerMove}
      onFocus={onFocus}
    >
      <div className="photo-viewer-main">
        <div className="photo-viewer-stage" onPointerDown={onStagePointerDown} onPointerUp={onStagePointerUp}>
          <motion.div
            key={photo.id}
            className="photo-viewer-swipe"
            drag={swipeable ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.6}
            dragSnapToOrigin
            onDragEnd={swipeable ? onDragEnd : undefined}
          >
            <MediaView item={photo} variant="full" alt={photo.caption || label} />
          </motion.div>
        </div>

        <div className="photo-viewer-bar">
          <button type="button" className="photo-viewer-icon photo-viewer-chrome" onClick={onClose} aria-label="Back" title="Back">
            <ArrowLeft size={22} aria-hidden="true" />
          </button>
          <div className="photo-viewer-when photo-viewer-chrome">
            {date && <span className="photo-viewer-date">{date}</span>}
            {index >= 0 && photos.length > 1 && (
              <span className="photo-viewer-count" aria-live="polite">
                {(index + 1).toLocaleString("en")} / {photos.length.toLocaleString("en")}
              </span>
            )}
          </div>
          <PhotoLightboxActions
            key={photo.id}
            photo={photo}
            infoOpen={infoOpen}
            onToggleInfo={() => setInfoOpen((open) => !open)}
            infoId={infoId}
          />
        </div>

        {prev && (
          <button type="button" className="photo-viewer-nav is-prev photo-viewer-chrome" onClick={() => go(prev)} aria-label="Previous photo">
            <ChevronLeft size={28} aria-hidden="true" />
          </button>
        )}
        {next && (
          <button type="button" className="photo-viewer-nav is-next photo-viewer-chrome" onClick={() => go(next)} aria-label="Next photo">
            <ChevronRight size={28} aria-hidden="true" />
          </button>
        )}
      </div>

      {infoOpen && <PhotoInfoPanel photo={photo} id={infoId} onClose={() => setInfoOpen(false)} />}
    </motion.div>,
    document.body
  );
}
