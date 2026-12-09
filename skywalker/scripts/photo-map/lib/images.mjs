// Published images: re-encoded with sharp, which writes no metadata unless
// asked (no EXIF, GPS, XMP or ICC comment survives), rotated upright first.
// iPhone HEIC photos are converted with heic-convert, since sharp's
// prebuilt binaries can't decode HEIC.

import { readFile } from "node:fs/promises";
import sharp from "sharp";

const HEIC = /\.(heic|heif)$/i;
export const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|tiff?|heic|heif|avif|gif)$/i;
export const VIDEO_EXTENSIONS = /\.(mp4|mov|m4v|3gp|avi|mkv|webm)$/i;

async function decodeInput(filePath) {
  if (!HEIC.test(filePath)) return filePath;
  const { default: convert } = await import("heic-convert");
  const jpeg = await convert({ buffer: await readFile(filePath), format: "JPEG", quality: 0.95 });
  return Buffer.from(jpeg);
}

// The smaller web copies written beside each image, as in the site's own
// uploads (src/lib/webCopies.js): the viewer and grids load the smallest
// that fits. The image itself is maxImageSize wide (1600 by default).
export const SMALLER_WIDTHS = [480, 960];

/** The image file, or its copy `width` wide: <id>.webp, <id>.w480.webp, <id>.w960.webp. */
export const copyFileName = (id, width = null) => (width ? `${id}.w${width}.webp` : `${id}.webp`);

/**
 * Writes the image (maxImageSize wide, never enlarged), its 480 and 960px
 * wide copies beside it, and the square marker thumbnail, all as WebP.
 * @returns {Promise<{ width: number, height: number }>}
 */
export async function writePublishedImages(filePath, { imagePath, thumbPath, maxImageSize, thumbSize, quality }) {
  const input = await decodeInput(filePath);
  // .rotate() with no angle applies the EXIF orientation, then drops it.
  const base = () => sharp(input, { failOn: "error" }).rotate();
  const info = await base().resize({ width: maxImageSize, withoutEnlargement: true }).webp({ quality }).toFile(imagePath);
  for (const width of SMALLER_WIDTHS) {
    await base()
      .resize({ width: Math.min(width, info.width) })
      .webp({ quality })
      .toFile(imagePath.replace(/\.webp$/, `.w${width}.webp`));
  }
  await base()
    .resize({ width: thumbSize, height: thumbSize, fit: "cover", position: "attention" })
    .webp({ quality: Math.min(quality, 80) })
    .toFile(thumbPath);
  return { width: info.width, height: info.height };
}
