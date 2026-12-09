import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import exifr from "exifr";
import sharp from "sharp";
import { jpegWithMetadata } from "../../../src/test/exifFixtures.js";
import { allowlistMatcher, globToRegExp } from "./allowlist.mjs";
import { normalizeConfig } from "./config.mjs";
import { buildIndex, parseCities, placeNameFor } from "./geonames.mjs";
import { runImport } from "./importer.mjs";
import { dateFromExif, localDateFromUtc, parseTakeout, takeoutSidecarNames, validPosition } from "./metadata.mjs";
import { haversineKm, publicPosition, roundCoord, zoneContaining } from "./privacy.mjs";
import { readZipEntry } from "./zip.mjs";

describe("privacy", () => {
  const home = { name: "Home", lat: 1.3521, lng: 103.8198, radiusKm: 1 };

  it("measures distance on the globe", () => {
    expect(haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111.19, 1);
  });

  it("hides a photo inside a zone, using the true position, edge included", () => {
    expect(publicPosition({ lat: 1.3521, lng: 103.8198 }, [home])).toEqual({ ok: false, reason: "hidden-zone", zone: "Home" });
    // ~0.99 km north: inside.
    expect(publicPosition({ lat: 1.3521 + 0.0089, lng: 103.8198 }, [home]).ok).toBe(false);
  });

  it("rounds survivors to 2 decimals", () => {
    expect(publicPosition({ lat: 1.4567, lng: 103.7712 }, [home])).toEqual({ ok: true, lat: 1.46, lng: 103.77 });
    expect(roundCoord(-0.004)).toBe(0);
    expect(roundCoord(-1.235)).toBe(-1.24);
  });

  it("never publishes a point that rounding moves into a zone", () => {
    // True position 1.05 km away (outside); its rounded point (1.36, 103.82)
    // is ~0.9 km from home (inside), so it's hidden too.
    const zone = { name: "Home", lat: 1.3521, lng: 103.8198, radiusKm: 1 };
    const truePoint = { lat: 1.3615, lng: 103.8198 };
    expect(zoneContaining(truePoint, [zone])).toBeNull();
    expect(publicPosition(truePoint, [zone])).toMatchObject({ ok: false, zone: "Home" });
  });
});

describe("config", () => {
  it("requires hidden zones of at least 1 km and fills in the default radius", () => {
    const ok = normalizeConfig({ sourceDir: "photos", hiddenZones: [{ name: "Home", lat: 1, lng: 2 }] }, "/repo");
    expect(ok.hiddenZones[0].radiusKm).toBe(1);
    expect(() => normalizeConfig({ sourceDir: "p", hiddenZones: [{ name: "Home", lat: 1, lng: 2, radiusKm: 0.5 }] }, "/repo")).toThrow(/Home.*at least 1 km/);
    expect(() => normalizeConfig({ sourceDir: "p", defaultHiddenZoneRadiusKm: 0.2 }, "/repo")).toThrow(/at least 1 km/);
  });

  it("lists every problem at once", () => {
    expect(() => normalizeConfig({ hiddenZones: [{ lat: 999 }] }, "/repo")).toThrow(/sourceDir[\s\S]*valid lat and lng/);
  });
});

describe("allowlist", () => {
  it("matches exact paths and wildcards, ignoring case and slashes", () => {
    const allow = allowlistMatcher(["2025/IMG_0001.jpg", "trips/japan/*.HEIC", "best/**", "phone/IMG_00??.jpg"]);
    expect(allow("2025/img_0001.JPG")).toBe(true);
    expect(allow("2025\\IMG_0001.jpg")).toBe(true);
    expect(allow("2025/IMG_0002.jpg")).toBe(false);
    expect(allow("trips/japan/a.heic")).toBe(true);
    expect(allow("trips/japan/sub/a.heic")).toBe(false);
    expect(allow("best/a/b/c.jpg")).toBe(true);
    expect(allow("phone/IMG_0042.jpg")).toBe(true);
    expect(allow("phone/IMG_00420.jpg")).toBe(false);
  });

  it("treats regex characters literally", () => {
    expect(globToRegExp("a+b (1).jpg").test("a+b (1).jpg")).toBe(true);
    expect(globToRegExp("a.jpg").test("abjpg")).toBe(false);
  });

  it("publishes nothing with an empty allowlist", () => {
    expect(allowlistMatcher([])("anything.jpg")).toBe(false);
  });
});

