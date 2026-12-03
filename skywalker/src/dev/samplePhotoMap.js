// Dev-only sample data for the photo map, so it works before any photos are
// imported. Imported only behind `import.meta.env.DEV`, so production builds
// never contain it. Deterministic: the same points on every load.
//
// ~30,000 points around Singapore, Johor Bahru and four cities in China,
// laid out as day trips (each day a short walk of points), with simple
// generated colour scenes as thumbnails: no real photos, places or people.

const CITIES = [
  { name: "Singapore", lat: 1.343, lng: 103.83, spreadLat: 0.07, spreadLng: 0.12, count: 18200 },
  { name: "Johor Bahru", lat: 1.5, lng: 103.75, spreadLat: 0.06, spreadLng: 0.1, count: 3400 },
  { name: "Kunming", lat: 25.04, lng: 102.71, spreadLat: 0.06, spreadLng: 0.06, count: 2300 },
  { name: "Beijing", lat: 39.91, lng: 116.4, spreadLat: 0.08, spreadLng: 0.1, count: 2600 },
  { name: "Ürümqi", lat: 43.82, lng: 87.62, spreadLat: 0.05, spreadLng: 0.06, count: 1700 },
  { name: "Yining", lat: 43.91, lng: 81.32, spreadLat: 0.2, spreadLng: 0.35, count: 2000 },
];

const FIRST_DAY = Date.UTC(2023, 0, 1);
const DAYS = 3 * 365;
const THUMB_VARIANTS = 24;

/** Small seeded PRNG (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n) => String(n).padStart(2, "0");
function dayString(offset) {
  const d = new Date(FIRST_DAY + offset * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** A soft "landscape": sky gradient, sun and two hills, in one of a few palettes. */
function drawScene(index) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const hue = (index * 37) % 360;
  const sky = ctx.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, `hsl(${hue}, 70%, 78%)`);
  sky.addColorStop(1, `hsl(${(hue + 40) % 360}, 75%, 90%)`);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = `hsla(${(hue + 180) % 360}, 90%, 85%, 0.9)`;
  ctx.beginPath();
  ctx.arc(70 + (index % 5) * 30, 70, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `hsl(${(hue + 110) % 360}, 35%, 45%)`;
  ctx.beginPath();
  ctx.ellipse(70, size, 150, 110, 0, Math.PI, 0);
  ctx.fill();
  ctx.fillStyle = `hsl(${(hue + 130) % 360}, 40%, 32%)`;
  ctx.beginPath();
  ctx.ellipse(210, size, 140, 80, 0, Math.PI, 0);
  ctx.fill();
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(URL.createObjectURL(blob)), "image/png"));
}

let cache = null;

/**
 * The sample as a photo-map collection (the same format as the published
 * file), with each feature's own blob-URL images.
 */
export function loadSamplePhotoMap() {
  cache ??= (async () => {
    const thumbs = await Promise.all(Array.from({ length: THUMB_VARIANTS }, (_, i) => drawScene(i)));
    const random = rng(20250423);
    const gauss = () => {
      const u = random() || 1e-9;
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
    };
    const features = [];
    let n = 0;
    for (const city of CITIES) {
      let left = city.count;
      while (left > 0) {
        // One day out: a walk of 8–90 points from somewhere around the city.
        const steps = Math.min(left, 8 + Math.floor(random() * 82));
        const day = dayString(Math.floor(random() * DAYS));
        let lat = city.lat + gauss() * city.spreadLat;
        let lng = city.lng + gauss() * city.spreadLng;
        let heading = random() * Math.PI * 2;
        for (let s = 0; s < steps; s += 1) {
          heading += (random() - 0.5) * 0.9;
          const step = 0.0008 + random() * 0.0025;
          lat += Math.sin(heading) * step;
          lng += Math.cos(heading) * step;
          const thumb = thumbs[n % THUMB_VARIANTS];
          features.push({
            type: "Feature",
            geometry: { type: "Point", coordinates: [Number(lng.toFixed(5)), Number(lat.toFixed(5))] },
            properties: { id: `sample-${n}`, takenAt: day, placeName: city.name, source: "Sample data", imageUrl: thumb, thumbnailUrl: thumb },
          });
          n += 1;
        }
        left -= steps;
      }
    }
    return { type: "FeatureCollection", meta: { version: 1, sample: true }, features };
  })();
  return cache;
}
