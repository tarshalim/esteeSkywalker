// Uploaded background photos: scaled down, compressed and re-encoded before
// upload. Re-drawing on a canvas keeps only the pixels, so no EXIF (GPS,
// camera, dates) survives; lib/files.js fileToUrl strips metadata again on
// upload. The average brightness lets text pick a readable colour on top.

export const BACKGROUND_MAX_SIDE = 1920;
export const BACKGROUND_QUALITY = 0.8;

/** Width and height scaled so the longer side is at most `max` (never enlarged). */
export function targetSize(width, height, max = BACKGROUND_MAX_SIDE) {
  if (!(width > 0 && height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Average brightness (0 black – 1 white) of RGBA pixel data. */
export function averageBrightness(data) {
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
    n += 1;
  }
  return n ? Math.round((sum / n / 255) * 1000) / 1000 : 0.5;
}

function canvasOf(width, height) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(width, height);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return c;
}

const toBlob = (canvas, type, quality) =>
  canvas.convertToBlob ? canvas.convertToBlob({ type, quality }) : new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * The photo resized to at most BACKGROUND_MAX_SIDE, as WebP (JPEG where WebP
 * can't be written), with its average brightness.
 * @returns {Promise<{ file: File, luminance: number, width: number, height: number }>}
 */
export async function prepareBackgroundImage(file) {
  const bitmap = await createImageBitmap(file);
  const { width, height } = targetSize(bitmap.width, bitmap.height);
  const canvas = canvasOf(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const sample = canvasOf(16, 16);
  sample.getContext("2d").drawImage(canvas, 0, 0, 16, 16);
  const luminance = averageBrightness(sample.getContext("2d").getImageData(0, 0, 16, 16).data);

  let blob = await toBlob(canvas, "image/webp", BACKGROUND_QUALITY);
  let ext = "webp";
  if (!blob || blob.type !== "image/webp") {
    blob = await toBlob(canvas, "image/jpeg", BACKGROUND_QUALITY);
    ext = "jpg";
  }
  const name = `${(file.name || "background").replace(/\.[^.]+$/, "")}.${ext}`;
  return { file: new File([blob], name, { type: blob.type }), luminance, width, height };
}
