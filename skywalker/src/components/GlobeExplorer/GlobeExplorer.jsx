import { lazy, Suspense, useDeferredValue, useEffect, useMemo, useRef, useState, useCallback } from "react";
import { AnimatePresence } from "framer-motion";
import GlobeView from "../GlobeView/GlobeView";
import PhotoPanel from "../PhotoPanel/PhotoPanel";
import GlobeControls from "../GlobeControls/GlobeControls";
import PhotoMapStatus from "../PhotoMapLayer/PhotoMapStatus";
import { usePhotoMap } from "../PhotoMapLayer/usePhotoMap";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { Earth, Flame, MapPin } from "lucide-react";
import PhotoLightbox from "../PhotoLightbox/PhotoLightbox";
import PinDropButton from "../PinDropButton/PinDropButton";
import PinNamePopover from "../PinNamePopover/PinNamePopover";
import PinModeControls from "../PinModeControls/PinModeControls";
import ErrorBoundary from "../ErrorBoundary/ErrorBoundary";
import PinQuickCard from "../PinQuickCard/PinQuickCard";
import AttachStoriesDialog from "../PinQuickCard/AttachStoriesDialog";
import TripDialog from "../TripPicker/TripDialog";
import AddStopPopover from "../AddStopPopover/AddStopPopover";
import PlaceFilterBar from "../PlaceFilterBar/PlaceFilterBar";
import GlobeViewModeBar from "../GlobeViewModeBar/GlobeViewModeBar";
import {
  DEFAULT_VIEW_MODE,
  GRID_MODE,
  STANDALONE_MODES,
  VIEW_MODES,
  isViewMode,
  modeLayers,
  tripFlyTarget,
  tripsOnGlobe,
} from "../GlobeViewModeBar/viewModes";
import PhotoGrid from "../PhotoGrid/PhotoGrid";
import PhotoUploadModal from "../PhotoUploadModal/PhotoUploadModal";
import { createPhoto, getPhotos } from "../../lib/photoStore";
import { photoArea } from "../../lib/photoPlace";
import { collectMedia } from "../../lib/media";
import { deleteTrip, getTrips, saveTrip } from "../../lib/tripStore";
import { allCompanions, routeStops, stopHasCoords, stopPinsOf, tripContinents, tripCountries } from "../../lib/hierarchy";
import { getBlogs, setBlogsPin } from "../../lib/blogStore";
import * as pinStore from "../../lib/pinStore";
import { buildStoryPins, isShownByStop, materializePin, pinsNear } from "../../lib/pinStore";
import { useDataChanges } from "../../lib/liveSync";
import { isPointInView, clusterPhotosByLocation, hasCoords } from "../../lib/geo";
import { postForPhoto } from "../../lib/photoMap";
import { sitePhotoPoints } from "../../lib/sitePhotos";
import { useAuth } from "../../lib/auth";
import { useGlobeSession } from "../../lib/globeSession";
import { useGlobePrefs } from "../../lib/globePrefs";
import { usePageSearch, useSearch } from "../../lib/search";
import { matchesQuery } from "../../lib/textMatch";
import { useGlobeSearch } from "../../hooks/useGlobeSearch";
import { useLatestOnly } from "../../hooks/useLatestOnly";
import { useBlogPlaces } from "../../hooks/useBlogPlaces";
import { usePlaceFilter } from "../../hooks/usePlaceFilter";
import { makePlace, uniquePlaces } from "../../lib/blogPlaces";
import { dateYear } from "../../lib/dateFilters";
import { useLocation, useNavigate } from "react-router-dom";
import { errorMessage } from "../../lib/errors";
import { ACCOUNT_PATH, returnPathOf } from "../../lib/routes";
import "./GlobeExplorer.css";

const HOVER_FLY_DEBOUNCE_MS = 250;
// The globe's default framing, and how close (altitude, in globe radii) the
// camera must be before the "whole globe" button shows.
const WHOLE_GLOBE_ALTITUDE = 2.1;
const ZOOMED_IN_ALTITUDE = 1.3;
// On phones the quick card is a bottom sheet; aim the camera this many degrees
// south of a picked pin so the pin sits above the sheet instead of under it.
const SHEET_LAT_OFFSET_DEG = 3;

/** Every calendar year from `start` through `end` (yyyy-mm-dd; `end` optional). */
function yearsBetween(start, end) {
  const from = dateYear(start);
  if (!Number.isFinite(from)) return [];
  const to = dateYear(end);
  const years = [];
  for (let y = from; y <= (Number.isFinite(to) && to >= from ? to : from); y += 1) years.push(y);
  return years;
}
const postYears = (b) => [dateYear(b.postDate ?? b.date)].filter(Number.isFinite);
const photoYears = (p) => [dateYear(p.timestamp)].filter(Number.isFinite);
const tripYears = (t) => yearsBetween(t.startDate, t.endDate);
/** Years a globe pin covers: its posts', trips' and photos'. */
const pinYears = (pin) => [...new Set([...pin.posts.flatMap(postYears), ...pin.trips.flatMap(tripYears), ...pin.photos.flatMap(photoYears)])];

const reportLoadError = (what) => (err) => console.error(`Failed to load ${what}`, err);

// Its own chunk (it has a second, small map): only loads when Places opens.
const PlacesView = lazy(() => import("../PlacesView/PlacesView"));

/**
 * A photo map photo in the shape the shared viewer (PhotoLightbox) reads,
 * with the post it belongs to (config link, else same days and nearby;
 * see postForPhoto) so the viewer can link to it.
 */
const toViewerItem = (photo, posts) => ({
  id: photo.id,
  origin: "photo-map",
  type: "image",
  url: photo.imageUrl,
  thumbUrl: photo.thumbnailUrl,
  // 480/960 copies from the import, for the Grid and the viewer.
  webCopies: photo.webCopies ?? null,
  // GeoNames place (import) or the site photo's city/country (lib/photoPlace).
  locationName: photo.placeName,
  placeLevel: "area",
  countryCode: "",
  // Already rounded to 2 dp at import; the Info map rounds again regardless.
  lat: photo.lat,
  lng: photo.lng,
  timestamp: photo.takenAt,
  caption: photo.caption ?? "",
  source: photo.source ?? "",
  blogId: postForPhoto(photo, posts),
  // Camera and time, when the database allowed them (lib/photoDetails).
  details: photo.details ?? null,
});

/** "pin=…&trip=…&stop=…" for the editor/gallery deep links that start inside a location (and trip, and stop). */
const hierarchyQuery = (pin, trip, stop = null) =>
  new URLSearchParams({ pin: pin.id, ...(trip && { trip: trip.id }), ...(trip && stop?.stopId && { stop: stop.stopId }) }).toString();

/**
 * State-owning container for the interactive globe experience — rendered
 * both embedded in the homepage (Landing.jsx, below the blog feed) and standalone
 * at /globe (MapTab.jsx), so the two never drift apart: same pins, data
 * sync, controls and display prefs. `variant` only affects outer sizing CSS.
 * Search always comes from the navbar (no search bar of its own).
 *
 * @param {"standalone"|"embedded"} variant
 * @param {boolean} searchActive - whether the navbar search currently drives
 *   this globe. The homepage turns it on only while the globe section is on
 *   screen, so the field keeps its default behaviour over the blog feed.
 * @param {?{lat:number,lng:number,blogId?:string}} focusRequest - set by a
 *   blog's "back to the globe" link (BlogDetail -> Landing router state).
 * @param {boolean} showGallery - the homepage swaps the photo gallery for
 *   its blog feed, so it renders the globe alone.
 * @param {?function({countryCode:string,label:string}|null)} onFilterChange -
 *   reports the manual (click/search) globe selection as a country filter.
 * @param {number} clearSignal - bump to clear the selection from outside.
 * @param {number} newTripSignal - bump to start a new trip from outside (the
 *   homepage's "Create New Trip"): pin-drop mode turns on, and the dropped
 *   pin's dialog arrives with "Start a trip here" already ticked.
 */
