// WCAG contrast for story pages and backgrounds: which ink keeps text
// readable on a chosen colour, and whether a pair passes AA (4.5:1 for body text).

export const DARK_INK = "#1e293b";
export const LIGHT_INK = "#f8fafc";
export const AA_BODY = 4.5;

function channels(hex) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

/** WCAG relative luminance of a hex colour, or null for anything that isn't one. */
export function luminance(hex) {
  const rgb = channels(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two hex colours (1–21), or null. */
export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  if (la == null || lb == null) return null;
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** The ink (dark or light) with the higher contrast on `background`; null when it isn't a colour. */
export function readableInk(background) {
  if (luminance(background) == null) return null;
  return contrastRatio(DARK_INK, background) >= contrastRatio(LIGHT_INK, background) ? DARK_INK : LIGHT_INK;
}
