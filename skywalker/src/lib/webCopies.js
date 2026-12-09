// Web copies of uploaded photos: smaller WebP files with no hidden data
// (GPS, camera, dates), right way up. Pure rules shared by the upload, the
// display helpers and scripts/web-copies; the browser work (decode, resize,
// encode) is in webCopyEncoder.js, loaded only when someone uploads.
//
// For a photo stored at `media/<path>`:
//   media/<path>            the 1600px copy (the address stories save)
//   media/<path>.w960       the 960px copy
//   media/<path>.w480       the 480px copy
//   media-originals/<path>  the original, exactly as uploaded (private)
//
// So a saved address never changes and never serves the original, and each
// smaller copy's address follows from it.

export const WEB_WIDTHS = [480, 960, 1600];
export const FULL_WIDTH = 1600;
export const WEB_QUALITY = 80;
export const ORIGINALS_BUCKET = "media-originals";
// Copies never change once written (a new photo gets a new name).
export const COPY_CACHE_SECONDS = "31536000";

/**
 * Whether new uploads make web copies and keep their original privately.
 * Off until the private bucket is confirmed (step W1): set
 * VITE_WEB_COPIES=on to turn it on.
 */
export const webCopiesEnabled = () => import.meta.env?.VITE_WEB_COPIES === "on";

/** Storage path of a copy: the 1600 copy is the photo's own path. */
export const copyPath = (path, width) => (width === FULL_WIDTH ? path : `${path}.w${width}`);

/** Every public path a photo occupies (its own and its smaller copies). */
export const copyPaths = (path) => WEB_WIDTHS.map((w) => copyPath(path, w));

/**
 * Pixel size of each copy: `width` wide unless the photo is narrower (never
 * enlarged), with the photo's shape. Every width gets a file, so the
 * address rule above always holds.
 * @returns {{ label: number, width: number, height: number }[]}
 */
export function copySizes(width, height) {
  if (!(width > 0 && height > 0)) throw new Error("This photo has no size, so it can't be resized.");
  return WEB_WIDTHS.map((label) => {
    const w = Math.min(label, width);
    return { label, width: w, height: Math.max(1, Math.round((height * w) / width)) };
  });
}

// Formats a browser decodes to still pixels. GIFs (often animated) and SVGs
// (stickers, drawings) stay as they are.
const COPYABLE = /^image\/(jpeg|png|webp|heic|heif|avif|bmp)$/i;
const COPYABLE_EXT = /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i;

/** Whether an upload gets web copies. */
export function canMakeWebCopies(file) {
  if (!file) return false;
  if (file.type) return COPYABLE.test(file.type);
  return COPYABLE_EXT.test(file.name ?? "");
}

/** A new photo's storage path: the day, a random id, and .webp (the 1600 copy is WebP). */
export function newPhotoPath(now = new Date(), id = crypto.randomUUID()) {
  return `${now.toISOString().slice(0, 10)}/${id}.webp`;
}

// --- Showing photos ---------------------------------------------------------

// Public address of a `media` file (MEDIA_BUCKET in lib/supabase.js).
const MEDIA_URL = /^(https?:\/\/[^?#]+\/storage\/v1\/object\/public\/media\/)([^?#]+)$/;
// Photos with copies; videos, audio, GIFs and SVGs don't have any.
const PHOTO_URL = /\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i;

/** Whether `url` is an uploaded photo that has (or will have) web copies. */
export function hasWebCopies(url) {
  return typeof url === "string" && MEDIA_URL.test(url) && PHOTO_URL.test(url);
}

/** Address of a photo's copy at `width` (480, 960, 1600); other URLs come back as they are. */
export function webCopyUrl(url, width) {
  if (!hasWebCopies(url) || width === FULL_WIDTH) return url;
  return `${url}.w${width}`;
}

/**
 * What an <img> loads for a stored photo: the smallest copy that fits.
 * `sizes` says how wide the image shows (CSS sizes syntax). With web
 * copies off, or for anything that isn't an uploaded photo, just the URL.
 * @param {?string} url - the address the story/photo saved
 * @param {string} [sizes]
 * @returns {{ src: ?string, srcSet?: string, sizes?: string }}
 */
export function responsiveImage(url, sizes = "100vw") {
  if (!webCopiesEnabled() || !hasWebCopies(url)) return { src: url ?? null };
  return {
    src: webCopyUrl(url, 960),
    srcSet: WEB_WIDTHS.map((w) => `${webCopyUrl(url, w)} ${w}w`).join(", "),
    sizes,
  };
}

/**
 * The one copy that covers `cssPx` CSS pixels on this screen (the smallest
 * at least that many device pixels wide, else the 1600), for places that
 * can't take a srcset: CSS backgrounds, preloads.
 */
export function fittingCopyUrl(url, cssPx, dpr = globalThis.devicePixelRatio || 1) {
  if (!webCopiesEnabled() || !hasWebCopies(url)) return url;
  const need = cssPx * dpr;
  return webCopyUrl(url, WEB_WIDTHS.find((w) => w >= need) ?? FULL_WIDTH);
}

/**
 * fittingCopyUrl for a gallery item: its own copies when it brings them
 * (photo-map photos' `webCopies`), else those following from its address.
 */
export function fittingItemUrl(item, cssPx, dpr = globalThis.devicePixelRatio || 1) {
  const copies = item?.webCopies;
  if (!copies?.w480 || !copies?.w960) return fittingCopyUrl(item?.url, cssPx, dpr);
  const need = cssPx * dpr;
  return need <= 480 ? copies.w480 : need <= 960 ? copies.w960 : item.url;
}

/** A single small copy (480) for places that can't take a srcset: map markers, tiny thumbnails. */
export function smallImage(url) {
  return webCopiesEnabled() && hasWebCopies(url) ? webCopyUrl(url, 480) : url;
}

/** Both copies smaller than the photo's own address, for code that wants them by name (PhotoGrid). */
export function webCopiesOf(url) {
  return webCopiesEnabled() && hasWebCopies(url) ? { w480: webCopyUrl(url, 480), w960: webCopyUrl(url, 960) } : null;
}
