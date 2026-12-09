// Map data for the globe's markers: which are selected, how they're drawn
// and coloured, and their tooltips. Pure: tested without a map.

import { clusterPhotosByLocation, escapeHtml, featureCountryCode } from "../../lib/geo";
import { formatDateRange } from "../../lib/dateFilters";
import { journeyLegs, stopPinsOf } from "../../lib/hierarchy";
import { dotIconName, photoIconName } from "../../lib/pinArt";
import { smallImage } from "../../lib/webCopies";
import { greatCircleCoords } from "./geometry";

// A custom pin that holds blog posts is a story hub: red, larger, and opens
// GlobeExplorer's quick card.
const isStoryPin = (d) => d.kind === "custom" && d.posts?.length > 0;

/** "Cusco, Peru" for a stop's tooltip line. */
const stopPlace = (stop) =>
  [stop.locationName, stop.country].filter((part, i, all) => part && all.indexOf(part) === i).join(", ");

// Marker sizes (CSS px), in the style of a phone photo map: small dots, and
// a large round photo pin for the selected spot.
export const DOT_SIZE = { photo: 13, custom: 14, story: 16, stop: 16, numberedStop: 18, selected: 22 };
export const PHOTO_PIN_SIZE = 64;

/** A gallery item's image for a pin: photos, or a video's poster frame. */
const itemImage = (p) => (p.type === "video" ? p.thumbUrl : p.thumbUrl || p.url) || null;

/**
 * The picture a pin shows when selected: a photo spot's first photo; a
 * place's newest post cover, else one of its photos, else a trip cover; a
 * trip stop's post cover. Null when there's none (it stays a dot).
 */
function pinPicture(d) {
  if (d.kind === "photo") return d.photos.map(itemImage).find(Boolean) ?? null;
  const cover = d.posts?.find((b) => b.coverImage)?.coverImage;
  if (d.kind === "stop") return cover ?? null;
  return cover ?? d.photos?.map(itemImage).find(Boolean) ?? d.trips?.find((t) => t.coverImage)?.coverImage ?? null;
}

/** pinPicture as the pin loads it: the 480 web copy of an uploaded photo (the pin is 64px). */
export const pinImage = (d) => smallImage(pinPicture(d));

function dotSize(d) {
  if (d.kind === "photo") return DOT_SIZE.photo;
  if (d.kind === "stop") return d.stopCount > 1 ? DOT_SIZE.numberedStop : DOT_SIZE.stop;
  return isStoryPin(d) ? DOT_SIZE.story : DOT_SIZE.custom;
}

/**
 * Every marker as one list, tagged by `kind`: photo clusters, custom
 * (location/story) pins and trip-stop pins.
 */
export function combinePins(photos, customPins, journeys) {
  const stops = journeys.flatMap(({ trip, pinId }) => stopPinsOf(trip, pinId).map((pin) => ({ ...pin, kind: "stop" })));
  return [
    ...clusterPhotosByLocation(photos).map((pin) => ({ ...pin, kind: "photo" })),
    ...customPins.map((pin) => ({ ...pin, kind: "custom" })),
    ...stops,
  ];
}

function isSelected(d, { selectedLocationId, selectedCustomPinId, selectedStopId }) {
  if (d.kind === "stop") return d.id === selectedStopId;
  if (d.kind === "custom") return d.id === selectedCustomPinId && !selectedStopId;
  return d.id === selectedLocationId;
}

function pinColor(d, selection, palette) {
  if (d.kind === "stop") return d.id === selection.selectedStopId ? palette.customPinSelected : palette.stopPin;
  if (d.kind === "custom") {
    if (d.id === selection.selectedCustomPinId && !selection.selectedStopId) return palette.customPinSelected;
    return isStoryPin(d) ? palette.blogPin : palette.customPin;
  }
  return d.id === selection.selectedLocationId ? palette.pinSelected : palette.photoDot;
}

function labelColor(d, palette) {
  if (d.kind === "stop") return palette.stopPin;
  if (isStoryPin(d)) return palette.blogPin;
  return d.kind === "custom" ? palette.customPin : palette.labelText;
}

/**
 * GeoJSON features for the pin layer plus the icon images it needs.
 * Every marker is a small dot centred on its point; the selected one, when
 * it has a picture, is a large round photo pin whose pointer tip sits on
 * the point instead. Feature `index` points back into `pins` for click
 * handlers (map features only carry plain values).
 *
 * @param {object[]} pins - from combinePins
 * @param {object} selection - { selectedLocationId, selectedCustomPinId, selectedStopId }
 * @param {object} palette - from palette.js
 * @param {number} stageHeight - small stages (the settings thumbnail) shrink markers a little
 * @returns {{ features: object[], icons: ({name:string,type:"dot",color:string,diameter:number,glyph:string}|{name:string,type:"photo",url:string,diameter:number})[] }}
 */
