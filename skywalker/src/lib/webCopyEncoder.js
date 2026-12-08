// Browser-only: turns a photo into its web copies (lib/webCopies.js) as WebP
// blobs. Imported lazily by lib/files.js, so this file and the WebP encoder
// (@jsquash/webp: Apache-2.0, wrapping Google's libwebp: BSD-3-Clause) load
// only when someone uploads a photo.
//
// Hidden data: the copies are drawn from pixels, so no EXIF, GPS, XMP or
// colour-profile block survives. Rotation: an <img> applies the photo's
// EXIF orientation when it's drawn, so the pixels come out the right way up.
// Memory: the photo is decoded once; each smaller copy is drawn from the
// previous one (1600 -> 960 -> 480), which is also sharper than one big
// step. No canvas is ever larger than 1600px wide, well inside iOS Safari's
// canvas limit.

import { WEB_QUALITY, copySizes } from "./webCopies";

async function decode(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error("This photo couldn't be read in this browser, so it wasn't uploaded.");
  } finally {
    // The decoded pixels stay with the <img>; the blob URL can go.
    URL.revokeObjectURL(url);
  }
}

function draw(source, width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, width, height);
  return { canvas, ctx };
}

/**
 * @param {Blob} file - the photo (already converted from HEIC if need be)
 * @returns {Promise<{ width: number, height: number, copies: Record<number, Blob> }>}
 *   `copies` by label (480, 960, 1600); width/height of the photo as shown.
 */
export async function makeWebCopies(file) {
  const { default: encode } = await import("@jsquash/webp/encode");
  const img = await decode(file);
  const sizes = copySizes(img.naturalWidth, img.naturalHeight).sort((a, b) => b.label - a.label);
  const copies = {};
  let source = img;
  for (const size of sizes) {
    const { canvas, ctx } = draw(source, size.width, size.height);
    const pixels = ctx.getImageData(0, 0, size.width, size.height);
    const webp = await encode(pixels, { quality: WEB_QUALITY });
    copies[size.label] = new Blob([webp], { type: "image/webp" });
    source = canvas;
  }
  return { width: img.naturalWidth, height: img.naturalHeight, copies };
}
