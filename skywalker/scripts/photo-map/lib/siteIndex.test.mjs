import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import sharp from "sharp";
import { normalizeConfig } from "./config.mjs";
import { buildIndex, parseCities } from "./geonames.mjs";
import { runImport } from "./importer.mjs";
import { dateFromExif, displaySizeFromExif } from "./metadata.mjs";
import { photoFingerprint, siteFingerprints } from "./siteIndex.mjs";

describe("photoFingerprint", () => {
  it("needs day, minute and size", () => {
    expect(photoFingerprint({ date: "2025-04-23T00:00:00Z", time: "09:41", width: 4032, height: 3024 })).toBe("2025-04-23|09:41|4032x3024");
    expect(photoFingerprint({ date: "2025-04-23", time: null, width: 4032, height: 3024 })).toBeNull();
    expect(photoFingerprint({ date: "2025-04-23", time: "09:41", width: 0, height: 3024 })).toBeNull();
  });
});

describe("siteFingerprints", () => {
  it("reads gallery uploads and canvas photos of published posts only", () => {
    const meta = (date, time) => ({ mediaType: "image", dateTaken: date, timeTaken: time, width: 4032, height: 3024 });
    const prints = siteFingerprints({
      galleryItems: [{ data: { timestamp: "2025-01-02T00:00:00Z", timeTaken: "10:00", width: 3000, height: 2000 } }],
      blogs: [
        { status: "published", data: { canvas: { elements: [{ kind: "image", mediaMeta: meta("2025-04-23", "09:41") }] } } },
        { status: "published", data: { canvas: { elements: [{ kind: "video", mediaMeta: { ...meta("2025-04-23", "09:42"), mediaType: "video" } }] } } },
        { status: "draft", data: { canvas: { elements: [{ kind: "image", mediaMeta: meta("2025-04-24", "08:00") }] } } },
      ],
    });
    expect([...prints].sort()).toEqual(["2025-01-02|10:00|3000x2000", "2025-04-23|09:41|4032x3024"]);
  });
});

describe("EXIF time and size", () => {
  it("reads the minute and the displayed size (quarter turns swap it)", () => {
    expect(dateFromExif({ DateTimeOriginal: new Date(2025, 3, 23, 9, 41, 30) })).toMatchObject({ date: "2025-04-23", time: "09:41" });
    expect(displaySizeFromExif({ ExifImageWidth: 4032, ExifImageHeight: 3024, Orientation: 1 })).toEqual({ width: 4032, height: 3024 });
    expect(displaySizeFromExif({ ExifImageWidth: 4032, ExifImageHeight: 3024, Orientation: 6 })).toEqual({ width: 3024, height: 4032 });
    expect(displaySizeFromExif({})).toBeNull();
  });
});

describe("runImport with the site's photos", { timeout: 30_000 }, () => {
  let dir;
  let src;
  const index = buildIndex(parseCities(["1", "Singapore", "Singapore", "", "1.29", "103.85", "P", "PPLC", "SG", "", "", "", "", "", "5600000"].join("\t")));

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "photo-map-site-"));
    src = path.join(dir, "photos");
    await mkdir(src, { recursive: true });
    // Taken 2025-04-23 09:41, 40x30; GPS from its Takeout sidecar.
    const photo = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#335577" } })
      .jpeg()
      .withExif({ IFD2: { DateTimeOriginal: "2025:04:23 09:41:00" } })
      .toBuffer();
    await writeFile(path.join(src, "dup.jpg"), photo);
    await writeFile(path.join(src, "dup.jpg.json"), JSON.stringify({ geoData: { latitude: 1.3, longitude: 103.8 } }));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const run = (siteFingerprints) =>
    runImport({
      config: normalizeConfig({ sourceDir: src, outputDir: path.join(dir, "out"), thumbSize: 64, maxImageSize: 128 }, dir),
      allowEntries: ["*"],
      geoIndex: index,
      manifest: { ids: {} },
      siteFingerprints,
      dryRun: true,
    });

  it("skips a photo that's already in a post or the gallery", async () => {
    const { report } = await run(new Set(["2025-04-23|09:41|40x30"]));
    expect(report.skipped.onSite).toEqual(["dup.jpg"]);
    expect(report.published).toBe(0);
  });

  it("publishes it when the site doesn't have it (or wasn't checked)", async () => {
    expect((await run(new Set(["2025-04-23|09:42|40x30"]))).report.published).toBe(1);
    expect((await run(null)).report.published).toBe(1);
  });
});
