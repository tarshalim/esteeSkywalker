/**
 * The travel data hierarchy: Location -> Trip -> TripStop, with BlogPost and
 * GalleryItem as optional attachments of a trip (and, for posts, a stop).
 *
 * On the globe, each placed TripStop is a pin (StopPin): a 1-stop trip is one
 * pin, a many-stop trip a route of pins joined by animated arcs. A Location
 * is the trip's home in the schema and still draws its own pin, unless one of
 * its trips' stops already stands on that spot. Blogs never create pins; a
 * trip or stop may have zero, one or many of them.
 *
 * The app is plain JS; these interfaces document the shapes the stores read
 * and write and are referenced from JSDoc, e.g.
 *   @param {import("../types/hierarchy").Trip} trip
 *
 * Supabase tables (supabase/migrations/20261021030000_location_trip_hierarchy.sql):
 *   locations        Location          (the globe pin; formerly `pins`)
 *   trips            Trip              trips.location_id -> locations.id
 *   trip_companions  TripCompanionInterval  -> trips.id
 *   trip_stops       TripStop          -> trips.id (20261024000000_trip_stops.sql)
 *   blogs            BlogPost          blogs.trip_id -> trips.id, blogs.location_id -> locations.id
 *   gallery_items    GalleryItem       gallery_items.trip_id -> trips.id, .blog_id -> blogs.id
 *
 * Every store reads these objects back from the row's `data` jsonb, not from
 * its columns (trip_stops/trip_companions are the exception: real columns,
 * mapped in tripStore). Triggers keep the two in step, so the shapes below
 * describe `data` as the triggers leave it. Last checked against
 * `supabase gen types` on 2026-11-24.
 */

/** yyyy-mm-dd */
type ISODate = string;
/** Full ISO 8601 timestamp */
type ISODateTime = string;

/** A place on the globe. Rendered as a pin; holds any number of trips. */
export interface Location {
  id: string;
  lat: number;
  lng: number;
  /** "Kyoto, Japan" or a name the user chose. */
  title: string;
  /** Resolved place label; older locations don't have one. */
  placeName: string | null;
  note: string;
  countryCode?: string;
  countryName?: string;
  city?: string;
  createdAt: ISODateTime;
}

/**
 * Who came along for part of a trip. A trip can have several phases with
 * different people; intervals may overlap and must sit inside the trip dates.
 */
export interface TripCompanionInterval {
  id: string;
  startDate: ISODate;
  endDate: ISODate;
  names: string[];
}

/**
 * One leg of a multi-location trip: "Cusco, Peru" for Oct 3–6. Stops must sit
 * inside the trip dates; the journey runs in `startDate`, then
 * `sequenceOrder`, order (tripStore always returns them that way).
 */
export interface TripStop {
  id: string;
  locationName: string;
  country: string;
  countryCode: string;
  continent: string;
  /** Null until placed (search pick or typed coordinates); unplaced stops draw no arc. */
  lat: number | null;
  lng: number | null;
  startDate: ISODate;
  endDate: ISODate;
  sequenceOrder: number;
}

/**
 * One journey, e.g. "Summer Kyoto Food Tour 2026" or "South America 2026"
 * (Chile -> Peru -> Bolivia). `locationId` is its home pin on the globe; the
 * stops are its route.
 */
