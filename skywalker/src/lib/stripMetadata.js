// Removes location and other metadata from photos before they're uploaded.
// Lossless for JPEG, PNG and WebP: metadata blocks are cut out of the file
// and the image data is untouched (no re-encoding, no quality loss). A JPEG
// keeps only its EXIF Orientation, written back on its own, so it still
// displays the right way up. Anything else that can carry EXIF (HEIC,
// AVIF, TIFF) is re-encoded to JPEG via a canvas, or refused if the browser
// can't decode it, so a photo with GPS never reaches storage.
//
// The byte-level functions are pure (Uint8Array in, Uint8Array out) and
// tested in Node.

// --- JPEG --------------------------------------------------------------------

const SOI = 0xd8;
const SOS = 0xda;
const EOI = 0xd9;
// Segments that can hold metadata: APP1 (EXIF, XMP), APP12 ("Ducky"), APP13
// (Photoshop/IPTC), COM (comments). APP0 (JFIF), APP2 (ICC colour profile)
// and APP14 (Adobe colour transform) are needed to show the image right.
const DROP_JPEG_MARKERS = new Set([0xe1, 0xec, 0xed, 0xfe]);

export const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === SOI;

/** Splits a JPEG into its header segments plus the rest (scan data onwards). */
function jpegSegments(bytes) {
  const segments = [];
  let i = 2;
  while (i + 4 <= bytes.length) {
    if (bytes[i] !== 0xff) throw new Error("Not a valid JPEG (segment marker expected).");
    const marker = bytes[i + 1];
    // Fill bytes (0xFF 0xFF …) between segments.
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === SOS || marker === EOI) {
      return { segments, rest: bytes.subarray(i) };
    }
    // Standalone markers without a length.
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      segments.push({ marker, start: i, end: i + 2 });
      i += 2;
      continue;
    }
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    if (length < 2 || i + 2 + length > bytes.length) throw new Error("Not a valid JPEG (bad segment length).");
    segments.push({ marker, start: i, end: i + 2 + length });
    i += 2 + length;
  }
  throw new Error("Not a valid JPEG (no image data).");
}

const isExifSegment = (bytes, seg) =>
  seg.marker === 0xe1 &&
  bytes[seg.start + 4] === 0x45 && // E
  bytes[seg.start + 5] === 0x78 && // x
  bytes[seg.start + 6] === 0x69 && // i
  bytes[seg.start + 7] === 0x66 && // f
  bytes[seg.start + 8] === 0 &&
  bytes[seg.start + 9] === 0;

/**
 * EXIF Orientation (1–8) of a JPEG, or 1 when it has none.
 * @param {Uint8Array} bytes
 */
