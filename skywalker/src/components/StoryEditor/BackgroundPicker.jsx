import { useEffect, useRef, useState } from "react";
import { Check, ImagePlus, LoaderCircle, X } from "lucide-react";
import { paperBackground } from "../../lib/paperStyles";
import { fileToUrl } from "../../lib/files";
import { errorMessage } from "../../lib/errors";
import { prepareBackgroundImage } from "../../lib/imageResize";
import { PAGE_TEXTURES } from "../../lib/story/pageColours";
import { SECTION_COLOURS, SECTION_GRADIENTS, SECTION_TINTS, backgroundToStyle } from "../../lib/story/backgrounds";

const TABS = [
  { id: "colour", label: "Colour" },
  { id: "tint", label: "Tint" },
  { id: "paper", label: "Paper" },
  { id: "gradient", label: "Gradient" },
  { id: "photo", label: "Photo" },
];

function tabFor(bg) {
  if (bg?.image) return "photo";
  if (bg?.gradient) return "gradient";
  if (bg?.texture) return "paper";
  if (bg?.tint) return "tint";
  return "colour";
}

function Tile({ label, on, style, onClick }) {
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={label} title={label} className={`bg-tile${on ? " is-on" : ""}`} style={style} onClick={onClick}>
      {on && <Check size={14} aria-hidden="true" />}
    </button>
  );
}

/**
 * Background for a section or highlight box, in a popover above the editor
 * (never under its bars). Escape or a click outside closes it.
 */
export default function BackgroundPicker({ value, onChange, onClose, onError }) {
  const ref = useRef(null);
  const fileRef = useRef(null);
  const [tab, setTab] = useState(() => tabFor(value));
  const [uploading, setUploading] = useState(false);
  const bg = value ?? {};
  const { warning } = backgroundToStyle(value);

  useEffect(() => {
    ref.current?.querySelector("[role=tab][aria-selected=true]")?.focus();
    const onKey = (e) => e.key === "Escape" && (e.stopPropagation(), onClose());
    const onDown = (e) => !ref.current?.contains(e.target) && onClose();
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);

  const upload = async (file) => {
    if (!file?.type?.startsWith("image/")) return;
    setUploading(true);
    try {
      // Resized, compressed and re-encoded without metadata, then stored without metadata (lib/files.js).
      const { file: small, luminance } = await prepareBackgroundImage(file);
      const url = await fileToUrl(small);
      onChange({ image: url, imageLuminance: luminance, scrim: luminance > 0.3 && luminance < 0.7 });
    } catch (err) {
      onError?.(`Couldn't use that photo: ${errorMessage(err)}`);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div ref={ref} className="bg-picker" role="dialog" aria-label="Background" contentEditable={false} onMouseDown={(e) => e.stopPropagation()}>
      <div className="bg-picker-top">
        <div role="tablist" aria-label="Kind of background" className="bg-tabs">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`bg-tab${tab === t.id ? " is-on" : ""}`} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" className="bg-close" aria-label="Close" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div role="radiogroup" aria-label={`${TABS.find((t) => t.id === tab).label} backgrounds`} className="bg-grid">
        {tab === "colour" &&
          SECTION_COLOURS.map((c) => <Tile key={c.color} label={c.label} on={bg.color === c.color && !bg.texture && !bg.tint} style={{ background: c.color }} onClick={() => onChange({ color: c.color })} />)}
        {tab === "tint" &&
          SECTION_TINTS.map((t) => <Tile key={t.color} label={t.label} on={bg.tint === t.color} style={backgroundToStyle({ tint: t.color }).style} onClick={() => onChange({ tint: t.color })} />)}
        {tab === "paper" &&
          PAGE_TEXTURES.map((t) => (
            <Tile key={t.id} label={t.label} on={bg.texture === t.id} style={paperBackground({ style: t.id, color: bg.color ?? t.color })} onClick={() => onChange({ color: bg.color ?? t.color, texture: t.id })} />
          ))}
        {tab === "gradient" &&
          SECTION_GRADIENTS.map((g) => (
            <Tile key={g.label} label={g.label} on={bg.gradient?.from === g.gradient.from && bg.gradient?.to === g.gradient.to} style={backgroundToStyle({ gradient: g.gradient }).style} onClick={() => onChange({ gradient: g.gradient })} />
          ))}
      </div>
      {tab === "colour" && (
        <label className="bg-custom">
          Any colour
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(bg.color ?? "") ? bg.color : "#fbf5e6"} onChange={(e) => onChange({ color: e.target.value })} />
        </label>
      )}
      {tab === "photo" && (
        <div className="bg-photo">
          {bg.image && <span className="bg-photo-preview" style={backgroundToStyle(bg).style} aria-hidden="true" />}
          <button type="button" className="details-chip" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <ImagePlus size={14} aria-hidden="true" />}
            {uploading ? "Preparing the photo…" : bg.image ? "Change photo" : "Upload a photo"}
          </button>
          {bg.image && (
            <label className="details-check">
              <input type="checkbox" checked={Boolean(bg.scrim)} onChange={(e) => onChange({ ...bg, scrim: e.target.checked })} />
              Darken the photo (easier to read text on it)
            </label>
          )}
          <p className="details-note">Photos are resized, compressed and stored without location or camera details. They load as readers scroll to them.</p>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      )}
      {warning && (
        <p className="details-problem" role="alert">
          {warning}
        </p>
      )}
      <button type="button" className="bg-none" onClick={() => onChange(null)}>
        No background
      </button>
    </div>
  );
}
