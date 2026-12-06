// Removes the capture location from MP4 / MOV / M4V clips without
// re-muxing. The bytes that hold a location are overwritten IN PLACE, so
// the file keeps its exact length and every offset in it (chunk offset
// tables, mdat) stays valid; the audio and video samples are never touched.
//
// What is cleared:
//   udta (moov, trak, anywhere)  every child except a small allowlist
//                                (camera make/model, software, date) is
//                                retyped "free" and zeroed: ©xyz, loci, XMP_,
//                                Samsung smta, and vendor atoms we don't know
//   meta keys + ilst             values of keys naming a location/GPS
//                                (com.apple.quicktime.location.*), and
//                                key-less ilst "©xyz" items: zeroed, structure kept
//   uuid (XMP), sefd (Samsung)   retyped "free" and zeroed, at any level
//   timed metadata tracks        (handler "meta": iPhone mebx with location
//                                keys, GoPro gpmd, camm, any other format)
//                                their samples in mdat are zeroed and the
//                                trak is retyped "free". A mebx track whose
//                                keys name no location (orientation, faces)
//                                is kept.
// When a metadata track can't be cleared safely (fragmented file, sample
// tables that don't add up), planVideoLocationPatches throws a
// VideoLocationError and nothing should be uploaded.
//
// Only moov, top-level box headers and small boxes (XMP, sefd) are read;
// sample bytes are overwritten with zeros without being read. Pure
// functions, shared by the browser upload (fileToUrl) and the maintenance
// script (scripts/photo-privacy, video mode).

/** A clip whose location can't be removed safely; its message is user-facing. */
export class VideoLocationError extends Error {
  constructor(detail) {
    super(
      "This video has location data that can't be removed safely, so it wasn't uploaded. Export it without location (on iPhone: Share → Options → Location off) and try again."
    );
    this.name = "VideoLocationError";
    this.detail = detail;
  }
}

// udta children kept: none of them can hold a location.
const UDTA_KEEP = new Set(["©mak", "©mod", "©swr", "©day", "meta", "free", "skip"]);
const LOCATION_KEY = /location|gps|geo/i;
const CLEAR_ANYWHERE = new Set(["sefd"]);
// Adobe XMP uuid: BE7ACFCB-97A9-42E8-9C71-999491E3AFAC
const XMP_UUID = [0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac];
// Small top-level boxes read whole to clear them.
const MAX_TOP_LEVEL_READ = 4 * 1024 * 1024;
// A metadata track bigger than this isn't phone metadata: refuse rather than guess.
const MAX_ZEROED_BYTES = 16 * 1024 * 1024;

const latin1 = (bytes, start, end) => String.fromCharCode(...bytes.subarray(start, end));
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const u64 = (b, at) => u32(b, at) * 2 ** 32 + u32(b, at + 4);

