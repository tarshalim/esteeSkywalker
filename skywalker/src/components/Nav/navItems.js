// The app's navigation in one place: every tab's name, icon and address, the
// Create and You lists, and which tab a page belongs to. The phone's bottom
// tab bar and the larger screens' top bar both read from here, so the names,
// order and icons can't drift apart. Pure: tested in navItems.test.js.

import { matchPath } from "react-router-dom";
import { BookOpen, FileText, Globe2, House, Images, LogIn, Luggage, PenLine, Plus, Settings, UserRound } from "lucide-react";
import { ACCOUNT_PATH, GLOBE_HASH, GLOBE_PATH } from "../../lib/routes";

export const HOME_PATH = "/";
export const TRIPS_PATH = "/trips";
export const YOU_PATH = "/you";
export const STORIES_PATH = "/blogs";
export const DRAFTS_PATH = "/blogs/drafts";
export const SETTINGS_PATH = "/settings";
export const NEW_STORY_PATH = "/blogs/new";
/** The globe's Grid mode: every photo, the old Gallery page's job. */
export const PHOTOS_PATH = `${GLOBE_PATH}?view=grid`;
/** The globe with pin-drop mode on, the dropped pin starting a trip (MapTab). */
export const NEW_TRIP_PATH = `${GLOBE_PATH}?new=trip`;

export const TABS = {
  home: { id: "home", label: "Home", icon: House, to: HOME_PATH },
  trips: { id: "trips", label: "Trips", icon: Luggage, to: TRIPS_PATH },
  // Opens the Create menu rather than a page.
  create: { id: "create", label: "Create", icon: Plus },
  globe: { id: "globe", label: "Globe", icon: Globe2, to: GLOBE_PATH },
  you: { id: "you", label: "You", icon: UserRound, to: YOU_PATH },
  signIn: { id: "signIn", label: "Sign in", icon: LogIn, to: ACCOUNT_PATH },
};

/**
 * The tabs, in order. Signed in: Home, Trips, Create (accounts that can
 * write), Globe, You. Signed out: Home, Trips, Globe, Sign in.
 */
export function tabsFor({ signedIn, canEdit }) {
  if (!signedIn) return [TABS.home, TABS.trips, TABS.globe, TABS.signIn];
  return [TABS.home, TABS.trips, ...(canEdit ? [TABS.create] : []), TABS.globe, TABS.you];
}

/** The Create menu. (A quick story joins here once it exists.) */
export const CREATE_ITEMS = [
  { id: "story", label: "New story", icon: PenLine, to: NEW_STORY_PATH },
  { id: "trip", label: "New trip", icon: Luggage, to: NEW_TRIP_PATH },
];

/**
 * The page links on the You page and in the avatar menu (the same list).
 * Drafts and My photos are for accounts that can write: standalone photos
 * are only ever shown to their owner. Tour, theme and Sign out follow these.
 */
export function youLinksFor({ canEdit, isAdmin }) {
  return [
    { id: "stories", label: "Stories", icon: BookOpen, to: STORIES_PATH },
    ...(canEdit ? [{ id: "drafts", label: "Saved drafts", icon: FileText, to: DRAFTS_PATH }] : []),
    ...(canEdit ? [{ id: "photos", label: "My photos", icon: Images, to: PHOTOS_PATH }] : []),
    { id: "account", label: "Account", icon: UserRound, to: ACCOUNT_PATH },
    ...(isAdmin ? [{ id: "settings", label: "Settings", icon: Settings, to: SETTINGS_PATH }] : []),
  ];
}

/**
 * Which tab a page belongs to, or null (a story, an unknown page). The
 * homepage scrolled down to its globe (/#globe) counts as Globe.
 * @param {{ pathname: string, hash?: string }} location
 */
export function activeTabId({ pathname, hash = "" }, { signedIn }) {
  if (pathname === HOME_PATH) return hash === GLOBE_HASH ? "globe" : "home";
  if (pathname === TRIPS_PATH || matchPath(`${TRIPS_PATH}/:id`, pathname)) return "trips";
  if (pathname === GLOBE_PATH) return "globe";
  if (pathname === ACCOUNT_PATH) return signedIn ? "you" : "signIn";
  if ([YOU_PATH, STORIES_PATH, DRAFTS_PATH, SETTINGS_PATH].includes(pathname)) return signedIn ? "you" : null;
  return null;
}

/** Pages that hide the tab bar: the editor and a trip's playthrough ("Ride the journey"). */
const EDITOR_ROUTES = [NEW_STORY_PATH, "/blogs/edit/:id"];
export const isEditorRoute = (pathname) => EDITOR_ROUTES.some((path) => matchPath(path, pathname));

export function hidesTabBar({ pathname, search = "" }) {
  if (isEditorRoute(pathname)) return true;
  return Boolean(matchPath(`${TRIPS_PATH}/:id`, pathname)) && new URLSearchParams(search).get("view") === "journey";
}

/**
 * Where an old /gallery address goes: the globe's Grid, keeping its query
 * (?q= search, ?trip= filter, ?upload=1&pin=…&trip=… upload, ?photo=…).
 */
export function galleryRedirect(search = "") {
  const params = new URLSearchParams(search);
  params.delete("view");
  const rest = params.toString();
  return `${PHOTOS_PATH}${rest ? `&${rest}` : ""}`;
}
