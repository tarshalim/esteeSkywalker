// Photo map layers (/globe): a heatmap of every photo (imported and the site's own), the
// selected day's photos as dots, and a round photo pin on the selected
// photo. One GeoJSON source feeds the heatmap and the dots.

import { drawPhotoPinImage, loadPinPhoto, photoIconName, PIN_RES } from "../../lib/pinArt";
import { LAYER as OVERLAY } from "./layers";
import { PHOTO_PIN_SIZE } from "./markers";

export const PHOTO_LAYER = {
  heat: "sky-photo-heat",
  day: "sky-photo-day",
  pin: "sky-photo-pin",
};
const SOURCE = { photos: "sky-photos", pin: "sky-photo-pin" };
const EMPTY = { type: "FeatureCollection", features: [] };

// Transparent -> purple -> orange/yellow -> pink as density rises, with
// soft glowing edges.
const HEAT_COLOR = [
  "interpolate",
  ["linear"],
  ["heatmap-density"],
  0,
  "rgba(196, 181, 253, 0)",
  0.08,
  "rgba(196, 181, 253, 0.5)",
  0.25,
  "rgba(168, 85, 247, 0.72)",
  0.45,
  "rgba(251, 146, 60, 0.82)",
  0.62,
  "rgba(250, 204, 21, 0.88)",
  0.8,
  "rgba(244, 114, 182, 0.92)",
  1,
  "rgba(236, 72, 153, 0.95)",
];

/**
 * Adds the photo map's sources and layers, once, when the map first gets
 * photos (so maps without any, like the homepage's, carry no photo credit).
 * `credit` joins the map's attribution line (GeoNames for place names).
 */
export function ensurePhotoMapLayers(map, palette, credit = "") {
  if (map.getSource(SOURCE.photos)) return;
  // The heatmap sits under the basemap's labels, like a photo map's.
  const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol" && !l.id.startsWith("sky-"))?.id;
  map.addSource(SOURCE.photos, { type: "geojson", data: EMPTY, ...(credit ? { attribution: credit } : {}) });
  map.addLayer(
    {
      id: PHOTO_LAYER.heat,
      type: "heatmap",
      source: SOURCE.photos,
      paint: {
        "heatmap-weight": 1,
        // Gentle at globe scale, where many photos share a pixel; stronger
        // close in, where each walk should still glow.
        // Strong enough to spot from the whole globe; low at city zoom, where
        // tens of thousands of photos would otherwise all read as "max" and
        // flatten into one pink blob instead of purple → orange → pink.
        "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 5, 0.45, 8, 0.12, 11, 0.12, 13, 0.3, 15, 0.7, 17, 1.2],
        // Soft blobs from the globe; tighter in town so streets and parks show.
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 10, 4, 12, 8, 9, 11, 10, 14, 16, 17, 30],
        "heatmap-color": HEAT_COLOR,
        // Fades at street level so the streets underneath stay readable.
        "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.9, 15, 0.85, 18, 0.55],
      },
    },
    firstLabel
  );

  // The selected day's photos: small dark dots with white borders.
  map.addLayer({
    id: PHOTO_LAYER.day,
    type: "circle",
    source: SOURCE.photos,
    filter: ["==", ["get", "d"], ""],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 3, 8, 4.5, 14, 6],
      "circle-color": palette.photoDot,
      "circle-stroke-width": 1.8,
      "circle-stroke-color": "#ffffff",
    },
  });

  map.addSource(SOURCE.pin, { type: "geojson", data: EMPTY });
  map.addLayer({
    id: PHOTO_LAYER.pin,
    type: "symbol",
    source: SOURCE.pin,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-anchor": "bottom",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
    },
  });
}

export const applyPhotoMapPalette = (map, palette) => {
  if (map.getLayer(PHOTO_LAYER.day)) map.setPaintProperty(PHOTO_LAYER.day, "circle-color", palette.photoDot);
};

