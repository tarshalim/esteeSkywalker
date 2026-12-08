import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Earth, Plus } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { getTrips } from "../../lib/tripStore";
import { useDataChanges } from "../../lib/liveSync";
import { useAsync } from "../../hooks/useAsync";
import { useBlogPlaces } from "../../hooks/useBlogPlaces";
import { usePlaceFilter } from "../../hooks/usePlaceFilter";
import { dateTime, dateYear } from "../../lib/dateFilters";
import JourneyPortal from "../JourneyPortal/JourneyPortal";
import BlogCard from "../BlogCard/BlogCard";
import PlaceFilterBar, { PlaceFilterChip } from "../PlaceFilterBar/PlaceFilterBar";
import LoadingSpinner from "../LoadingSpinner/LoadingSpinner";
import "./BlogFeed.css";

const PAGE_SIZE = 6;

const blogDate = (b) => b.postDate ?? b.date;
const blogYears = (b) => [dateYear(blogDate(b))];

/**
 * Homepage blog feed: the shared Continent -> Country -> City/Region filter
 * (PlaceFilterBar) over a continuously loading card grid. Each post is filed
 * under every place it belongs to (its own city, its trip stops, where its
 * photos were taken — lib/blogPlaces), and only destinations that have a
 * story are offered. A sentinel below the grid (IntersectionObserver) reveals
 * the next page as the reader nears the end, so the feed reads as one
 * unbroken scroll.
 *
 * @param {Array} blogs
 * @param {?{countryCode:string,label:string}} globeFilter - selection made on the globe above
 * @param {?function} onClearGlobeFilter
 * @param {?Element} scrollRoot - the scrolling ancestor, used as the observer root
 * @param {boolean} autoLoad - false pauses the infinite loader
 */
export default function BlogFeed({
  blogs,
  globeFilter = null,
  onClearGlobeFilter,
  scrollRoot = null,
  tabsTop = 0,
  autoLoad = true,
  // While the blogs are still being fetched: spinner instead of the empty state.
  loading = false,
}) {
  const { user, canEdit } = useAuth();
  // Same rule as TopNav's "Create Blog": signed-out visitors see it and get sent to log in.
  const canCreate = !user || canEdit;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef(null);

  // Trips give a post its stops; country outlines place photos by GPS.
  const { data: trips, reload: reloadTrips } = useAsync(getTrips, [], []);
  useDataChanges(["trips", "trip_stops"], reloadTrips);

  const published = useMemo(
    () => blogs.filter((b) => b.status === "published").sort((a, b) => dateTime(blogDate(b)) - dateTime(blogDate(a))),
    [blogs]
  );
  const { placesById } = useBlogPlaces(published, trips);
  const tripTitles = useMemo(() => new Map(trips.map((t) => [t.id, t.title])), [trips]);
  const placesOf = useCallback((b) => placesById.get(b.id) ?? [], [placesById]);
  const filter = usePlaceFilter(published, { placesOf, yearsOf: blogYears, timeOf: blogDate });

  const filtered = useMemo(
    () =>
      globeFilter ? filter.filtered.filter((b) => placesOf(b).some((p) => p.countryCode === globeFilter.countryCode)) : filter.filtered,
    [filter.filtered, globeFilter, placesOf]
  );

  useEffect(() => setVisibleCount(PAGE_SIZE), [filter.place, filter.activeYear, filter.sortOrder, globeFilter]);

  const hasActiveFilters = filter.hasActiveFilters || Boolean(globeFilter);
  const clearFilters = () => {
    filter.clearFilters();
    if (globeFilter) onClearGlobeFilter?.();
  };

  const hasMore = visibleCount < filtered.length;

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || !autoLoad) return;
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setVisibleCount((n) => n + PAGE_SIZE),
      { root: scrollRoot, rootMargin: "0px 0px 400px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, scrollRoot, visibleCount, autoLoad]);

  const visible = filtered.slice(0, visibleCount);

  return (
    <section className="blog-feed" aria-labelledby="blog-feed-title">
      <header className="blog-feed-header section-heading-row">
        <h2 id="blog-feed-title">Stories</h2>
        {canCreate && (
          <Link to="/blogs/new" className="section-create">
            <Plus size={14} aria-hidden="true" />
            Create New Story
          </Link>
        )}
      </header>

      <PlaceFilterBar
        filter={filter}
        label="Filter stories"
        noun={["story", "stories"]}
        resultCount={filtered.length}
        className="blog-feed-filters"
        style={{ top: tabsTop }}
        extraActive={Boolean(globeFilter)}
        onClearAll={globeFilter ? onClearGlobeFilter : undefined}
        extraChips={
          globeFilter && (
            <PlaceFilterChip
              icon={Earth}
              label={`Globe: ${globeFilter.label}`}
              clearLabel={`Clear globe filter: ${globeFilter.label}`}
              onClear={onClearGlobeFilter}
            />
          )
        }
      />

      {loading ? (
        <LoadingSpinner size="lg" label="Loading stories…" />
      ) : visible.length === 0 ? (
        <p className="blog-feed-empty">
          No stories here yet
          {filter.placeActive ? ` for ${filter.crumbs.at(-1)}` : globeFilter ? ` for ${globeFilter.label}` : ""}.
          {hasActiveFilters && (
            <>
              {" "}
              <button type="button" className="blog-feed-empty-reset" onClick={clearFilters}>
                Clear filters
              </button>
            </>
          )}
        </p>
      ) : (
        <div className="blog-feed-grid">
          {visible.map((blog, i) => (
            <BlogCard
              key={blog.id}
              blog={blog}
              tripName={blog.tripId ? tripTitles.get(blog.tripId) : ""}
              delay={(i % PAGE_SIZE) * 0.06}
            />
          ))}
        </div>
      )}

      {hasMore && <div ref={sentinelRef} className="blog-feed-sentinel" aria-hidden="true" />}

      <div className="blog-feed-footer">
        <JourneyPortal storyCount={published.length} />
      </div>
    </section>
  );
}