describe("metadata", () => {
  it("keeps the camera's own day, never the time", () => {
    expect(dateFromExif({ DateTimeOriginal: new Date(2025, 3, 23, 23, 59) }).date).toBe("2025-04-23");
    expect(dateFromExif({})).toBeNull();
  });

  it("treats 0,0 as no position", () => {
    expect(validPosition(0, 0)).toBeNull();
    expect(validPosition(1.3, 103.8)).toEqual({ lat: 1.3, lng: 103.8 });
  });

  it("reads Takeout sidecars, estimating the local day from the longitude", () => {
    // 2025-04-22 20:30 UTC is already the 23rd in Singapore (UTC+8).
    const ts = Date.UTC(2025, 3, 22, 20, 30) / 1000;
    expect(localDateFromUtc(ts, 103.8)).toBe("2025-04-23");
    expect(localDateFromUtc(ts, -74)).toBe("2025-04-22");
    const parsed = parseTakeout({ photoTakenTime: { timestamp: String(ts) }, geoData: { latitude: 0, longitude: 0 }, geoDataExif: { latitude: 1.49, longitude: 103.74 } });
    expect(parsed.position).toEqual({ lat: 1.49, lng: 103.74 });
    expect(parsed.date.date).toBe("2025-04-23");
  });

  it("knows Takeout's sidecar naming quirks", () => {
    expect(takeoutSidecarNames("IMG_1.jpg")).toEqual(expect.arrayContaining(["IMG_1.jpg.json", "IMG_1.jpg.supplemental-metadata.json", "IMG_1.json"]));
    expect(takeoutSidecarNames("IMG_1(1).jpg")).toContain("IMG_1.jpg(1).json");
    const long = `${"x".repeat(60)}.jpg`;
    expect(takeoutSidecarNames(long)).toContain(`${"x".repeat(46)}.json`);
  });
});

const CITIES_TXT = [
  // geonameid name ascii alt lat lng class code country cc2 a1 a2 a3 a4 population …
  ["1880252", "Singapore", "Singapore", "", "1.28967", "103.85007", "P", "PPLC", "SG", "", "", "", "", "", "5638700"],
  ["1880755", "Woodlands", "Woodlands", "", "1.43801", "103.78877", "P", "PPL", "SG", "", "", "", "", "", "252530"],
  ["1732752", "Johor Bahru", "Johor Bahru", "", "1.4655", "103.7578", "P", "PPLA", "MY", "", "", "", "", "", "802489"],
  ["1804651", "Kunming", "Kunming", "", "25.03889", "102.71833", "P", "PPLA", "CN", "", "", "", "", "", "4422686"],
]
  .map((r) => r.join("\t"))
  .join("\n");

describe("geonames", () => {
  const index = buildIndex(parseCities(CITIES_TXT));

  it("rolls suburbs up into the nearest capital or regional seat", () => {
    // Right next to Woodlands, but Woodlands isn't a seat: Singapore it is.
    expect(placeNameFor(index, { lat: 1.37, lng: 103.83 })).toBe("Singapore");
    expect(placeNameFor(index, { lat: 1.48, lng: 103.74 })).toBe("Johor Bahru");
    expect(placeNameFor(index, { lat: 25.05, lng: 102.7 })).toBe("Kunming");
  });

  it("leaves remote points unnamed", () => {
    expect(placeNameFor(index, { lat: -40, lng: -120 })).toBe("");
  });
});

