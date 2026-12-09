// Web copies of a stored photo, made on this machine with sharp: the same
// sizes and quality as new uploads (src/lib/webCopies.js). sharp writes no
// metadata unless asked, so no EXIF, GPS, XMP or camera data survives, and
// rotate() first turns the pixels the right way up from EXIF Orientation.
// HEIC is converted with heic-convert first (sharp's prebuilt binaries
// can't decode it), as in scripts/photo-map.

import sharp from "sharp";
import { WEB_QUALITY, copySizes } from "../../../src/lib/webCopies.js";

const HEIC_TYPE = /^image\/hei[cf]$/i;
const HEIC_NAME = /\.(heic|heif)$/i;

async function decodable(bytes, { name = "", type = "" } = {}) {
  if (!HEIC_TYPE.test(type) && !HEIC_NAME.test(name)) return bytes;
  const { default: convert } = await import("heic-convert");
  return Buffer.from(await convert({ buffer: bytes, format: "JPEG", quality: 0.95 }));
}

/**
 * @param {Buffer} bytes - the stored photo
 * @param {{ name?: string, type?: string }} [object]
 * @returns {Promise<{ width: number, height: number, copies: Record<number, Buffer> }>}
 *   width/height as shown (after rotation); copies by label (480, 960, 1600)
 */
export async function makeCopies(bytes, object = {}) {
  const input = await decodable(bytes, object);
  const meta = await sharp(input).metadata();
  // EXIF orientations 5-8 turn the photo a quarter, swapping its sides.
  const quarterTurn = (meta.orientation ?? 1) >= 5;
  const width = quarterTurn ? meta.height : meta.width;
  const height = quarterTurn ? meta.width : meta.height;
  const copies = {};
  for (const size of copySizes(width, height)) {
    copies[size.label] = await sharp(input)
      .rotate()
      .resize({ width: size.width, height: size.height, fit: "fill" })
      .webp({ quality: WEB_QUALITY })
      .toBuffer();
  }
  return { width, height, copies };
}

const ascii = (bytes) => Buffer.from(bytes).toString("latin1");

/**
 * What a stored copy really is: WebP or not, its size, and whether any
 * metadata chunk is left in it.
 * @param {Buffer} bytes
 */
export async function inspectCopy(bytes) {
  const text = ascii(bytes.subarray(0, Math.min(bytes.length, 4 * 1024 * 1024)));
  const isWebp = text.startsWith("RIFF") && text.slice(8, 12) === "WEBP";
  const meta = isWebp ? await sharp(bytes).metadata() : null;
  return {
    isWebp,
    width: meta?.width ?? null,
    height: meta?.height ?? null,
    hasMetadata: Boolean(meta?.exif || meta?.xmp || meta?.iptc) || /EXIF|XMP /.test(text.slice(12, 4096)),
  };
}