export interface Trip {
  id: string;
  locationId: Location["id"];
  title: string;
  /** Uploaded cover for its boarding pass; trips without one borrow a post's cover. Kept in `data`. */
  coverImage?: string;
  startDate: ISODate;
  endDate: ISODate;
  note?: string;
  /** Camera and time on its photos for everyone once it has ended (default true; enforced by photo_details). Kept in `data`. */
  showPhotoDetails?: boolean;
  companions: TripCompanionInterval[];
  stops: TripStop[];
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/** Fields of a post this hierarchy relies on (blogStore owns the rest). */
export interface BlogPost {
  id: string;
  title: string;
  status: "draft" | "published";
  /**
   * The Location this post is filed under (column `blogs.location_id`). Derived from the trip when there is one.
   * Optional: on Supabase the `sync_blog_hierarchy` trigger drops the key from `data` when the column is null,
   * while mock mode stores an explicit `null`, so test with `!= null`, not `=== null`.
   */
  pinId?: Location["id"] | null;
  /** Column `blogs.trip_id`; missing rather than null on Supabase, like `pinId`. */
  tripId?: Trip["id"] | null;
  /** Which of the trip's stops the post is set at (kept in `data`); null = anywhere on the trip. */
  stopId?: TripStop["id"] | null;
  location: { name: string; lat?: number; lng?: number };
  countryCode: string;
  countryName: string;
  continent?: string;
  city?: string;
  /** Must fall inside the trip's dates when the post has a trip. */
  startDate: ISODate;
  endDate: ISODate | null;
  tags?: string[];
  vibes?: string[];
  coverImage: string;
  favorite?: boolean;
  /** Written into `data` by the `stamp_blog_author` trigger (Supabase only); absent for posts with no owner. */
  authorName?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

/**
 * A photo or video. Standalone in a trip's gallery (`blogId` null), attached
 * to one of its posts, or unfiled (no trip) — every kind shows in the Gallery.
 */
export interface GalleryItem {
  id: string;
  type: "image" | "video";
  url: string;
  thumbUrl: string | null;
  /**
   * Column `gallery_items.location_id`: derived from the trip (or the attached post) when there is one,
   * otherwise the location the item was filed under ("not part of a trip").
   * Optional: `sync_gallery_item_hierarchy` drops `pinId`/`tripId` from `data` when the column is null
   * (mock mode keeps an explicit `null`). `blogId` is always written, possibly as null.
   */
  pinId?: Location["id"] | null;
  tripId?: Trip["id"] | null;
  blogId: BlogPost["id"] | null;
  caption?: string;
  tags?: string[];
  lat: number | null;
  lng: number | null;
  countryCode: string;
  countryName: string;
  continent: string;
  /** The uploader's own label. Never shown publicly (lib/photoPlace); getPhotos replaces it with the area. */
  locationName: string;
  /** Area-level place shown publicly (reverse-geocoded locality); older items take their pin's. */
  city?: string;
  timestamp: ISODateTime;
  year: number;
  /** "HH:MM" wall-clock time taken (from EXIF or typed); older items don't have one. */
  timeTaken?: string | null;
  /** "FUJIFILM X100V", from EXIF Make/Model. */
  camera?: string | null;
  /** Whether lat/lng came from the photo's EXIF GPS or were entered by hand. */
  locationSource?: "exif" | "manual";
  /** Pixel size as displayed (orientation applied), measured on upload; older items don't have one. */
  width?: number | null;
  height?: number | null;
  /** Original file size in bytes, measured on upload. */
  fileSize?: number | null;
}

/** How a gallery item hangs off the hierarchy (Gallery's photo-type filter). */
export type Attachment = "blog" | "standalone" | "unfiled";

/** A trip with its content joined on (the globe's quick card). */
export interface TripNode extends Trip {
  posts: BlogPost[];
  photos: GalleryItem[];
}

/**
 * A placed stop as a globe pin (hierarchy.stopPinsOf). Clicking it opens its
 * trip's location card, focused on this stop.
 */
export interface StopPin extends TripStop {
  /** `stop:<tripId>:<stopId>`, unique across trips. */
  id: string;
  /** Null for a stop read from the trip's stories (hierarchy.storyStops), which is no itinerary row. */
  stopId: TripStop["id"] | null;
  /** Set on a stop read from stories, with the posts it was read from. */
  fromStories?: true;
  postIds?: string[];
  tripId: Trip["id"];
  /** The trip's home Location. */
  pinId: Location["id"];
  tripTitle: string;
  /** 1-based position on the route, among placed stops. */
  order: number;
  stopCount: number;
  /** Posts set at this stop (possibly none). */
  posts: BlogPost[];
}

/** A location with everything under it joined on — what a globe pin renders. */
export interface LocationNode extends Location {
  trips: TripNode[];
  /** Every post at this location, in a trip or not (newest trip first). */
  posts: BlogPost[];
  /** Every gallery item at this location. */
  photos: GalleryItem[];
  /** Stand-in for a post that predates locations (no pinId). */
  virtual?: boolean;
  blogId?: string;
}

/** Draft state of the trip form while creating/editing. */
export interface TripDraft {
  title: string;
  coverImage: string;
  startDate: ISODate;
  endDate: ISODate;
  note: string;
  showPhotoDetails: boolean;
  companions: TripCompanionInterval[];
  stops: TripStop[];
}
