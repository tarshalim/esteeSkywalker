import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { jpegWithMetadata } from "../test/exifFixtures";
import { extractPhotoMetadata, formatFileSize, isUploadableMedia, isVideoFile } from "./exif";

// exifr reads a File/Blob through the browser's FileReader, which Node lacks.
// A minimal stand-in (readAsArrayBuffer only) lets the real code path run here.
class TestFileReader {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(
      (buffer) => {
        this.result = buffer;
        this.onload?.({ target: this });
        this.onloadend?.({ target: this });
      },
      (error) => {
        this.error = error;
        this.onerror?.({ target: this });
        this.onloadend?.({ target: this });
      }
    );
  }
}
const hadFileReader = "FileReader" in globalThis;
beforeAll(() => {
  if (!hadFileReader) globalThis.FileReader = TestFileReader;
});
afterAll(() => {
  if (!hadFileReader) delete globalThis.FileReader;
});

/** A real JPEG File with the given EXIF dictionaries (sharp: IFD0 = main, IFD2 = Exif, IFD3 = GPS). */
async function jpegFile(exif, { name = "photo.jpg", lastModified = Date.UTC(2020, 0, 1) } = {}) {
  let image = sharp({ create: { width: 12, height: 8, channels: 3, background: "#cc6633" } });
  if (exif) image = image.withExif(exif);
  return new File([await image.jpeg().toBuffer()], name, { type: "image/jpeg", lastModified });
}

/** Minimal MP4: ftyp + moov/udta with ©xyz location and ©day date. */
function mp4File({ type = "video/mp4", name = "clip.mp4" } = {}) {
  const box = (fourcc, ...parts) => {
    const body = parts.flatMap((p) => [...p]);
    const size = 8 + body.length;
    return Uint8Array.from([size >>> 24, (size >> 16) & 255, (size >> 8) & 255, size & 255, ...[...fourcc].map((c) => c.charCodeAt(0) & 255), ...body]);
  };
  const udtaString = (s) => {
    const bytes = new TextEncoder().encode(s);
    return Uint8Array.from([bytes.length >> 8, bytes.length & 255, 0x15, 0xc7, ...bytes]);
  };
  const bytes = [
    ...box("ftyp", new TextEncoder().encode("isom")),
    ...box("moov", box("udta", box("©xyz", udtaString("-33.8688+151.2093/")), box("©day", udtaString("2023-06-12T14:03:22+1000")))),
  ];
  return new File([Uint8Array.from(bytes)], name, { type });
}

