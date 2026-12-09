// The page a story sits on: its background and the ink that stays readable
// on it. A story with no chosen colour gets the default page (white, or the
// dark page in the dark theme, via CSS); a chosen colour or paper stays as
// chosen in both themes.

import { findPaperStyle, paperBackground } from "../paperStyles";
import { readableInk } from "./contrast";

/**
 * @param {{ color?: string|null, texture?: string|null }|null} page
 * @returns {{ style: object, ink: string|null }} inline background style (empty for the default page) and text colour
 */
export function storyPageStyle(page) {
  const color = page?.color ?? (page?.texture ? findPaperStyle(page.texture).color : null);
  const style = page?.texture ? paperBackground({ style: page.texture, color }) : color ? { backgroundColor: color } : {};
  const ink = readableInk(color);
  return { style: ink ? { ...style, color: ink, "--story-ink": ink } : style, ink };
}
