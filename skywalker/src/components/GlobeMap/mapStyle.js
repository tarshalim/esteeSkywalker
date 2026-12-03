// OpenFreeMap "liberty", recoloured: pale green land and light blue water in
// light mode (closer to a phone photo map than liberty's cream), and a muted
// navy palette in dark mode. Rules match layers by id, so a layer liberty
// adds or renames later just keeps its own colours.
//
// Switching themes repaints in place (setPaintProperty), no style reload, so
// layers added on top of the basemap survive. Any paint property one theme
// overrides and the other doesn't falls back to liberty's original value.

export const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

/** @typedef {{ match: RegExp, paint: Record<string, unknown> }} PaintRule */

const MOTORWAY = /^(road|bridge|tunnel)_motorway(_link)?$/;
const MOTORWAY_CASING = /^(road|bridge|tunnel)_motorway(_link)?_casing$/;
const MAJOR_ROAD = /^(road|bridge|tunnel)_(trunk_primary|secondary_tertiary|link)$/;
const MAJOR_CASING = /^(road|bridge|tunnel)_(trunk_primary|secondary_tertiary|link)_casing$/;
const MINOR_ROAD = /^(road_minor|road_service_track|bridge_street|bridge_service_track|tunnel_minor|tunnel_service_track)$/;
const MINOR_CASING = /^(road_minor|road_service_track|bridge_street|bridge_service_track|tunnel_street|tunnel_service_track)_casing$/;
const RAIL = /_(major|transit)_rail(_hatching)?$/;
const WATERWAY = /^waterway_(tunnel|river|other)$/;
const WATER_LABEL = /^(waterway_line_label|water_name_point_label|water_name_line_label)$/;
const PLACE_LABEL = /^label_/;
const MINOR_LABEL = /^(poi_|highway-name|airport)/;

