/** Dedicated full-screen globe page (the navbar's globe icon). */
export const GLOBE_PATH = "/globe";
/** Anchor of the globe section embedded below the homepage feed. */
export const GLOBE_HASH = "#globe";

/** Where the sign-in page lives; guards send visitors here with `state.from`. */
export const ACCOUNT_PATH = "/account";

/**
 * The full in-app address of a router location (path, query and hash), to
 * stash as `state.from` before sending someone to sign in. The query matters:
 * `/blogs/new?pin=…&trip=…` and `?template=…` carry the editor's pre-fill.
 */
export function returnPathOf(location) {
  if (!location?.pathname) return "/";
  return `${location.pathname}${location.search ?? ""}${location.hash ?? ""}`;
}

/**
 * Where to go after signing in. `from` comes from history state, so anything
 * that isn't an in-app path (an object, a protocol-relative `//host`, a
 * backslash trick, or the account page itself) falls back to the homepage.
 */
export function safeReturnPath(from) {
  if (typeof from !== "string" || !from.startsWith("/")) return "/";
  if (from.startsWith("//") || from.includes("\\")) return "/";
  const path = from.split(/[?#]/, 1)[0].replace(/\/+$/, "");
  if (path === ACCOUNT_PATH) return "/";
  return from;
}
