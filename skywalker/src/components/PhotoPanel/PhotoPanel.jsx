import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Map as MapIcon, MapPin, X } from "lucide-react";
import { formatPhotoDate } from "../../lib/photoMap";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import PhotoGallery from "../PhotoGallery/PhotoGallery";
import PanelResizer from "../PanelResizer/PanelResizer";
import PhotoSheet from "./PhotoSheet";
import PhotoMapGrid from "./PhotoMapGrid";
import "./PhotoPanel.css";

// Scrolling to another day selects it on the map once the scroll rests.
const SETTLE_MS = 450;
const DESKTOP_QUERY = "(min-width: 1024px)";

/**
 * /globe's photo panel: a bottom sheet on phones and tablets, a resizable
 * side panel on desktop. Two tabs:
 *
 * - Photo map: every photo (imported and the site's) by day under a centred date title. A
 *   tap on the map scrolls here; scrolling to another day selects it on the
 *   map (`onDateSettled`); a tile opens the photo (`onPhotoClick`).
 * - Stories: the gallery of story and gallery photos in the current view
 *   (PhotoGallery, unchanged; `stories` are its props).
 *
 * `hidden` slides the phone sheet away (a location card is open);
 * `covered` means something sits on top of the panel (Places): the sheet
 * slides away and the desktop panel is taken out of reach (inert).
 *
 * `onInsetChange(px)`: how much of the map the sheet covers, for camera
 * padding. Also written to `--sheet-visible` on the parent, which lifts the
 * map's bottom controls above the sheet.
 */
export default function PhotoPanel({ photoMap, stories, onPhotoClick, onDateSettled, onInsetChange, hidden = false, covered = false }) {
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const [tab, setTab] = useState("map");
  const [snap, setSnap] = useState("half");
  const [activeDate, setActiveDate] = useState(null);
  const rootRef = useRef(null);
  const settleRef = useRef(0);
  const tabsId = useId();

  // The grid follows the place filter (Places screen); the map shows everything.
  const { status, gridDates: dates, gridByDate: byDate, selectedDate, selectedPhoto, sample, place, clearPlace } = photoMap;
  const title = activeDate ?? selectedDate ?? dates[0] ?? null;

  // A photo picked on the map: show it here, opening the sheet if it's down.
  const selectedId = selectedPhoto?.id ?? null;
  useEffect(() => {
    if (!selectedId) return;
    setTab("map");
    setSnap((s) => (s === "collapsed" ? "half" : s));
  }, [selectedId]);

  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  const handleActiveDate = useCallback(
    (date) => {
      setActiveDate(date);
      clearTimeout(settleRef.current);
      settleRef.current = setTimeout(() => {
        if (date !== selectedDateRef.current) onDateSettled(date);
      }, SETTLE_MS);
    },
    [onDateSettled]
  );
  useEffect(() => () => clearTimeout(settleRef.current), []);

  // Map controls ride above the sheet as it moves; once it settles, the map
  // re-centres in what's left (onInsetChange).
  const handleVisible = useCallback((px) => {
    const parent = rootRef.current?.parentElement ?? null;
    parent?.style.setProperty("--sheet-visible", `${Math.round(px)}px`);
  }, []);
  useEffect(() => {
    const parent = rootRef.current?.parentElement;
    if (isDesktop) {
      parent?.style.removeProperty("--sheet-visible");
      onInsetChange?.(0);
    }
  }, [isDesktop, onInsetChange]);

  const tabs = (
    <div className="photo-panel-tabs" role="tablist" aria-label="Photos">
      {[
        ["map", "Photo map"],
        ["stories", "Stories"],
      ].map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`${tabsId}-${id}`}
          aria-selected={tab === id}
          aria-controls={`${tabsId}-${id}-panel`}
          className={`photo-panel-tab${tab === id ? " is-active" : ""}`}
          onClick={() => setTab(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );

  const placeChip = tab === "map" && place && (
    <div className="photo-panel-place">
      <span className="photo-panel-place-chip">
        <MapPin size={14} aria-hidden="true" />
        {place}
        <button type="button" onClick={clearPlace} aria-label={`Show photos from every place, not just ${place}`}>
          <X size={14} aria-hidden="true" />
        </button>
      </span>
    </div>
  );

  const titleRow = tab === "map" && (
    <div className="photo-panel-title-row">
      <h2 className="photo-panel-title" aria-live="polite">
        {title ? formatPhotoDate(title) : status === "loading" ? "Loading…" : "Photo map"}
      </h2>
      {sample && <span className="photo-panel-sample">Sample</span>}
      {!isDesktop && (
        <button
          type="button"
          className="photo-panel-map-button"
          onClick={() => setSnap("collapsed")}
          aria-label="Show the map"
          title="Show the map"
        >
          <MapIcon size={20} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  const body = (inset) => (
    <>
      <div
        id={`${tabsId}-map-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-map`}
        className="photo-panel-tabpanel"
        hidden={tab !== "map"}
      >
        <PhotoMapGrid
          status={status}
          dates={dates}
          byDate={byDate}
          selectedDate={selectedDate}
          selectedPhotoId={selectedId}
          onActiveDateChange={handleActiveDate}
          onPhotoClick={onPhotoClick}
          onRetry={photoMap.reload}
          bottomInset={inset}
        />
      </div>
      <div
        id={`${tabsId}-stories-panel`}
        role="tabpanel"
        aria-labelledby={`${tabsId}-stories`}
        className="photo-panel-tabpanel"
        hidden={tab !== "stories"}
        style={{ paddingBottom: inset }}
      >
        <PhotoGallery {...stories} />
      </div>
    </>
  );

  if (isDesktop) {
    return (
      <>
        <PanelResizer label="Resize photo panel" />
        <aside ref={rootRef} className="photo-panel" aria-label="Photos" inert={covered || undefined}>
          <div className="photo-panel-header">
            {tabs}
            {titleRow}
            {placeChip}
          </div>
          <div className="photo-panel-body">{body(0)}</div>
        </aside>
      </>
    );
  }

  return (
    <div ref={rootRef} className="photo-sheet-anchor">
      <PhotoSheet
        snap={snap}
        onSnapChange={setSnap}
        hidden={hidden || covered}
        onVisibleChange={handleVisible}
        onSettle={onInsetChange}
        label="Photos"
        header={
          <>
            {tabs}
            {titleRow}
            {placeChip}
          </>
        }
      >
        {body}
      </PhotoSheet>
    </div>
  );
}
