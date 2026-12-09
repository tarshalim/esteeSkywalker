import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { applyImage, isCopyable, previewImage, rollbackImage, selectImages, sha256 } from "./migrate.mjs";
import { inspectCopy } from "./copies.mjs";

// A 2000x1500 JPEG stored sideways (EXIF Orientation 6: shown 1500x2000),
// with a red band along its stored top edge, camera and GPS tags.
async function iphoneJpeg() {
  const band = await sharp({ create: { width: 2000, height: 150, channels: 3, background: "#ff0000" } }).png().toBuffer();
  return sharp({ create: { width: 2000, height: 1500, channels: 3, background: "#3366aa" } })
    .composite([{ input: band, top: 0, left: 0 }])
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD0: { Make: "Apple", Model: "iPhone 16 Pro" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "27/1 42/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "85/1 18/1 0/1" },
    })
    .jpeg()
    .toBuffer();
}

/** In-memory storage + backup folder, recording every write. */
function fakeIo(publicFiles) {
  const pub = new Map(Object.entries(publicFiles)); // name -> { bytes, contentType, cacheControl }
  const priv = new Map();
  const backups = new Map();
  const writes = [];
  const io = {
    pub,
    priv,
    backups,
    writes,
    downloadPublic: async (name) => {
      const file = pub.get(name);
      if (!file) throw new Error(`404 ${name}`);
      return { bytes: file.bytes, contentType: file.contentType };
    },
    uploadPublic: async (name, bytes, { contentType, cacheControl }) => {
      writes.push(`public ${name}`);
      pub.set(name, { bytes: Buffer.from(bytes), contentType, cacheControl });
    },
    removePublic: async (names) => names.forEach((n) => (writes.push(`remove ${n}`), pub.delete(n))),
    downloadPrivate: async (name) => priv.get(name) ?? null,
    uploadPrivate: async (name, bytes) => {
      if (priv.has(name)) throw new Error("exists");
      writes.push(`private ${name}`);
      priv.set(name, Buffer.from(bytes));
    },
    removePrivate: async (names) => names.forEach((n) => (writes.push(`remove-private ${n}`), priv.delete(n))),
    writeBackup: async (name, bytes) => (backups.set(name, Buffer.from(bytes)), `originals/${name}`),
    readBackup: async (name) => backups.get(name),
  };
  return io;
}

let jpeg;
beforeAll(async () => {
  jpeg = await iphoneJpeg();
});

const NAME = "2026-10-28/abc.jpg";
const freshIo = () => fakeIo({ [NAME]: { bytes: jpeg, contentType: "image/jpeg" } });

describe("selectImages", () => {
  const listing = [
    { name: "a.jpg", type: "image/jpeg" },
    { name: "b.png", type: "image/png" },
    { name: "b.png.w480", type: "image/webp" },
    { name: "b.png.w960", type: "image/webp" },
    { name: "c.gif", type: "image/gif" },
    { name: "d.mp4", type: "video/mp4" },
    { name: "e.HEIC", type: "" },
    { name: "f.jpg", type: "image/jpeg" },
  ];

  it("picks photos without copies, leaving GIFs, videos and the copies themselves", () => {
    const { todo, hasCopies, notPhotos, copies } = selectImages(listing);
    expect(todo.map((o) => o.name)).toEqual(["a.jpg", "e.HEIC", "f.jpg"]);
    expect(hasCopies).toEqual(["b.png"]);
    expect(notPhotos).toEqual(["c.gif", "d.mp4"]);
    expect(copies).toEqual(["b.png.w480", "b.png.w960"]);
  });

  it("samples evenly, limits, and narrows to named files", () => {
    expect(selectImages(listing, { sample: 2 }).todo.map((o) => o.name)).toEqual(["a.jpg", "e.HEIC"]);
    expect(selectImages(listing, { limit: 1 }).todo.map((o) => o.name)).toEqual(["a.jpg"]);
    expect(selectImages(listing, { only: ["f.jpg"] }).todo.map((o) => o.name)).toEqual(["f.jpg"]);
  });

  it("knows a copy from a photo", () => {
    expect(isCopyable({ name: "x.jpg.w480", type: "image/webp" })).toBe(false);
    expect(isCopyable({ name: "x.svg", type: "image/svg+xml" })).toBe(false);
  });
});

describe("previewImage", () => {
  it("reports the copies' sizes and writes nothing", async () => {
    const io = freshIo();
    const report = await previewImage({ name: NAME, type: "image/jpeg" }, io);
    expect(report).toMatchObject({ status: "would-copy", shown: "1500x2000", sizeBefore: jpeg.length });
    expect(Object.keys(report.copyBytes)).toEqual(["480", "960", "1600"]);
    expect(io.writes).toEqual([]);
    expect(io.backups.size).toBe(0);
  });
});

