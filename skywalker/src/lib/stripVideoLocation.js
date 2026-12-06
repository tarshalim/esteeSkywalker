// Removes the capture location from MP4 / MOV / M4V clips without
// re-muxing. The bytes that hold a location are overwritten IN PLACE, so
// the file keeps its exact length and every offset in it (chunk offset
// tables, mdat) stays valid; the audio and video data are never touched.
//
// What counts as location, wherever it sits under moov (or a trak):
//   udta/©xyz            ISO 6709 string (Android, older iOS)   -> box retyped "free", payload zeroed
//   udta/loci            3GPP location box                      -> same
//   udta/XMP_            XMP packet (can hold exif:GPS*)        -> same
//   uuid (XMP)           Adobe XMP box, also at the top level   -> same
//   meta keys + ilst     com.apple.quicktime.location.* (iPhone),
//                        and key-less ilst "©xyz" items         -> value bytes zeroed, structure kept
// Key names, make/model and dates are kept (dates still place the clip).
//
// Only the moov payload (a few MB at most, metadata and sample tables) and
// any top-level XMP box are read; the clip itself is never loaded.
// Pure functions, shared by the browser upload (fileToUrl) and the
// maintenance script (scripts/photo-privacy, video mode).

const LOCATION_ATOMS = new Set(["©xyz", "loci", "XMP_"]);
const LOCATION_KEY_PREFIX = "com.apple.quicktime.location";
// Containers that can hold metadata, below moov.
const DESCEND = new Set(["trak", "udta"]);
// Adobe XMP uuid: BE7ACFCB-97A9-42E8-9C71-999491E3AFAC
const XMP_UUID = [0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac];
// A top-level XMP box bigger than this isn't XMP worth reading.
const MAX_TOP_LEVEL_XMP = 4 * 1024 * 1024;

const latin1 = (bytes, start, end) => String.fromCharCode(...bytes.subarray(start, end));
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

/** Box header at `off` within [.., end): { size, header, type } or null if it doesn't fit. */
function boxHeader(bytes, off, end) {
  if (off + 8 > end) return null;
  let size = u32(bytes, off);
  let header = 8;
  if (size === 1) {
    if (off + 16 > end) return null;
    size = u32(bytes, off + 8) * 2 ** 32 + u32(bytes, off + 12);
    header = 16;
  } else if (size === 0) size = end - off;
  if (size < header || off + size > end) return null;
  return { size, header, type: latin1(bytes, off + 4, off + 8) };
}

/** Child boxes of [start, end): { type, box, start, end } (box = the header's offset). */
function* children(bytes, start, end) {
  let off = start;
  for (;;) {
    const h = boxHeader(bytes, off, end);
    if (!h) return;
    yield { type: h.type, box: off, start: off + h.header, end: off + h.size };
    off += h.size;
  }
}

const isXmpUuid = (bytes, b) => b.type === "uuid" && b.end - b.start >= 16 && XMP_UUID.every((v, i) => bytes[b.start + i] === v);

/** Retypes a box to "free" and zeroes everything after its 8-byte header. */
function freeBox(bytes, b) {
  bytes.set([0x66, 0x72, 0x65, 0x65], b.box + 4); // "free"
  // A 64-bit size header keeps its largesize field; only the payload is cleared.
  const sizeField = u32(bytes, b.box) === 1 ? 8 : 0;
  bytes.fill(0, b.box + 8 + sizeField, b.end);
}

/** Zeroes the values of location items in a meta box (keys + ilst). Returns how many. */
function clearMetaLocation(bytes, meta) {
  // moov/meta (QuickTime) is a plain box; udta/meta (ISO) is a full box with
  // 4 bytes of version/flags before its children.
  const start = meta.end - meta.start >= 4 && u32(bytes, meta.start) === 0 ? meta.start + 4 : meta.start;
  const keys = [];
  let ilst = null;
  for (const b of children(bytes, start, meta.end)) {
    if (b.type === "keys") {
      let off = b.start + 8; // version/flags + entry count
      while (off + 8 <= b.end) {
        const size = u32(bytes, off);
        if (size < 8 || off + size > b.end) break;
        keys.push(latin1(bytes, off + 8, off + size));
        off += size;
      }
    } else if (b.type === "ilst") ilst = b;
  }
  if (!ilst) return 0;
  let cleared = 0;
  for (const item of children(bytes, ilst.start, ilst.end)) {
    // ilst children are named by their 1-based key index, or by a fourcc (iTunes style).
    const key = keys[u32(bytes, item.box + 4) - 1] ?? item.type;
    if (!key.startsWith(LOCATION_KEY_PREFIX) && item.type !== "©xyz") continue;
    for (const d of children(bytes, item.start, item.end)) {
      // data: u32 type + u32 locale, then the value. Zero the value only.
      // Already-zeroed values (a clip cleaned before) don't count.
      if (d.type === "data" && bytes.subarray(d.start + 8, d.end).some((v) => v !== 0)) {
        bytes.fill(0, d.start + 8, d.end);
        cleared += 1;
      }
    }
  }
  return cleared;
}

