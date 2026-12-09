import { Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A fake Supabase client: `tables` holds each table's `data` values,
// `removed` records what storage was asked to delete ("bucket/path"),
// `uploaded` what it was sent, and `failOn(path)` makes an upload fail.
const fake = vi.hoisted(() => ({ tables: {}, removed: [], uploaded: [], failOn: () => false }));
vi.mock(import("./supabase"), async (importOriginal) => ({
  ...(await importOriginal()),
  supabase: {
    from: (table) => ({ select: async () => ({ data: (fake.tables[table] ?? []).map((data) => ({ data })), error: null }) }),
    storage: {
      from: (bucket) => ({
        remove: async (paths) => (fake.removed.push(...paths.map((p) => `${bucket}/${p}`)), { error: null }),
        upload: async (path, body, options) =>
          fake.failOn(path)
            ? { error: new Error(`upload of ${path} failed`) }
            : (fake.uploaded.push({ bucket, path, body, options }), { error: null }),
        getPublicUrl: (path) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/media/${path}` } }),
      }),
    },
  },
}));

// The browser-only encoder: three small stand-in WebP blobs.
const encoder = vi.hoisted(() => ({ calls: [] }));
vi.mock(import("./webCopyEncoder"), () => ({
  makeWebCopies: async (file) => {
    encoder.calls.push(file);
    const blob = (label) => new Blob([`webp ${label}`], { type: "image/webp" });
    return { width: 4032, height: 3024, copies: { 480: blob(480), 960: blob(960), 1600: blob(1600) } };
  },
}));

const { deleteOrphanedMedia, fileToUrl } = await import("./files");
const { jpegWithMetadata } = await import("../test/exifFixtures");
const { default: exifr } = await import("exifr");
const { androidMp4, iphoneMov, mebxMov, samsungMp4 } = await import("../test/videoFixtures");
const { extractVideoMetadata } = await import("./videoMeta");

describe("fileToUrl", () => {
  beforeEach(() => {
    fake.uploaded = [];
  });

  it("uploads photos without their GPS, keeping the orientation", async () => {
    const photo = new File([await jpegWithMetadata({ orientation: 6 })], "IMG_0001.JPG", { type: "image/jpeg" });
    expect((await exifr.parse(Buffer.from(await photo.arrayBuffer()), { gps: true })).latitude).toBeDefined();

    const url = await fileToUrl(photo);
    const [{ body, path }] = fake.uploaded;
    const sent = await exifr.parse(Buffer.from(await body.arrayBuffer()), { gps: true, translateValues: false });
    expect(sent?.latitude).toBeUndefined();
    expect(sent?.Orientation).toBe(6);
    // Stored under a random name: the original file name never reaches storage.
    expect(path).toMatch(/^\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.jpg$/i);
    expect(url).toContain(path);
  });

  it("passes videos without a location through unchanged", async () => {
    const clip = new File([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])], "clip.mp4", { type: "video/mp4" });
    await fileToUrl(clip);
    expect(fake.uploaded[0].body).toBe(clip);
  });

  it.each([
    ["an iPhone .MOV", () => iphoneMov(), "video/quicktime"],
    ["an Android .mp4 the picker left untyped", () => androidMp4(), ""],
  ])("uploads %s without its location, same size and date", async (_label, make, type) => {
    const bytes = make();
    const clip = new File([bytes], type ? "IMG_0002.MOV" : "VID_0001.mp4", { type });
    await fileToUrl(clip);
    const [{ body, options }] = fake.uploaded;
    const sent = await extractVideoMetadata(body);
    expect(sent.lat).toBeNull();
    expect(sent.dateTaken).toBe((await extractVideoMetadata(clip)).dateTaken);
    expect(body.size).toBe(clip.size);
    expect(options.contentType).toBe(type || "video/mp4");
  });

  it("uploads a Samsung clip and an iPhone clip with a location track, both location-free", async () => {
    for (const [bytes, name] of [[samsungMp4(), "20250423_100000.mp4"], [mebxMov(), "IMG_0003.MOV"]]) {
      fake.uploaded = [];
      await fileToUrl(new File([bytes], name, { type: "" }));
      const sent = new Uint8Array(await fake.uploaded[0].body.arrayBuffer());
      expect(String.fromCharCode(...sent)).not.toMatch(/[+-]\d{2}\.\d+[+-]\d{3}\.\d+/);
      expect(sent.length).toBe(bytes.length);
    }
  });

  it("refuses a clip whose location track can't be removed safely, and uploads nothing", async () => {
    const clip = new File([mebxMov({ trakOptions: { chunkOffset: 4 } })], "IMG_0004.MOV", { type: "video/quicktime" });
    await expect(fileToUrl(clip)).rejects.toThrow(/wasn't uploaded/);
    expect(fake.uploaded).toEqual([]);
  });

  // Over the media bucket's 50 MB file_size_limit: refused before any bytes are sent.
  const oversized = (name, type) => {
    const file = new File([new Uint8Array(1)], name, { type });
    Object.defineProperty(file, "size", { value: 60 * 1024 * 1024 });
    return file;
  };

  it("refuses an oversize video with its size and a clip hint", async () => {
    await expect(fileToUrl(oversized("clip.mov", ""))).rejects.toThrow(/^Videos must be 50\.0 MB or smaller — this one is 60\.0 MB\. Try a shorter/);
    expect(fake.uploaded).toEqual([]);
  });

  it("gives an oversize photo or audio file a hint that fits it", async () => {
    await expect(fileToUrl(oversized("pano.jpg", "image/jpeg"))).rejects.toThrow("Files must be 50.0 MB or smaller — this one is 60.0 MB. Try exporting a smaller copy.");
    await expect(fileToUrl(oversized("mix.wav", "audio/wav"))).rejects.toThrow(/this one is 60\.0 MB\.$/);
    expect(fake.uploaded).toEqual([]);
  });

  it("refuses a video format browsers can't play", async () => {
    await expect(fileToUrl(new File([new Uint8Array(1)], "clip.avi", { type: "video/x-msvideo" }))).rejects.toThrow(/use MP4, WebM or MOV/);
    expect(fake.uploaded).toEqual([]);
  });

  it("with web copies off (the default), stores a photo the old way and never touches the private bucket", async () => {
    const photo = new File([await jpegWithMetadata({ orientation: 6 })], "IMG_0001.JPG", { type: "image/jpeg" });
    await fileToUrl(photo);
    expect(fake.uploaded.map((u) => u.bucket)).toEqual(["media"]);
    expect(encoder.calls).toEqual([]);
  });
});

describe("fileToUrl with web copies on", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_WEB_COPIES", "on");
    fake.uploaded = [];
    fake.removed = [];
    fake.failOn = () => false;
    encoder.calls = [];
  });
  afterEach(() => vi.unstubAllEnvs());

  const iphonePhoto = async () => new File([await jpegWithMetadata({ orientation: 6 })], "IMG_0001.JPG", { type: "image/jpeg" });

  it("keeps the original privately, exactly as uploaded, and publishes three WebP copies", async () => {
    const photo = await iphonePhoto();
    const url = await fileToUrl(photo);

    const [original, w480, w960, full] = fake.uploaded;
    expect(original).toMatchObject({ bucket: "media-originals", body: photo, options: { contentType: "image/jpeg", upsert: false } });
    const path = original.path;
    expect(path).toMatch(/^\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.webp$/i);
    expect([w480, w960, full].map((u) => [u.bucket, u.path])).toEqual([
      ["media", `${path}.w480`],
      ["media", `${path}.w960`],
      ["media", path],
    ]);
    for (const copy of [w480, w960, full]) {
      expect(copy.options).toEqual({ contentType: "image/webp", upsert: false, cacheControl: "31536000" });
    }
    expect(await full.body.text()).toBe("webp 1600");
    // Stories save the 1600 copy's address; the original's is never returned.
    expect(url).toBe(`https://x.supabase.co/storage/v1/object/public/media/${path}`);
  });

  it("makes the copies from the cleaned photo, not the original", async () => {
    const photo = await iphonePhoto();
    await fileToUrl(photo);
    const [cleaned] = encoder.calls;
    expect(cleaned).not.toBe(photo);
    expect((await exifr.parse(Buffer.from(await cleaned.arrayBuffer()), { gps: true }))?.latitude).toBeUndefined();
  });

  it("removes what it already stored when a later part fails, and reports the error", async () => {
    fake.failOn = (path) => path.endsWith(".w960");
    await expect(fileToUrl(await iphonePhoto())).rejects.toThrow(/\.w960 failed/);
    const path = fake.uploaded[0].path;
    expect(fake.removed).toEqual([`media-originals/${path}`, `media/${path}.w480`]);
  });

  it.each([
    ["an animated GIF", "loop.gif", "image/gif"],
    ["an SVG drawing", "doodle.svg", "image/svg+xml"],
  ])("leaves %s as it is", async (_label, name, type) => {
    await fileToUrl(new File(["<svg/>"], name, { type }));
    expect(fake.uploaded.map((u) => u.bucket)).toEqual(["media"]);
    expect(encoder.calls).toEqual([]);
  });

  it("leaves videos as they are", async () => {
    const clip = new File([new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])], "clip.mp4", { type: "video/mp4" });
    await fileToUrl(clip);
    expect(fake.uploaded).toHaveLength(1);
    expect(fake.uploaded[0]).toMatchObject({ bucket: "media", body: clip });
  });
});

const url = (path) => `https://x.supabase.co/storage/v1/object/public/media/${path}`;
const withCopies = (...paths) => paths.flatMap((p) => [`media/${p}`, `media/${p}.w480`, `media/${p}.w960`]).sort();

beforeEach(() => {
  fake.tables = {};
  fake.removed = [];
});

describe("deleteOrphanedMedia", () => {
  const template = { coverImage: url("a.jpg"), canvas: { elements: [{ src: url("b.jpg") }, { src: url("c%20d.jpg") }] } };

  it("deletes only the files no table still references, with their web copies", async () => {
    fake.tables.blogs = [{ canvas: { elements: [{ src: url("b.jpg") }] } }];
    await deleteOrphanedMedia(template, "template t");
    expect(fake.removed.sort()).toEqual(withCopies("a.jpg", "c d.jpg"));
  });

  it("spares the files unsaved work still uses", async () => {
    await deleteOrphanedMedia(template, "template t", { canvas: { elements: [{ src: url("a.jpg") }] }, coverImage: "" });
    expect(fake.removed.sort()).toEqual(withCopies("b.jpg", "c d.jpg"));
  });

  it("does nothing when the record had no uploads", async () => {
    await deleteOrphanedMedia({ coverImage: "https://example.com/x.jpg" }, "template t", null);
    expect(fake.removed).toEqual([]);
  });

  it("deletes the private originals too, only with web copies on", async () => {
    vi.stubEnv("VITE_WEB_COPIES", "on");
    try {
      await deleteOrphanedMedia({ coverImage: url("p.webp") }, "post p");
      expect(fake.removed.sort()).toEqual([...withCopies("p.webp"), "media-originals/p.webp"].sort());
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
