// The photo map import, start to finish (import.mjs is the command-line
// wrapper). Steps, in order, for each file under the source folder:
//
//   1. allowlist: unlisted files are counted, never opened;
//   2. format: photos only (videos and others are reported);
//   3. position + date: EXIF, else the Google Takeout sidecar; photos
//      already on the site (same minute and pixel size) are skipped;
//   4. privacy: hidden zones on the true position, round to 2 dp, zones
//      again on the rounded one (lib/privacy);
//   5. place name: offline GeoNames, from the rounded position;
//   6. images: re-encoded without metadata, named by a random id.
//
// Published: photos.geojson + img/<id>.webp (+ its .w480/.w960 copies) +
// thumb/<id>.webp in the output folder. Files there for photos no longer
// published are removed. Ids come from the private manifest so they stay
// stable between runs.

import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { allowlistMatcher } from "./allowlist.mjs";
import { GEONAMES_CREDIT, placeNameFor } from "./geonames.mjs";
import { IMAGE_EXTENSIONS, SMALLER_WIDTHS, VIDEO_EXTENSIONS, copyFileName, writePublishedImages } from "./images.mjs";
import { hasTakeoutSidecar, readPhotoFacts } from "./metadata.mjs";
import { photoFingerprint } from "./siteIndex.mjs";
import { publicPosition } from "./privacy.mjs";

const UUID_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\.w\d+)?\.webp$/i;

/** Every file under `dir`, as paths relative to it with / separators. Skips dot-files and JSON sidecars. */
async function listSourceFiles(dir) {
  const out = [];
  async function walk(sub) {
    const entries = await readdir(path.join(dir, sub), { withFileTypes: true });
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const rel = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(rel);
      else if (e.isFile() && !/\.json$/i.test(e.name)) out.push(rel);
    }
  }
  await walk("");
  return out.sort();
}

const emptyReport = () => ({
  published: 0,
  reused: 0,
  skipped: { notAllowlisted: 0, noGps: [], noDate: [], onSite: [], hiddenZone: [], unsupported: [], unreadable: [] },
  places: [],
});

/**
 * @param {object} options
 * @param {object} options.config - normalizeConfig output
 * @param {string[]} options.allowEntries
 * @param {Map} options.geoIndex - geonames buildIndex output
 * @param {{ ids: Record<string, {id:string,size:number,mtimeMs:number}> }} options.manifest
 * @param {?Set<string>} [options.siteFingerprints] - photos already on the site
 *   (lib/siteIndex); matching files are skipped as "already on the site"
 * @param {boolean} [options.dryRun] - read and report only; write nothing
 * @param {boolean} [options.force] - re-encode even unchanged photos
 * @param {(msg: string) => void} [options.log]
 * @returns {Promise<{ report: object, manifest: object, collection: object }>}
 */
