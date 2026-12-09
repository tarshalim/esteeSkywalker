import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, LoaderCircle, Pencil, Plane, Plus, Scissors, Trash2 } from "lucide-react";
import TripDialog from "../TripPicker/TripDialog";
import CoverPlaceholder from "../CoverPlaceholder/CoverPlaceholder";
import { blogPreview } from "../../lib/blogPreview";
import { collectMedia, realCover } from "../../lib/media";
import { deleteTrip, getTrips, saveTrip } from "../../lib/tripStore";
import { getPins } from "../../lib/pinStore";
import { getPhotos } from "../../lib/photoStore";
import { allCompanions, routeLabel, sortPostsByJourney, sortStops } from "../../lib/hierarchy";
import { useDataChanges } from "../../lib/liveSync";
import { useAuth } from "../../lib/auth";
import { useAsync } from "../../hooks/useAsync";
import { useBlogPlaces } from "../../hooks/useBlogPlaces";
import { usePlaceFilter } from "../../hooks/usePlaceFilter";
import { dateYear, formatBlogDate, formatDateRange } from "../../lib/dateFilters";
import { makePlace, uniquePlaces } from "../../lib/blogPlaces";
import { countryCodeToFlagEmoji } from "../../lib/countries";
import PlaceFilterBar from "../PlaceFilterBar/PlaceFilterBar";
import { findArt } from "../../data/scrapbookArt";
import { errorMessage } from "../../lib/errors";
import { joinNames, newBlogInTripPath, ticketCode, travellerNames, tripCountryCodes, tripPath } from "../../lib/tripPass";
import Barcode from "./Barcode";
import CountryFlags from "./CountryFlags";
import "./TripStories.css";
import WebImage from "../WebImage/WebImage";

/** At most this many post slips fan out of an envelope. */
const MAX_SLIPS = 3;
/** At most this many stops are listed on a pass; the rest fold behind "Read more". */
const MAX_PASS_STOPS = 3;
/** Slip width (% of the pass) by how many are fanned; narrow enough that they barely overlap. */
const SLIP_WIDTH = [0, 64, 48, 36];
/** Travel sticker that marks each slip's tab: airplane, passport, globe. */
const TAB_ART = ["travel3-09", "travel3-04", "travel3-02"].map(findArt);

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Every calendar year a trip spans (start through end). */
const tripYears = (trip) => {
  const start = dateYear(trip.startDate);
  const end = dateYear(trip.endDate);
  if (!Number.isFinite(start)) return [];
  const years = [];
  for (let y = start; y <= (Number.isFinite(end) && end >= start ? end : start); y += 1) years.push(y);
  return years;
};
const tripStart = (trip) => trip.startDate;

/** Fan position for slip `i` of `n`: -1 (left) … 0 … 1 (right). */
const fanOffset = (i, n) => (n === 1 ? 0 : (i / (n - 1)) * 2 - 1);

/** Side-by-side place of slip `i` of `n` along the pass, so each one's text can be read. */
function slipPlace(i, n) {
  const width = SLIP_WIDTH[n];
  const left = ((fanOffset(i, n) + 1) / 2) * (100 - width);
  return { left: `${left}%`, width: `${width}%` };
}

function slipVariants(i, n, reduceMotion) {
  const off = fanOffset(i, n);
  return {
    rest: { x: `${off * -14}%`, y: 4, rotate: 0, transition: { duration: reduceMotion ? 0 : 0.25, ease: "easeIn" } },
    open: {
      x: "0%",
      y: -152 + Math.abs(off) * 6,
      rotate: off * 2.5,
      transition: reduceMotion
        ? { duration: 0 }
        : { type: "spring", stiffness: 260, damping: 22, delay: i * 0.05 },
    },
  };
}
/**
 * "My Trips" on the homepage: one envelope per trip. Its published posts sit
 * tucked behind it as paper slips with a coloured tab peeking out, and fan up
 * out of the envelope on hover (or via the stories count on touch). The
 * envelope opens the trip's page (/trips/:id); each slip opens its post. Editors get
 * inline edit/delete.
 *
 * @param {{ blogs: Array, onCreateTrip?: ?function(): void }} props - every post
 *   (the homepage already loads them); `onCreateTrip` starts the new-trip flow
 *   from the "Create New Trip" button beside the heading.
 */
