/**
 * Crop-box geometry for the photo picker's cropper. A rect is
 * { x, y, w, h } in fractions (0..1) of the image, so it survives the
 * preview being resized; cropPixels turns it into source pixels.
 */

/** The whole image: "no crop". */
export const FULL_RECT = Object.freeze({ x: 0, y: 0, w: 1, h: 1 });

/** Where a fresh crop box starts: inset so its handles are easy to grab. */
export const START_RECT = Object.freeze({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });

/** Smallest crop side, as a fraction of the image. */
const MIN_SIDE = 0.05;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Moves the rect by (dx, dy), kept inside the image. */
export function moveRect(rect, dx, dy) {
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, 1 - rect.w),
    y: clamp(rect.y + dy, 0, 1 - rect.h),
  };
}

/**
 * Drags one handle — "n", "s", "e", "w" or a corner ("nw", "ne", "sw",
 * "se") — by (dx, dy). The opposite edges stay put; each side stays at
 * least `min` and inside the image.
 */
export function resizeRect(rect, handle, dx, dy, min = MIN_SIDE) {
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.w;
  let bottom = rect.y + rect.h;
  if (handle.includes("w")) left = clamp(left + dx, 0, right - min);
  if (handle.includes("e")) right = clamp(right + dx, left + min, 1);
  if (handle.includes("n")) top = clamp(top + dy, 0, bottom - min);
  if (handle.includes("s")) bottom = clamp(bottom + dy, top + min, 1);
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** True when the rect covers (practically) the whole image. */
export function isFullRect(rect) {
  if (!rect) return true;
  const eps = 0.002;
  return rect.x <= eps && rect.y <= eps && rect.x + rect.w >= 1 - eps && rect.y + rect.h >= 1 - eps;
}

/** The rect in whole source pixels of a `width` × `height` image, at least 1×1 and inside it. */
export function cropPixels(rect, width, height) {
  const sx = clamp(Math.round(rect.x * width), 0, width - 1);
  const sy = clamp(Math.round(rect.y * height), 0, height - 1);
  const ex = clamp(Math.round((rect.x + rect.w) * width), sx + 1, width);
  const ey = clamp(Math.round((rect.y + rect.h) * height), sy + 1, height);
  return { sx, sy, sw: ex - sx, sh: ey - sy };
}

// Formats a canvas can write that keep what the original had (PNG/WebP transparency).
const KEEP_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Output MIME type and file name for a crop of `file`; anything else (HEIC, …) becomes JPEG. */
export function croppedFileType(file) {
  const type = KEEP_TYPES.includes(file.type) ? file.type : "image/jpeg";
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[type];
  const base = (file.name ?? "photo").replace(/\.[^.]+$/, "") || "photo";
  return { type, name: `${base}-cropped.${ext}` };
}

/** Whether a picked file can be cropped: still images only (an animated GIF would lose its animation). */
export function isCroppable(file) {
  return Boolean(file?.type?.startsWith("image/")) && file.type !== "image/gif";
}

/**
 * Crops `file` to `rect` in the browser and returns a new File. Decoding
 * honours the EXIF orientation, so the crop matches what the user saw;
 * the canvas output carries no metadata.
 */
export async function cropImageFile(file, rect) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { sx, sy, sw, sh } = cropPixels(rect, bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;
    canvas.getContext("2d").drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
    const { type, name } = croppedFileType(file);
    const blob = await new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't crop this photo."))), type, 0.92)
    );
    return { file: new File([blob], name, { type: blob.type || type, lastModified: file.lastModified }), width: sw, height: sh };
  } finally {
    bitmap.close?.();
  }
}
