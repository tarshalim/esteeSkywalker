import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import exifr from "exifr";
import sharp from "sharp";
import { jpegWithMetadata } from "../../../src/test/exifFixtures.js";
import { detectImageMetadata, detectVideoLocation } from "./detect.mjs";
import { assertPrivateBackupDir, cleanStoredPhoto } from "./rewrite.mjs";
import { backupAndDelete, referencesTo } from "./orphans.mjs";

describe("backupAndDelete", () => {
  let dir;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "orphan-test-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const tables = {
    blogs: [{ id: "b1", data: { coverImage: "https://x/storage/v1/object/public/media/2026-11-01/used.jpeg" } }],
    section_comments: [],
  };

  it("finds which tables still mention a file", () => {
    expect(referencesTo("2026-11-01/used.jpeg", tables)).toEqual(["blogs"]);
    expect(referencesTo("2026-11-01/orphan.jpeg", tables)).toEqual([]);
  });

  it("refuses a file that's still in use", async () => {
    const removed = [];
    const entry = await backupAndDelete(
      { name: "2026-11-01/used.jpeg" },
      { tables, download: async () => Buffer.from("x"), remove: async (n) => removed.push(n), backupDir: dir, apply: true }
    );
    expect(entry).toMatchObject({ status: "in-use", usedBy: ["blogs"] });
    expect(removed).toEqual([]);
  });

  it("backs up the exact bytes before deleting, and only with apply", async () => {
    const bytes = Buffer.from(await jpegWithMetadata());
    const removed = [];
    const io = (apply) => ({ tables, download: async () => bytes, remove: async (n) => removed.push(n), backupDir: dir, apply });

    expect((await backupAndDelete({ name: "2026-11-01/orphan.jpeg" }, io(false))).status).toBe("would-delete");
    expect(removed).toEqual([]);

    const entry = await backupAndDelete({ name: "2026-11-01/orphan.jpeg", type: "image/jpeg" }, io(true));
    expect(entry.status).toBe("deleted");
    expect(removed).toEqual(["2026-11-01/orphan.jpeg"]);
    expect((await readFile(path.join(dir, ...entry.backup.split("/")))).equals(bytes)).toBe(true);
  });
});

describe("detect", () => {
  it("spots GPS in a photo, and its absence", async () => {
    expect((await detectImageMetadata(Buffer.from(await jpegWithMetadata()))).gps).toBe(true);
    const plain = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#000" } }).jpeg().toBuffer();
    expect(await detectImageMetadata(plain)).toMatchObject({ gps: false, readable: true });
  });

  it("spots a QuickTime location atom", () => {
    const withXyz = Buffer.concat([Buffer.from("....udta"), Buffer.from([0xa9, 0x78, 0x79, 0x7a]), Buffer.from("\x00\x12\x15\xc7+01.3521+103.8198/")]);
    expect(detectVideoLocation(withXyz)).toBe(true);
    expect(detectVideoLocation(Buffer.from("ftypqt  moov mvhd no location here"))).toBe(false);
  });
});

describe("assertPrivateBackupDir", () => {
  it("refuses folders inside the repository", () => {
    expect(() => assertPrivateBackupDir("/repo/public/backups", "/repo")).toThrow(/outside the repository/);
    expect(() => assertPrivateBackupDir("/repo", "/repo")).toThrow();
    expect(() => assertPrivateBackupDir("/home/me/skywalker-photo-backups", "/repo")).not.toThrow();
  });
});

describe("cleanStoredPhoto", () => {
  let dir;
  let store;
  let uploads;
  const io = (apply) => ({
    download: async (name) => store.get(name),
    upload: async (name, bytes) => {
      uploads.push(name);
      store.set(name, bytes);
    },
    backupDir: dir,
    apply,
  });

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "photo-backup-test-"));
    uploads = [];
    store = new Map([
      ["2026-10-22/gps.jpeg", Buffer.from(await jpegWithMetadata({ orientation: 6, width: 32, height: 24 }))],
      ["2026-10-22/clean.jpeg", await sharp({ create: { width: 8, height: 8, channels: 3, background: "#123456" } }).jpeg().toBuffer()],
    ]);
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("only reports without --apply: no backup, no upload", async () => {
    const entry = await cleanStoredPhoto({ name: "2026-10-22/gps.jpeg", type: "image/jpeg" }, io(false));
    expect(entry.status).toBe("would-clean");
    expect(entry.sizeAfter).toBeLessThan(entry.sizeBefore);
    expect(uploads).toEqual([]);
  });

  it("skips photos without GPS", async () => {
    const entry = await cleanStoredPhoto({ name: "2026-10-22/clean.jpeg", type: "image/jpeg" }, io(true));
    expect(entry.status).toBe("no-gps");
    expect(uploads).toEqual([]);
  });

  it("backs up the exact original, then uploads a GPS-free upright copy to the same path", async () => {
    const original = store.get("2026-10-22/gps.jpeg");
    const entry = await cleanStoredPhoto({ name: "2026-10-22/gps.jpeg", type: "image/jpeg" }, io(true));
    expect(entry.status).toBe("cleaned");
    expect(uploads).toEqual(["2026-10-22/gps.jpeg"]);

    // Backup: byte-identical, recorded by relative path.
    const backup = await readFile(path.join(dir, ...entry.backup.split("/")));
    expect(backup.equals(original)).toBe(true);

    // Stored copy: no GPS, same orientation and size.
    const stored = store.get("2026-10-22/gps.jpeg");
    const exif = await exifr.parse(stored, { gps: true, translateValues: false });
    expect(exif?.latitude).toBeUndefined();
    expect(exif?.Orientation).toBe(6);
    const meta = await sharp(stored).metadata();
    expect([meta.width, meta.height]).toEqual([32, 24]);

    // Restoring = uploading the backup back: the original returns exactly.
    store.set("2026-10-22/gps.jpeg", backup);
    expect(store.get("2026-10-22/gps.jpeg").equals(original)).toBe(true);
  });
});