export default function TripStories({ blogs, onCreateTrip = null }) {
  const { user, canEdit } = useAuth();
  // Same rule as TopNav's "Create Blog": signed-out visitors see it and get sent to log in.
  const canCreate = Boolean(onCreateTrip) && (!user || canEdit);
  const { data: trips, setData: setTrips, loading, reload: reloadTrips } = useAsync(getTrips, [], []);
  const { data: pins, reload: reloadPins } = useAsync(getPins, [], []);
  const { data: photos, reload: reloadPhotos } = useAsync(getPhotos, [], []);
  // The trip whose edit dialog is open. Its stops aren't editable here — only on the 3D globe.
  const [editing, setEditing] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  useDataChanges(["trips", "trip_companions", "trip_stops", "locations"], () => {
    reloadTrips();
    reloadPins();
  });
  useDataChanges(["gallery_items"], reloadPhotos);

  const pinTitles = useMemo(() => new Map(pins.map((p) => [p.id, p.title])), [pins]);
  const pinsById = useMemo(() => new Map(pins.map((p) => [p.id, p])), [pins]);

  // Gallery uploads plus the photos inside the trip's published posts (covers,
  // canvas images) — most trips' photos only ever live in their posts.
  const photoCounts = useMemo(() => {
    const map = new Map();
    for (const p of collectMedia(photos, blogs)) if (p.tripId) map.set(p.tripId, (map.get(p.tripId) ?? 0) + 1);
    return map;
  }, [photos, blogs]);

  // Newest first: the exact reverse of the trip page's trail.
  const postsByTrip = useMemo(() => {
    const map = new Map();
    for (const b of blogs) {
      if (!b.tripId || b.status !== "published") continue;
      if (!map.has(b.tripId)) map.set(b.tripId, []);
      map.get(b.tripId).push(b);
    }
    const tripsById = new Map(trips.map((t) => [t.id, t]));
    for (const [tripId, list] of map) map.set(tripId, sortPostsByJourney(list, tripsById.get(tripId)).reverse());
    return map;
  }, [blogs, trips]);

  const destinationOf = useCallback(
    (trip) => {
      const post = postsByTrip.get(trip.id)?.[0];
      return pinTitles.get(trip.locationId) ?? post?.location?.name ?? post?.countryName ?? "";
    },
    [pinTitles, postsByTrip]
  );

  // Where each trip went, in the same Continent -> Country -> City terms as
  // "My Blogs": its stops, else its posts' places and its home pin's.
  const publishedBlogs = useMemo(() => blogs.filter((b) => b.status === "published"), [blogs]);
  const { placesById, countryFeatures } = useBlogPlaces(publishedBlogs, trips);
  const tripPlaces = useMemo(() => {
    const map = new Map();
    for (const trip of trips) {
      const stops = sortStops(trip.stops ?? []).filter((s) => s.countryCode || s.country || s.continent);
      let candidates = stops.map((s) =>
        makePlace({ continent: s.continent, countryCode: s.countryCode, country: s.country, city: s.locationName }, countryFeatures)
      );
      if (candidates.length === 0) {
        candidates = (postsByTrip.get(trip.id) ?? []).flatMap((b) => placesById.get(b.id) ?? []);
        const pin = pinsById.get(trip.locationId);
        if (pin?.countryCode) {
          candidates.push(makePlace({ countryCode: pin.countryCode, country: pin.countryName, city: pin.city }, countryFeatures));
        }
      }
      map.set(trip.id, uniquePlaces(candidates));
    }
    return map;
  }, [trips, postsByTrip, placesById, pinsById, countryFeatures]);
  const placesOf = useCallback((trip) => tripPlaces.get(trip.id) ?? [], [tripPlaces]);
  // Its own instance: filtering trips never touches the "My Blogs" filter below.
  const filter = usePlaceFilter(trips, { placesOf, yearsOf: tripYears, timeOf: tripStart });
  const visibleTrips = filter.filtered;

  const handleSave = useCallback(
    async (draft) => {
      const saved = await saveTrip({ ...editing, ...draft });
      setTrips((prev) => prev.map((t) => (t.id === saved.id ? saved : t)));
      setEditing(null);
    },
    [editing, setTrips]
  );

  const handleDelete = useCallback(
    async (trip) => {
      const count = postsByTrip.get(trip.id)?.length ?? 0;
      const detail = count > 0 ? ` Its ${count} post${count === 1 ? "" : "s"} stay, just no longer in this trip.` : "";
      if (!window.confirm(`Delete “${trip.title}”?${detail}`)) return;
      setDeletingId(trip.id);
      try {
        await deleteTrip(trip.id);
        setTrips((prev) => prev.filter((t) => t.id !== trip.id));
      } catch (err) {
        window.alert(errorMessage(err));
      } finally {
        setDeletingId(null);
      }
    },
    [postsByTrip, setTrips]
  );

  // With no trips yet, only someone who can start one gets the (empty) section.
  if (loading || (trips.length === 0 && !canCreate)) return null;

  return (
    <section className="trip-stories" aria-labelledby="trip-stories-title" data-tour="trips">
      <header className="trip-stories-header">
        <div className="section-heading-row">
          <h2 id="trip-stories-title">My Trips</h2>
          {canCreate && (
            <button type="button" className="section-create" onClick={onCreateTrip}>
              <Plus size={14} aria-hidden="true" />
              Create New Trip
            </button>
          )}
        </div>
        <p>
          {trips.length > 0
            ? `${plural(trips.length, "trip")} — hover a boarding pass (or tap its stories count) to peek at its stories`
            : "No trips yet — pin a place on the globe to start your first one."}
        </p>
      </header>

      {trips.length > 1 && (
        <PlaceFilterBar
          filter={filter}
          label="Filter trips"
          noun={["trip", "trips"]}
          resultCount={visibleTrips.length}
          className="trip-stories-filters"
        />
      )}

      {trips.length > 0 && visibleTrips.length === 0 && (
        <p className="trip-stories-empty">
          No trips here yet{filter.placeActive ? ` for ${filter.crumbs.at(-1)}` : ""}.{" "}
          <button type="button" className="trip-stories-empty-reset" onClick={filter.clearFilters}>
            Clear filters
          </button>
        </p>
      )}

      <div className="trip-stories-grid">
        {visibleTrips.map((trip) => (
          <TripEnvelope
            key={trip.id}
            trip={trip}
            posts={postsByTrip.get(trip.id) ?? []}
            photoCount={photoCounts.get(trip.id) ?? 0}
            destination={destinationOf(trip)}
            countryCodes={tripCountryCodes({ stops: sortStops(trip.stops ?? []) }, placesOf(trip))}
            canEdit={canEdit}
            deleting={deletingId === trip.id}
            onEdit={() => setEditing(trip)}
            onDelete={() => handleDelete(trip)}
          />
        ))}
      </div>

      <AnimatePresence>
        {editing && (
          <TripDialog
            trip={editing}
            itinerary={false}
            locationTitle={destinationOf(editing) || "this location"}
            home={pins.find((p) => p.id === editing.locationId) ?? null}
            onSave={handleSave}
            onCancel={() => setEditing(null)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}

/**
 * The pass's itinerary: each stop on a dotted timeline with its dates (and how
 * many of the trip's stories are filed under it), and — for editors — an
 * always-there "Add blogs" that starts a post in this trip. Stops themselves
 * are only added on the 3D globe.
 *
 * A trip with no stops yet but with stories falls back to a timeline of those
 * stories (where/when each was written), marked as stories rather than stops.
 */
function PassItinerary({ stops, posts, tripTitle, addBlogHref }) {
  // Long itineraries fold behind "Read more" so passes keep one height in the grid.
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const toggle = () => setExpanded((e) => !e);

  if (stops.length > 0) {
    const shown = expanded ? stops : stops.slice(0, MAX_PASS_STOPS);
    const hidden = stops.length - MAX_PASS_STOPS;
    return (
      <div className="trip-pass-itinerary">
        <span className="trip-pass-label">Itinerary</span>
        <ol id={listId} className="trip-pass-stops">
          {shown.map((stop) => {
            const storyCount = posts.filter((p) => p.stopId === stop.id).length;
            return (
              <li key={stop.id} className="trip-pass-stop">
                <span className="trip-pass-stop-name">
                  {stop.countryCode && <span aria-hidden="true">{countryCodeToFlagEmoji(stop.countryCode)} </span>}
                  {stop.locationName}
                </span>
                {storyCount > 0 && <span className="trip-pass-stop-stories">{storyCount === 1 ? "1 story" : `${storyCount} stories`}</span>}
                <span className="trip-pass-stop-date">{formatDateRange(stop.startDate, stop.endDate, "short")}</span>
              </li>
            );
          })}
        </ol>
        <ItineraryToggle hidden={hidden} noun="stop" expanded={expanded} controls={listId} onToggle={toggle} />
        <AddBlogLink href={addBlogHref} tripTitle={tripTitle} />
      </div>
    );
  }

  // No stops: walk the trip's stories oldest-first (`posts` is newest-first), as journey entries.
  const journey = [...posts].reverse();
  const shown = expanded ? journey : journey.slice(0, MAX_PASS_STOPS);
  const hidden = journey.length - MAX_PASS_STOPS;
  return (
    <div className="trip-pass-itinerary">
      <span className="trip-pass-label">{journey.length > 0 ? "Itinerary · from stories" : "Itinerary"}</span>
      {journey.length > 0 ? (
        <ol id={listId} className="trip-pass-stops">
          {shown.map((post) => (
            <li key={post.id} className="trip-pass-stop trip-pass-stop--story">
              <span className="trip-pass-stop-name">
                {post.countryCode && <span aria-hidden="true">{countryCodeToFlagEmoji(post.countryCode)} </span>}
                {post.location?.name || post.countryName || post.title || "Untitled story"}
              </span>
              <span className="trip-pass-stop-date">{formatBlogDate(post)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="trip-pass-stops-empty">No stops or stories yet</p>
      )}
      <ItineraryToggle hidden={hidden} noun="story" expanded={expanded} controls={listId} onToggle={toggle} />
      {journey.length > 0 && addBlogHref && <p className="trip-pass-stops-empty">No stops yet — add them on the globe.</p>}
      <AddBlogLink href={addBlogHref} tripTitle={tripTitle} />
    </div>
  );
}

/** "Read more (+N stops)" / "Show less" under a folded itinerary; nothing when it all fits. */
function ItineraryToggle({ hidden, noun, expanded, controls, onToggle }) {
  if (hidden <= 0) return null;
  const more = noun === "story" ? (hidden === 1 ? "1 story" : `${hidden} stories`) : plural(hidden, noun);
  return (
    <button type="button" className="trip-pass-more" aria-expanded={expanded} aria-controls={controls} onClick={onToggle}>
      {expanded ? "Show less" : `Read more (+${more})`}
      <ChevronDown size={12} className="trip-pass-more-icon" aria-hidden="true" />
    </button>
  );
}

function AddBlogLink({ href, tripTitle }) {
  if (!href) return null;
  return (
    <Link to={href} className="trip-pass-add-blog" aria-label={`Add a blog to ${tripTitle}`}>
      <Plus size={12} aria-hidden="true" />
      Add blogs
    </Link>
  );
}

/**
 * One post's slip of notebook paper: its title and date, the opening words of
 * its story, and its cover (or first photo) as an avatar in the top-right
 * corner. Without a photo it's just the paper.
 */
function StorySlip({ post, open }) {
  const { text, isFallback, thumb } = useMemo(() => blogPreview(post), [post]);
  const [brokenThumb, setBrokenThumb] = useState("");
  return (
    <Link to={`/blogs/${post.id}`} className="trip-env-slip-link" tabIndex={open ? undefined : -1}>
      <span className="trip-env-slip-head">
        <span className="trip-env-slip-text">
          <span className="trip-env-slip-title">{post.title || "Untitled story"}</span>
          <span className="trip-env-slip-date">{formatBlogDate(post)}</span>
        </span>
        {thumb && thumb !== brokenThumb && (
          <WebImage className="trip-env-slip-avatar" src={thumb} sizes="42px" loading="lazy" onError={() => setBrokenThumb(thumb)} />
        )}
      </span>
      <span className={`trip-env-slip-snippet${isFallback ? " is-fallback" : ""}`}>{text}</span>
    </Link>
  );
}

function TripEnvelope({ trip, posts, photoCount, destination, countryCodes, canEdit, deleting, onEdit, onDelete }) {
  const reduceMotion = useReducedMotion();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  // With more posts than slips, the last slip becomes "+N more" so the fan
  // always accounts for every story the stub counts.
  const overflow = posts.length > MAX_SLIPS;
  const slips = overflow ? [...posts.slice(0, MAX_SLIPS - 1), { id: "__more", more: posts.length - (MAX_SLIPS - 1) }] : posts;
  // The trip's own cover, else its newest post's.
  const cover = trip.coverImage || posts.map((p) => realCover(p.coverImage)).find(Boolean);
  // Everyone on board: whoever published the trip's posts (stamped onto each
  // post as `authorName` server-side), then the companions who came along.
  const travellers = travellerNames(
    posts.map((p) => p.authorName),
    allCompanions(trip)
  );
  const passengerName = joinNames(travellers);
  const dateRange = formatDateRange(trip.startDate, trip.endDate);
  // A multi-stop trip reads first stop -> last stop; otherwise home -> its destination.
  const stops = sortStops(trip.stops ?? []);
  const route = routeLabel(trip);
  const from = stops.length > 1 ? stops[0].locationName : "Home";
  const to = stops.at(-1)?.locationName || destination || "Somewhere";
  const via = stops.length > 2 ? plural(stops.length - 2, "stop") : null;
  // The trip's own page: its stories (grid or ridden as a trail) and all its media.
  const tripHref = tripPath(trip.id);
  // The editor starts inside this trip (and at its pin) from `trip` alone.
  const addBlogHref = newBlogInTripPath(trip.id);
  const slipsId = `trip-slips-${trip.id}`;

  // While open, a click/tap outside the envelope or Esc tucks the slips back in.
  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Tabbing out of an open envelope closes it too.
  const onBlur = (e) => {
    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  };

  // Opened by a tap or the keyboard, the slips fan up above the pass: if that
  // would put them under the fixed TopNav (a pass near the top of a phone
  // screen), scroll the page so the fan sits just below the nav. Hover-opens
  // never scroll, so the page doesn't move under a mouse.
  const revealSlips = () => {
    const el = rootRef.current;
    if (!el) return;
    const scroller = el.closest(".landing-page") ?? document.scrollingElement;
    const navRoom = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
    const fanRoom = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
    if (el.getBoundingClientRect().top - fanRoom < navRoom) {
      el.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
    }
  };

  // A mouse hover fans the slips out (touch has no hover, so it relies on the click below).
  const hasSlips = slips.length > 0;
  const onPointerEnter = (e) => {
    if (hasSlips && e.pointerType === "mouse") setOpen(true);
  };
  const onPointerLeave = (e) => {
    if (e.pointerType === "mouse") setOpen(false);
  };

  return (
    <motion.article
      ref={rootRef}
      className={`trip-env${open ? " is-open" : ""}`}
      initial={reduceMotion ? false : { opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      animate={open ? "open" : "rest"}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onBlur={onBlur}
    >
      {slips.length > 0 && (
        <ul id={slipsId} className="trip-env-slips" aria-label={`Stories from ${trip.title}`}>
          {slips.map((post, i) => (
            <motion.li
              key={post.id}
              className={`trip-env-slip trip-env-slip--${i}`}
              style={{ ...slipPlace(i, slips.length), "--slip-z": MAX_SLIPS - i }}
              variants={slipVariants(i, slips.length, reduceMotion)}
            >
              {TAB_ART[i] ? (
                <img
                  className="trip-env-slip-tab"
                  src={TAB_ART[i].src}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                />
              ) : (
                <span className="trip-env-slip-tab trip-env-slip-tab--plain" aria-hidden="true" />
              )}
              {/* Closed slips sit behind the pass; keep them out of the tab order until revealed. */}
              {post.more ? (
                <Link to={tripHref} className="trip-env-slip-link" tabIndex={open ? undefined : -1}>
                  <span className="trip-env-slip-head">
                    <span className="trip-env-slip-text">
                      <span className="trip-env-slip-title">{post.more} more stories</span>
                    </span>
                    <span className="trip-env-slip-more-count" aria-hidden="true">+{post.more}</span>
                  </span>
                  <span className="trip-env-slip-snippet is-fallback">See all {posts.length} in this trip</span>
                </Link>
              ) : (
                <StorySlip post={post} open={open} />
              )}
            </motion.li>
          ))}
        </ul>
      )}

      {/* The front is a boarding pass: main stub + tear-away stub. */}
      <div className="trip-env-front">
        <div className="trip-pass">
          <div className="trip-pass-main">
            <header className="trip-pass-header">
              <Plane size={13} aria-hidden="true" />
              <span>Boarding pass</span>
            </header>

            <div className="trip-pass-body">
              {cover ? (
                <WebImage className="trip-pass-thumb" src={cover} sizes="46px" loading="lazy" />
              ) : (
                <CoverPlaceholder variant="trip" seed={trip.id} compact className="trip-pass-thumb" />
              )}
              <div className="trip-pass-fields">
                {/* Top: where (flags + title) and the route under it. */}
                <div className="trip-pass-headline">
                  <h3 className="trip-env-title" title={trip.title}>
                    <CountryFlags codes={countryCodes} className="trip-pass-flags" />
                    {/* Stretched over the whole front so the card is one big target. */}
                    <Link to={tripHref} className="trip-env-link">
                      {trip.title}
                    </Link>
                  </h3>
                  <p className="trip-pass-route" title={route || `${from} → ${to}`}>
                    <span className="trip-pass-route-end">{from}</span>
                    <Plane size={11} className="trip-pass-route-plane" aria-label="to" />
                    <span className="trip-pass-route-end">{to}</span>
                    {via && <span className="trip-pass-route-via">via {via}</span>}
                  </p>
                </div>
              </div>
            </div>

            <dl className="trip-pass-details">
              <div className="trip-pass-field">
                <dt className="trip-pass-label">Date</dt>
                <dd className="trip-pass-value trip-pass-date">{dateRange || "Dates to be set"}</dd>
              </div>
              <div className="trip-pass-field trip-pass-passenger">
                <dt className="trip-pass-label">{travellers.length > 1 ? `Passenger names · ${travellers.length}` : "Passenger name"}</dt>
                <dd
                  className={`trip-pass-value${passengerName.length > 34 ? " is-long" : ""}`}
                  title={passengerName || undefined}
                >
                  {passengerName || "—"}
                </dd>
              </div>
            </dl>

            {(stops.length > 0 || posts.length > 0 || canEdit) && (
              <PassItinerary stops={stops} posts={posts} tripTitle={trip.title} addBlogHref={canEdit ? addBlogHref : null} />
            )}

            <Barcode seed={trip.id} />
          </div>

          <div className="trip-pass-stub">
            <Scissors size={12} className="trip-pass-scissors" aria-hidden="true" />
            <span className="trip-pass-code" title="Trip code">
              {ticketCode(trip, destination)}
            </span>
            {hasSlips ? (
              <button
                type="button"
                className="trip-pass-field trip-pass-toggle"
                onClick={() => {
                  // With a mouse, hover has already opened it, so this only runs for taps and keys.
                  if (!open) revealSlips();
                  setOpen((o) => !o);
                }}
                aria-expanded={open}
                aria-controls={slipsId}
                title={open ? "Tuck stories away" : "Peek at stories"}
              >
                <span className="trip-pass-label">Stories</span>
                <span className="trip-pass-count">{posts.length}</span>
                <ChevronDown size={12} className="trip-pass-toggle-icon" aria-hidden="true" />
              </button>
            ) : (
              <span className="trip-pass-field">
                <span className="trip-pass-label">Stories</span>
                <span className="trip-pass-count">{posts.length}</span>
              </span>
            )}
            <span className="trip-pass-field">
              <span className="trip-pass-label">Photos</span>
              <span className="trip-pass-count">{photoCount}</span>
            </span>

            {canEdit && (
              <div className="trip-env-actions">
                <button type="button" onClick={onEdit} aria-label={`Edit ${trip.title}`} title="Edit trip">
                  <Pencil size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  disabled={deleting}
                  className="is-danger"
                  aria-label={`Delete ${trip.title}`}
                  title="Delete trip"
                >
                  {deleting ? (
                    <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Trash2 size={14} aria-hidden="true" />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.article>
  );
}
