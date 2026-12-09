import { useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { getBlogMusic, musicKey } from "../../lib/music";
import { isPublished } from "../../lib/blogStore";
import BlockView from "../Editor/BlockView";
import CanvasReadOnlyView from "../Editor/Canvas/CanvasReadOnlyView";
import StoryView from "../StoryView/StoryView";
import { chooseStoryLayout } from "../../lib/story/storyLayout";
import { storyPageStyle } from "../../lib/story/pageStyle";
import BackgroundAudioPlayer from "../BackgroundAudioPlayer/BackgroundAudioPlayer";
import WebImage from "../WebImage/WebImage";
import { realCover } from "../../lib/media";
import { importCanvasLayout } from "../../lib/canvasLayout";
import { countryCodeToFlagEmoji } from "../../lib/countries";
import { formatBlogDate } from "../../lib/dateFilters";
import { hasCoords } from "../../lib/geo";
import { GLOBE_HASH } from "../../lib/routes";
import { useAuth } from "../../lib/auth";
import SectionThread from "../SectionComments/SectionThread";
import { useSectionThreads } from "../SectionComments/useSectionThreads";
import "./BlogReader.css";

// What a reader would call each kind of section; stickers and decor aren't
// worth a discussion, so they get no trigger.
const SECTION_LABELS = {
  text: "this passage",
  textbox: "this passage",
  note: "this note",
  image: "this photo",
  polaroid: "this photo",
  collage: "these photos",
  video: "this video",
  viewfinder: "this video",
  audio: "this audio",
};

/**
 * The reading page of a story: a full-width page in the story's page colour,
 * a clean cover, the title and details under it, then the story itself
 * (story format, or the classic page for stories not converted yet).
 * Shared by BlogDetail and the editor's Preview so the preview is exactly
 * what readers get. `toolbar` sits above the title (back link, and the
 * owner's tools); `footer` follows the story (BlogDetail's related stories);
 * `preview` keeps links from leaving unsaved edits.
 */
export default function BlogReader({ blog, trip = null, toolbar = null, footer = null, preview = false }) {
  const navigate = useNavigate();
  const music = getBlogMusic(blog);
  const linkLocation = hasCoords(blog.location) && !preview;
  const cover = realCover(blog.coverImage);
  const { user, canEdit } = useAuth();
  const published = isPublished(blog);
  // Comments are for published posts; the editor preview may not even be saved.
  const threads = useSectionThreads(blog.id, { enabled: !preview && published, viewerKey: user?.id });
  const canvasDoc = useMemo(() => importCanvasLayout(blog.canvas), [blog.canvas]);
  // Story format or classic page (lib/story/storyLayout.js). Owners can preview
  // the converted layout before it's switched on with ?layout=new.
  const { search } = useLocation();
  const preferNew = canEdit && new URLSearchParams(search).get("layout") === "new";
  const threadKey = [...Object.keys(threads.bySection ?? {}), ...Object.keys(threads.reactions ?? {})].sort().join("|");
  const layout = useMemo(
    () => chooseStoryLayout(blog, { preferNew, threadIds: threadKey ? threadKey.split("|") : [] }),
    [blog, preferNew, threadKey]
  );
  // The page colour fills the whole screen; classic stories sit on the default page.
  const page = storyPageStyle(layout.mode === "story" ? layout.story.page : null);

  const anchorFor = (section) => {
    const label = SECTION_LABELS[section.kind];
    return threads.enabled && label ? <SectionThread sectionId={section.id} threads={threads} label={label} /> : null;
  };
  // A merged caption's own id only gets a widget when readers already used it.
  const storyAnchorFor = (section) => {
    if (section.alias && !threads.bySection?.[section.id]?.length && !threads.reactions?.[section.id]) return null;
    return anchorFor(section);
  };

  const place = blog.location?.name;
  const date = formatBlogDate(blog, "long");

  return (
    <article
      className={`story-page${cover ? "" : " story-page--no-cover"}${preview ? " story-page--preview" : ""}`}
      style={page.style}
      data-story-layout={layout.mode}
    >
      {cover && (
        <figure className="story-page-cover">
          {/* Decorative: the title right under it says what the story is. */}
          <WebImage src={cover} sizes="100vw" alt="" decoding="async" fetchPriority="high" />
        </figure>
      )}

      <header className="story-page-header">
        {toolbar}
        <h1 className="story-page-title">{blog.title}</h1>
        <ul className="story-page-meta" aria-label="Story details">
          {place && (
            <li>
              {linkLocation ? (
                <button
                  type="button"
                  className="story-page-place"
                  onClick={() =>
                    navigate({ pathname: "/", hash: GLOBE_HASH }, { state: { focusLat: blog.location.lat, focusLng: blog.location.lng, focusBlogId: blog.id } })
                  }
                  title="View on the globe"
                >
                  <span aria-hidden="true">📍</span> {place}
                </button>
              ) : (
                <>
                  <span aria-hidden="true">📍</span> {place}
                </>
              )}
            </li>
          )}
          {blog.countryCode && (
            <li>
              <span aria-hidden="true">{countryCodeToFlagEmoji(blog.countryCode)}</span> {blog.countryName}
            </li>
          )}
          {date && <li>{date}</li>}
          {blog.authorName && <li>by {blog.authorName}</li>}
          {trip?.title && (
            <li>
              Part of{" "}
              {trip.id && !preview ? (
                <Link to={`/trips/${trip.id}`} className="story-page-trip">
                  {trip.title}
                </Link>
              ) : (
                <strong>{trip.title}</strong>
              )}
            </li>
          )}
        </ul>
      </header>

      <div className="story-page-body">
        {/* Story-format posts (saved, or converted on display) render as a story; otherwise
            canvas-authored posts render as their classic page and older posts keep the block list. */}
        {layout.mode === "story" ? (
          <StoryView story={layout.story} bare renderAnchor={threads.enabled ? storyAnchorFor : null} />
        ) : canvasDoc ? (
          <div className="story-page-classic">
            <CanvasReadOnlyView doc={canvasDoc} renderAnchor={threads.enabled ? anchorFor : null} />
          </div>
        ) : (
          <div className="story-page-classic story-page-blocks">
            {(blog.blocks ?? []).map((block) => (
              <div key={block.id} className="section-anchor" data-section-id={block.id}>
                <BlockView block={block} editable={false} />
                {anchorFor(block)}
              </div>
            ))}
          </div>
        )}
      </div>

      {footer}

      {music && <BackgroundAudioPlayer key={musicKey(music)} music={music} fallbackTitle={blog.title} />}
    </article>
  );
}
