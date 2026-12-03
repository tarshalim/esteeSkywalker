// Test fixtures: real JPEGs carrying EXIF with GPS, built byte by byte so
// the tests don't depend on a photo checked into the repo.
import sharp from "sharp";

/**
 * A real APP1 EXIF segment: IFD0 with Orientation and a GPS pointer, and a
 * GPS IFD at 1°21'N 103°49'E (Singapore-ish), in either byte order.
 */
export function exifSegment({ little = false, orientation = 6 } = {}) {
  const tiff = new DataView(new ArrayBuffer(140));
  const w16 = (o, v) => tiff.setUint16(o, v, little);
  const w32 = (o, v) => tiff.setUint32(o, v, little);
  tiff.setUint8(0, little ? 0x49 : 0x4d);
  tiff.setUint8(1, little ? 0x49 : 0x4d);
  w16(2, 42);
  w32(4, 8);
  // IFD0 @8: Orientation, GPSInfo -> 38
  w16(8, 2);
  w16(10, 0x0112), w16(12, 3), w32(14, 1), w16(18, orientation);
  w16(22, 0x8825), w16(24, 4), w32(26, 1), w32(30, 38);
  w32(34, 0);
  // GPS IFD @38 (4 entries, 54 bytes): LatitudeRef "N", Latitude -> 92,
  // LongitudeRef "E", Longitude -> 116
  w16(38, 4);
  w16(40, 0x0001), w16(42, 2), w32(44, 2), tiff.setUint8(48, 0x4e);
  w16(52, 0x0002), w16(54, 5), w32(56, 3), w32(60, 92);
  w16(64, 0x0003), w16(66, 2), w32(68, 2), tiff.setUint8(72, 0x45);
  w16(76, 0x0004), w16(78, 5), w32(80, 3), w32(84, 116);
  w32(88, 0);
  [1, 1, 21, 1, 0, 1].forEach((v, i) => w32(92 + i * 4, v));
  [103, 1, 49, 1, 0, 1].forEach((v, i) => w32(116 + i * 4, v));
  const payload = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0, 0, ...new Uint8Array(tiff.buffer)]);
  const length = payload.length + 2;
  return Uint8Array.from([0xff, 0xe1, length >> 8, length & 0xff, ...payload]);
}

/** A JPEG marker segment with text in it. */
export const textSegment = (marker, text) => {
  const body = new TextEncoder().encode(text);
  const length = body.length + 2;
  return Uint8Array.from([0xff, marker, length >> 8, length & 0xff, ...body]);
};

/** A small real JPEG with EXIF (GPS), IPTC and a comment spliced in after SOI. */
export async function jpegWithMetadata({ width = 16, height = 8, ...opts } = {}) {
  const plain = new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: "#3366cc" } }).jpeg().toBuffer()
  );
  return Uint8Array.from([
    ...plain.subarray(0, 2),
    ...exifSegment(opts),
    ...textSegment(0xed, "Photoshop 3.0 IPTC city"),
    ...textSegment(0xfe, "home sweet home"),
    ...plain.subarray(2),
  ]);
}