/** Walks a container's children, clearing location in place. Returns how many items were cleared. */
function clearContainer(bytes, start, end) {
  let cleared = 0;
  for (const b of children(bytes, start, end)) {
    if (LOCATION_ATOMS.has(b.type) || isXmpUuid(bytes, b)) {
      freeBox(bytes, b);
      cleared += 1;
    } else if (b.type === "meta") {
      cleared += clearMetaLocation(bytes, b);
      // ISO meta can also nest udta-style atoms after its handler.
      const inner = u32(bytes, b.start) === 0 ? b.start + 4 : b.start;
      for (const c of children(bytes, inner, b.end)) {
        if (LOCATION_ATOMS.has(c.type) || isXmpUuid(bytes, c)) {
          freeBox(bytes, c);
          cleared += 1;
        }
      }
    } else if (DESCEND.has(b.type)) {
      cleared += clearContainer(bytes, b.start, b.end);
    }
  }
  return cleared;
}

/**
 * Clears the location inside a moov payload (a copy is changed, not `moov`).
 * @param {Uint8Array} moov - the moov box's payload (after its header)
 * @returns {{ bytes: Uint8Array, cleared: number }}
 */
export function clearMoovLocation(moov) {
  const bytes = new Uint8Array(moov);
  const cleared = clearContainer(bytes, 0, bytes.length);
  return { bytes, cleared };
}

/**
 * The in-place patches that remove a clip's location.
 * @param {(offset: number, length: number) => Promise<Uint8Array>} read
 * @param {number} size - file size in bytes
 * @returns {Promise<{ patches: { offset: number, bytes: Uint8Array }[], cleared: number, hasMoov: boolean }>}
 */
export async function planVideoLocationPatches(read, size) {
  const patches = [];
  let cleared = 0;
  let hasMoov = false;
  let off = 0;
  while (off + 8 <= size) {
    // Only the header is read here: top-level boxes include mdat (the clip).
    const head = await read(off, Math.min(16, size - off));
    if (head.length < 8) break;
    let boxSize = u32(head, 0);
    let header = 8;
    if (boxSize === 1) {
      if (head.length < 16) break;
      boxSize = u32(head, 8) * 2 ** 32 + u32(head, 12);
      header = 16;
    } else if (boxSize === 0) boxSize = size - off;
    if (boxSize < header || off + boxSize > size) break;
    const type = latin1(head, 4, 8);
    if (type === "moov") {
      hasMoov = true;
      const payload = await read(off + header, boxSize - header);
      const result = clearMoovLocation(payload);
      if (result.cleared > 0) patches.push({ offset: off + header, bytes: result.bytes });
      cleared += result.cleared;
    } else if (type === "uuid" && boxSize <= MAX_TOP_LEVEL_XMP) {
      const box = await read(off, boxSize);
      const b = { type: "uuid", box: 0, start: header, end: boxSize };
      if (isXmpUuid(box, b)) {
        const copy = new Uint8Array(box);
        freeBox(copy, b);
        patches.push({ offset: off, bytes: copy });
        cleared += 1;
      }
    }
    off += boxSize;
  }
  return { patches, cleared, hasMoov };
}

/** Applies patches to a copy of `bytes` (Node / tests). Same length out as in. */
export function applyPatches(bytes, patches) {
  const out = new Uint8Array(bytes);
  for (const p of patches) out.set(p.bytes, p.offset);
  return out;
}

/** The clip's location-free bytes, for a whole file already in memory (scripts, tests). */
export async function clearVideoLocationBytes(bytes) {
  const plan = await planVideoLocationPatches(async (offset, length) => bytes.subarray(offset, offset + length), bytes.length);
  return { bytes: plan.patches.length ? applyPatches(bytes, plan.patches) : bytes, cleared: plan.cleared, hasMoov: plan.hasMoov };
}

const ISO_BMFF_VIDEO = /\.(mp4|m4v|mov|3gp|3g2)$/i;
const ISO_BMFF_TYPES = new Set(["video/mp4", "video/quicktime", "video/x-m4v", "video/3gpp", "video/3gpp2"]);

/** Whether this upload is an MP4-family container this module can clean. */
export const isIsoBmffVideo = (file) => ISO_BMFF_TYPES.has(file?.type) || ISO_BMFF_VIDEO.test(file?.name ?? "");

/**
 * A copy of a video File without its capture location, built from slices
 * of the original plus the patched metadata (the clip isn't read into
 * memory). Returns the same File when there's nothing to clear or it isn't
 * an MP4/MOV.
 * @param {File} file
 * @returns {Promise<File>}
 */
export async function stripVideoLocation(file) {
  if (!isIsoBmffVideo(file)) return file;
  const read = async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
  const { patches } = await planVideoLocationPatches(read, file.size);
  if (patches.length === 0) return file;
  const parts = [];
  let at = 0;
  for (const p of [...patches].sort((a, b) => a.offset - b.offset)) {
    parts.push(file.slice(at, p.offset), p.bytes);
    at = p.offset + p.bytes.length;
  }
  parts.push(file.slice(at));
  return new File(parts, file.name, { type: file.type, lastModified: Date.now() });
}
