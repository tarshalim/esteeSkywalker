// Globe marker artwork, drawn on a canvas for map.addImage, in the style of
// a phone photo map:
//
// - dot: a small filled circle with a white border and soft shadow, centred
//   on its point (photo spots, places, trip stops, optionally numbered);
// - photo pin: a large round photo with a white border, shadow and a small
//   downward pointer whose tip sits on the point (the selected spot).
//
// Sizes are CSS px; images are drawn at PIN_RES for HiDPI screens (pass
// `{ pixelRatio: PIN_RES }` to addImage).

export const PIN_RES = 3;
const BORDER = "#ffffff";
const SHADOW = "rgba(15, 23, 42, 0.35)";

function canvas2d(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * PIN_RES);
  canvas.height = Math.ceil(height * PIN_RES);
  const ctx = canvas.getContext("2d");
  ctx.scale(PIN_RES, PIN_RES);
  return { canvas, ctx };
}

const imageData = ({ canvas, ctx }) => ctx.getImageData(0, 0, canvas.width, canvas.height);

/** Space around a dot for its border and shadow. */
const DOT_PAD = 4;

/** Box size (CSS px) of a dot image of this diameter. */
const dotBox = (diameter) => diameter + DOT_PAD * 2;

/** Stable image name for one dot look. */
export const dotIconName = (color, diameter, glyph = "") => `dot|${color}|${diameter}|${glyph}`;

/**
 * A dot: `color` fill, white border, soft shadow, optional short glyph (a
 * trip stop's number) in white.
 */
export function drawDotImage(color, diameter, glyph = "") {
  const box = dotBox(diameter);
  const target = canvas2d(box, box);
  const { ctx } = target;
  const c = box / 2;
  const r = diameter / 2;
  ctx.save();
  ctx.shadowColor = SHADOW;
  ctx.shadowBlur = 3;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = BORDER;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const border = Math.max(2, diameter * 0.16);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(c, c, r - border, 0, Math.PI * 2);
  ctx.fill();
  if (glyph) {
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(diameter * (glyph.length > 1 ? 0.42 : 0.5))}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(glyph, c, c + 0.5);
  }
  return imageData(target);
}

// Photo pin geometry (CSS px), around a circle of `diameter`.
const PHOTO_BORDER = 3.5;
const POINTER_H = 9;
const POINTER_W = 14;
const PHOTO_PAD = 8; // room for the shadow on the sides and top

/** Box size (CSS px) of a photo pin image; the pointer's tip is at the bottom centre. */
const photoPinBox = (diameter) => ({
  width: diameter + PHOTO_PAD * 2,
  height: diameter + PHOTO_PAD + POINTER_H,
});

/** Stable image name for one photo pin. */
export const photoIconName = (url, diameter) => `photo|${diameter}|${url}`;

/**
 * A round photo pin: the image cover-cropped into a circle, white border and
 * pointer, drop shadow. `image` null draws the placeholder shown while the
 * photo loads (same size, so the map can swap it in place).
 * @param {?CanvasImageSource & {width:number,height:number}} image
 */
export function drawPhotoPinImage(image, diameter, placeholder = "#cfd8dc") {
  const { width, height } = photoPinBox(diameter);
  const target = canvas2d(width, height);
  const { ctx } = target;
  const cx = width / 2;
  const cy = PHOTO_PAD + diameter / 2;
  const r = diameter / 2;

  // White disc plus pointer, with the shadow.
  ctx.save();
  ctx.shadowColor = SHADOW;
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = BORDER;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.moveTo(cx - POINTER_W / 2, cy + r - 3);
  ctx.lineTo(cx, height - 0.5);
  ctx.lineTo(cx + POINTER_W / 2, cy + r - 3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // The photo, inside the border.
  const inner = r - PHOTO_BORDER;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, inner, 0, Math.PI * 2);
  ctx.clip();
  if (image && image.width && image.height) {
    const side = Math.min(image.width, image.height);
    const sx = (image.width - side) / 2;
    const sy = (image.height - side) / 2;
    ctx.drawImage(image, sx, sy, side, side, cx - inner, cy - inner, inner * 2, inner * 2);
  } else {
    ctx.fillStyle = placeholder;
    ctx.fillRect(cx - inner, cy - inner, inner * 2, inner * 2);
  }
  ctx.restore();
  return imageData(target);
}

/**
 * Loads an image for canvas drawing (CORS-enabled, so the canvas can be
 * read back). Resolves null when it can't be loaded or read. A web copy
 * that isn't there yet (lib/webCopies) falls back to the photo's saved address.
 */
export function loadPinPhoto(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => resolve(img);
    const saved = typeof url === "string" ? url.replace(/\.w(480|960)$/, "") : url;
    img.onerror = () => (saved !== url ? loadPinPhoto(saved).then(resolve) : resolve(null));
    img.src = url;
  });
}