export function setPhotoData(map, sourceData) {
  map.getSource(SOURCE.photos)?.setData(sourceData);
}

/** Heatmap on/off; story and gallery pins fade while it shows (the selected one stays solid). */
export function setHeatmapVisible(map, visible) {
  if (map.getLayer(PHOTO_LAYER.heat)) map.setLayoutProperty(PHOTO_LAYER.heat, "visibility", visible ? "visible" : "none");
  map.setPaintProperty(OVERLAY.pins, "icon-opacity", visible ? ["case", [">=", ["get", "sort"], 2], 1, 0.55] : 1);
}

export function setSelectedDay(map, date) {
  if (map.getLayer(PHOTO_LAYER.day)) map.setFilter(PHOTO_LAYER.day, ["==", ["get", "d"], date ?? ""]);
}

/** The round photo pin on the selected photo (or none). */
export function setSelectedPhotoPin(map, photo) {
  const source = map.getSource(SOURCE.pin);
  if (!source) return;
  if (!photo) {
    source.setData(EMPTY);
    return;
  }
  const icon = photoIconName(photo.thumbnailUrl, PHOTO_PIN_SIZE);
  if (!map.hasImage(icon)) {
    map.addImage(icon, drawPhotoPinImage(null, PHOTO_PIN_SIZE), { pixelRatio: PIN_RES });
    loadPinPhoto(photo.thumbnailUrl).then((img) => {
      if (!img) return;
      try {
        if (map.hasImage(icon)) map.updateImage(icon, drawPhotoPinImage(img, PHOTO_PIN_SIZE));
      } catch (err) {
        console.warn("Couldn't draw the photo pin", err);
      }
    });
  }
  source.setData({
    type: "FeatureCollection",
    features: [{ type: "Feature", properties: { icon }, geometry: { type: "Point", coordinates: [photo.lng, photo.lat] } }],
  });
}

// Only this many of the closest candidates (by cheap degree distance) are
// projected to screen pixels: at globe zoom thousands of photos can share
// a tap's radius, and projecting each one is the expensive part.
const MAX_PROJECTED = 32;

/**
 * The photo nearest a map pixel within `slop` px: among the selected day's
 * photos first (their dots are what's drawn), then all of them. One cheap
 * pass in degrees keeps the closest few; only those are projected.
 * @param {import("../../lib/photoMap").PhotoPoint[]} photos
 */
export function nearestPhoto(map, photos, point, slop, dayPhotos = null) {
  const pick = (list) => {
    if (!list?.length) return null;
    const center = map.unproject([point.x, point.y]);
    const degPerPx = 360 / (512 * 2 ** map.getZoom());
    const latRadius = degPerPx * slop * 2;
    const cosLat = Math.max(Math.cos((center.lat * Math.PI) / 180), 0.05);
    const lngRadius = latRadius / cosLat;
    // Closest MAX_PROJECTED by equirectangular distance, kept sorted.
    const near = [];
    for (const photo of list) {
      const dLat = Math.abs(photo.lat - center.lat);
      if (dLat > latRadius) continue;
      let dLng = Math.abs(photo.lng - center.lng) % 360;
      if (dLng > 180) dLng = 360 - dLng;
      if (dLng > lngRadius) continue;
      const d = dLat * dLat + (dLng * cosLat) ** 2;
      if (near.length === MAX_PROJECTED && d >= near[near.length - 1].d) continue;
      let i = near.length;
      while (i > 0 && near[i - 1].d > d) i -= 1;
      near.splice(i, 0, { photo, d });
      if (near.length > MAX_PROJECTED) near.pop();
    }
    let best = null;
    let bestDist = slop;
    for (const { photo } of near) {
      const p = map.project([photo.lng, photo.lat]);
      const dist = Math.hypot(p.x - point.x, p.y - point.y);
      if (dist <= bestDist) {
        best = photo;
        bestDist = dist;
      }
    }
    return best;
  };
  return pick(dayPhotos) ?? pick(photos);
}