export async function runImport({ config, allowEntries, geoIndex, manifest, siteFingerprints = null, dryRun = false, force = false, log = () => {} }) {
  const report = emptyReport();
  const isAllowed = allowlistMatcher(allowEntries);
  // First matching rule wins, for "where it came from" and "which post".
  const ruleFor = (rules, rel) => rules.find((r) => allowlistMatcher([r.match])(rel));
  const sourceRules = config.sources ?? [];
  const postRules = config.postLinks ?? [];
  const files = await listSourceFiles(config.sourceDir);
  const imgDir = path.join(config.outputDir, "img");
  const thumbDir = path.join(config.outputDir, "thumb");
  if (!dryRun) {
    await mkdir(imgDir, { recursive: true });
    await mkdir(thumbDir, { recursive: true });
  }

  const listings = new Map(); // dir -> names, for Takeout sidecar lookups
  const listingFor = async (absDir) => {
    if (!listings.has(absDir)) listings.set(absDir, await readdir(absDir).catch(() => []));
    return listings.get(absDir);
  };

  const nextManifest = { version: 1, ids: {} };
  const published = [];
  let seen = 0;

  for (const rel of files) {
    if (!isAllowed(rel)) {
      report.skipped.notAllowlisted += 1;
      continue;
    }
    seen += 1;
    if (seen % 50 === 0) log(`  …${seen} allowlisted files checked`);
    if (VIDEO_EXTENSIONS.test(rel)) {
      report.skipped.unsupported.push({ file: rel, why: "video (only photos are published)" });
      continue;
    }
    if (!IMAGE_EXTENSIONS.test(rel)) {
      report.skipped.unsupported.push({ file: rel, why: "not a photo format" });
      continue;
    }

    const abs = path.join(config.sourceDir, rel);
    try {
      const listing = await listingFor(path.dirname(abs));
      const facts = await readPhotoFacts(abs, listing);
      if (!facts.position) {
        report.skipped.noGps.push(rel);
        continue;
      }
      if (!facts.date) {
        report.skipped.noDate.push(rel);
        continue;
      }
      // Already in a post or the gallery: /globe shows the site's copy.
      const fp = siteFingerprints && photoFingerprint({ date: facts.date.date, time: facts.date.time, ...facts.size });
      if (fp && siteFingerprints.has(fp)) {
        report.skipped.onSite.push(rel);
        continue;
      }
      const where = publicPosition(facts.position, config.hiddenZones);
      if (!where.ok) {
        report.skipped.hiddenZone.push({ file: rel, zone: where.zone });
        continue;
      }

      const info = await stat(abs);
      const previous = manifest.ids?.[rel];
      const id = previous?.id ?? randomUUID();
      const imagePath = path.join(imgDir, copyFileName(id));
      const thumbPath = path.join(thumbDir, copyFileName(id));
      const copyPaths = SMALLER_WIDTHS.map((w) => path.join(imgDir, copyFileName(id, w)));
      // An image from before the copies existed is made again, with them.
      const unchanged =
        !force &&
        previous &&
        previous.size === info.size &&
        previous.mtimeMs === info.mtimeMs &&
        (await exists(imagePath)) &&
        (await exists(thumbPath)) &&
        (await Promise.all(copyPaths.map(exists))).every(Boolean);
      if (!dryRun && !unchanged) {
        await writePublishedImages(abs, { imagePath, thumbPath, ...config });
      }
      if (unchanged) report.reused += 1;

      nextManifest.ids[rel] = { id, size: info.size, mtimeMs: info.mtimeMs };
      published.push({
        id,
        lat: where.lat,
        lng: where.lng,
        takenAt: facts.date.date,
        sortKey: facts.date.sortKey,
        placeName: placeNameFor(geoIndex, where, config.placeSearchKm),
        source: ruleFor(sourceRules, rel)?.label ?? (hasTakeoutSidecar(abs, listing) ? "Google Photos" : config.defaultSource ?? "Photo folder"),
        blogId: ruleFor(postRules, rel)?.blogId ?? null,
      });
    } catch (err) {
      report.skipped.unreadable.push({ file: rel, error: String(err?.message ?? err).slice(0, 200) });
    }
  }

  // Oldest first: the site lists days newest first and keeps this order within a day.
  published.sort((a, b) => a.sortKey - b.sortKey);
  const collection = {
    type: "FeatureCollection",
    // widths: every image has these copies (lib/photoMap.js builds the srcset).
    meta: {
      version: 1,
      imageBase: `${config.publicPath}img/`,
      thumbBase: `${config.publicPath}thumb/`,
      ext: "webp",
      widths: [...SMALLER_WIDTHS, config.maxImageSize],
      credit: GEONAMES_CREDIT,
    },
    features: published.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: { id: p.id, takenAt: p.takenAt, placeName: p.placeName, source: p.source, ...(p.blogId ? { blogId: p.blogId } : {}) },
    })),
  };

  report.published = published.length;
  const counts = new Map();
  for (const p of published) counts.set(p.placeName || "(unnamed)", (counts.get(p.placeName || "(unnamed)") ?? 0) + 1);
  report.places = [...counts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);

  if (!dryRun) {
    await writeFile(path.join(config.outputDir, "photos.geojson"), `${JSON.stringify(collection)}\n`);
    // Remove images of photos that are no longer published (only our own uuid files).
    const keep = new Set(published.flatMap((p) => [copyFileName(p.id), ...SMALLER_WIDTHS.map((w) => copyFileName(p.id, w))]));
    for (const dir of [imgDir, thumbDir]) {
      for (const name of await readdir(dir)) {
        if (UUID_FILE.test(name) && !keep.has(name)) await rm(path.join(dir, name));
      }
    }
  }

  return { report, manifest: dryRun ? manifest : nextManifest, collection };
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

/** A readable summary of a report for the terminal. */
export function formatReport(report, { dryRun = false } = {}) {
  const s = report.skipped;
  const lines = [
    dryRun ? "DRY RUN: nothing was written." : "",
    `Published: ${report.published} photo(s)${report.reused ? ` (${report.reused} unchanged, not re-encoded)` : ""}`,
    ...report.places.map((p) => `  ${p.name}: ${p.count}`),
    `Not on the allowlist (not opened): ${s.notAllowlisted}`,
    `Skipped, no GPS: ${s.noGps.length}`,
    ...s.noGps.map((f) => `  ${f}`),
    `Skipped, no date: ${s.noDate.length}`,
    ...s.noDate.map((f) => `  ${f}`),
    `Skipped, already on the site (in a post or the gallery): ${s.onSite.length}`,
    ...s.onSite.map((f) => `  ${f}`),
    `Skipped, inside a hidden zone: ${s.hiddenZone.length}`,
    ...s.hiddenZone.map((h) => `  ${h.file} (${h.zone})`),
    `Skipped, unsupported: ${s.unsupported.length}`,
    ...s.unsupported.map((u) => `  ${u.file}: ${u.why}`),
    `Skipped, couldn't read: ${s.unreadable.length}`,
    ...s.unreadable.map((u) => `  ${u.file}: ${u.error}`),
  ];
  return lines.filter((l) => l !== "").join("\n");
}
