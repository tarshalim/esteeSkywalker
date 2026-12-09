import { useMemo } from "react";
import { Play, Plus } from "lucide-react";
import { FilterSelect } from "../FilterControls/FilterControls";
import LoadingSpinner from "../LoadingSpinner/LoadingSpinner";
import { tripLabel } from "../../lib/hierarchy";
import { openMediaLabel } from "../../lib/media";
import { photoArea } from "../../lib/photoPlace";
import { webCopiesOf } from "../../lib/webCopies";
import WebImage from "../WebImage/WebImage";
import { gridImage, groupByMonth, tripIdOf, tripsWithPhotos } from "./photoTiles";
import "./PhotoGrid.css";

// Every tile is drawn at one size, so the browser can pick from srcSet and
// reserve the space before the image arrives.
const TILE_PX = 240;
const TILE_SIZES = "(max-width: 767px) 34vw, 200px";

function Tile({ item, onOpen }) {
  const { src, srcSet } = gridImage(item);
  // An uploaded photo's web copies follow from its address (lib/webCopies);
  // WebImage falls back to the photo itself if they aren't there yet.
  const copies = item.type !== "video" && !item.webCopies && webCopiesOf(item.url);
  return (
    <button type="button" className="photo-grid-tile" onClick={() => onOpen(item)} aria-label={openMediaLabel(item)}>
      {copies ? (
        <WebImage
          src={item.url}
          sizes={TILE_SIZES}
          width={TILE_PX}
          height={TILE_PX}
          alt={photoArea(item)}
          loading="lazy"
          decoding="async"
        />
      ) : src ? (
        <img
          src={src}
          srcSet={srcSet}
          sizes={srcSet ? TILE_SIZES : undefined}
          width={TILE_PX}
          height={TILE_PX}
          alt={photoArea(item)}
          loading="lazy"
          decoding="async"
        />
      ) : (
        <span className="photo-grid-placeholder" aria-hidden="true" />
      )}
      {item.type === "video" && (
        <span className="photo-grid-video" aria-hidden="true">
          <Play size={12} strokeWidth={2.5} fill="currentColor" />
        </span>
      )}
    </button>
  );
}

/**
 * The globe's Grid mode: every photo the visitor may see (photos in published
 * stories for everyone, standalone uploads for their owner, as the database
 * already decides), newest first under month headings. Photos without GPS are
 * here too, though the map can't place them. The globe's place/year filter
 * and the navbar search have already narrowed `photos`; the trip filter is
 * the grid's own.
 *
 * @param {object[]} photos - normalized media (lib/media collectMedia)
 * @param {object[]} trips
 * @param {Map<string, object>} blogsById
 * @param {string} tripFilter - a trip id, or "" for every trip
 * @param {function(string)} onTripFilterChange
 * @param {function(object, object[])} onOpen - the photo and the list the viewer pages through
 * @param {?function()} onUpload - owners only: opens the upload dialog
 */
export default function PhotoGrid({ photos, trips, blogsById, tripFilter, onTripFilterChange, onOpen, onUpload = null, loading = false }) {
  const shown = useMemo(
    () => (tripFilter ? photos.filter((p) => tripIdOf(p, blogsById) === tripFilter) : photos),
    [photos, tripFilter, blogsById]
  );
  const groups = useMemo(() => groupByMonth(shown), [shown]);
  // The viewer pages through the grid in the order it's shown.
  const ordered = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const tripOptions = useMemo(() => tripsWithPhotos(photos, trips, blogsById, tripFilter), [photos, trips, blogsById, tripFilter]);
  const count = shown.length;

  return (
    <section className="photo-grid" aria-label="Photos" data-tour="photo-grid">
      <div className="photo-grid-header">
        <h2 className="photo-grid-title">
          Photos <span className="photo-grid-count">{loading ? "" : count}</span>
        </h2>
        {(tripOptions.length > 0 || tripFilter) && (
          <FilterSelect
            label="All trips"
            value={tripFilter}
            onChange={onTripFilterChange}
            options={tripOptions.map((t) => ({ value: t.id, label: tripLabel(t) }))}
          />
        )}
        {onUpload && (
          // The app's create-button style (.section-create), as "Create New Trip".
          <button type="button" className="section-create" onClick={onUpload}>
            <Plus size={14} strokeWidth={2.75} aria-hidden="true" />
            Add Photos
          </button>
        )}
      </div>

      {loading && count === 0 && <LoadingSpinner label="Loading photos…" />}
      {!loading && count === 0 && <p className="photo-grid-empty">No photos match these filters.</p>}

      {groups.map((group) => (
        <div key={group.key} className="photo-grid-group">
          <h3 className="photo-grid-month">{group.label}</h3>
          <div className="photo-grid-tiles">
            {group.items.map((item) => (
              <Tile key={item.id} item={item} onOpen={(photo) => onOpen(photo, ordered)} />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