export default function GlobeExplorer({
  variant = "standalone",
  focusRequest = null,
  showGallery = true,
  onFilterChange = null,
  clearSignal = 0,
  newTripSignal = 0,
  searchActive = true,
}) {
  // Shared with the other GlobeExplorer mount (/#globe <-> /globe): pick up
  // where it left off. Read once, on mount. A deep link (focusRequest) brings
  // its own target, so it skips the restored selection; its fly target
  // already wins over the restored camera inside GlobeMap.
  const session = useGlobeSession();
  const { user, canEdit } = useAuth();
  const userId = user?.id ?? null;
  const [restored] = useState(() => ({
    camera: session.camera,
    selection: focusRequest ? null : session.selection,
    data: session.data?.userId === userId ? session.data : null,
  }));

  const [galleryItems, setGalleryItems] = useState(() => restored.data?.galleryItems ?? []);
  const [blogs, setBlogs] = useState(() => restored.data?.blogs ?? []);
  const [customPins, setCustomPins] = useState(() => restored.data?.customPins ?? []);
  const [trips, setTrips] = useState(() => restored.data?.trips ?? []);
  // Trip create/edit from the quick card: { trip: null } creates, { trip } edits,
  // { trip, addStop: true, newStop } adds a stop picked on the globe.
  const [tripDialog, setTripDialog] = useState(null);
  // { lat, lng } clicked on the globe while a location with trips is open:
  // the "Add stop here?" prompt.
  const [stopPrompt, setStopPrompt] = useState(null);
  const stopPromptTrackRef = useRef(null);

  const [viewport, setViewport] = useState(null);
  const [selectedCountry, setSelectedCountry] = useState(restored.selection?.country ?? null); // { code, name } | null
  const [selectedLocationId, setSelectedLocationId] = useState(restored.selection?.locationId ?? null);
  const [selectedCustomPinId, setSelectedCustomPinId] = useState(restored.selection?.customPinId ?? null);
  // A trip stop's pin: opens its location's card (selectedCustomPinId), focused on the stop.
  const [selectedStopId, setSelectedStopId] = useState(null);
  const [hoveredCountry, setHoveredCountry] = useState(null); // { code, name } | null
  // Viewing option under the globe: "all" | "trips" | "places" (GlobeViewModeBar).
  const [viewMode, setViewMode] = useState(() => (isViewMode(session.viewMode) ? session.viewMode : DEFAULT_VIEW_MODE));
  // The trip the "Trips" view's stepper is on (its route is lit).
  const [focusedTripId, setFocusedTripId] = useState(null);
  const [hoveredLocationId, setHoveredLocationId] = useState(null);

  const [activePhotoId, setActivePhotoId] = useState(null);
  const [flyTarget, setFlyTarget] = useState(null);
  const [lightboxPhoto, setLightboxPhoto] = useState(null);
  // Shows the "whole globe" button once the camera is in close.
  const [isZoomedIn, setIsZoomedIn] = useState(() => (restored.camera?.altitude ?? WHOLE_GLOBE_ALTITUDE) < ZOOMED_IN_ALTITUDE);
  const zoomedInRef = useRef(isZoomedIn);
  // The gallery list as it was when the viewer opened: the viewer pages
  // through it, and it mustn't shift as "Current view" follows the camera.
  const [lightboxList, setLightboxList] = useState(null);

  const [isPlacingPin, setIsPlacingPin] = useState(false);
  // { lat, lng, placeName? } — the red pin anchored on the globe while its
  // naming dialog is open. placeName is known when it came from the drag HUD
  // or a search pick; otherwise PinNamePopover resolves it.
  const [pendingPin, setPendingPin] = useState(null);
  // Set by newTripSignal: the next pin placed (or existing pin reused) goes straight into the new-trip wizard.
  const [tripIntent, setTripIntent] = useState(false);
  const [isAttachOpen, setIsAttachOpen] = useState(false);
  const [cardBusy, setCardBusy] = useState(null); // label of the quick-card action in flight

  // Display settings live on the Account page; changes there apply here live.
  const { prefs } = useGlobePrefs();
  const navigate = useNavigate();
  const location = useLocation();
  const hoverFlyTimeoutRef = useRef(null);
  const globeRef = useRef(null);
  const stageRef = useRef(null);
  const handledFocusRef = useRef(null);

  // The whole hierarchy: locations -> trips -> posts and gallery items.
  // Real store, not the hard-coded mock: uploads used to never reach the globe.
  // Each source fails independently so one bad request doesn't blank the rest.
  // Only the first load shows the spinner; live-sync refreshes update in place.
  // Last refresh wins: a slower, older one (or one finishing after unmount) is dropped.
  // A restored marker cache is shown at once (no spinner) while the fresh load runs.
  const [storiesLoading, setStoriesLoading] = useState(!restored.data);
  const beginStoriesLoad = useLatestOnly();
  // Whose view the loaded data is (drafts are editor-only), so the cache is
  // only reused by the same user. Set when a load starts, not when it lands.
  const loadedForRef = useRef(restored.data?.userId ?? userId);
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  const loadStories = useCallback(() => {
    const isCurrent = beginStoriesLoad();
    loadedForRef.current = userIdRef.current;
    const apply = (set) => (value) => {
      if (isCurrent()) set(value);
    };
    Promise.allSettled([
      getBlogs().then(apply(setBlogs), reportLoadError("blogs")),
      pinStore.getPins().then(apply(setCustomPins), reportLoadError("pins")),
      getTrips().then(apply(setTrips), reportLoadError("trips")),
      getPhotos().then(apply(setGalleryItems), reportLoadError("photos")),
    ]).then(() => apply(setStoriesLoading)(false));
  }, [beginStoriesLoad]);

  useEffect(loadStories, [loadStories]);

  // Publishing/editing a post or (un)linking it to a pin — here, in another
  // tab, or by another editor — refreshes the pins without a page reload.
  useDataChanges(["blogs", "locations", "trips", "trip_companions", "trip_stops", "gallery_items"], loadStories);

  // Keep the session current for the next mount (it's a plain object: no re-render).
  useEffect(() => {
    if (storiesLoading) return;
    session.data = { userId: loadedForRef.current, galleryItems, blogs, customPins, trips };
  }, [session, storiesLoading, galleryItems, blogs, customPins, trips]);
  useEffect(() => {
    session.selection = { country: selectedCountry, locationId: selectedLocationId, customPinId: selectedCustomPinId };
  }, [session, selectedCountry, selectedLocationId, selectedCustomPinId]);
  useEffect(() => {
    session.viewMode = viewMode;
  }, [session, viewMode]);

  useEffect(() => () => clearTimeout(hoverFlyTimeoutRef.current), []);

  // Gallery uploads plus every photo in a published post, like the Gallery page:
  // most photos only ever live inside posts, so uploads alone left pins at 0.
  const photos = useMemo(() => collectMedia(galleryItems, blogs), [galleryItems, blogs]);
  const photoPins = useMemo(() => clusterPhotosByLocation(photos), [photos]);
  const blogsById = useMemo(() => new Map(blogs.map((b) => [b.id, b])), [blogs]);
  // Globe markers/search are a public showcase: published, geolocated posts only.
  const mappableBlogs = useMemo(
    () => blogs.filter((b) => b.status === "published" && hasCoords(b.location)),
    [blogs]
  );
  // Pins with their posts joined on. Editors also see drafts filed under a
  // pin (RLS already hides drafts from viewers on Supabase; this covers the
  // local mock). Unpinned posts only get a stand-in pin once published.
  const storyPins = useMemo(() => {
    const visible = canEdit ? blogs : blogs.filter((b) => b.status === "published");
    return buildStoryPins(customPins, visible, (b) => b.status === "published", { trips, photos });
  }, [customPins, blogs, canEdit, trips, photos]);
  // Stand-in pins are already searchable as their post.
  const searchablePins = useMemo(() => storyPins.filter((p) => !p.virtual), [storyPins]);
  const selectedStoryPin = useMemo(
    () => storyPins.find((p) => p.id === selectedCustomPinId) ?? null,
    [storyPins, selectedCustomPinId]
  );
  // Resolved through the open card, so a stop that's gone (or a closed card) selects nothing.
  const selectedStop = useMemo(
    () =>
      (selectedStopId &&
        selectedStoryPin?.trips.flatMap((trip) => stopPinsOf(trip, selectedStoryPin.id)).find((s) => s.id === selectedStopId)) ||
      null,
    [selectedStoryPin, selectedStopId]
  );
  const pinTitles = useMemo(() => new Map(customPins.map((p) => [p.id, p.title])), [customPins]);

  // The shared Continent -> Country -> City (+ year) filter, as on the
  // homepage's "My Blogs" / "My Trips" — its own instance, so it never
  // touches theirs. It narrows pins, trip routes, post markers and photos.
  const { placesById, countryFeatures } = useBlogPlaces(blogs, trips);
  const photoPlace = useCallback(
    (p) => makePlace({ continent: p.continent, countryCode: p.countryCode, country: p.countryName, city: p.locationName }, countryFeatures),
    [countryFeatures]
  );
  const tripPlaces = useCallback(
    (trip) =>
      uniquePlaces(
        [...(trip.stops ?? []), ...routeStops(trip).filter((s) => s.fromStories)].map((s) =>
          makePlace({ continent: s.continent, countryCode: s.countryCode, country: s.country, city: s.locationName }, countryFeatures)
        )
      ),
    [countryFeatures]
  );
  // A pin is in every place it, its trips' stops, its posts and its photos are in.
  const pinPlaces = useCallback(
    (pin) =>
      uniquePlaces([
        pin.countryCode ? makePlace({ countryCode: pin.countryCode, country: pin.countryName, city: pin.city }, countryFeatures) : null,
        ...pin.trips.flatMap(tripPlaces),
        ...pin.posts.flatMap((b) => placesById.get(b.id) ?? []),
        ...pin.photos.map(photoPlace),
      ]),
    [countryFeatures, tripPlaces, placesById, photoPlace]
  );
  const placeFilter = usePlaceFilter(storyPins, { placesOf: pinPlaces, yearsOf: pinYears });
  const { matches: matchesPlace, hasActiveFilters: placeFilterActive } = placeFilter;

  // The navbar search drives this globe, hiding pins that don't match.
  const { query: navQuery, setQuery: setNavQuery } = useSearch();
  const pinQuery = useDeferredValue(searchActive ? navQuery.trim() : "");
  const visiblePhotos = useMemo(
    () =>
      photos.filter(
        (p) =>
          (!placeFilterActive || matchesPlace([photoPlace(p)], photoYears(p))) &&
          (!pinQuery || matchesQuery(pinQuery, p.locationName, p.countryName, p.continent))
      ),
    [photos, pinQuery, placeFilterActive, matchesPlace, photoPlace]
  );
  const visibleCustomPins = useMemo(
    () =>
      pinQuery
        ? placeFilter.filtered.filter((p) =>
            matchesQuery(
              pinQuery,
              p.title,
              p.placeName,
              p.note,
              p.posts.map((b) => b.title),
              p.trips.map((t) => [t.title, allCompanions(t), [...t.stops, ...routeStops(t).filter((s) => s.fromStories)].map((s) => s.locationName), tripCountries(t), tripContinents(t)]),
              p.photos.map((ph) => [ph.caption, ph.tags])
            )
          )
        : placeFilter.filtered,
    [placeFilter.filtered, pinQuery]
  );
  // Trips at the visible pins: each placed stop is a pin, multi-stop routes get
  // arcs. With a place filter on, only the routes that go there.
  const visibleJourneys = useMemo(
    () =>
      visibleCustomPins.flatMap((pin) =>
        pin.trips
          .filter((t) => routeStops(t).length > 0 && (!placeFilterActive || matchesPlace(tripPlaces(t), tripYears(t))))
          .map((trip) => ({ trip, pinId: pin.id }))
      ),
    [visibleCustomPins, placeFilterActive, matchesPlace, tripPlaces]
  );
  // A location whose trip already stops on that spot is drawn by the stop pin.
  const globeLocationPins = useMemo(() => visibleCustomPins.filter((p) => !isShownByStop(p)), [visibleCustomPins]);
  const visibleBlogs = useMemo(
    () =>
      mappableBlogs.filter(
        (b) =>
          (!placeFilterActive || matchesPlace(placesById.get(b.id) ?? [], postYears(b))) &&
          (!pinQuery || matchesQuery(pinQuery, b.title, b.location.name, b.countryName, b.city))
      ),
    [mappableBlogs, pinQuery, placeFilterActive, matchesPlace, placesById]
  );

  // Blog -> globe deep link: fly to the blog's coordinate on arrival.
  useEffect(() => {
    if (focusRequest) setFlyTarget({ lat: focusRequest.lat, lng: focusRequest.lng });
  }, [focusRequest]);

  // ...and once photos have loaded, pre-select the pin linked to that blog so
  // the gallery arrives filtered. (This used to run only on mount, while
  // `photos` was still [], so it never matched.)
  useEffect(() => {
    if (!focusRequest?.blogId) return;
    const pin = photoPins.find((p) => p.photos.some((photo) => photo.blogId === focusRequest.blogId));
    if (pin) {
      setSelectedCountry(null);
      setSelectedLocationId(pin.id);
    }
  }, [focusRequest, photoPins]);

  // ...and open the quick card of the pin holding that post (once per request,
  // not again every time the pins reload).
  useEffect(() => {
    if (!focusRequest?.blogId || handledFocusRef.current === focusRequest) return;
    const hub = storyPins.find((p) => p.posts.some((b) => b.id === focusRequest.blogId));
    if (hub) {
      handledFocusRef.current = focusRequest;
      setSelectedCustomPinId(hub.id);
    }
  }, [focusRequest, storyPins]);

  const { filteredPhotos, filterLabel, hasManualFilter } = useMemo(() => {
    if (selectedLocationId) {
      const pin = photoPins.find((p) => p.id === selectedLocationId);
      return { filteredPhotos: pin?.photos ?? [], filterLabel: pin?.locationName ?? "Selected pin", hasManualFilter: true };
    }
    if (selectedCountry) {
      return {
        filteredPhotos: visiblePhotos.filter((p) => p.countryCode === selectedCountry.code),
        filterLabel: selectedCountry.name,
        hasManualFilter: true,
      };
    }
    if (hoveredLocationId) {
      const pin = photoPins.find((p) => p.id === hoveredLocationId);
      if (pin) {
        return { filteredPhotos: pin.photos, filterLabel: `${pin.locationName} (hover)`, hasManualFilter: false };
      }
    }
    if (hoveredCountry) {
      return {
        filteredPhotos: visiblePhotos.filter((p) => p.countryCode === hoveredCountry.code),
        filterLabel: `${hoveredCountry.name} (hover)`,
        hasManualFilter: false,
      };
    }
    return {
      filteredPhotos: viewport
        ? visiblePhotos.filter((p) => hasCoords(p) && isPointInView(viewport, p.lat, p.lng))
        : visiblePhotos,
      filterLabel: pinQuery ? `Matching “${pinQuery}”` : "Current view",
      hasManualFilter: false,
    };
  }, [visiblePhotos, pinQuery, photoPins, selectedLocationId, selectedCountry, hoveredLocationId, hoveredCountry, viewport]);

  useEffect(() => {
    if (!onFilterChange) return;
    if (selectedCountry) {
      onFilterChange({ countryCode: selectedCountry.code, label: selectedCountry.name });
      return;
    }
    const pin = selectedLocationId ? photoPins.find((p) => p.id === selectedLocationId) : null;
    const countryCode = pin?.photos[0]?.countryCode;
    onFilterChange(countryCode ? { countryCode, label: pin.photos[0].countryName ?? pin.locationName } : null);
  }, [onFilterChange, selectedCountry, selectedLocationId, photoPins]);

  // Photos stay pre-joined with their linked blog here so PhotoGallery/
  // PhotoLightbox stay pure view components with no store imports.
  const photosWithBlog = useMemo(
    () => filteredPhotos.map((p) => ({ ...p, blog: p.blogId ? blogsById.get(p.blogId) ?? null : null })),
    [filteredPhotos, blogsById]
  );

  const handleCountryClick = useCallback((code, name) => {
    setSelectedLocationId(null);
    setSelectedCustomPinId(null);
    setSelectedStopId(null);
    setSelectedCountry((prev) => (prev?.code === code ? null : code ? { code, name } : null));
  }, []);

  const handlePinClick = useCallback((pin) => {
    setSelectedCountry(null);
    setSelectedCustomPinId(null);
    setSelectedStopId(null);
    setSelectedLocationId((prev) => (prev === pin?.id ? null : pin?.id ?? null));
  }, []);

  const flyToPin = useCallback((pin) => {
    const isSheet = window.matchMedia("(max-width: 639px)").matches;
    setFlyTarget({ lat: pin.lat - (isSheet ? SHEET_LAT_OFFSET_DEG : 0), lng: pin.lng });
  }, []);

  // Selecting a pin opens its quick card and flies the camera to it.
  const selectStoryPin = useCallback(
    (pin) => {
      setSelectedCountry(null);
      setSelectedLocationId(null);
      setSelectedCustomPinId(pin?.id ?? null);
      setSelectedStopId(null);
      setStopPrompt(null);
      if (pin) flyToPin(pin);
    },
    [flyToPin]
  );

  // GlobeMap already passes null when the selected pin is clicked again.
  const handleCustomPinClick = selectStoryPin;

  // A stop pin opens its trip's location card, focused on that stop.
  const handleStopClick = useCallback(
    (stopPin) => {
      selectStoryPin(stopPin ? { id: stopPin.pinId, lat: stopPin.lat, lng: stopPin.lng } : null);
      setSelectedStopId(stopPin?.id ?? null);
      // The Trips stepper follows the trip picked on the globe.
      if (stopPin) setFocusedTripId(stopPin.tripId);
    },
    [selectStoryPin]
  );

  // --- Viewing options (All / Trips / Places) --------------------------------
  // What each mode draws: Trips is routes only, Places is pins (and photo
  // spots) only. Places also shows the locations a trip stop normally stands in for.
  const { showRoutes, showPlaces, showPhotoSpots } = modeLayers(viewMode);
  const modeCustomPins = useMemo(
    () => (showPlaces ? (showRoutes ? globeLocationPins : visibleCustomPins) : []),
    [showPlaces, showRoutes, globeLocationPins, visibleCustomPins]
  );
  const modeJourneys = useMemo(() => (showRoutes ? visibleJourneys : []), [showRoutes, visibleJourneys]);
  const tripList = useMemo(() => tripsOnGlobe(visibleJourneys), [visibleJourneys]);
  // Trips view only: the open stop's trip, else the stepper's (if still on the globe).
  const activeTripId = useMemo(() => {
    if (viewMode !== "trips") return null;
    const id = selectedStop?.tripId ?? focusedTripId;
    return tripList.some((t) => t.trip.id === id) ? id : null;
  }, [viewMode, selectedStop, focusedTripId, tripList]);

  const handleViewModeChange = useCallback((mode) => {
    // Grid lives in the URL (/globe?view=grid); the map's own mode is kept for
    // when Grid closes. Replace, not push: switching views isn't a new page.
    if (mode === GRID_MODE) {
      navigate({ search: `?view=${GRID_MODE}` }, { replace: true });
      setSelectedCustomPinId(null);
      setSelectedStopId(null);
      return;
    }
    if (new URLSearchParams(location.search).get("view") === GRID_MODE) navigate({ search: "" }, { replace: true });
    setViewMode(mode);
    setFocusedTripId(null);
    // Drop selections the new view no longer draws: photo spots in Trips,
    // stop focus in Places (the location's card stays open).
    if (mode === "trips") setSelectedLocationId(null);
    if (mode === "places") setSelectedStopId(null);
  }, [navigate, location.search]);

  // Open a trip's story card at its first stop (flies there, sheet-aware).
  const handleOpenTrip = useCallback((entry) => handleStopClick(entry.stops[0]), [handleStopClick]);

  // Step to the previous/next trip: light its route and frame it. With a
  // card already open (desktop side card), the card follows along.
  const handleStepTrip = useCallback(
    (delta) => {
      if (tripList.length === 0) return;
      const at = tripList.findIndex((t) => t.trip.id === activeTripId);
      const next = tripList[at < 0 ? (delta > 0 ? 0 : tripList.length - 1) : (at + delta + tripList.length) % tripList.length];
      if (selectedCustomPinId) {
        handleOpenTrip(next);
        return;
      }
      setFocusedTripId(next.trip.id);
      const target = tripFlyTarget(next.stops);
      if (target) setFlyTarget(target);
    },
    [tripList, activeTripId, selectedCustomPinId, handleOpenTrip]
  );

  const handleClearFilter = useCallback(() => {
    setSelectedCountry(null);
    setSelectedLocationId(null);
    setSelectedCustomPinId(null);
    setSelectedStopId(null);
  }, []);

  useEffect(() => {
    if (clearSignal) handleClearFilter();
  }, [clearSignal, handleClearFilter]);

  const handleCountryHover = useCallback((country) => setHoveredCountry(country), []);
  const handlePinHover = useCallback((pin) => setHoveredLocationId(pin?.id ?? null), []);

  const flyToDebounced = useCallback((coords) => {
    if (hoverFlyTimeoutRef.current) clearTimeout(hoverFlyTimeoutRef.current);
    hoverFlyTimeoutRef.current = setTimeout(() => setFlyTarget(coords), HOVER_FLY_DEBOUNCE_MS);
  }, []);

  // Gallery -> globe sync (requirement 4b): hovering or scrolling to a photo
  // flies the camera there. Ignores `null` so the camera doesn't snap back
  // the instant the mouse leaves the grid.
  const handlePhotoFlyTo = useCallback(
    (photo) => {
      if (!hasCoords(photo)) return;
      flyToDebounced({ lat: photo.lat, lng: photo.lng });
    },
    [flyToDebounced]
  );

  const handlePhotoClick = useCallback((photo) => {
    setActivePhotoId(photo.id);
    if (hasCoords(photo)) setFlyTarget({ lat: photo.lat, lng: photo.lng });
    setLightboxPhoto(photo);
    setLightboxList(photosWithBlog);
  }, [photosWithBlog]);

  const handlePinDropAt = useCallback((coords, placeName = null, city = null) => {
    setPendingPin({ lat: coords.lat, lng: coords.lng, placeName, city });
    setIsPlacingPin(false);
  }, []);

  const goToSignIn = useCallback(
    () => navigate(ACCOUNT_PATH, { state: { from: returnPathOf(location) } }),
    [navigate, location]
  );

  // Gate for every pin-placement path; viewers are sent to sign in.
  const canPlacePin = useCallback(() => {
    if (!canEdit) goToSignIn();
    return canEdit;
  }, [canEdit, goToSignIn]);

  const handleSearchSelect = useCallback((result) => {
    setFlyTarget({ lat: result.lat, lng: result.lng });
    if (result.kind === "place") {
      // World place from the geocoder: fly there and drop the pin. Viewers
      // who can't pin still get the flight.
      if (canEdit) handlePinDropAt(result, result.placeName, result.city ?? null);
    } else if (result.kind === "country") {
      setSelectedLocationId(null);
      setSelectedCustomPinId(null);
      setSelectedCountry({ code: result.code, name: result.label });
    } else if (result.kind === "pin") {
      setSelectedCountry(null);
      setSelectedCustomPinId(null);
      setSelectedLocationId(result.id);
    } else if (result.kind === "customPin") {
      setSelectedCountry(null);
      setSelectedLocationId(null);
      setSelectedCustomPinId(result.id);
      setSelectedStopId(null);
    } else if (result.kind === "trip") {
      // A trip opens its location's quick card.
      const hub = storyPins.find((p) => p.id === result.pinId);
      if (hub) selectStoryPin(hub);
    } else if (result.kind === "blog") {
      // A post opens the quick card of the pin it's filed under.
      const hub = storyPins.find((p) => p.posts.some((b) => b.id === result.blogId));
      if (hub) selectStoryPin(hub);
    }
  }, [canEdit, handlePinDropAt, storyPins, selectStoryPin]);

  // Trips are searchable by title and companions, each carrying its location.
  const searchableTrips = useMemo(
    () => searchablePins.flatMap((pin) => pin.trips.map((trip) => ({ ...trip, pin }))),
    [searchablePins]
  );
  const { localResults, placeResults, isPending } = useGlobeSearch(searchActive ? navQuery : "", {
    pins: photoPins,
    customPins: searchablePins,
    blogs: mappableBlogs,
    trips: searchableTrips,
  });
  const navResults = useMemo(
    () => [...localResults, ...placeResults.map((r) => ({ ...r, group: "Drop a pin at…" }))],
    [localResults, placeResults]
  );
  const handleNavSearchSelect = useCallback(
    (result) => {
      handleSearchSelect(result);
      // Keep the globe narrowed to what was picked; a geocoder place isn't
      // one of ours, so clear instead of hiding the pin about to be dropped.
      setNavQuery(result.kind === "place" ? "" : result.label);
    },
    [handleSearchSelect, setNavQuery]
  );
  usePageSearch({
    enabled: searchActive,
    placeholder: "Search pins & locations…",
    results: navResults,
    pending: isPending,
    onSelect: handleNavSearchSelect,
  });

  const coordsAtClientPoint = useCallback((x, y) => globeRef.current?.coordsAtClientPoint(x, y) ?? null, []);

  // The tour's "Create Your Pin" / "Plan a Trip" steps open the naming dialog on whatever the
  // globe is facing (detail: true) and closes it again on leaving the step.
  useEffect(() => {
    if (!canEdit) return;
    const onPreview = (e) => {
      if (!e.detail) {
        setPendingPin(null);
        return;
      }
      const r = stageRef.current?.getBoundingClientRect();
      const coords = r ? coordsAtClientPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      setPendingPin({ ...(coords ?? { lat: 48.8566, lng: 2.3522 }), placeName: null });
    };
    window.addEventListener("tour:pin-preview", onPreview);
    return () => window.removeEventListener("tour:pin-preview", onPreview);
  }, [canEdit, coordsAtClientPoint]);

  // Draggable pin released at client (x, y): open the naming popover for that
  // coordinate, carrying the place name its HUD showed. Returns false (pin
  // snaps back) if it missed the globe.
  const handlePinDragDrop = useCallback(
    (x, y, placeName) => {
      const coords = coordsAtClientPoint(x, y);
      if (!coords) return false;
      if (canPlacePin()) handlePinDropAt(coords, placeName);
      return true;
    },
    [coordsAtClientPoint, canPlacePin, handlePinDropAt]
  );

  const handleToggleClickMode = useCallback(() => {
    setTripIntent(false);
    if (canPlacePin()) setIsPlacingPin((prev) => !prev);
  }, [canPlacePin]);

  // Read through a ref so a new canPlacePin (auth change) doesn't replay the last signal.
  const canPlacePinRef = useRef(canPlacePin);
  canPlacePinRef.current = canPlacePin;
  useEffect(() => {
    if (!newTripSignal || !canPlacePinRef.current()) return;
    setPendingPin(null);
    setTripDialog(null);
    setIsPlacingPin(true);
    setTripIntent(true);
  }, [newTripSignal]);

  const handleLocated = useCallback(
    (coords) => {
      setFlyTarget(coords);
      handlePinDropAt(coords);
    },
    [handlePinDropAt]
  );

  // Step 1 of the cascade from the globe: the location, optionally with its
  // first trip (PinNamePopover's "Start a trip here").
  const handleCreatePin = useCallback(
    async ({ title, note, placeName, startTrip = false }) => {
      if (!pendingPin) return;
      try {
        const pin = await pinStore.createPin({
          lat: pendingPin.lat,
          lng: pendingPin.lng,
          title,
          note,
          placeName,
          ...pinStore.pinPlaceFields(pendingPin, placeName, countryFeatures, pendingPin.city ?? null),
        });
        setCustomPins((prev) => [...prev, pin]);
        setPendingPin(null);
        // Straight into its quick card: write a story here or attach some —
        // or, for "Start a trip here", the new-trip wizard over it.
        selectStoryPin(pin);
        setTripIntent(false);
        if (startTrip) setTripDialog({ trip: null });
      } catch (err) {
        console.error(err);
        window.alert(`Couldn't save pin: ${errorMessage(err)}`);
      }
    },
    [pendingPin, selectStoryPin, countryFeatures]
  );

  const handleCancelPendingPin = useCallback(() => {
    setPendingPin(null);
    setTripIntent(false);
  }, []);

  // A pin dropped on (or near) an existing hub offers that hub instead of a duplicate.
  const nearbyPin = useMemo(() => (pendingPin ? pinsNear(storyPins, pendingPin)[0] ?? null : null), [pendingPin, storyPins]);
  const handleUseNearbyPin = useCallback(() => {
    setPendingPin(null);
    selectStoryPin(nearbyPin);
    // Creating a trip: carry on into the wizard at the existing pin.
    if (tripIntent) setTripDialog({ trip: null });
    setTripIntent(false);
  }, [nearbyPin, selectStoryPin, tripIntent]);

  // Quick-card actions. Each write notifies liveSync, which reloads the pins.
  const runCardAction = useCallback(async (label, action) => {
    setCardBusy(label);
    try {
      await action();
    } catch (err) {
      console.error(err);
      window.alert(`Couldn't update this pin: ${errorMessage(err)}`);
    } finally {
      setCardBusy(null);
    }
  }, []);

  const handleOpenPost = useCallback((post) => navigate(`/blogs/${post.id}`), [navigate]);
  const handleCloseCard = useCallback(() => {
    setSelectedCustomPinId(null);
    setSelectedStopId(null);
    setStopPrompt(null);
  }, []);

  // With a location's card open, a click on the globe offers to add a stop
  // there to one of its trips (the focused stop's trip first).
  const stopTrips = useMemo(
    () => (canEdit && selectedStoryPin && !selectedStoryPin.virtual ? selectedStoryPin.trips : []),
    [canEdit, selectedStoryPin]
  );
  const canPromptStop = stopTrips.length > 0 && !pendingPin && !tripDialog && !isPlacingPin;
  const shownStopPrompt = canPromptStop ? stopPrompt : null;
  const handleSurfaceClick = useCallback((coords) => setStopPrompt(coords), []);
  const handleCancelStopPrompt = useCallback(() => setStopPrompt(null), []);
  const handleConfirmStopPrompt = useCallback(
    ({ trip, placeName }) => {
      setTripDialog({ trip, addStop: true, newStop: { ...stopPrompt, locationName: placeName } });
      setStopPrompt(null);
    },
    [stopPrompt]
  );
  const clientPointOf = useCallback((lat, lng) => globeRef.current?.clientPointOf(lat, lng) ?? null, []);
  // Every camera frame (drag, zoom, fly-to) moves the prompt with its spot.
  const handleCameraChange = useCallback(
    (pov) => {
      session.camera = pov;
      stopPromptTrackRef.current?.();
      // Runs every frame: only re-render when crossing the threshold.
      const zoomedIn = pov.altitude < ZOOMED_IN_ALTITUDE;
      if (zoomedIn !== zoomedInRef.current) {
        zoomedInRef.current = zoomedIn;
        setIsZoomedIn(zoomedIn);
      }
    },
    [session]
  );

  // Back out to the whole globe, over roughly where the user was looking.
  const handleZoomOut = useCallback(() => {
    const here = session.camera ?? { lat: 15, lng: 95 };
    setFlyTarget({ lat: here.lat * 0.5, lng: here.lng, altitude: WHOLE_GLOBE_ALTITUDE, fitGlobe: true });
  }, [session]);

  // Photo map (/globe only): heatmap, day dots and photo pin.
  // One dataset: imported photos plus the site's own (gallery uploads and
  // photos in published posts, placed at their post/trip when they have no
  // GPS of their own).
  const sitePhotos = useMemo(
    () => (variant === "standalone" ? sitePhotoPoints({ galleryItems, blogs, pins: customPins, trips }) : []),
    [variant, galleryItems, blogs, customPins, trips]
  );
  const photoMap = usePhotoMap(variant === "standalone", sitePhotos);
  const hasPhotoMap = photoMap.status === "ready";
  const handleRecenter = useCallback(() => {
    const target = photoMap.recenterTarget();
    if (target) setFlyTarget(target);
  }, [photoMap]);
  // Back to wherever the user came from; home when /globe was opened directly.
  const handleBack = useCallback(() => {
    if ((window.history.state?.idx ?? 0) > 0) navigate(-1);
    else navigate("/");
  }, [navigate]);
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  // Places screen: /globe?view=places, so the browser's back button closes it.
  const isPlacesOpen = variant === "standalone" && hasPhotoMap && new URLSearchParams(location.search).get("view") === "places";
  const openedPlacesRef = useRef(false);
  const openPlaces = useCallback(() => {
    openedPlacesRef.current = true;
    navigate({ search: "?view=places" });
  }, [navigate]);
  const closePlaces = useCallback(() => {
    // Opened here: step back (drops the entry); opened from a link: just strip it.
    if (openedPlacesRef.current) navigate(-1);
    else navigate({ search: "" }, { replace: true });
    openedPlacesRef.current = false;
  }, [navigate]);

  // ---- Grid: /globe?view=grid, every photo in one grid (it replaced the
  // Gallery page; /gallery redirects here with its query kept).
  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const isGrid = variant === "standalone" && params.get("view") === GRID_MODE;
  // ?trip= (a trip page's "Add photos", an old gallery link) starts filtered to that trip.
  const [gridTrip, setGridTrip] = useState(() => params.get("trip") ?? "");
  // The map's place/year filter and the navbar search narrow the grid too;
  // the search also reaches captions, tags and story titles, as on the Gallery.
  const gridPhotos = useMemo(
    () =>
      isGrid
        ? photos.filter(
            (p) =>
              (!placeFilterActive || matchesPlace([photoPlace(p)], photoYears(p))) &&
              (!pinQuery ||
                matchesQuery(pinQuery, photoArea(p), p.locationName, p.countryName, p.continent, p.caption, p.tags, blogsById.get(p.blogId)?.title))
          )
        : [],
    [isGrid, photos, placeFilterActive, matchesPlace, photoPlace, pinQuery, blogsById]
  );
  const handleGridOpen = useCallback((photo, list) => {
    setLightboxPhoto(photo);
    setLightboxList(list);
  }, []);
  // ?photo=<id> opens that photo once it has loaded (once per link).
  const openedPhotoRef = useRef(null);
  const photoParam = isGrid ? params.get("photo") : null;
  useEffect(() => {
    if (!photoParam || openedPhotoRef.current === photoParam) return;
    const photo = gridPhotos.find((p) => p.id === photoParam);
    if (!photo) return;
    openedPhotoRef.current = photoParam;
    handleGridOpen(photo, gridPhotos);
  }, [photoParam, gridPhotos, handleGridOpen]);

  // Owners upload from Grid. ?upload=1&pin=…&trip=… (a location card's or a
  // trip page's "Add photos") opens the dialog filed under that place/trip.
  const wantsUpload = isGrid && params.get("upload") === "1";
  const [showUpload, setShowUpload] = useState(false);
  useEffect(() => {
    if (canEdit && wantsUpload) setShowUpload(true);
  }, [canEdit, wantsUpload]);
  // Drops the one-shot upload params so a reload doesn't reopen the dialog;
  // `flash` shows a toast (FlashToast).
  const closeUpload = useCallback(
    (flash) => {
      setShowUpload(false);
      const next = new URLSearchParams(location.search);
      ["upload", "pin", "trip"].forEach((key) => next.delete(key));
      const search = next.toString();
      navigate({ search: search ? `?${search}` : "" }, { replace: true, state: typeof flash === "string" ? { flash } : undefined });
    },
    [location.search, navigate]
  );
  // Throws on failure so the dialog can show the error and stay open. With
  // more files queued it stays open for the next one. The dialog may have
  // made a location or trip too, so everything reloads.
  const handleUploadSubmit = useCallback(
    async (photoData, { more = false, added = 1 } = {}) => {
      const created = await createPhoto(photoData);
      setGalleryItems((prev) => [...prev, created]);
      loadStories();
      if (more) return;
      closeUpload(added > 1 ? `Added ${added} photos` : `Added to your photos · ${photoArea(created) || photoData.countryName}`);
    },
    [loadStories, closeUpload]
  );

  const { showHeatmap, setShowHeatmap, focusPlace } = photoMap;
  // Shared by the globe's "…" menu and the Places screen's.
  const viewMenuItems = useMemo(
    () => [
      ...(hasPhotoMap ? [{ id: "heatmap", label: "Photo heatmap", icon: Flame, checked: showHeatmap, onSelect: () => setShowHeatmap((v) => !v) }] : []),
      { id: "whole-globe", label: "Show whole globe", icon: Earth, onSelect: handleZoomOut },
    ],
    [hasPhotoMap, showHeatmap, setShowHeatmap, handleZoomOut]
  );
  const menuItems = useMemo(
    () => [...(hasPhotoMap ? [{ id: "places", label: "Places", icon: MapPin, onSelect: openPlaces }] : []), ...viewMenuItems],
    [hasPhotoMap, openPlaces, viewMenuItems]
  );
  // A place picked: back to the map, filtered to it, flying there.
  const handlePlaceSelect = useCallback(
    (place) => {
      const target = focusPlace(place.name);
      closePlaces();
      if (target) setFlyTarget(target);
    },
    [focusPlace, closePlaces]
  );

  // How much of the map the phone photo sheet covers: fly-tos centre above it.
  const cameraPaddingRef = useRef({ bottom: 0 });
  // Set when the sheet comes to rest: the globe re-centres above it.
  const [sheetInset, setSheetInset] = useState(0);
  const handleSheetInset = useCallback((px) => {
    cameraPaddingRef.current = { bottom: px };
    setSheetInset(Math.round(px));
  }, []);

  // Photo map photos open in the shared viewer, paging through all of them.
  const { selectPhoto, selectDate, targetForDate, photoById } = photoMap;
  const mapViewerItems = useMemo(() => photoMap.photos.map((p) => toViewerItem(p, blogs)), [photoMap.photos, blogs]);
  const openMapPhoto = useCallback(
    (photo) => {
      setLightboxPhoto(mapViewerItems.find((item) => item.id === photo.id) ?? toViewerItem(photo, blogs));
      setLightboxList(mapViewerItems);
    },
    [mapViewerItems, blogs]
  );
  // A tile in the sheet: select it on the map (no zoom change) and open it.
  const handleMapPhotoClick = useCallback(
    (photo) => {
      selectPhoto(photo);
      setFlyTarget({ lat: photo.lat, lng: photo.lng, keepZoom: true });
      openMapPhoto(photo);
    },
    [selectPhoto, openMapPhoto]
  );
  // Scrolled the sheet to another day: select it and frame its photos.
  const handleDateSettled = useCallback(
    (date) => {
      selectDate(date);
      const target = targetForDate(date);
      if (target) setFlyTarget(target);
    },
    [selectDate, targetForDate]
  );
  // Paging the viewer through map photos moves the map's selection along.
  const handleViewerNavigate = useCallback(
    (item) => {
      setLightboxPhoto(item);
      const photo = item.origin === "photo-map" ? photoById(item.id) : null;
      if (photo) selectPhoto(photo);
    },
    [photoById, selectPhoto]
  );
  // The globe's view of the photo map; a tap on its photo pin opens the viewer.
  const globePhotoMap = useMemo(() => ({ ...photoMap, onOpenPhoto: openMapPhoto }), [photoMap, openMapPhoto]);
  const storiesProps = useMemo(
    () => ({
      photos: photosWithBlog,
      filterLabel,
      activePhotoId,
      onClearFilter: hasManualFilter ? handleClearFilter : null,
      onPhotoClick: handlePhotoClick,
      onPhotoHover: handlePhotoFlyTo,
      onPhotoInView: handlePhotoFlyTo,
    }),
    [photosWithBlog, filterLabel, activePhotoId, hasManualFilter, handleClearFilter, handlePhotoClick, handlePhotoFlyTo]
  );

  // The open card's real pin, created first if it's a virtual story-pin. The
  // card (and the trip dialog, which needs it) switches to the new pin at once:
  // linking the post makes the virtual pin vanish on the next reload, which
  // would otherwise close them, and a retry would see no pin at all.
  const materializeSelected = useCallback(async () => {
    const pin = await materializePin(selectedStoryPin, setBlogsPin);
    if (pin !== selectedStoryPin) {
      setCustomPins((prev) => (prev.some((p) => p.id === pin.id) ? prev : [...prev, pin]));
      setSelectedCustomPinId(pin.id);
    }
    return pin;
  }, [selectedStoryPin]);

  // Step 3 of the cascade: content at this location, inside `trip` (and at `stop`) when given.
  const handleNewStory = useCallback(
    (trip = null, stop = null) =>
      runCardAction("Opening…", async () => {
        const pin = await materializeSelected();
        navigate(`/blogs/new?${hierarchyQuery(pin, trip, stop)}`);
      }),
    [runCardAction, materializeSelected, navigate]
  );

  const handleAddPhotos = useCallback(
    (trip = null) =>
      runCardAction("Opening…", async () => {
        const pin = await materializeSelected();
        navigate(`/globe?view=${GRID_MODE}&upload=1&${hierarchyQuery(pin, trip)}`);
      }),
    [runCardAction, materializeSelected, navigate]
  );

  // Trip dialog: throws back into the dialog so it can show the error.
  const handleSaveTrip = useCallback(
    async (draft) => {
      const pin = await materializeSelected();
      const saved = await saveTrip({ ...(tripDialog?.trip ?? {}), ...draft, locationId: pin.id });
      setTrips((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
      setTripDialog(null);
      // "Save & View on Globe": the new route's pins and arcs are drawn from
      // `trips` straight away; fly to where the journey begins.
      if (!tripDialog?.trip) flyToPin(saved.stops.find(stopHasCoords) ?? pin);
    },
    [materializeSelected, tripDialog, flyToPin]
  );

  const handleDeleteTrip = useCallback(async () => {
    const { trip } = tripDialog;
    await deleteTrip(trip.id);
    setTrips((prev) => prev.filter((t) => t.id !== trip.id));
    setTripDialog(null);
  }, [tripDialog]);

  const handleAttach = useCallback(
    (blogIds) => {
      setIsAttachOpen(false);
      runCardAction("Attaching…", async () => {
        const pin = await materializeSelected();
        await setBlogsPin(blogIds, pin);
      });
    },
    [runCardAction, materializeSelected]
  );

  const handleDetach = useCallback(
    (post) => runCardAction("Removing…", () => setBlogsPin([post.id], null)),
    [runCardAction]
  );

  // The card asks first. Its trips go with it (FK cascade); posts and photos are unfiled.
  const handleDeletePin = useCallback(() => {
    const pinId = selectedStoryPin?.id;
    if (!pinId || selectedStoryPin.virtual) return;
    runCardAction("Deleting…", async () => {
      await pinStore.deletePin(pinId);
      setCustomPins((prev) => prev.filter((p) => p.id !== pinId));
      setTrips((prev) => prev.filter((t) => t.locationId !== pinId));
      handleCloseCard();
    });
  }, [runCardAction, selectedStoryPin, handleCloseCard]);

  // On phones the card is a bottom sheet; the dock (and the homepage's
  // "Back to stories" button) step aside for it in CSS, keyed on this class.
  const isCardOpen = Boolean(selectedStoryPin && !pendingPin) && !isGrid;
  const showPlaceFilter = placeFilter.options.continents.length > 0;

  return (
    <div
      className={`globe-explorer globe-explorer--${variant}${showGallery ? "" : " globe-explorer--no-gallery"}${
        isCardOpen ? " globe-explorer--card-open" : ""
      }${showPlaceFilter ? " globe-explorer--has-place-filter" : ""}${isGrid ? " globe-explorer--grid" : ""}`}
    >
      {/* Phones: Places covers the map, so it's out of reach (inert) meanwhile. */}
      <div ref={stageRef} className="globe-explorer-stage" data-tour="globe" inert={(isPlacesOpen && !isDesktop) || undefined}>
        <GlobeControls
          onBack={variant === "standalone" ? handleBack : null}
          zoomedIn={isZoomedIn && !isGrid}
          onZoomOut={handleZoomOut}
          menuItems={variant === "standalone" && !isGrid ? menuItems : null}
          menuHidden={isCardOpen}
          onRecenter={hasPhotoMap && !isGrid ? handleRecenter : null}
        />
        <PhotoMapStatus status={photoMap.status} />
        {showPlaceFilter && (
          <PlaceFilterBar
            filter={placeFilter}
            label="Filter the globe"
            noun={["place", "places"]}
            resultCount={visibleCustomPins.length}
            className="globe-place-filter place-filter--overlay"
          />
        )}
        {!isGrid && (
          <div className="globe-pin-dock" data-tour="pin-dock">
            <PinDropButton
              isPlacingPin={isPlacingPin}
              onTogglePlacingPin={handleToggleClickMode}
              onDropAt={handlePinDragDrop}
              coordsAt={coordsAtClientPoint}
            />
            <PinModeControls
              isClickMode={isPlacingPin}
              onToggleClickMode={handleToggleClickMode}
              canPlace={canPlacePin}
              onLocated={handleLocated}
            />
          </div>
        )}
        <ErrorBoundary
          resetKey={location.pathname}
          fallback={<div className="globe-explorer-fallback">The 3D globe couldn&rsquo;t load on this device.</div>}
        >
          <GlobeView
            ref={globeRef}
            // Homepage: one finger / plain wheel scrolls the page past the globe,
            // and the map only downloads once the globe is about to be seen.
            cooperativeGestures={variant === "embedded"}
            deferUntilVisible={variant === "embedded"}
            photoMap={hasPhotoMap ? globePhotoMap : null}
            cameraPadding={cameraPaddingRef}
            bottomInset={sheetInset}
            photos={visiblePhotos}
            showPhotoSpots={showPhotoSpots}
            customPins={modeCustomPins}
            journeys={modeJourneys}
            blogs={visibleBlogs}
            selectedCountryCode={selectedCountry?.code ?? null}
            selectedLocationId={selectedLocationId}
            selectedCustomPinId={selectedCustomPinId}
            selectedStopId={selectedStop?.id ?? null}
            selectedTripId={activeTripId}
            labelMode={prefs.labelMode}
            showBorders={prefs.showBorders}
            showGrid={prefs.showGrid}
            showAtmosphere={prefs.showAtmosphere}
            autoRotate={prefs.autoRotate && !shownStopPrompt && !isGrid}
            isPlacingPin={isPlacingPin}
            pendingPin={pendingPin ?? shownStopPrompt}
            flyToTarget={flyTarget}
            initialView={restored.camera ?? undefined}
            fitInitialView={!restored.camera}
            onViewportChange={setViewport}
            onCameraChange={handleCameraChange}
            onSurfaceClick={canPromptStop ? handleSurfaceClick : null}
            onCountryClick={handleCountryClick}
            onCountryHover={handleCountryHover}
            onPinClick={handlePinClick}
            onPinHover={handlePinHover}
            onCustomPinClick={handleCustomPinClick}
            onStopClick={handleStopClick}
            onPinDropAt={handlePinDropAt}
            loading={storiesLoading}
          />
        </ErrorBoundary>
        {isGrid && (
          <PhotoGrid
            photos={gridPhotos}
            trips={trips}
            blogsById={blogsById}
            tripFilter={gridTrip}
            onTripFilterChange={setGridTrip}
            onOpen={handleGridOpen}
            onUpload={canEdit ? () => setShowUpload(true) : null}
            loading={storiesLoading}
          />
        )}
        <GlobeViewModeBar
          mode={isGrid ? GRID_MODE : viewMode}
          modes={variant === "standalone" ? STANDALONE_MODES : VIEW_MODES}
          onModeChange={handleViewModeChange}
          trips={tripList}
          activeTripId={activeTripId}
          onStep={handleStepTrip}
          onOpenTrip={handleOpenTrip}
        />
        <AnimatePresence>
          {isCardOpen && (
            <PinQuickCard
              key={selectedStoryPin.id}
              pin={selectedStoryPin}
              focusStop={selectedStop}
              canEdit={canEdit}
              busy={cardBusy}
              onClose={handleCloseCard}
              onOpenPost={handleOpenPost}
              onNewStory={handleNewStory}
              onAddPhotos={handleAddPhotos}
              onNewTrip={() => setTripDialog({ trip: null })}
              onEditTrip={(trip) => setTripDialog({ trip })}
              onAttach={() => setIsAttachOpen(true)}
              onDetach={handleDetach}
              onDelete={handleDeletePin}
            />
          )}
        </AnimatePresence>
        {shownStopPrompt && (
          <AddStopPopover
            key={`${shownStopPrompt.lat}:${shownStopPrompt.lng}`}
            coords={shownStopPrompt}
            trips={stopTrips}
            defaultTripId={selectedStop?.tripId ?? null}
            locate={clientPointOf}
            trackRef={stopPromptTrackRef}
            onConfirm={handleConfirmStopPrompt}
            onCancel={handleCancelStopPrompt}
          />
        )}
        {pendingPin && (
          <PinNamePopover
            key={`${pendingPin.lat}:${pendingPin.lng}`}
            coords={pendingPin}
            placeName={pendingPin.placeName}
            nearbyPin={nearbyPin}
            startTrip={tripIntent}
            onConfirm={handleCreatePin}
            onCancel={handleCancelPendingPin}
            onUseExisting={handleUseNearbyPin}
          />
        )}
      </div>

      {showGallery && !isGrid && (
        <PhotoPanel
          photoMap={photoMap}
          stories={storiesProps}
          onPhotoClick={handleMapPhotoClick}
          onDateSettled={handleDateSettled}
          onInsetChange={handleSheetInset}
          hidden={isCardOpen}
          covered={isPlacesOpen}
        />
      )}

      <Suspense fallback={null}>
        <AnimatePresence>
          {isPlacesOpen && (
            <PlacesView
              key="places"
              places={photoMap.places}
              onBack={closePlaces}
              onSelect={handlePlaceSelect}
              menuItems={viewMenuItems}
            />
          )}
        </AnimatePresence>
      </Suspense>

      <AnimatePresence>
        {isAttachOpen && selectedStoryPin && (
          <AttachStoriesDialog
            pin={selectedStoryPin}
            blogs={blogs}
            pinTitles={pinTitles}
            onConfirm={handleAttach}
            onCancel={() => setIsAttachOpen(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {tripDialog && selectedStoryPin && (
          <TripDialog
            trip={tripDialog.trip}
            addStop={Boolean(tripDialog.addStop)}
            newStop={tripDialog.newStop ?? null}
            locationTitle={selectedStoryPin.title}
            home={selectedStoryPin}
            onSave={handleSaveTrip}
            onDelete={tripDialog.trip ? handleDeleteTrip : null}
            onCancel={() => setTripDialog(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showUpload && canEdit && !storiesLoading && (
          <PhotoUploadModal
            pins={customPins}
            trips={trips}
            blogs={blogs}
            initialPinId={params.get("pin")}
            initialTripId={params.get("trip")}
            onClose={closeUpload}
            onSubmit={handleUploadSubmit}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {lightboxPhoto && (
          <PhotoLightbox
            photo={{ ...lightboxPhoto, blog: lightboxPhoto.blogId ? blogsById.get(lightboxPhoto.blogId) ?? null : null }}
            onClose={() => setLightboxPhoto(null)}
            photos={lightboxList}
            onNavigate={handleViewerNavigate}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
