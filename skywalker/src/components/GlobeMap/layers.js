// The app's own map layers on top of the basemap: country tint, grid,
// journey arcs, pins and pin labels. Added once the style has
// loaded; data and paint are updated in place afterwards.

import { drawDotImage, drawPhotoPinImage, loadPinPhoto, PIN_RES } from "../../lib/pinArt";
import { graticuleFeatures, solidGradient } from "./geometry";

export const LAYER = {
  countries: "sky-countries",
  graticule: "sky-graticule",
  arcsDim: "sky-arcs-dim",
  arcsLit: "sky-arcs-lit",
  pins: "sky-pins",
  labels: "sky-pin-labels",
};
const SOURCE = { countries: "sky-countries", graticule: "sky-graticule", arcs: "sky-arcs", pins: "sky-pins" };

/** Layers a click or hover can hit, topmost first. */
export const INTERACTIVE_LAYERS = [LAYER.pins, LAYER.arcsLit, LAYER.arcsDim];

const EMPTY = { type: "FeatureCollection", features: [] };
const collection = (features) => ({ type: "FeatureCollection", features });

export function addOverlayLayers(map, palette) {
  // Tint and grid sit under the basemap's labels; markers go on top of everything.
  const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;

  map.addSource(SOURCE.countries, { type: "geojson", data: EMPTY });
  map.addLayer(
    { id: LAYER.countries, type: "fill", source: SOURCE.countries, paint: { "fill-color": "rgba(0, 0, 0, 0)", "fill-antialias": false } },
    firstLabel
  );

  map.addSource(SOURCE.graticule, { type: "geojson", data: collection(graticuleFeatures()) });
  map.addLayer(
    {
      id: LAYER.graticule,
      type: "line",
      source: SOURCE.graticule,
      layout: { visibility: "none" },
      paint: { "line-color": palette.gridColor, "line-width": 0.8 },
    },
    firstLabel
  );

  // lineMetrics: line-gradient follows each leg from start to end.
  map.addSource(SOURCE.arcs, { type: "geojson", data: EMPTY, lineMetrics: true });
  map.addLayer({
    id: LAYER.arcsDim,
    type: "line",
    source: SOURCE.arcs,
    filter: ["==", ["get", "lit"], false],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": palette.arcDim, "line-width": 2.5 },
  });
  map.addLayer({
    id: LAYER.arcsLit,
    type: "line",
    source: SOURCE.arcs,
    filter: ["==", ["get", "lit"], true],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-gradient": solidGradient(palette.arcFrom, palette.arcTo), "line-width": 3 },
  });

  map.addSource(SOURCE.pins, { type: "geojson", data: EMPTY });
  map.addLayer({
    id: LAYER.pins,
    type: "symbol",
    source: SOURCE.pins,
    layout: {
      "icon-image": ["get", "icon"],
      "icon-size": ["get", "size"],
      // Dots centre on their point; a photo pin's pointer tip sits on it.
      "icon-anchor": ["get", "anchor"],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "symbol-sort-key": ["get", "sort"],
    },
  });
  map.addLayer({
    id: LAYER.labels,
    type: "symbol",
    source: SOURCE.pins,
    layout: {
      visibility: "none",
      "text-field": ["get", "label"],
      "text-font": ["Noto Sans Bold"],
      "text-size": 12,
      "text-anchor": "top",
      "text-offset": [0, 0.8],
      "text-max-width": 10,
    },
    paint: { "text-color": ["get", "labelColor"], "text-halo-color": palette.labelHalo, "text-halo-width": 1.5 },
  });
}

/** Theme colours of the static paint (animated paint follows the palette on its own). */
export function applyOverlayPalette(map, palette) {
  map.setPaintProperty(LAYER.graticule, "line-color", palette.gridColor);
  map.setPaintProperty(LAYER.arcsDim, "line-color", palette.arcDim);
  map.setPaintProperty(LAYER.labels, "text-halo-color", palette.labelHalo);
}

export function setCountries(map, features) {
  map.getSource(SOURCE.countries)?.setData(collection(features));
}

export const setCountryFill = (map, expression) => map.setPaintProperty(LAYER.countries, "fill-color", expression);

export function setArcs(map, features) {
  map.getSource(SOURCE.arcs)?.setData(collection(features));
}

/**
 * Pin data, registering any marker image not drawn yet. A photo pin shows a
 * same-sized placeholder at once and swaps the photo in when it has loaded
 * (or keeps the placeholder if it can't be loaded).
 */
export function setPins(map, features, icons) {
  for (const icon of icons) {
    if (map.hasImage(icon.name)) continue;
    if (icon.type === "dot") {
      map.addImage(icon.name, drawDotImage(icon.color, icon.diameter, icon.glyph), { pixelRatio: PIN_RES });
      continue;
    }
    map.addImage(icon.name, drawPhotoPinImage(null, icon.diameter), { pixelRatio: PIN_RES });
    loadPinPhoto(icon.url).then((img) => {
      if (!img) return;
      try {
        // The map may be gone, or the image dropped, by the time it loads.
        if (map.hasImage(icon.name)) map.updateImage(icon.name, drawPhotoPinImage(img, icon.diameter));
      } catch (err) {
        // A removed map, or a cross-origin image the canvas can't read back.
        console.warn("Couldn't draw the photo pin", err);
      }
    });
  }
  map.getSource(SOURCE.pins)?.setData(collection(features));
}

export const setVisible = (map, layerId, visible) => map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");

/** The basemap's own country borders (the "Borders" setting). */
export function setBasemapBorders(map, visible) {
  for (const layer of map.getStyle().layers) {
    if (layer.id.startsWith("boundary_")) setVisible(map, layer.id, visible);
  }
}
