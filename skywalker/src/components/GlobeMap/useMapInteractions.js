import { useEffect } from "react";
import { Popup } from "maplibre-gl";
import { INTERACTIVE_LAYERS, LAYER } from "./layers";
import { arcTooltip, countryTooltip, pinTooltip } from "./markers";
import { lngLatAtPoint } from "./projection";
import { nearestPhoto, PHOTO_LAYER } from "./photoMapLayers";

// Thin arcs and small dots get slack around the pointer; more for fingers,
// so a 13px dot still has a ~44px tap target.
const HIT_SLOP_PX = 6;
const TOUCH_HIT_SLOP_PX = 16;
const hitSlop = () => (window.matchMedia?.("(pointer: coarse)").matches ? TOUCH_HIT_SLOP_PX : HIT_SLOP_PX);

/**
 * What's under a map pixel, topmost first: a pin, an arc, then a country.
 * @returns {?{type:"pin"|"arc"|"country", feature:object}}
 */
function hitAt(map, point) {
  const slop = hitSlop();
  const box = [
    [point.x - slop, point.y - slop],
    [point.x + slop, point.y + slop],
  ];
  const hits = map.queryRenderedFeatures(box, { layers: INTERACTIVE_LAYERS });
  // Selected pin first, then the one nearest the pointer.
  const distance = (f) => {
    const p = map.project(f.geometry.coordinates);
    return Math.hypot(p.x - point.x, p.y - point.y);
  };
  const pin = hits
    .filter((f) => f.layer.id === LAYER.pins)
    .sort((a, b) => b.properties.sort - a.properties.sort || distance(a) - distance(b))[0];
  if (pin) return { type: "pin", feature: pin };
  const arc = hits.find((f) => f.layer.id === LAYER.arcsLit) ?? hits.find((f) => f.layer.id === LAYER.arcsDim);
  if (arc) return { type: "arc", feature: arc };
  const country = map.queryRenderedFeatures(point, { layers: [LAYER.countries] })[0];
  return country ? { type: "country", feature: country } : null;
}

/**
 * Click and hover on the globe: pins, then arcs, then
 * the surface (pin placement, the add-stop prompt) or a country.
 * `handlersRef.current` always holds the latest props and data, so the
 * listeners are added once.
 */
export function useMapInteractions(mapRef, ready, handlersRef) {
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return undefined;

    const popup = new Popup({ closeButton: false, closeOnClick: false, className: "globe-map-tooltip", offset: 14, maxWidth: "none" });
    let hoveredPinId = null;
    let hoveredCountry = null;

    const pinOf = (hit) => handlersRef.current.pins[hit.feature.properties.index];
    const arcOf = (hit) => handlersRef.current.arcs[hit.feature.properties.index];

    const onClick = (e) => {
      const h = handlersRef.current;
      const coords = lngLatAtPoint(map, e.point.x, e.point.y);
      // Placing a pin: any click on the globe (markers included) anchors it there.
      if (h.isPlacingPin) {
        if (coords) h.onPinDropAt(coords);
        return;
      }
      const hit = hitAt(map, e.point);
      if (hit?.type === "pin") {
        h.onPointClick(pinOf(hit));
        return;
      }
      if (hit?.type === "arc") {
        h.onArcClick(arcOf(hit));
        return;
      }
      if (h.onSurfaceClick) {
        if (coords) h.onSurfaceClick(coords);
        return;
      }
      // Photo map: a tap near a photo selects it (and its day); a tap away
      // from every photo clears the selection.
      const pm = h.photoMap;
      if (pm) {
        // The round photo pin itself: open the photo (once there's a viewer).
        if (pm.selectedPhoto && map.queryRenderedFeatures(e.point, { layers: [PHOTO_LAYER.pin] }).length) {
          pm.onOpenPhoto?.(pm.selectedPhoto);
          return;
        }
        const dayPhotos = pm.selectedDate ? pm.byDate.get(pm.selectedDate) : null;
        // With the heatmap off only the day's dots are on screen to tap.
        const photo = nearestPhoto(map, pm.showHeatmap ? pm.photos : null, e.point, hitSlop() + 8, dayPhotos);
        if (photo) {
          pm.selectPhoto(photo);
          return;
        }
        if (pm.selectedPhoto) pm.selectPhoto(null);
      }
      if (hit?.type === "country") {
        const { code, name } = hit.feature.properties;
        if (!h.visited.has(code)) return;
        const deselect = code === h.selectedCountryCode;
        h.onCountryClick(deselect ? null : code, deselect ? null : name);
      }
    };

    const setHoveredCountry = (next) => {
      if ((next?.code ?? null) === (hoveredCountry?.code ?? null)) return;
      hoveredCountry = next;
      handlersRef.current.onCountryHover(next);
    };
    const setHoveredPin = (pin) => {
      // Only photo spots drive the gallery's hover filter.
      if (pin && pin.kind !== "photo") return;
      const id = pin?.id ?? null;
      if (id === hoveredPinId) return;
      hoveredPinId = id;
      handlersRef.current.onPinHover(pin ?? null);
    };

    const onMove = (e) => {
      const h = handlersRef.current;
      const hit = hitAt(map, e.point);
      let html = null;
      let pointer = false;
      if (hit?.type === "pin") {
        const pin = pinOf(hit);
        html = pinTooltip(pin);
        pointer = true;
        setHoveredPin(pin);
        setHoveredCountry(null);
      } else {
        setHoveredPin(null);
        if (hit?.type === "arc") {
          html = arcTooltip(arcOf(hit));
          pointer = true;
          setHoveredCountry(null);
        } else if (hit?.type === "country") {
          const { code, name } = hit.feature.properties;
          const visited = h.visited.has(code);
          html = countryTooltip(name, h.photoCountByCountry.get(code) ?? 0);
          pointer = visited;
          setHoveredCountry(visited ? { code, name } : null);
        } else {
          setHoveredCountry(null);
        }
      }
      map.getCanvas().style.cursor = pointer ? "pointer" : "";
      if (html) popup.setLngLat(e.lngLat).setHTML(html).addTo(map);
      else popup.remove();
    };

    const onLeave = () => {
      popup.remove();
      map.getCanvas().style.cursor = "";
      setHoveredPin(null);
      setHoveredCountry(null);
    };

    map.on("click", onClick);
    map.on("mousemove", onMove);
    map.on("mouseout", onLeave);
    return () => {
      map.off("click", onClick);
      map.off("mousemove", onMove);
      map.off("mouseout", onLeave);
      popup.remove();
    };
  }, [mapRef, ready, handlersRef]);
}
