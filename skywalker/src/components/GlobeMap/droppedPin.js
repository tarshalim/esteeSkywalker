// Lucide's map-pin, as an HTML string for the dropped-pin marker element.
// Styled by .red-pin-icon (index.css).
const PIN_SVG = `<svg class="red-pin-icon" xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>`;

/**
 * The red dropped pin. The marker is centred on its coordinate, so the
 * element is twice the pin's height with the pin in the top half: its tip
 * lands exactly on the spot. A `suggested` pin (e.g. from GPS) pulses.
 */
export function createDroppedPinElement(pin) {
  // MapLibre positions the marker root absolutely; the pin's own box (which
  // is position: relative) goes inside it.
  const root = document.createElement("div");
  // Clicks go through to the map (re-placing the pin, picking a marker).
  root.style.pointerEvents = "none";
  const el = document.createElement("div");
  el.className = `globe-dropped-pin${pin?.suggested ? " is-suggested" : ""}`;
  el.innerHTML = `<span class="globe-dropped-pin-body">${PIN_SVG}</span><span class="globe-dropped-pin-shadow"></span>`;
  root.append(el);
  return root;
}