describe("extractPhotoMetadata: photos", () => {
  it("reads the capture date and time, signed GPS and camera from EXIF", async () => {
    const file = await jpegFile({
      IFD0: { Make: "FUJIFILM", Model: "X100V" },
      IFD2: { DateTimeOriginal: "2023:06:12 23:45:10" },
      IFD3: { GPSLatitudeRef: "S", GPSLatitude: "33/1 52/1 8/1", GPSLongitudeRef: "W", GPSLongitude: "70/1 40/1 0/1" },
    });
    const meta = await extractPhotoMetadata(file);
    // Camera wall-clock time, not shifted to UTC (a near-midnight shot stays on its day).
    expect(meta.dateTaken).toBe("2023-06-12");
    expect(meta.timeTaken).toBe("23:45");
    expect(meta.dateSource).toBe("exif");
    // S and W refs make the decimal degrees negative.
    expect(meta.lat).toBeCloseTo(-(33 + 52 / 60 + 8 / 3600), 5);
    expect(meta.lng).toBeCloseTo(-(70 + 40 / 60), 5);
    expect(meta.camera).toBe("FUJIFILM X100V");
    expect(meta.fileSize).toBe(file.size);
  });

  it("falls back to CreateDate when DateTimeOriginal is missing", async () => {
    const meta = await extractPhotoMetadata(await jpegFile({ IFD2: { DateTimeDigitized: "2021:02:03 04:05:06" } }));
    expect(meta).toMatchObject({ dateTaken: "2021-02-03", timeTaken: "04:05", dateSource: "exif" });
  });

  it("reads the GPS-only fixture in either byte order", async () => {
    for (const little of [false, true]) {
      const bytes = await jpegWithMetadata({ little });
      const meta = await extractPhotoMetadata(new File([bytes], "p.jpg", { type: "image/jpeg" }));
      expect(meta.lat).toBeCloseTo(1 + 21 / 60, 5);
      expect(meta.lng).toBeCloseTo(103 + 49 / 60, 5);
    }
  });

  it("treats a 0,0 position as no GPS fix", async () => {
    const meta = await extractPhotoMetadata(
      await jpegFile({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "0/1 0/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "0/1 0/1 0/1" } })
    );
    expect(meta.lat).toBeNull();
    expect(meta.lng).toBeNull();
  });

  it("falls back to the file's modified date when there is no EXIF", async () => {
    const modified = new Date(2022, 4, 6, 7, 8); // local time
    const meta = await extractPhotoMetadata(await jpegFile(null, { lastModified: modified.getTime() }));
    expect(meta).toMatchObject({ dateTaken: "2022-05-06", timeTaken: "07:08", dateSource: "file", lat: null, lng: null, camera: null });
  });

  it("never throws on a file that isn't an image", async () => {
    const meta = await extractPhotoMetadata(new File(["not a photo"], "x.png", { type: "image/png", lastModified: 0 }));
    expect(meta).toMatchObject({ dateTaken: null, dateSource: null, lat: null, lng: null, camera: null });
  });
});

describe("extractPhotoMetadata: videos", () => {
  it("reads a clip's container location and capture date", async () => {
    const meta = await extractPhotoMetadata(mp4File());
    expect(meta).toMatchObject({ dateTaken: "2023-06-12", timeTaken: "14:03", dateSource: "exif" });
    expect(meta.lat).toBeCloseTo(-33.8688, 4);
    expect(meta.lng).toBeCloseTo(151.2093, 4);
  });

  it("still reads a .mov whose picker left the MIME type empty", async () => {
    const meta = await extractPhotoMetadata(mp4File({ type: "", name: "IMG_0001.MOV" }));
    expect(meta.dateSource).toBe("exif");
    expect(meta.lat).toBeCloseTo(-33.8688, 4);
  });
});

describe("isVideoFile / isUploadableMedia", () => {
  it("goes by MIME type, then by extension when the type is empty", () => {
    expect(isVideoFile({ type: "video/quicktime", name: "a.jpg" })).toBe(true);
    expect(isVideoFile({ type: "image/jpeg", name: "a.mov" })).toBe(false);
    expect(isVideoFile({ type: "", name: "IMG_1.MOV" })).toBe(true);
    expect(isVideoFile({ type: "", name: "clip.m4v" })).toBe(true);
    expect(isVideoFile({ type: "", name: "notes.txt" })).toBe(false);
  });

  it("accepts images, videos and type-less clips, and nothing else", () => {
    expect(isUploadableMedia({ type: "image/heic", name: "a.heic" })).toBe(true);
    expect(isUploadableMedia({ type: "video/mp4", name: "a.mp4" })).toBe(true);
    expect(isUploadableMedia({ type: "", name: "IMG_1.MOV" })).toBe(true);
    expect(isUploadableMedia({ type: "", name: "notes.txt" })).toBe(false);
    expect(isUploadableMedia({ type: "application/pdf", name: "a.pdf" })).toBe(false);
    expect(isUploadableMedia(null)).toBe(false);
  });
});

describe("formatFileSize", () => {
  it("formats KB and MB, and blanks bad input", () => {
    expect(formatFileSize(840 * 1024)).toBe("840 KB");
    expect(formatFileSize(100)).toBe("1 KB");
    expect(formatFileSize(3.25 * 1024 * 1024)).toBe("3.3 MB");
    expect(formatFileSize(0)).toBe("");
    expect(formatFileSize(NaN)).toBe("");
  });
});
