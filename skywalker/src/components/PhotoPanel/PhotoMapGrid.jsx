import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { formatPhotoDate } from "../../lib/photoMap";
import { buildGridRows, COLUMNS, GAP, rowIndexAt, scrollTopFor, visibleRange } from "./photoGridLayout";

/**
 * The photo map's photos by day, newest first: a small date row, then the
 * day's photos four to a row as square tiles with thin gaps. Virtualised:
 * only rows near the viewport mount, and each thumbnail loads lazily.
 *
 * Reports the day at the top of the scroll (`onActiveDateChange`) and, when
 * the selection changes from elsewhere (a tap on the map), scrolls to it.
 */
export default function PhotoMapGrid({
  status,
  dates,
  byDate,
  selectedDate,
  selectedPhotoId,
  onActiveDateChange,
  onPhotoClick,
  onRetry,
  bottomInset = 0,
}) {
  const scrollRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [viewport, setViewport] = useState(0);
  const [scrollTop, setScrollTop] = useState(0);
  const frameRef = useRef(0);
  // The day this grid last reported (or scrolled to), so a selection that
  // came from scrolling doesn't scroll again.
  const reportedRef = useRef(null);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const observer = new ResizeObserver(() => {
      setWidth(el.clientWidth);
      setViewport(el.clientHeight);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [status]);

  const { rows, height, tile } = useMemo(() => buildGridRows(dates, byDate, width), [dates, byDate, width]);

  const onScroll = () => {
    cancelAnimationFrame(frameRef.current);
    frameRef.current = requestAnimationFrame(() => {
      const top = scrollRef.current?.scrollTop ?? 0;
      setScrollTop(top);
      const row = rows[rowIndexAt(rows, top + 1)];
      if (row && row.date !== reportedRef.current) {
        reportedRef.current = row.date;
        onActiveDateChange?.(row.date);
      }
    });
  };
  useEffect(() => () => cancelAnimationFrame(frameRef.current), []);

  // A selection made elsewhere: bring that day (and photo) into view.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !selectedDate || !rows.length || selectedDate === reportedRef.current) return;
    const top = scrollTopFor(rows, selectedDate, selectedPhotoId, el.clientHeight - bottomInset);
    if (top == null) return;
    reportedRef.current = selectedDate;
    // Instant: a smooth scroll would report every day it passes on the way.
    el.scrollTop = top;
    setScrollTop(top);
  }, [selectedDate, selectedPhotoId, rows, bottomInset]);

  if (status === "loading") {
    return (
      <div className="photo-map-grid is-placeholder" aria-busy="true">
        <span className="sr-only">Loading photos…</span>
        {Array.from({ length: 16 }, (_, i) => (
          <span key={i} className="photo-map-skeleton" />
        ))}
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className="photo-map-state" role="alert">
        <p>Couldn’t load the photo map.</p>
        {onRetry && (
          <button type="button" className="photo-map-retry" onClick={onRetry}>
            Try again
          </button>
        )}
      </div>
    );
  }
  if (!dates.length) {
    return (
      <div className="photo-map-state">
        <p>No photos on the map yet.</p>
        <p className="photo-map-state-hint">Photos published to the photo map show up here, by day.</p>
      </div>
    );
  }

  const [first, last] = visibleRange(rows, scrollTop, viewport || 800);
  const visible = rows.slice(first, last + 1);

  return (
    <div ref={scrollRef} className="photo-map-grid" onScroll={onScroll} aria-label="Photos by day" tabIndex={-1}>
      <div className="photo-map-grid-inner" style={{ height: height + bottomInset }}>
        {visible.map((row) =>
          row.kind === "date" ? (
            <h3 key={`d:${row.date}`} className="photo-map-day" style={{ top: row.top, height: row.height }}>
              {formatPhotoDate(row.date)}
              <span className="photo-map-day-count">{byDate.get(row.date)?.length ?? 0}</span>
            </h3>
          ) : (
            <div
              key={`r:${row.photos[0].id}`}
              className="photo-map-row"
              style={{ top: row.top, height: tile, gridTemplateColumns: `repeat(${COLUMNS}, ${tile}px)`, columnGap: GAP }}
            >
              {row.photos.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  className={`photo-map-tile${photo.id === selectedPhotoId ? " is-selected" : ""}`}
                  onClick={() => onPhotoClick(photo)}
                  aria-label={`Photo${photo.placeName ? ` in ${photo.placeName}` : ""}, ${formatPhotoDate(photo.takenAt)}`}
                  aria-current={photo.id === selectedPhotoId ? "true" : undefined}
                >
                  <img src={photo.thumbnailUrl} alt="" loading="lazy" decoding="async" draggable="false" />
                </button>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
}
