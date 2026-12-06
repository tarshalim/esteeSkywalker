// Tiny synthetic MP4 / MOV files for the video-location tests. Structure
// only (no playable frames): the boxes phones write, with made-up public
// landmark coordinates.

const enc = new TextEncoder();
const latin1Bytes = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const u32 = (n) => Uint8Array.from([n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
const u16 = (n) => Uint8Array.from([n >>> 8, n & 0xff]);

/** A box: 32-bit size + fourcc (latin1, so "©xyz" works) + payload. */
export function box(type, ...payload) {
  const body = concat(payload);
  return concat([u32(body.length + 8), latin1Bytes(type), body]);
}

/** A box with a 64-bit "largesize" header. */
export function bigBox(type, ...payload) {
  const body = concat(payload);
  const size = body.length + 16;
  return concat([u32(1), latin1Bytes(type), u32(Math.floor(size / 2 ** 32)), u32(size >>> 0), body]);
}

const fullBox = (type, ...payload) => box(type, u32(0), ...payload);

/** mvhd v0 with a creation time (2025-04-23T02:00:00Z). */
function mvhd() {
  const secs = (Date.UTC(2025, 3, 23, 2) - Date.UTC(1904, 0, 1)) / 1000;
  const body = new Uint8Array(96);
  body.set(u32(secs), 0);
  return box("mvhd", u32(0), body);
}

/** QuickTime user-data string: u16 length, u16 language, text. */
const udtaString = (type, text) => box(type, u16(text.length), u16(0x15c7), latin1Bytes(text));

/** `data` atom: type 1 (UTF-8), locale 0, value. */
const dataAtom = (value) => box("data", u32(1), u32(0), enc.encode(value));

/** QuickTime moov/meta with keys + ilst (iPhone layout). */
export function appleMeta(entries) {
  const keys = entries.map(([key]) => box("mdta", enc.encode(key)));
  // keys entries are size + namespace + name; box("mdta", name) builds exactly that.
  const items = entries.map(([, value], i) => concat([u32(8 + 16 + enc.encode(value).length), u32(i + 1), dataAtom(value)]));
  return box("meta", box("hdlr", new Uint8Array(24)), fullBox("keys", u32(entries.length), ...keys), box("ilst", ...items));
}

/** Deterministic stand-in for compressed frames. */
export function fakeMdat(n = 4096) {
  const bytes = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) bytes[i] = (i * 31 + 7) & 0xff;
  return bytes;
}

export const EIFFEL = "+48.8584+002.2945/";
export const SYDNEY_OPERA = "+33.8568+151.2153+004.000/";
const XMP_UUID = Uint8Array.from([0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8, 0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac]);
const XMP_GPS = '<x:xmpmeta><rdf:Description exif:GPSLatitude="48,51.5N" exif:GPSLongitude="2,17.7E"/></x:xmpmeta>';

/** iPhone-style .MOV: ftyp, wide, mdat, then moov at the end with Apple location keys. */
export function iphoneMov() {
  return concat([
    box("ftyp", latin1Bytes("qt  "), u32(0), latin1Bytes("qt  ")),
    box("wide"),
    box("mdat", fakeMdat()),
    box(
      "moov",
      mvhd(),
      box("trak", box("tkhd", new Uint8Array(84))),
      appleMeta([
        ["com.apple.quicktime.location.accuracy.horizontal", "14.5"],
        ["com.apple.quicktime.location.ISO6709", SYDNEY_OPERA],
        ["com.apple.quicktime.make", "Apple"],
        ["com.apple.quicktime.model", "iPhone 15"],
        ["com.apple.quicktime.creationdate", "2025-04-23T10:00:00+1000"],
      ])
    ),
  ]);
}

/** Android-style .mp4: faststart (moov first) with udta/©xyz, a 64-bit mdat. */
export function androidMp4() {
  return concat([
    box("ftyp", latin1Bytes("mp42"), u32(0), latin1Bytes("isommp42")),
    box("moov", mvhd(), box("udta", udtaString("©xyz", EIFFEL), udtaString("©mak", "Google"), udtaString("©mod", "Pixel 8"))),
    bigBox("mdat", fakeMdat()),
  ]);
}

/** Every other place a location can hide: trak/udta/loci, udta/meta (ISO full box) ilst ©xyz, udta/XMP_, top-level XMP uuid. */
export function everyLocationMp4() {
  const loci = box("loci", u32(0), u16(0x15c7), latin1Bytes("Paris\0"), Uint8Array.from([0, 0, 2, 0x47, 0, 0, 0x30, 0xc0, 0, 0, 0, 0]));
  const isoMeta = fullBox("meta", box("hdlr", new Uint8Array(24)), box("ilst", box("©xyz", dataAtom(EIFFEL))));
  return concat([
    box("ftyp", latin1Bytes("mp42"), u32(0), latin1Bytes("mp42")),
    box("uuid", XMP_UUID, enc.encode(XMP_GPS)),
    box(
      "moov",
      mvhd(),
      box("trak", box("tkhd", new Uint8Array(84)), box("udta", loci)),
      box("udta", isoMeta, box("XMP_", enc.encode(XMP_GPS)), udtaString("©mod", "Camera X"))
    ),
    box("mdat", fakeMdat()),
  ]);
}

/** Samsung-style: udta with smta (vendor block holding a location string) next to ©xyz, plus a top-level sefd. */
export function samsungMp4() {
  const smta = box("smta", u32(0), box("mdln", latin1Bytes("SM-S918B")), box("sgps", latin1Bytes(EIFFEL)));
  return concat([
    box("ftyp", latin1Bytes("mp42"), u32(0), latin1Bytes("isommp42")),
    box("moov", mvhd(), box("udta", smta, udtaString("©mod", "SM-S918B"), udtaString("©xyz", EIFFEL))),
    box("mdat", fakeMdat()),
    box("sefd", latin1Bytes("SEFHlocation " + EIFFEL)),
  ]);
}

/**
 * A timed metadata track: hdlr "meta", one sample entry, two samples in one
 * chunk at `chunkOffset` (absolute). `format` mebx carries keyd keys.
 */
export function metadataTrak({ format = "mebx", keys = [], chunkOffset, sampleSizes, wideOffsets = false }) {
  const keyBoxes = keys.map((k, i) => box(String.fromCharCode(0, 0, 0, i + 1), box("keyd", latin1Bytes("mdta"), enc.encode(k))));
  const entry = box(format, new Uint8Array(6), u16(1), ...(format === "mebx" ? [box("keys", ...keyBoxes)] : []));
  const stsd = fullBox("stsd", u32(1), entry);
  const stsz = fullBox("stsz", u32(0), u32(sampleSizes.length), ...sampleSizes.map(u32));
  const stsc = fullBox("stsc", u32(1), u32(1), u32(sampleSizes.length), u32(1));
  const stco = wideOffsets ? fullBox("co64", u32(1), u32(0), u32(chunkOffset)) : fullBox("stco", u32(1), u32(chunkOffset));
  return box(
    "trak",
    box("tkhd", new Uint8Array(84)),
    box("mdia", box("hdlr", u32(0), u32(0), latin1Bytes("meta"), new Uint8Array(12)), box("minf", box("stbl", stsd, stsz, stsc, stco)))
  );
}

const MEBX_SAMPLES = [enc.encode(SYDNEY_OPERA.padEnd(32, "\0")), enc.encode("+33.8570+151.2150+004.000/".padEnd(32, "\0"))];

/**
 * iPhone-style clip with a mebx timed-metadata location track. mdat comes
 * first so the sample offsets are known: ftyp (20) + mdat header (8).
 * `extra` adds more traks; `trakOptions` overrides the location track.
 */
export function mebxMov({ keys = ["com.apple.quicktime.location.ISO6709"], format = "mebx", trakOptions = {}, extra = [], tail = [] } = {}) {
  const ftyp = box("ftyp", latin1Bytes("qt  "), u32(0), latin1Bytes("qt  "));
  const samples = concat(MEBX_SAMPLES);
  const mdat = box("mdat", samples, fakeMdat());
  const chunkOffset = ftyp.length + 8;
  const trak = metadataTrak({ format, keys, chunkOffset, sampleSizes: MEBX_SAMPLES.map((s) => s.length), ...trakOptions });
  return concat([ftyp, mdat, box("moov", mvhd(), box("trak", box("tkhd", new Uint8Array(84))), trak, ...extra), ...tail]);
}

/** Where mebxMov's location samples sit: [offset, length]. */
export const MEBX_SAMPLE_RANGE = [20 + 8, MEBX_SAMPLES.reduce((n, s) => n + s.length, 0)];

/** A clip with no location at all. */
export function noLocationMp4() {
  return concat([box("ftyp", latin1Bytes("mp42"), u32(0), latin1Bytes("mp42")), box("moov", mvhd()), box("mdat", fakeMdat())]);
}

/** Top-level boxes as [type, offset, size], for layout checks. */
export function topLevelLayout(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  let off = 0;
  while (off + 8 <= bytes.length) {
    let size = view.getUint32(off);
    if (size === 1) size = Number(view.getBigUint64(off + 8));
    else if (size === 0) size = bytes.length - off;
    out.push([String.fromCharCode(...bytes.subarray(off + 4, off + 8)), off, size]);
    off += size;
  }
  return out;
}
