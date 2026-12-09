import { useMemo } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { getStoryCards } from "../../lib/blogStore";
import { storyFooter } from "../../lib/relatedStories";
import { realCover } from "../../lib/media";
import { useAsync } from "../../hooks/useAsync";
import { useNearScreen } from "../../hooks/useNearScreen";
import BlogCard from "../BlogCard/BlogCard";
import WebImage from "../WebImage/WebImage";
import CoverPlaceholder from "../CoverPlaceholder/CoverPlaceholder";
import "./MoreStories.css";

const EMPTY = [];

/** A previous/next link: small fixed-size thumbnail, direction and title. */
function NeighbourLink({ story, direction }) {
  const isPrev = direction === "prev";
  const cover = realCover(story.coverImage);
  const Arrow = isPrev ? ArrowLeft : ArrowRight;
  return (
    <Link to={`/blogs/${story.id}`} rel={direction} className={`more-stories-neighbour more-stories-neighbour--${direction}`}>
      <span className="more-stories-thumb" aria-hidden="true">
        {cover ? (
          <WebImage src={cover} only={480} width="96" height="72" loading="lazy" decoding="async" />
        ) : (
          <CoverPlaceholder variant="blog" seed={story.id} compact />
        )}
      </span>
      <span className="more-stories-neighbour-text">
        <span className="more-stories-neighbour-label">
          {isPrev && <Arrow size={13} aria-hidden="true" />}
          {isPrev ? "Previous story" : "Next story"}
          {!isPrev && <Arrow size={13} aria-hidden="true" />}
        </span>
        <span className="more-stories-neighbour-title">{story.title || "Untitled story"}</span>
      </span>
    </Link>
  );
}

/**
 * The footer of a published story page: "Continue the journey" (previous
 * and next story in its trip, plus the whole trip) and "More stories" (up to
 * six related ones, see lib/relatedStories; desktop shows the first three in
 * one row, a phone swipes through all of them). Nothing is fetched until the
 * footer nears the screen; then one slim query loads every published story.
 * Renders nothing when there's no trip and no other story.
 */
export default function MoreStories({ blog, trip = null }) {
  const [ref, near] = useNearScreen();
  const { data: stories, loading } = useAsync(() => (near ? getStoryCards() : null), [near], null);
  const { journey, more } = useMemo(() => storyFooter(blog, stories ?? EMPTY, trip), [blog, stories, trip]);

  const pending = near && loading;
  // A failed load just leaves the footer off; the story itself is unaffected.
  const ready = near && !loading && stories != null;
  const showJourney = ready && journey != null;
  const showMore = ready && more.length > 0;

  return (
    <div ref={ref} className="more-stories" aria-busy={pending ? "true" : undefined}>
      {pending && <div className="more-stories-skeleton" aria-hidden="true" />}

      {(showJourney || showMore) && (
        <div className="more-stories-inner">
          {showJourney && (
            <nav className="more-stories-section" aria-labelledby="continue-journey-title">
              <div className="more-stories-head">
                <h2 id="continue-journey-title">Continue the journey</h2>
                <p className="more-stories-sub">
                  {trip?.title ? <>Part of <strong>{trip.title}</strong> · </> : null}
                  {journey.total > 1 ? `Story ${journey.position} of ${journey.total}` : "The only story from this trip so far"}
                </p>
              </div>
              {(journey.prev || journey.next) && (
                <div className="more-stories-neighbours">
                  {journey.prev ? <NeighbourLink story={journey.prev} direction="prev" /> : <span className="more-stories-spacer" />}
                  {journey.next && <NeighbourLink story={journey.next} direction="next" />}
                </div>
              )}
              <Link to={`/trips/${blog.tripId}`} className="more-stories-all">
                See the whole trip <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </nav>
          )}

          {showMore && (
            <section className="more-stories-section" aria-labelledby="more-stories-title">
              <div className="more-stories-head">
                <h2 id="more-stories-title">More stories</h2>
              </div>
              <div className="more-stories-row">
                {more.map((story) => (
                  <BlogCard key={story.id} blog={story} small />
                ))}
              </div>
              <Link to="/blogs" className="more-stories-all more-stories-all--small">
                All stories <ArrowRight size={13} aria-hidden="true" />
              </Link>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