export function readJpegOrientation(bytes) {
  if (!isJpeg(bytes)) return 1;
  let segments;
  try {
    ({ segments } = jpegSegments(bytes));
  } catch {
    return 1;
  }
  const exif = segments.find((s) => isExifSegment(bytes, s));
  if (!exif) return 1;
  const tiff = exif.start + 10;
  const end = exif.end;
  const little = bytes[tiff] === 0x49; // "II" little-endian, "MM" big-endian
  const u16 = (o) => (o + 2 > end ? 0 : little ? bytes[o] | (bytes[o + 1] << 8) : (bytes[o] << 8) | bytes[o + 1]);
  const u32 = (o) =>
    o + 4 > end
      ? 0
      : little
        ? (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0
        : ((bytes[o] << 24) | (bytes[o + 1] << 16) | (bytes[o + 2] << 8) | bytes[o + 3]) >>> 0;
  const ifd0 = tiff + u32(tiff + 4);
  const count = u16(ifd0);
  for (let n = 0; n < count; n += 1) {
    const entry = ifd0 + 2 + n * 12;
    if (entry + 12 > end) break;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

/** A minimal APP1 EXIF segment holding only Orientation (big-endian TIFF). */
export function orientationSegment(orientation) {
  // "Exif\0\0" + TIFF header (8) + IFD0 { count=1, entry (12), next=0 }
  const tiff = [0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
  const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
  const length = payload.length + 2;
  return Uint8Array.from([0xff, 0xe1, length >> 8, length & 0xff, ...payload]);
}

/**
 * The JPEG without EXIF (GPS, camera, dates), XMP, IPTC or comments, image
 * data untouched; Orientation is kept so it still displays upright.
 * @param {Uint8Array} bytes
 * @returns {Uint8Array}
 */
export function stripJpegMetadata(bytes) {
  const orientation = readJpegOrientation(bytes);
  const { segments, rest } = jpegSegments(bytes);
  const kept = segments.filter((s) => !DROP_JPEG_MARKERS.has(s.marker));
  const parts = [bytes.subarray(0, 2)];
  // Orientation goes right after JFIF (APP0) when there is one, else after SOI.
  const app0 = kept[0]?.marker === 0xe0 ? kept.shift() : null;
  if (app0) parts.push(bytes.subarray(app0.start, app0.end));
  if (orientation !== 1) parts.push(orientationSegment(orientation));
  for (const s of kept) parts.push(bytes.subarray(s.start, s.end));
  parts.push(rest);
  return concat(parts);
}

// --- PNG ---------------------------------------------------------------------

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
// eXIf holds EXIF (GPS); text chunks can hold XMP or free text; tIME is the edit time.
const DROP_PNG_CHUNKS = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

export const isPng = (b) => b.length > 8 && PNG_SIGNATURE.every((v, i) => b[i] === v);

/** The PNG without EXIF or text chunks. Chunk CRCs are per chunk, so the rest stay valid. */
export function stripPngMetadata(bytes) {
  const parts = [bytes.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= bytes.length) {
    const length = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    const type = String.fromCharCode(bytes[i + 4], bytes[i + 5], bytes[i + 6], bytes[i + 7]);
    const end = i + 12 + length;
    if (end > bytes.length) throw new Error("Not a valid PNG (truncated chunk).");
    if (!DROP_PNG_CHUNKS.has(type)) parts.push(bytes.subarray(i, end));
    i = end;
    if (type === "IEND") break;
  }
  return concat(parts);
}

// --- WebP --------------------------------------------------------------------

export const isWebp = (b) =>
  b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

/** The WebP without its EXIF and XMP chunks (and their VP8X flags). */
export function stripWebpMetadata(bytes) {
  const parts = [];
  let i = 12;
  while (i + 8 <= bytes.length) {
    const type = String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
    const size = (bytes[i + 4] | (bytes[i + 5] << 8) | (bytes[i + 6] << 16) | (bytes[i + 7] << 24)) >>> 0;
    const end = i + 8 + size + (size % 2); // chunks are padded to even sizes
    if (end > bytes.length + 1) throw new Error("Not a valid WebP (truncated chunk).");
    if (type === "VP8X") {
      const chunk = bytes.slice(i, Math.min(end, bytes.length));
      chunk[8] &= ~(0x08 | 0x04); // EXIF and XMP flags
      parts.push(chunk);
    } else if (type !== "EXIF" && type !== "XMP ") {
      parts.push(bytes.subarray(i, Math.min(end, bytes.length)));
    }
    i = end;
  }
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(bytes.subarray(0, 12));
  const riffSize = body.length + 4;
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >> 8) & 0xff;
  out[6] = (riffSize >> 16) & 0xff;
  out[7] = (riffSize >>> 24) & 0xff;
  out.set(body, 12);
  return out;
}

// --- Shared --------------------------------------------------------------------

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Image formats with no EXIF/GPS to strip. */
const NO_METADATA_TYPES = new Set(["image/gif", "image/svg+xml", "image/bmp", "image/x-icon", "image/vnd.microsoft.icon"]);

/**
 * Strips metadata from the bytes of a photo, by content (not file name).
 * @returns {?Uint8Array} the cleaned bytes, or null when the format isn't
 *   one this can clean losslessly
 */
export function stripImageBytes(bytes) {
  if (isJpeg(bytes)) return stripJpegMetadata(bytes);
  if (isPng(bytes)) return stripPngMetadata(bytes);
  if (isWebp(bytes)) return stripWebpMetadata(bytes);
  return null;
}

/** Re-encodes to JPEG through a canvas (orientation applied). Null if the browser can't decode it. */
async function reencodeJpeg(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
}

const renameExt = (name, ext) => (name?.includes(".") ? name.replace(/\.[^.]+$/, `.${ext}`) : `${name || "photo"}.${ext}`);

/**
 * A copy of an image file without location or other metadata, ready to
 * upload. Videos and audio come back unchanged (see the report for what
 * they can still contain). Throws a user-facing Error for a photo format
 * that can't be cleaned in this browser.
 * @param {File} file
 * @returns {Promise<File>}
 */
export async function stripImageMetadata(file) {
  const type = file.type || "";
  if (!type.startsWith("image/") && !/\.(jpe?g|png|webp|heic|heif|avif|tiff?)$/i.test(file.name ?? "")) return file;
  if (NO_METADATA_TYPES.has(type)) return file;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const cleaned = stripImageBytes(bytes);
  if (cleaned) return new File([cleaned], file.name, { type: type || "image/jpeg", lastModified: Date.now() });
  const jpeg = await reencodeJpeg(file);
  if (!jpeg) {
    throw new Error(
      "This photo's format can't be cleaned of its location data in this browser. Export it as JPEG (or open the page in Safari) and try again."
    );
  }
  return new File([jpeg], renameExt(file.name, "jpg"), { type: "image/jpeg", lastModified: Date.now() });
}
