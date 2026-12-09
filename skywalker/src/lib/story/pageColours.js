// Page colours and paper textures a story can use, and the readability check
// for any colour. The default page (null) follows the app theme: white, or
// the dark page in the dark theme. Anything chosen stays as chosen.

import { findPaperStyle } from "../paperStyles";
import { AA_BODY, DARK_INK, LIGHT_INK, contrastRatio } from "./contrast";

/** The curated palette, in picker order. `null` is the default page. */
export const PAGE_COLOURS = [
  { id: "default", label: "Default", color: null },
  { id: "white", label: "White", color: "#ffffff" },
  { id: "cream", label: "Cream", color: "#fbf5e6" },
  { id: "sand", label: "Sand", color: "#ede3cf" },
  { id: "blush", label: "Blush", color: "#fde2e4" },
  { id: "peach", label: "Peach", color: "#feeadb" },
  { id: "butter", label: "Butter", color: "#fdf6d8" },
  { id: "mint", label: "Mint", color: "#dcfce7" },
  { id: "sky", label: "Sky", color: "#dbeafe" },
  { id: "lavender", label: "Lavender", color: "#ede9fe" },
  { id: "grey", label: "Light grey", color: "#f1f5f9" },
  { id: "dark", label: "Dark", color: "#1e2229" },
];

/**
 * Paper textures offered for the page: the old Paper options that stay quiet
 * enough behind text. Lined paper, kraft and the topo map are too busy for
 * body text, so they aren't offered (stories already using them keep them).
 */
export const PAGE_TEXTURES = ["canvas", "linen", "recycled", "dotted", "graph", "parchment"].map((id) => ({ id, ...findPaperStyle(id) }));

/** The best ink for `color` and whether it passes WCAG AA; `warning` when neither ink does. */
export function readability(color) {
  if (!color) return { ink: null, ratio: null, warning: null };
  const dark = contrastRatio(DARK_INK, color) ?? 0;
  const light = contrastRatio(LIGHT_INK, color) ?? 0;
  const ratio = Math.max(dark, light);
  return {
    ink: dark >= light ? DARK_INK : LIGHT_INK,
    ratio: Math.round(ratio * 10) / 10,
    warning: ratio < AA_BODY ? `Text may be hard to read on this colour (contrast ${Math.round(ratio * 10) / 10}:1; 4.5:1 is needed). Try a lighter or darker shade.` : null,
  };
}

/** A typed colour as #rrggbb, or null when it isn't one. */
export function normalizeHex(input) {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(input ?? "").trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join("") : m[1];
  return `#${h.toLowerCase()}`;
}
