import { lazy, Suspense, useMemo } from "react";
import { Link } from "react-router-dom";
import { X } from "lucide-react";
import { photoDetails } from "../../lib/photoInfo";

// MapLibre is its own chunk: pages only download it once Info is opened.
const PhotoInfoMap = lazy(() => import("./PhotoInfoMap"));

/**
 * One photo's details: title, its post, date, place, a small map of the
 * published (rounded) location, source, and caption/tags when it has them.
 * A side panel on wide screens and a bottom sheet on phones (CSS decides).
 */
export default function PhotoInfoPanel({ photo, id, onClose }) {
  const d = useMemo(() => photoDetails(photo), [photo]);

  return (
    <aside id={id} className="photo-viewer-info" aria-labelledby={`${id}-title`}>
      <div className="photo-viewer-info-head">
        <span className="photo-viewer-info-grip" aria-hidden="true" />
        <h2 className="photo-viewer-info-label">Info</h2>
        <button type="button" className="photo-viewer-icon" onClick={onClose} aria-label="Close info">
          <X size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="photo-viewer-info-body">
        <p id={`${id}-title`} className="photo-viewer-info-title">
          {d.title}
        </p>
        {d.blogId && (
          <Link to={`/blogs/${d.blogId}`} className="photo-viewer-info-link">
            View blog post
          </Link>
        )}
        {d.caption && <p className="photo-viewer-info-caption">{d.caption}</p>}

        <dl className="photo-viewer-info-rows">
          {d.date && (
            <div>
              <dt>Date</dt>
              <dd>{d.date}</dd>
            </div>
          )}
          {/* Only once the photo's trip has ended (lib/photoDetails). */}
          {d.time && (
            <div>
              <dt>Time</dt>
              <dd>{d.time}</dd>
            </div>
          )}
          {d.camera && (
            <div>
              <dt>Camera</dt>
              <dd>{d.camera}</dd>
            </div>
          )}
          {d.place && (
            <div>
              <dt>Place</dt>
              <dd>{d.place}</dd>
            </div>
          )}
        </dl>

        {d.point && (
          <Suspense fallback={<div className="photo-viewer-map" aria-hidden="true" />}>
            <PhotoInfoMap point={d.point} label={d.place || d.title} />
          </Suspense>
        )}

        <dl className="photo-viewer-info-rows">
          <div>
            <dt>Source</dt>
            <dd>{d.source}</dd>
          </div>
          {d.tags.length > 0 && (
            <div>
              <dt>Tags</dt>
              <dd>{d.tags.join(", ")}</dd>
            </div>
          )}
        </dl>
      </div>
    </aside>
  );
}
