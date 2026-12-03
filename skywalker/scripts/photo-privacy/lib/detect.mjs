// What identifying metadata a stored file carries. Reports presence only,
// never the values (the point is to find location leaks, not copy them).

import exifr from "exifr";

/**
 * @param {Buffer} buffer - the start of the file is enough for JPEG/PNG
 * @returns {Promise<{ gps: boolean, camera: boolean, dateTime: boolean, readable: boolean }>}
 */
export async function detectImageMetadata(buffer) {
  let exif;
  try {
    exif = await exifr.parse(buffer, { gps: true, tiff: true, exif: true, xmp: true, iptc: true, mergeOutput: true });
  } catch {
    return { gps: false, camera: false, dateTime: false, readable: false };
  }
  if (!exif) return { gps: false, camera: false, dateTime: false, readable: true };
  const gps =
    Number.isFinite(exif.latitude) ||
    Number.isFinite(exif.longitude) ||
    exif.GPSLatitude != null ||
    exif.GPSLongitude != null ||
    exif.GPSLatitudeRef != null;
  return {
    gps: Boolean(gps),
    camera: Boolean(exif.Make || exif.Model || exif.LensModel),
    dateTime: Boolean(exif.DateTimeOriginal || exif.CreateDate),
    readable: true,
  };
}

// QuickTime/MP4 location: the "©xyz" user-data atom, or Apple's metadata
// key "com.apple.quicktime.location.ISO6709". Both store an ISO 6709 string
// such as "+01.3521+103.8198+012.000/".
const XYZ_ATOM = Buffer.from([0xa9, 0x78, 0x79, 0x7a]);
const APPLE_KEY = Buffer.from("com.apple.quicktime.location.ISO6709");
const ISO6709 = /[+-]\d{1,3}\.\d+[+-]\d{1,3}\.\d+/;

/** Whether a QuickTime/MP4 file carries a capture location. */
export function detectVideoLocation(buffer) {
  for (const marker of [XYZ_ATOM, APPLE_KEY]) {
    let i = buffer.indexOf(marker);
    while (i >= 0) {
      const window = buffer.toString("latin1", i, Math.min(buffer.length, i + 200));
      if (ISO6709.test(window)) return true;
      i = buffer.indexOf(marker, i + 1);
    }
  }
  return false;
}
