// photo-map.config.json: the import's private settings (gitignored, it
// holds your hidden zones). See photo-map.config.example.json.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { MIN_ZONE_RADIUS_KM } from "./privacy.mjs";

const DEFAULTS = {
  outputDir: "public/photo-map",
  publicPath: "/photo-map/",
  allowlist: [],
  allowlistFile: null,
  hiddenZones: [],
  defaultHiddenZoneRadiusKm: MIN_ZONE_RADIUS_KM,
  // The published image's width; its 480/960 copies sit beside it. 1600 matches
  // the site's own uploads (src/lib/webCopies.js).
  maxImageSize: 1600,
  thumbSize: 256,
  quality: 82,
  placeSearchKm: 80,
  // Where photos came from, shown in the viewer's Info: [{ match, label }],
  // first match wins; else "Google Photos" when a Takeout sidecar is found,
  // else defaultSource.
  sources: [],
  defaultSource: "Photo folder",
  // Photos tied to a post: [{ match, blogId }] (else the site matches posts
  // by date and distance).
  postLinks: [],
};

const isRuleList = (list, key) =>
  Array.isArray(list) && list.every((r) => typeof r?.match === "string" && r.match.trim() && typeof r?.[key] === "string" && r[key].trim());

const isFiniteIn = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/**
 * Validates and fills in a parsed config. Throws an Error listing every
 * problem, so a mistake in a hidden zone can't silently publish a photo.
 * @param {object} raw
 * @param {string} baseDir - relative paths resolve against this
 */
export function normalizeConfig(raw, baseDir) {
  const errors = [];
  const config = { ...DEFAULTS, ...raw };

  if (typeof config.sourceDir !== "string" || !config.sourceDir) errors.push("`sourceDir` is required: the folder holding your photos.");
  const defaultRadius = config.defaultHiddenZoneRadiusKm;
  if (!isFiniteIn(defaultRadius, MIN_ZONE_RADIUS_KM, 1000)) {
    errors.push(`\`defaultHiddenZoneRadiusKm\` must be at least ${MIN_ZONE_RADIUS_KM} km.`);
  }

  if (!Array.isArray(config.hiddenZones)) errors.push("`hiddenZones` must be a list.");
  const hiddenZones = (Array.isArray(config.hiddenZones) ? config.hiddenZones : []).map((zone, i) => {
    const label = zone?.name ? `"${zone.name}"` : `#${i + 1}`;
    if (!isFiniteIn(zone?.lat, -90, 90) || !isFiniteIn(zone?.lng, -180, 180)) errors.push(`Hidden zone ${label} needs a valid lat and lng.`);
    const radiusKm = zone?.radiusKm ?? defaultRadius;
    if (!isFiniteIn(radiusKm, MIN_ZONE_RADIUS_KM, 1000)) {
      errors.push(`Hidden zone ${label} has radiusKm ${radiusKm}; it must be at least ${MIN_ZONE_RADIUS_KM} km.`);
    }
    return { name: zone?.name || `Zone ${i + 1}`, lat: zone?.lat, lng: zone?.lng, radiusKm };
  });

  if (!Array.isArray(config.allowlist) || config.allowlist.some((p) => typeof p !== "string")) {
    errors.push("`allowlist` must be a list of file paths or patterns (relative to sourceDir).");
  }
  for (const key of ["maxImageSize", "thumbSize"]) {
    if (!isFiniteIn(config[key], 64, 8192)) errors.push(`\`${key}\` must be a number of pixels (64–8192).`);
  }
  if (!isFiniteIn(config.quality, 1, 100)) errors.push("`quality` must be 1–100.");
  if (typeof config.publicPath !== "string" || !config.publicPath.endsWith("/")) errors.push("`publicPath` must end with /.");
  if (!isRuleList(config.sources, "label")) errors.push('`sources` must be a list of { "match": "<pattern>", "label": "<name>" }.');
  if (typeof config.defaultSource !== "string" || !config.defaultSource.trim()) errors.push("`defaultSource` must be a name, e.g. \"Photo folder\".");
  if (!isRuleList(config.postLinks, "blogId")) errors.push('`postLinks` must be a list of { "match": "<pattern>", "blogId": "<post id>" }.');

  if (errors.length) throw new Error(`photo-map config has problems:\n  - ${errors.join("\n  - ")}`);

  const resolve = (p) => (p ? path.resolve(baseDir, p) : null);
  return {
    ...config,
    hiddenZones,
    sourceDir: resolve(config.sourceDir),
    outputDir: resolve(config.outputDir),
    allowlistFile: resolve(config.allowlistFile),
  };
}

/** Allowlist entries from the config plus `allowlistFile` (one per line, # comments). */
export async function readAllowlist(config) {
  const entries = [...config.allowlist];
  if (config.allowlistFile) {
    const text = await readFile(config.allowlistFile, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const entry = line.replace(/#.*$/, "").trim();
      if (entry) entries.push(entry);
    }
  }
  return entries;
}

export async function loadConfig(configPath) {
  let text;
  try {
    text = await readFile(configPath, "utf8");
  } catch {
    throw new Error(`No config at ${configPath}. Copy photo-map.config.example.json to photo-map.config.json and fill it in.`);
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`${configPath} isn't valid JSON: ${err.message}`);
  }
  return normalizeConfig(raw, path.dirname(path.resolve(configPath)));
}
