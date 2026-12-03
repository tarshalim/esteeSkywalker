// The photo map at 30,000 photos: correctness of tap picking, and time
// budgets for every per-load and per-interaction step. The structural
// checks (how many photos get projected) are what keep taps cheap; the
// time budgets are ~10x typical so a busy CI machine running the whole
// suite in parallel doesn't fail them, while a change that scales badly
// (seconds, not milliseconds) still does.
const SLOW_STEP_MS = 2000;
const FAST_STEP_MS = 500;
import { describe, expect, it } from "vitest";
import { buildGridRows, visibleRange } from "../PhotoPanel/photoGridLayout";
import { groupByDate, groupPlaces, photoSourceData } from "../../lib/photoMap";
import { nearestPhoto } from "./photoMapLayers";

/** Deterministic photos around Singapore and Kunming, ~400 days. */
function makePhotos(n) {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: n }, (_, i) => {
    const sg = i % 5 !== 0;
    const day = 1 + (i % 400);
    const date = new Date(Date.UTC(2024, 0, day)).toISOString().slice(0, 10);
    return {
      id: `p${i}`,
      lat: (sg ? 1.35 : 25.04) + (rand() - 0.5) * 0.2,
      lng: (sg ? 103.82 : 102.71) + (rand() - 0.5) * 0.3,
      takenAt: date,
      placeName: sg ? "Singapore" : "Kunming",
      thumbnailUrl: "",
      imageUrl: "",
    };
  });
}

/** A flat fake map: 1 px = 0.001° at this zoom, counting projections. */
function fakeMap(zoom = Math.log2(360 / (512 * 0.001))) {
  const degPerPx = 360 / (512 * 2 ** zoom);
  const map = {
    projections: 0,
    getZoom: () => zoom,
    project: ([lng, lat]) => {
      map.projections += 1;
      return { x: lng / degPerPx, y: -lat / degPerPx };
    },
    unproject: ([x, y]) => ({ lng: x * degPerPx, lat: -y * degPerPx }),
  };
  return map;
}

const time = (fn) => {
  const t0 = performance.now();
  const result = fn();
  return { ms: performance.now() - t0, result };
};

const PHOTOS = makePhotos(30_000);
const report = [];

describe("photo map at 30,000 photos", () => {
  it("prepares data within budget", () => {
    const source = time(() => photoSourceData(PHOTOS));
    const days = time(() => groupByDate(PHOTOS));
    const places = time(() => groupPlaces(PHOTOS));
    const grid = time(() => buildGridRows(days.result.dates, days.result.byDate, 390));
    report.push(["source GeoJSON", source.ms], ["group by day", days.ms], ["places", places.ms], ["grid layout (390px)", grid.ms]);
    expect(source.result.features).toHaveLength(30_000);
    expect(places.result.map((p) => p.name)).toEqual(["Singapore", "Kunming"]);
    for (const [, ms] of report) expect(ms).toBeLessThan(SLOW_STEP_MS);
  });

  it("finds the visible grid rows in a few microseconds per scroll", () => {
    const { dates, byDate } = groupByDate(PHOTOS);
    const { rows, height } = buildGridRows(dates, byDate, 390);
    const { ms } = time(() => {
      for (let y = 0; y < height; y += height / 1000) visibleRange(rows, y, 700);
    });
    report.push(["1000 scroll positions", ms]);
    expect(ms).toBeLessThan(FAST_STEP_MS);
  });

  it("picks the nearest photo to a tap, projecting only a handful", () => {
    const target = PHOTOS[123];
    const map = fakeMap();
    const tap = map.project([target.lng, target.lat]);
    map.projections = 0;
    const { ms, result } = time(() => nearestPhoto(map, PHOTOS, tap, 12));
    report.push(["tap pick (street zoom)", ms]);
    expect(result.id).toBe(target.id);
    expect(map.projections).toBeLessThanOrEqual(32);
    expect(ms).toBeLessThan(FAST_STEP_MS);
  });

  it("stays cheap at globe zoom, where thousands share the tap radius", () => {
    const map = fakeMap(1.5); // whole globe: one pixel is ~0.25°
    const tap = map.project([103.82, 1.35]);
    map.projections = 0;
    const { ms, result } = time(() => nearestPhoto(map, PHOTOS, tap, 20));
    report.push(["tap pick (globe zoom)", ms]);
    expect(result).not.toBeNull();
    expect(map.projections).toBeLessThanOrEqual(32);
    expect(ms).toBeLessThan(FAST_STEP_MS);
  });

  it("prefers the selected day's photos, and misses taps far from any photo", () => {
    const map = fakeMap();
    const day = PHOTOS.filter((p) => p.takenAt === PHOTOS[0].takenAt);
    const tap = map.project([day[0].lng, day[0].lat]);
    expect(nearestPhoto(map, PHOTOS, tap, 12, day).takenAt).toBe(PHOTOS[0].takenAt);
    expect(nearestPhoto(map, PHOTOS, map.project([0, 0]), 12)).toBeNull();
  });

  it("reports timings", () => {
    console.log(report.map(([what, ms]) => `${what.padEnd(26)} ${ms.toFixed(1)} ms`).join("\n"));
  });
});
