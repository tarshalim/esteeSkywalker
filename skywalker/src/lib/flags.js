// Square SVG flags from the flag-icons package, bundled by Vite (no CDN, and
// no emoji: Windows has no flag emoji and shows two letters instead).
// Relative, not "/node_modules/…": a root-absolute glob breaks when the dev
// server is started from a lower-case drive path on Windows.
const FLAG_DIR = "../../node_modules/flag-icons/flags/1x1/";
const FLAG_URLS = import.meta.glob("../../node_modules/flag-icons/flags/1x1/*.svg", {
  query: "?no-inline",
  import: "default",
  eager: true,
});

/** The bundled flag image for an ISO 3166-1 alpha-2 code, or null. */
export function flagUrl(code) {
  if (!code) return null;
  return FLAG_URLS[`${FLAG_DIR}${code.toLowerCase()}.svg`] ?? null;
}

const regionNames = typeof Intl !== "undefined" && Intl.DisplayNames ? new Intl.DisplayNames(["en"], { type: "region" }) : null;

/** English country name for an ISO code ("" when unknown). */
export function countryNameOf(code) {
  if (!code) return "";
  try {
    return regionNames?.of(code.toUpperCase()) ?? "";
  } catch {
    return "";
  }
}