/** Box header at `off` within [.., end): { size, header, type } or null if it doesn't fit. */
function boxHeader(bytes, off, end) {
  if (off + 8 > end) return null;
  let size = u32(bytes, off);
  let header = 8;
  if (size === 1) {
    if (off + 16 > end) return null;
    size = u64(bytes, off + 8);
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

const child = (bytes, box, type) => {
  for (const b of children(bytes, box.start, box.end)) if (b.type === type) return b;
  return null;
};
const path = (bytes, box, ...types) => types.reduce((b, t) => (b ? child(bytes, b, t) : null), box);

const isXmpUuid = (bytes, b) => b.type === "uuid" && b.end - b.start >= 16 && XMP_UUID.every((v, i) => bytes[b.start + i] === v);
const hasData = (bytes, start, end) => bytes.subarray(start, end).some((v) => v !== 0);

/** Retypes a box to "free" and zeroes everything after its header. */
function freeBox(bytes, b) {
  bytes.set([0x66, 0x72, 0x65, 0x65], b.box + 4); // "free"
  // A 64-bit size header keeps its largesize field; only the payload is cleared.
  const sizeField = u32(bytes, b.box) === 1 ? 8 : 0;
  bytes.fill(0, b.box + 8 + sizeField, b.end);
}

/** Start of a meta box's children: udta/meta (ISO) is a full box, moov/meta (QuickTime) isn't. */
const metaBody = (bytes, meta) => (meta.end - meta.start >= 4 && u32(bytes, meta.start) === 0 ? meta.start + 4 : meta.start);

/** Zeroes the values of location items in a meta box (keys + ilst). Returns how many. */
function clearMetaLocation(bytes, meta) {
  const start = metaBody(bytes, meta);
  const keys = [];
  let ilst = null;
  let cleared = 0;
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
    else if (isXmpUuid(bytes, b) || b.type === "XMP_" || CLEAR_ANYWHERE.has(b.type)) {
      freeBox(bytes, b);
      cleared += 1;
    }
  }
  if (!ilst) return cleared;
  for (const item of children(bytes, ilst.start, ilst.end)) {
    // ilst children are named by their 1-based key index, or by a fourcc (iTunes style).
    const key = keys[u32(bytes, item.box + 4) - 1] ?? item.type;
    if (!LOCATION_KEY.test(key) && item.type !== "©xyz") continue;
    for (const d of children(bytes, item.start, item.end)) {
      // data: u32 type + u32 locale, then the value. Zero the value only;
      // already-zeroed values (a clip cleaned before) don't count.
      if (d.type === "data" && hasData(bytes, d.start + 8, d.end)) {
        bytes.fill(0, d.start + 8, d.end);
        cleared += 1;
      }
    }
  }
  return cleared;
}

/** Clears a udta box: every child outside the allowlist goes; meta keeps its non-location items. */
function clearUdta(bytes, udta) {
  let cleared = 0;
  for (const b of children(bytes, udta.start, udta.end)) {
    if (b.type === "meta") cleared += clearMetaLocation(bytes, b);
    else if (!UDTA_KEEP.has(b.type)) {
      freeBox(bytes, b);
      cleared += 1;
    }
  }
  return cleared;
}

/** Handler type of a trak ("vide", "soun", "meta"…), or null. */
function handlerOf(bytes, trak) {
  const hdlr = path(bytes, trak, "mdia", "hdlr");
  return hdlr && hdlr.end - hdlr.start >= 12 ? latin1(bytes, hdlr.start + 8, hdlr.start + 12) : null;
}

/** The trak's sample-entry box (first stsd entry), or null. */
function sampleEntry(bytes, trak) {
  const stsd = path(bytes, trak, "mdia", "minf", "stbl", "stsd");
  if (!stsd) return null;
  return children(bytes, stsd.start + 8, stsd.end).next().value ?? null; // version/flags + entry count
}

/**
 * Byte ranges [offset, length] of every sample of a trak, from stsz, stsc
 * and stco/co64 (absolute file offsets). Throws when the tables don't add up.
 */
function sampleRanges(bytes, trak, fileSize) {
  const stbl = path(bytes, trak, "mdia", "minf", "stbl");
  const stsz = stbl && child(bytes, stbl, "stsz");
  const stsc = stbl && child(bytes, stbl, "stsc");
  const stco = stbl && (child(bytes, stbl, "stco") ?? child(bytes, stbl, "co64"));
  if (!stsz || !stsc || !stco) throw new VideoLocationError("metadata track without sample tables");

  const uniform = u32(bytes, stsz.start + 4);
  const sampleCount = u32(bytes, stsz.start + 8);
  if (!uniform && stsz.start + 12 + sampleCount * 4 > stsz.end) throw new VideoLocationError("short stsz");
  const sizeOf = (i) => (uniform ? uniform : u32(bytes, stsz.start + 12 + i * 4));

  const wide = stco.type === "co64";
  const chunkCount = u32(bytes, stco.start + 4);
  if (stco.start + 8 + chunkCount * (wide ? 8 : 4) > stco.end) throw new VideoLocationError("short chunk offset table");
  const chunkOffset = (c) => (wide ? u64(bytes, stco.start + 8 + c * 8) : u32(bytes, stco.start + 8 + c * 4));

  const runs = [];
  const runCount = u32(bytes, stsc.start + 4);
  if (stsc.start + 8 + runCount * 12 > stsc.end) throw new VideoLocationError("short stsc");
  for (let r = 0; r < runCount; r += 1) {
    const at = stsc.start + 8 + r * 12;
    runs.push({ firstChunk: u32(bytes, at), perChunk: u32(bytes, at + 4) });
  }

  const ranges = [];
  let sample = 0;
  for (let c = 0; c < chunkCount; c += 1) {
    const run = runs.findLast((r) => r.firstChunk <= c + 1);
    if (!run) throw new VideoLocationError("chunk outside stsc");
    let off = chunkOffset(c);
    for (let s = 0; s < run.perChunk && sample < sampleCount; s += 1, sample += 1) {
      const size = sizeOf(sample);
      if (off + size > fileSize) throw new VideoLocationError("sample past the end of the file");
      if (size > 0) ranges.push([off, size]);
      off += size;
    }
  }
  if (sample !== sampleCount) throw new VideoLocationError("sample count doesn't match the chunks");
  return ranges;
}

/**
 * Whether a metadata track must go: any metadata format can carry a
 * location except a mebx whose keys name none (orientation, faces…).
 */
function isLocationTrack(bytes, trak) {
  const entry = sampleEntry(bytes, trak);
  if (!entry) return true;
  if (entry.type !== "mebx") return true;
  return LOCATION_KEY.test(latin1(bytes, entry.start, entry.end));
}

/**
 * Clears location inside a moov payload (a copy is changed, not `moov`).
 * @param {Uint8Array} moov - the moov box's payload (after its header)
 * @param {{ fileSize?: number, fragmented?: boolean }} [file]
 * @returns {{ bytes: Uint8Array, cleared: number, zeroRanges: [number, number][] }}
 *   zeroRanges: absolute file ranges (sample data of removed metadata tracks) to zero
 */
export function clearMoovLocation(moov, { fileSize = Infinity, fragmented = false } = {}) {
  const bytes = new Uint8Array(moov);
  let cleared = 0;
  const zeroRanges = [];
  for (const b of children(bytes, 0, bytes.length)) {
    if (b.type === "udta") cleared += clearUdta(bytes, b);
    else if (b.type === "meta") cleared += clearMetaLocation(bytes, b);
    else if (isXmpUuid(bytes, b) || CLEAR_ANYWHERE.has(b.type)) {
      freeBox(bytes, b);
      cleared += 1;
    } else if (b.type === "trak") {
      if (handlerOf(bytes, b) === "meta" && isLocationTrack(bytes, b)) {
        // Samples in moof fragments aren't listed in stbl: can't find them all.
        if (fragmented) throw new VideoLocationError("metadata track in a fragmented file");
        const ranges = sampleRanges(bytes, b, fileSize);
        zeroRanges.push(...ranges);
        freeBox(bytes, b);
        cleared += 1;
        continue;
      }
      for (const c of children(bytes, b.start, b.end)) {
        if (c.type === "udta") cleared += clearUdta(bytes, c);
        else if (c.type === "meta") cleared += clearMetaLocation(bytes, c);
        else if (isXmpUuid(bytes, c)) {
          freeBox(bytes, c);
          cleared += 1;
        }
      }
    }
  }
  const zeroed = zeroRanges.reduce((n, [, len]) => n + len, 0);
  if (zeroed > MAX_ZEROED_BYTES) throw new VideoLocationError("metadata track too large to clear");
  return { bytes, cleared, zeroRanges };
}

/**
 * The in-place patches that remove a clip's location.
 * @param {(offset: number, length: number) => Promise<Uint8Array>} read
 * @param {number} size - file size in bytes
 * @returns {Promise<{ patches: { offset: number, bytes: Uint8Array }[], cleared: number, hasMoov: boolean }>}
 * @throws {VideoLocationError} when a location can't be removed safely
 */
export async function planVideoLocationPatches(read, size) {
  // Top-level box headers first (mdat is never read): moof can follow moov.
  const top = [];
  let off = 0;
  while (off + 8 <= size) {
    const head = await read(off, Math.min(16, size - off));
    if (head.length < 8) break;
    let boxSize = u32(head, 0);
    let header = 8;
    if (boxSize === 1) {
      if (head.length < 16) break;
      boxSize = u64(head, 8);
      header = 16;
    } else if (boxSize === 0) boxSize = size - off;
    if (boxSize < header || off + boxSize > size) break;
    top.push({ type: latin1(head, 4, 8), off, size: boxSize, header });
    off += boxSize;
  }
  const fragmented = top.some((b) => b.type === "moof");

  const patches = [];
  let cleared = 0;
  let hasMoov = false;
  for (const b of top) {
    if (b.type === "moov") {
      hasMoov = true;
      const payload = await read(b.off + b.header, b.size - b.header);
      const result = clearMoovLocation(payload, { fileSize: size, fragmented });
      if (result.cleared > 0) patches.push({ offset: b.off + b.header, bytes: result.bytes });
      for (const [at, len] of result.zeroRanges) {
        // Samples live in mdat; a range anywhere else means the tables are wrong.
        const inMdat = top.some((m) => m.type === "mdat" && at >= m.off + m.header && at + len <= m.off + m.size);
        if (!inMdat) throw new VideoLocationError("metadata samples outside mdat");
        patches.push({ offset: at, bytes: new Uint8Array(len) });
      }
      cleared += result.cleared;
    } else if (b.type === "uuid" || CLEAR_ANYWHERE.has(b.type) || b.type === "udta" || b.type === "meta") {
      if (b.type === "uuid") {
        const head = await read(b.off, Math.min(b.size, b.header + 16));
        if (!isXmpUuid(head, { type: "uuid", box: 0, start: b.header, end: head.length })) continue;
      }
      if (b.size > MAX_TOP_LEVEL_READ) throw new VideoLocationError(`top-level ${b.type} too large to clear`);
      const box = await read(b.off, b.size);
      const view = { type: b.type, box: 0, start: b.header, end: b.size };
      if (!hasData(box, b.header + (b.type === "uuid" ? 16 : 0), b.size)) continue; // already cleared
      const copy = new Uint8Array(box);
      freeBox(copy, view);
      patches.push({ offset: b.off, bytes: copy });
      cleared += 1;
    }
  }
  // Patches must not overlap: the moov copy and zeroed samples are disjoint by construction,
  // but a corrupt chunk table could point into moov itself.
  const sorted = [...patches].sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < sorted.length; i += 1) {
    if (sorted[i].offset < sorted[i - 1].offset + sorted[i - 1].bytes.length) throw new VideoLocationError("overlapping metadata ranges");
  }
  return { patches: sorted, cleared, hasMoov };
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

const fileReader = (file) => async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());

/** Whether anything in this File would still be cleared (0 = location-free). Throws VideoLocationError like the planner. */
export async function videoLocationLeft(file) {
  return (await planVideoLocationPatches(fileReader(file), file.size)).cleared;
}

/**
 * A copy of a video File without its location, built from slices of the
 * original plus the patched metadata (the clip isn't read into memory).
 * Returns the same File when there's nothing to clear or it isn't an
 * MP4/MOV.
 * @param {File} file
 * @returns {Promise<File>}
 * @throws {VideoLocationError}
 */
export async function stripVideoLocation(file) {
  if (!isIsoBmffVideo(file)) return file;
  const { patches } = await planVideoLocationPatches(fileReader(file), file.size);
  if (patches.length === 0) return file;
  const parts = [];
  let at = 0;
  for (const p of patches) {
    parts.push(file.slice(at, p.offset), p.bytes);
    at = p.offset + p.bytes.length;
  }
  parts.push(file.slice(at));
  return new File(parts, file.name, { type: file.type, lastModified: Date.now() });
}