describe("applyImage", () => {
  it("keeps the original privately and serves upright WebP copies with no metadata", async () => {
    const io = freshIo();
    const entry = await applyImage({ name: NAME, type: "image/jpeg" }, io);

    expect(entry.status).toBe("done");
    expect(entry.sha256Original).toBe(sha256(jpeg));
    // Original: byte-identical in the private bucket and the local backup.
    expect(sha256(io.priv.get(NAME))).toBe(sha256(jpeg));
    expect(sha256(io.backups.get(NAME))).toBe(sha256(jpeg));
    // Order: private original, then the smaller copies, then the public address.
    expect(io.writes).toEqual([`private ${NAME}`, `public ${NAME}.w480`, `public ${NAME}.w960`, `public ${NAME}`]);

    for (const [name, width] of [[`${NAME}.w480`, 480], [`${NAME}.w960`, 960], [NAME, 1500]]) {
      const file = io.pub.get(name);
      expect(file.contentType).toBe("image/webp");
      const facts = await inspectCopy(file.bytes);
      expect(facts).toMatchObject({ isWebp: true, hasMetadata: false, width });
      expect(file.bytes.includes("iPhone")).toBe(false);
    }
    expect(io.pub.get(NAME).cacheControl).toBe("3600");
    expect(io.pub.get(`${NAME}.w480`).cacheControl).toBe("31536000");

    // Upright: the stored top edge (red) is now the right-hand side.
    const { data, info } = await sharp(io.pub.get(NAME).bytes).raw().toBuffer({ resolveWithObject: true });
    const at = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    expect(info.height).toBeGreaterThan(info.width);
    expect(at(info.width - 3, info.height >> 1)[0]).toBeGreaterThan(200);
    expect(at(2, info.height >> 1)[0]).toBeLessThan(120);
  });

  it("does nothing the second time", async () => {
    const io = freshIo();
    await applyImage({ name: NAME, type: "image/jpeg" }, io);
    const before = io.writes.length;
    expect((await applyImage({ name: NAME, type: "image/jpeg" }, io)).status).toBe("already-done");
    expect(io.writes.length).toBe(before);
  });

  it("finishes a run that stopped after saving the private original", async () => {
    const io = freshIo();
    io.priv.set(NAME, Buffer.from(jpeg));
    const entry = await applyImage({ name: NAME, type: "image/jpeg" }, io);
    expect(entry.status).toBe("done");
    expect(io.writes).not.toContain(`private ${NAME}`);
  });

  it("changes nothing public when the backup doesn't match", async () => {
    const io = freshIo();
    io.readBackup = async () => Buffer.from("corrupt");
    await expect(applyImage({ name: NAME, type: "image/jpeg" }, io)).rejects.toThrow(/backup/);
    expect(io.writes).toEqual([]);
    expect(io.pub.get(NAME).bytes).toBe(jpeg);
  });

  it("changes nothing public when the private copy doesn't match", async () => {
    const io = freshIo();
    io.uploadPrivate = async (name) => io.priv.set(name, Buffer.from("truncated"));
    await expect(applyImage({ name: NAME, type: "image/jpeg" }, io)).rejects.toThrow(/private copy/);
    expect(io.pub.get(NAME).bytes).toBe(jpeg);
    expect(io.pub.has(`${NAME}.w480`)).toBe(false);
  });
});

describe("rollbackImage", () => {
  async function applied() {
    const io = freshIo();
    const entry = await applyImage({ name: NAME, type: "image/jpeg" }, io);
    io.writes.length = 0;
    return { io, entry };
  }

  it("only checks the backup without --apply", async () => {
    const { io, entry } = await applied();
    expect((await rollbackImage(entry, io)).status).toBe("would-restore");
    expect(io.writes).toEqual([]);
  });

  it("puts the exact original back and removes the smaller copies, keeping the private original", async () => {
    const { io, entry } = await applied();
    const result = await rollbackImage(entry, io, { apply: true });
    expect(result).toEqual({ name: NAME, status: "restored", privateOriginal: "kept" });
    expect(sha256(io.pub.get(NAME).bytes)).toBe(sha256(jpeg));
    expect(io.pub.get(NAME).contentType).toBe("image/jpeg");
    expect(io.pub.has(`${NAME}.w480`)).toBe(false);
    expect(io.pub.has(`${NAME}.w960`)).toBe(false);
    expect(io.priv.has(NAME)).toBe(true);
  });

  it("deletes the private original only when asked", async () => {
    const { io, entry } = await applied();
    await rollbackImage(entry, io, { apply: true, dropPrivate: true });
    expect(io.priv.has(NAME)).toBe(false);
  });

  it("refuses a backup whose hash changed", async () => {
    const { io, entry } = await applied();
    io.backups.set(NAME, Buffer.from("changed"));
    expect((await rollbackImage(entry, io, { apply: true })).status).toBe("backup-mismatch");
    expect(io.writes).toEqual([]);
  });
});