/** @type {Record<"light"|"dark", PaintRule[]>} */
export const THEME_RULES = {
  light: [
    { match: /^background$/, paint: { "background-color": "#dcefdc" } },
    // Shaded relief only shows at globe zooms; keep it a faint texture.
    { match: /^natural_earth$/, paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.35, 6, 0.08], "raster-saturation": -0.5 } },
    { match: /^park$/, paint: { "fill-color": "#c4e6c0" } },
    { match: /^park_outline$/, paint: { "line-color": "#b4dcb0" } },
    { match: /^landuse_residential$/, paint: { "fill-color": "rgba(226, 233, 224, 0.7)" } },
    { match: /^landcover_wood$/, paint: { "fill-color": "rgba(176, 221, 168, 0.6)" } },
    { match: /^landcover_grass$/, paint: { "fill-color": "#c8e7c1" } },
    { match: /^landcover_sand$/, paint: { "fill-color": "#efeed6" } },
    { match: /^landuse_(pitch|track|cemetery)$/, paint: { "fill-color": "#cbe6c4" } },
    { match: /^landuse_school$/, paint: { "fill-color": "#e4ecd8" } },
    { match: /^landuse_hospital$/, paint: { "fill-color": "#f4e2e5" } },
    { match: /^water$/, paint: { "fill-color": "#94d4f0" } },
    { match: WATERWAY, paint: { "line-color": "#94d4f0" } },
    { match: WATER_LABEL, paint: { "text-color": "#2f7f9d" } },
    { match: /^aeroway_fill$/, paint: { "fill-color": "#e4e9e2" } },
    { match: /^building$/, paint: { "fill-color": "#e2e6df" } },
    { match: /^building-3d$/, paint: { "fill-extrusion-color": "#e2e6df" } },
    { match: MOTORWAY, paint: { "line-color": "#fde7a6" } },
    { match: MOTORWAY_CASING, paint: { "line-color": "#e8c770" } },
    { match: MAJOR_ROAD, paint: { "line-color": "#ffffff" } },
    { match: MAJOR_CASING, paint: { "line-color": "#c9d2c9" } },
    { match: MINOR_CASING, paint: { "line-color": "#d3dad3" } },
    { match: /^boundary_2$/, paint: { "line-color": "#8c929a" } },
    { match: /^boundary_3$/, paint: { "line-color": "#b9bec4" } },
    { match: PLACE_LABEL, paint: { "text-color": "#2b2f36" } },
  ],
  dark: [
    { match: /^background$/, paint: { "background-color": "#1b2733" } },
    { match: /^natural_earth$/, paint: { "raster-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.18, 6, 0.04], "raster-saturation": -0.6, "raster-brightness-max": 0.45 } },
    { match: /^park$/, paint: { "fill-color": "#1f3a2c" } },
    { match: /^park_outline$/, paint: { "line-color": "#244332" } },
    { match: /^landuse_residential$/, paint: { "fill-color": "rgba(42, 54, 68, 0.6)" } },
    { match: /^landcover_wood$/, paint: { "fill-color": "rgba(32, 62, 44, 0.6)" } },
    { match: /^landcover_grass$/, paint: { "fill-color": "#21402e" } },
    { match: /^landcover_sand$/, paint: { "fill-color": "#3a3a2c" } },
    { match: /^landcover_ice$/, paint: { "fill-color": "#33414f" } },
    { match: /^landuse_(pitch|track|cemetery)$/, paint: { "fill-color": "#22402f" } },
    { match: /^landuse_school$/, paint: { "fill-color": "#2d3640" } },
    { match: /^landuse_hospital$/, paint: { "fill-color": "#3a2a33" } },
    { match: /^water$/, paint: { "fill-color": "#0f2c48" } },
    { match: WATERWAY, paint: { "line-color": "#174066" } },
    { match: WATER_LABEL, paint: { "text-color": "#7fb3d5", "text-halo-color": "rgba(15, 23, 42, 0.7)" } },
    { match: /^aeroway_fill$/, paint: { "fill-color": "#2a3440" } },
    { match: /^aeroway_(runway|taxiway)$/, paint: { "line-color": "#3a4655" } },
    { match: /^building$/, paint: { "fill-color": "#2a3644" } },
    { match: /^building-3d$/, paint: { "fill-extrusion-color": "#2a3644" } },
    { match: MOTORWAY, paint: { "line-color": "#6b5d34" } },
    { match: MOTORWAY_CASING, paint: { "line-color": "#3d3522" } },
    { match: MAJOR_ROAD, paint: { "line-color": "#3b4a5c" } },
    { match: MAJOR_CASING, paint: { "line-color": "#1f2935" } },
    { match: MINOR_ROAD, paint: { "line-color": "#2f3b4a" } },
    { match: MINOR_CASING, paint: { "line-color": "#1f2935" } },
    { match: /^(road|tunnel|bridge)_path_pedestrian$/, paint: { "line-color": "#334155" } },
    { match: RAIL, paint: { "line-color": "#475569" } },
    { match: /^boundary_/, paint: { "line-color": "#64748b" } },
    { match: PLACE_LABEL, paint: { "text-color": "#e2e8f0", "text-halo-color": "#0f172a" } },
    { match: MINOR_LABEL, paint: { "text-color": "#94a3b8", "text-halo-color": "#0f172a" } },
  ],
};

const ruleFor = (rules, layerId) => rules.filter((r) => r.match.test(layerId));

/**
 * Every [layerId, property, value] needed to put `theme` on a style whose
 * untouched paint is `original` (liberty's layers). Covers every property
 * any theme touches, so applying one theme fully undoes the other.
 *
 * @param {{ id: string, paint?: Record<string, unknown> }[]} originalLayers
 * @param {"light"|"dark"} theme
 * @returns {[string, string, unknown][]}
 */
export function resolveThemePaint(originalLayers, theme) {
  const active = THEME_RULES[theme] ?? THEME_RULES.light;
  const all = Object.values(THEME_RULES).flat();
  const out = [];
  for (const layer of originalLayers) {
    const touched = new Set(ruleFor(all, layer.id).flatMap((r) => Object.keys(r.paint)));
    if (touched.size === 0) continue;
    const themed = Object.assign({}, ...ruleFor(active, layer.id).map((r) => r.paint));
    for (const prop of touched) {
      out.push([layer.id, prop, prop in themed ? themed[prop] : layer.paint?.[prop]]);
    }
  }
  return out;
}

/** A copy of `style` with `theme`'s paint baked in, for the first load (no flash of cream). */
export function themedStyle(style, theme) {
  const paint = resolveThemePaint(style.layers, theme);
  const byLayer = new Map();
  for (const [id, prop, value] of paint) {
    if (!byLayer.has(id)) byLayer.set(id, {});
    byLayer.get(id)[prop] = value;
  }
  return {
    ...style,
    layers: style.layers.map((layer) => {
      const props = byLayer.get(layer.id);
      if (!props) return layer;
      const nextPaint = { ...layer.paint };
      for (const [prop, value] of Object.entries(props)) {
        if (value === undefined) delete nextPaint[prop];
        else nextPaint[prop] = value;
      }
      return { ...layer, paint: nextPaint };
    }),
  };
}

/** Repaint a loaded map for `theme`, against liberty's original layers. */
export function applyThemePaint(map, originalLayers, theme) {
  for (const [id, prop, value] of resolveThemePaint(originalLayers, theme)) {
    if (map.getLayer(id)) map.setPaintProperty(id, prop, value);
  }
}

/**
 * Sky for the globe: the glow around the limb. `atmosphere-blend` fades it
 * out as the camera nears the ground, where it would only haze the map.
 */
export function skyFor(theme, showAtmosphere) {
  const dark = theme === "dark";
  return {
    "sky-color": dark ? "#0b1220" : "#bfe6ff",
    "horizon-color": dark ? "#1e3a5f" : "#e6f6ff",
    "fog-color": dark ? "#0b1220" : "#f2fbff",
    "sky-horizon-blend": 0.6,
    "horizon-fog-blend": 0.6,
    "fog-ground-blend": 0.9,
    "atmosphere-blend": showAtmosphere ? ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0] : 0,
  };
}
