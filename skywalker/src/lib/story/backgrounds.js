// Backgrounds for sections and highlight boxes: a colour, a tint, a paper
// texture, a gradient or an uploaded image. One function turns a background
// into CSS for both the editor and the reading page, and picks the text
// colour that stays readable on it (with a warning when none does).
//
// background = { color?, tint?, texture?, gradient?: { from, to, angle }, image?, imageLuminance?, scrim? }
// `imageLuminance` is the uploaded photo's average brightness (0 black – 1 white),
// measured when it's uploaded (lib/imageResize.js).

import { BACKGROUND_GRADIENTS, BACKGROUND_SOLIDS } from "../collage";
import { findPaperStyle, paperBackground } from "../paperStyles";
import { readability } from "./pageColours";

/** The shared backdrop colours that keep text readable (WCAG AA) with the automatic text colour. */
export const SECTION_COLOURS = BACKGROUND_SOLIDS.filter((c) => !readability(c.color).warning);
export const SECTION_TINTS = [
  { label: "Blue tint", color: "#3b82f6" },
  { label: "Yellow tint", color: "#facc15" },
  { label: "Green tint", color: "#10b981" },
  { label: "Pink tint", color: "#ec4899" },
  { label: "Orange tint", color: "#f97316" },
  { label: "Purple tint", color: "#8b5cf6" },
];
export const SECTION_GRADIENTS = BACKGROUND_GRADIENTS.map((g) => ({ label: g.label, gradient: { from: g.color, to: g.color2, angle: g.angle ?? 135 } }));

const TINT_STRENGTH = 0.16;
const SCRIM = 0.45;

function channels(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex ?? "");
  return m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
}

/** `a` mixed into `b` by `share` (0–1), as #rrggbb. */
export function mixHex(a, b, share) {
  const ca = channels(a);
  const cb = channels(b);
  if (!ca || !cb) return a ?? b ?? null;
  return `#${ca.map((v, i) => Math.round(v * share + cb[i] * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
}

const greyHex = (luminance) => {
  const v = Math.round(Math.max(0, Math.min(1, luminance)) * 255).toString(16).padStart(2, "0");
  return `#${v}${v}${v}`;
};

/** Only our own uploads (https) or inline images may become CSS backgrounds. */
const safeImage = (url) => (typeof url === "string" && /^(https:\/\/|data:image\/)/i.test(url) ? url.replace(/["\\\n\r]/g, "") : null);

/**
 * CSS and readability for a background. `imageReady` false leaves an image
 * out (it loads when the section nears the screen). `baseColor` is the
 * colour text is judged against.
 * @returns {{ style: object, baseColor: string|null, ink: string|null, warning: string|null }}
 */
export function backgroundToStyle(bg, { imageReady = true } = {}) {
  if (!bg) return { style: {}, baseColor: null, ink: null, warning: null };
  let baseColor = bg.color ?? null;
  const style = {};
  if (bg.tint) {
    baseColor = mixHex(bg.tint, "#ffffff", TINT_STRENGTH);
    style.backgroundColor = baseColor;
  } else if (bg.color) {
    style.backgroundColor = bg.color;
  }
  if (bg.texture) {
    const paper = paperBackground({ style: bg.texture, color: baseColor ?? findPaperStyle(bg.texture).color });
    baseColor = paper.backgroundColor;
    Object.assign(style, paper);
  }
  if (bg.gradient?.from && bg.gradient?.to) {
    style.backgroundImage = `linear-gradient(${bg.gradient.angle ?? 135}deg, ${bg.gradient.from}, ${bg.gradient.to})`;
    style.backgroundSize = undefined;
    baseColor = mixHex(bg.gradient.from, bg.gradient.to, 0.5);
  }
  const image = safeImage(bg.image);
  if (image) {
    const layers = [];
    if (bg.scrim) layers.push(`linear-gradient(rgba(15, 23, 42, ${SCRIM}), rgba(15, 23, 42, ${SCRIM}))`);
    if (imageReady) layers.push(`url("${image}")`);
    if (layers.length) {
      style.backgroundImage = layers.join(", ");
      style.backgroundSize = "cover";
      style.backgroundPosition = "center";
    }
    style.backgroundColor = style.backgroundColor ?? "#334155";
    const lum = Number.isFinite(bg.imageLuminance) ? bg.imageLuminance : 0.5;
    baseColor = greyHex(bg.scrim ? lum * (1 - SCRIM) : lum);
  }
  const { ink, warning } = readability(baseColor);
  return { style, baseColor, ink, warning: warning && image && !bg.scrim ? `${warning} Or turn on "Darken the photo".` : warning };
}

/** The same as an inline CSS string (for the editor's sections, rendered outside React). */
export function backgroundCssText(bg) {
  const { style, ink } = backgroundToStyle(bg);
  const css = Object.entries(style)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`);
  if (ink) css.push(`color:${ink}`, `--story-ink:${ink}`);
  return css.join(";");
}