describe("zip", () => {
  it("reads a deflated entry", () => {
    const content = Buffer.from("hello\tgeonames\n".repeat(20));
    const data = deflateRawSync(content);
    const name = Buffer.from("cities15000.txt");
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(0, 42);
    const cdOffset = local.length + name.length + data.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(central.length + name.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    const zip = Buffer.concat([local, name, data, central, name, eocd]);
    expect(readZipEntry(zip, "cities15000.txt").equals(content)).toBe(true);
    expect(() => readZipEntry(zip, "nope.txt")).toThrow(/not found/);
  });
});

// Real image encoding: slow when the whole suite runs in parallel.
describe("runImport (end to end)", { timeout: 30_000 }, () => {
  let dir;
  let src;
  let out;
  const index = buildIndex(parseCities(CITIES_TXT));
  const configFor = (extra = {}) =>
    normalizeConfig({ sourceDir: src, outputDir: out, thumbSize: 64, maxImageSize: 256, ...extra }, dir);

  // 2025-04-23 01:00 UTC: the 23rd in Singapore.
  const takeout = (position) => ({
    photoTakenTime: { timestamp: String(Date.UTC(2025, 3, 23, 1) / 1000) },
    ...(position ? { geoData: { latitude: position.lat, longitude: position.lng } } : {}),
  });

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "photo-map-test-"));
    src = path.join(dir, "photos");
    out = path.join(dir, "public/photo-map");
    await import("node:fs/promises").then((fs) => fs.mkdir(path.join(src, "trip"), { recursive: true }));
    // 1. EXIF GPS (Singapore) + Takeout date.
    await writeFile(path.join(src, "trip/gps.jpg"), await jpegWithMetadata({ width: 40, height: 30 }));
    await writeFile(path.join(src, "trip/gps.jpg.json"), JSON.stringify(takeout(null)));
    // 2. No EXIF; Takeout has everything (Johor Bahru).
    const plain = await sharp({ create: { width: 30, height: 30, channels: 3, background: "#884422" } }).jpeg().toBuffer();
    await writeFile(path.join(src, "trip/takeout.jpg"), plain);
    await writeFile(path.join(src, "trip/takeout.jpg.supplemental-metadata.json"), JSON.stringify(takeout({ lat: 1.4823, lng: 103.7461 })));
    // 3. No GPS anywhere.
    await writeFile(path.join(src, "trip/nogps.jpg"), plain);
    // 4. A video, and 5. a photo that isn't allowlisted.
    await writeFile(path.join(src, "trip/clip.mp4"), Buffer.from("not really a video"));
    await writeFile(path.join(src, "private.jpg"), await jpegWithMetadata());
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("publishes allowlisted photos only, rounded, dated, metadata-free, and reports the rest", async () => {
    const { report, collection, manifest } = await runImport({
      config: configFor(),
      allowEntries: ["trip/*"],
      geoIndex: index,
      manifest: { ids: {} },
    });

    expect(report.published).toBe(2);
    expect(report.skipped.notAllowlisted).toBe(1);
    expect(report.skipped.noGps).toEqual(["trip/nogps.jpg"]);
    expect(report.skipped.unsupported.map((u) => u.file)).toEqual(["trip/clip.mp4"]);

    const props = collection.features.map((f) => f.properties);
    expect(props.map((p) => p.placeName).sort()).toEqual(["Johor Bahru", "Singapore"]);
    for (const f of collection.features) {
      const [lng, lat] = f.geometry.coordinates;
      expect(Math.round(lat * 100) / 100).toBe(lat);
      expect(Math.round(lng * 100) / 100).toBe(lng);
      expect(f.properties.takenAt).toBe("2025-04-23");
      expect(f.properties.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(Object.keys(f.properties).sort()).toEqual(["id", "placeName", "source", "takenAt"]);
      // Both test photos have a Takeout sidecar next to them.
      expect(f.properties.source).toBe("Google Photos");
    }
    expect(collection.meta.credit).toMatch(/GeoNames/);

    // Written files: named by id only (the image and its 480/960 copies),
    // and carrying no EXIF/GPS.
    const imgs = await readdir(path.join(out, "img"));
    expect(imgs.sort()).toEqual(props.flatMap((p) => [`${p.id}.webp`, `${p.id}.w480.webp`, `${p.id}.w960.webp`]).sort());
    expect(collection.meta.widths).toEqual([480, 960, 256]);
    for (const sub of ["img", "thumb"]) {
      for (const name of await readdir(path.join(out, sub))) {
        const meta = await sharp(await readFile(path.join(out, sub, name))).metadata();
        expect(meta.format).toBe("webp");
        expect(meta.exif).toBeUndefined();
        expect(meta.xmp).toBeUndefined();
      }
    }
    // The source really did have GPS (so the check above means something).
    expect((await exifr.parse(path.join(src, "trip/gps.jpg"), { gps: true })).latitude).toBeCloseTo(1.35, 2);
    const geojson = await readFile(path.join(out, "photos.geojson"), "utf8");
    expect(geojson).not.toMatch(/gps\.jpg|takeout\.jpg|T\d{2}:\d{2}/);
    expect(Object.keys(manifest.ids).sort()).toEqual(["trip/gps.jpg", "trip/takeout.jpg"]);
  });

  it("hides photos in a hidden zone and keeps ids stable between runs", async () => {
    const first = await runImport({ config: configFor(), allowEntries: ["trip/*"], geoIndex: index, manifest: { ids: {} } });
    const zone = { name: "Home", lat: 1.35, lng: 103.8167, radiusKm: 1 };
    const second = await runImport({
      config: configFor({ hiddenZones: [zone] }),
      allowEntries: ["trip/*"],
      geoIndex: index,
      manifest: first.manifest,
    });
    expect(second.report.skipped.hiddenZone).toEqual([{ file: "trip/gps.jpg", zone: "Home" }]);
    expect(second.report.published).toBe(1);
    expect(second.report.reused).toBe(1);
    expect(second.manifest.ids["trip/takeout.jpg"].id).toBe(first.manifest.ids["trip/takeout.jpg"].id);
    // The hidden photo's images were removed from the output.
    const gone = `${first.manifest.ids["trip/gps.jpg"].id}.webp`;
    expect(await readdir(path.join(out, "img"))).not.toContain(gone);
    expect(await readdir(path.join(out, "thumb"))).not.toContain(gone);
  });

  it("labels sources and post links from the config's rules", async () => {
    const config = configFor({
      sources: [{ match: "trip/takeout.jpg", label: "NAS" }],
      defaultSource: "Phone",
      postLinks: [{ match: "trip/*", blogId: "johor-weekend" }],
    });
    const { collection, manifest } = await runImport({ config, allowEntries: ["trip/*"], geoIndex: index, manifest: { ids: {} } });
    const byFile = Object.fromEntries(
      Object.entries(manifest.ids).map(([file, { id }]) => [file, collection.features.find((f) => f.properties.id === id).properties])
    );
    expect(byFile["trip/takeout.jpg"]).toMatchObject({ source: "NAS", blogId: "johor-weekend" });
    expect(byFile["trip/gps.jpg"]).toMatchObject({ source: "Google Photos", blogId: "johor-weekend" });
  });

  it("rejects malformed source and post rules", () => {
    expect(() => configFor({ sources: [{ match: "x/**" }] })).toThrow(/sources/);
    expect(() => configFor({ postLinks: [{ blogId: "y" }] })).toThrow(/postLinks/);
  });

  it("writes nothing on a dry run", async () => {
    const { report } = await runImport({ config: configFor(), allowEntries: ["**"], geoIndex: index, manifest: { ids: {} }, dryRun: true });
    expect(report.published).toBe(2);
    // private.jpg has GPS but no date and no sidecar: reported, not published.
    expect(report.skipped.noDate).toEqual(["private.jpg"]);
    await expect(readdir(out)).rejects.toThrow();
  });
});
