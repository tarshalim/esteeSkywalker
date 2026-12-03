import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";
import MediaView from "../MediaView/MediaView";
import { countryCodeToFlagEmoji } from "../../lib/countries";
import { formatDate } from "../../lib/dateFilters";
import PhotoLightboxActions from "./PhotoLightboxActions";
import PhotoInfoPanel from "./PhotoInfoPanel";
import "./PhotoLightbox.css";

const FOCUSABLE = 'button, a[href], [tabindex]:not([tabindex="-1"]), video[controls], iframe';

// A horizontal swipe this far (px), or this fast (px/s), changes photo.
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 400;

/**
 * Full-size media modal (image or video), shared by GlobeExplorer and the
 * Gallery page: AnimatePresence + layoutId morph, scrim, click-outside-to-close.
 * `photo.blog` (or `photo.blogId`) adds a link to the post it belongs to.
 * Portaled to <body> so it covers TopNav (pages sit in an isolated layer below it).
 *
 * With `photos` (the list it was opened from) and `onNavigate`, it steps
 * through them: arrow buttons, ← / → keys, or a swipe on the photo. Esc
 * closes. Info shows the photo's details, Download saves the original, and
 * on phones Save to Photos opens the share sheet.
 */
export default function PhotoLightbox({ photo, onClose, photos = null, onNavigate = null }) {
  const blogId = photo.blog?.id ?? photo.blogId;
  // The morph runs from/to the tile that was clicked, even after paging.
  const [openedId] = useState(photo.id);
  const [infoOpen, setInfoOpen] = useState(false);
  const infoId = useId();
  const closeRef = useRef(null);
  const cardRef = useRef(null);

  const index = photos && onNavigate ? photos.findIndex((p) => p.id === photo.id) : -1;
  const prev = index > 0 ? photos[index - 1] : null;
  const next = index >= 0 && index < photos.length - 1 ? photos[index + 1] : null;
  const go = useCallback((target) => target && onNavigate?.(target), [onNavigate]);

  // Keyboard: Esc closes, arrows page. Focus moves into the dialog and back
  // to whatever opened it on close.
  useEffect(() => {
    const opener = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => opener?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") go(prev);
      else if (e.key === "ArrowRight") go(next);
      else if (e.key === "Tab") {
        // Keep Tab inside the dialog (it's modal).
        const focusables = [...(cardRef.current?.querySelectorAll(FOCUSABLE) ?? [])].filter((el) => !el.disabled && el.offsetParent !== null);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !cardRef.current.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !cardRef.current.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, go, prev, next]);

  // Swipe only on photos: a video's own controls need horizontal drags.
  const swipeable = photo.type !== "video" && (prev || next);
  const onDragEnd = (_e, { offset, velocity }) => {
    if (offset.x < -SWIPE_DISTANCE || velocity.x < -SWIPE_VELOCITY) go(next);
    else if (offset.x > SWIPE_DISTANCE || velocity.x > SWIPE_VELOCITY) go(prev);
  };

  return createPortal(
    <motion.div
      className="photo-lightbox"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        ref={cardRef}
        layoutId={`photo-${openedId}`}
        className="photo-lightbox-card"
        role="dialog"
        aria-modal="true"
        aria-label={photo.locationName ? `Photo: ${photo.locationName}` : "Photo"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="photo-lightbox-media">
          <motion.div
            key={photo.id}
            className="photo-lightbox-swipe"
            drag={swipeable ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.6}
            dragSnapToOrigin
            onDragEnd={swipeable ? onDragEnd : undefined}
            initial={{ opacity: 0.4 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2 }}
          >
            <MediaView item={photo} variant="full" alt={photo.caption || photo.locationName} />
          </motion.div>
          {prev && (
            <button type="button" className="photo-lightbox-nav is-prev" onClick={() => go(prev)} aria-label="Previous photo">
              <ChevronLeft size={22} aria-hidden="true" />
            </button>
          )}
          {next && (
            <button type="button" className="photo-lightbox-nav is-next" onClick={() => go(next)} aria-label="Next photo">
              <ChevronRight size={22} aria-hidden="true" />
            </button>
          )}
          {index >= 0 && photos.length > 1 && (
            <span className="photo-lightbox-count" aria-live="polite">
              {(index + 1).toLocaleString("en")} / {photos.length.toLocaleString("en")}
            </span>
          )}
        </div>

        <div className="photo-lightbox-meta">
          <div className="photo-lightbox-meta-text">
            <strong>
              {photo.countryCode && `${countryCodeToFlagEmoji(photo.countryCode)} `}
              {photo.locationName}
            </strong>
            <span>
              {formatDate(photo.timestamp, "long")}
              {photo.timeTaken && ` · ${photo.timeTaken}`}
            </span>
            {(photo.camera || photo.locationSource === "exif") && (
              <span>
                {photo.camera && `📷 ${photo.camera}`}
                {photo.camera && photo.locationSource === "exif" && " · "}
                {photo.locationSource === "exif" && "📍 GPS from photo"}
              </span>
            )}
          </div>
          {blogId && (
            <Link to={`/blogs/${blogId}`} className="photo-lightbox-blog-badge">
              View Blog Post →
            </Link>
          )}
        </div>

        <PhotoLightboxActions
          key={photo.id}
          photo={photo}
          infoOpen={infoOpen}
          onToggleInfo={() => setInfoOpen((open) => !open)}
          infoId={infoId}
        />
        {infoOpen && <PhotoInfoPanel photo={photo} id={infoId} />}

        <button ref={closeRef} className="photo-lightbox-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
      </motion.div>
    </motion.div>,
    document.body
  );
}