export function pinFeatures(pins, selection, palette, stageHeight) {
  const stageScale = Math.min(Math.max(stageHeight / 640, 0.7), 1);
  const icons = new Map();
  const features = pins.map((d, index) => {
    const selected = isSelected(d, selection);
    const image = selected ? pinImage(d) : null;
    let icon;
    if (image) {
      icon = photoIconName(image, PHOTO_PIN_SIZE);
      icons.set(icon, { type: "photo", url: image, diameter: PHOTO_PIN_SIZE });
    } else {
      const glyph = d.kind === "stop" && d.stopCount > 1 ? String(d.order) : "";
      const color = pinColor(d, selection, palette);
      const diameter = selected ? DOT_SIZE.selected : dotSize(d);
      icon = dotIconName(color, diameter, glyph);
      icons.set(icon, { type: "dot", color, diameter, glyph });
    }
    return {
      type: "Feature",
      properties: {
        index,
        kind: d.kind,
        icon,
        size: stageScale,
        // A dot sits on its point; a photo pin's pointer tip does.
        anchor: image ? "bottom" : "center",
        // Selected pins draw over their neighbours.
        sort: selected ? 2 : 1,
        label: (d.kind === "custom" ? d.title : d.locationName) ?? "",
        labelColor: labelColor(d, palette),
      },
      geometry: { type: "Point", coordinates: [d.lng, d.lat] },
    };
  });
  return { features, icons: [...icons.entries()].map(([name, spec]) => ({ name, ...spec })) };
}

/** Journey legs of every visible trip, each a great-circle line. */
export function arcData(journeys) {
  return journeys.flatMap(({ trip, pinId }) =>
    journeyLegs(trip).map((leg) => ({ ...leg, id: `${trip.id}:${leg.index}`, tripId: trip.id, pinId, tripTitle: trip.title }))
  );
}

/**
 * Arcs of the selected stop's trip (else the trip picked in "Trips" view,
 * else the selected pin's trips) stand out; with nothing selected, all do.
 */
export function arcFeatures(arcs, pins, selection) {
  const selectedStopTripId =
    pins.find((p) => p.kind === "stop" && p.id === selection.selectedStopId)?.tripId ?? selection.selectedTripId ?? null;
  return arcs.map((d, index) => ({
    type: "Feature",
    properties: {
      index,
      lit: selectedStopTripId ? d.tripId === selectedStopTripId : !selection.selectedCustomPinId || d.pinId === selection.selectedCustomPinId,
    },
    geometry: { type: "LineString", coordinates: greatCircleCoords(d.from, d.to) },
  }));
}

/** Countries with a photo *or* a post are clickable, so blog-only countries can still filter the feed. */
export const visitedCodes = (photos, blogs) =>
  new Set([...photos.map((p) => p.countryCode), ...blogs.map((b) => b.countryCode)].filter(Boolean));

/** Country polygons tagged with their ISO code, for the countries layer. */
export const countryFeatures = (features) =>
  features.map((f, i) => ({
    type: "Feature",
    id: i,
    properties: { code: featureCountryCode(f) ?? "", name: f.properties?.NAME ?? "" },
    geometry: f.geometry,
  }));

/** fill-color for the countries layer: selected over visited over clear. */
export function countryFillExpression(visited, selectedCode, palette) {
  const expr = ["match", ["get", "code"]];
  if (selectedCode) expr.push(selectedCode, palette.selectedColor);
  const others = [...visited].filter((c) => c && c !== selectedCode);
  if (others.length) expr.push(others, palette.visitedColor);
  // match needs at least one branch.
  if (expr.length === 2) return "rgba(0, 0, 0, 0)";
  expr.push("rgba(0, 0, 0, 0)");
  return expr;
}

// --- Tooltips (HTML). User-entered text is escaped. -------------------------

export function pinTooltip(d) {
  if (d.kind === "stop") {
    const count = d.posts.length;
    return `<div class="globe-tooltip"><strong>${d.stopCount > 1 ? `${d.order}. ` : ""}${escapeHtml(stopPlace(d))}</strong><br/>${escapeHtml(
      formatDateRange(d.startDate, d.endDate)
    )}<br/>${escapeHtml(d.tripTitle)}${count > 0 ? ` · ${count} stor${count === 1 ? "y" : "ies"}` : ""}</div>`;
  }
  if (isStoryPin(d)) {
    const count = d.posts.length;
    return `<div class="globe-tooltip"><strong>${escapeHtml(d.title)}</strong>${
      d.placeName && d.placeName !== d.title ? `<br/>${escapeHtml(d.placeName)}` : ""
    }<br/>${count} stor${count === 1 ? "y" : "ies"} · click to preview</div>`;
  }
  if (d.kind === "custom") {
    return `<div class="globe-tooltip"><strong>${escapeHtml(d.title)}</strong>${d.placeName ? `<br/>${escapeHtml(d.placeName)}` : ""}${
      d.note ? `<br/>${escapeHtml(d.note)}` : ""
    }</div>`;
  }
  return `<div class="globe-tooltip"><strong>${escapeHtml(d.locationName)}</strong><br/>${d.photos.length} photo${
    d.photos.length === 1 ? "" : "s"
  }</div>`;
}

export const arcTooltip = (d) =>
  `<div class="globe-tooltip"><strong>${escapeHtml(d.tripTitle)}</strong><br/>${escapeHtml(stopPlace(d.from))} → ${escapeHtml(
    stopPlace(d.to)
  )}<br/>${escapeHtml(formatDateRange(d.from.startDate, d.to.endDate))}</div>`;

export const countryTooltip = (name, count) =>
  `<div class="globe-tooltip"><strong>${escapeHtml(name)}</strong><br/>${
    count > 0 ? `${count} photo${count === 1 ? "" : "s"}` : "No photos yet"
  }</div>`;
