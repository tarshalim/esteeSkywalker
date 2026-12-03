// Offline place names from GeoNames (https://www.geonames.org/, CC BY 4.0).
// cities15000 (every town of 15,000+ people) is downloaded once into
// scripts/.cache/geonames/ and read locally after that; photos never leave
// your machine for naming.
//
// Places group like a phone's Places screen: a photo is named after the
// nearest capital or regional seat (feature codes PPLC/PPLA/PPLA2) within
// `searchKm`, so suburbs roll up into their city; failing that, the nearest
// town within 30 km; else it's left unnamed.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { readZipEntry } from "./zip.mjs";
import { haversineKm } from "./privacy.mjs";

export const GEONAMES_URL = "https://download.geonames.org/export/dump/cities15000.zip";
export const GEONAMES_CREDIT = "Place names: GeoNames (CC BY 4.0)";
const SEAT_CODES = new Set(["PPLC", "PPLA", "PPLA2"]);
const NEAREST_TOWN_KM = 30;

/** Rows of cities15000.txt (tab-separated) as { name, lat, lng, seat, population }. */
export function parseCities(text) {
  const cities = [];
  for (const line of text.split("\n")) {
    const f = line.split("\t");
    if (f.length < 15) continue;
    const lat = Number(f[4]);
    const lng = Number(f[5]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    cities.push({ name: f[1], lat, lng, seat: SEAT_CODES.has(f[7]), population: Number(f[14]) || 0 });
  }
  return cities;
}

/** Cities bucketed by whole degree, for fast nearby lookups. */
export function buildIndex(cities) {
  const cells = new Map();
  for (const c of cities) {
    const key = `${Math.floor(c.lat)}:${Math.floor(c.lng)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(c);
  }
  return cells;
}

function nearby(index, point, km) {
  const dLat = Math.ceil(km / 111) + 1;
  const dLng = Math.ceil(km / (111 * Math.max(Math.cos((point.lat * Math.PI) / 180), 0.05))) + 1;
  const out = [];
  const lat0 = Math.floor(point.lat);
  const lng0 = Math.floor(point.lng);
  for (let y = lat0 - dLat; y <= lat0 + dLat; y += 1) {
    for (let x = lng0 - dLng; x <= lng0 + dLng; x += 1) {
      const wrapped = ((((x + 180) % 360) + 360) % 360) - 180;
      for (const c of index.get(`${y}:${wrapped}`) ?? []) {
        const d = haversineKm(point, c);
        if (d <= km) out.push({ city: c, d });
      }
    }
  }
  return out;
}

/** The place name for a point, or "" if nothing is close enough. */
export function placeNameFor(index, point, searchKm = 80) {
  const candidates = nearby(index, point, Math.max(searchKm, NEAREST_TOWN_KM));
  const seats = candidates.filter((c) => c.city.seat && c.d <= searchKm);
  const pool = seats.length ? seats : candidates.filter((c) => c.d <= NEAREST_TOWN_KM);
  if (!pool.length) return "";
  pool.sort((a, b) => a.d - b.d || b.city.population - a.city.population);
  return pool[0].city.name;
}

/**
 * The GeoNames index, downloading cities15000 the first time (needs the
 * internet once; offline after that).
 * @param {string} cacheDir
 * @param {(msg: string) => void} log
 */
export async function loadGeoNames(cacheDir, log = () => {}) {
  const dir = path.join(cacheDir, "geonames");
  const txtPath = path.join(dir, "cities15000.txt");
  let text;
  try {
    text = await readFile(txtPath, "utf8");
  } catch {
    log(`Downloading GeoNames place names (one time, ~2.5 MB) from ${GEONAMES_URL} …`);
    const res = await fetch(GEONAMES_URL);
    if (!res.ok) throw new Error(`GeoNames download failed (${res.status}). Check your connection and run the import again.`);
    const zip = Buffer.from(await res.arrayBuffer());
    text = readZipEntry(zip, "cities15000.txt").toString("utf8");
    await mkdir(dir, { recursive: true });
    await writeFile(txtPath, text);
  }
  return buildIndex(parseCities(text));
}
