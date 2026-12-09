import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { paperBackground } from "../../lib/paperStyles";
import { PAGE_COLOURS, PAGE_TEXTURES, normalizeHex, readability } from "../../lib/story/pageColours";

/**
 * The story's page: a colour (curated palette or any custom colour) and an
 * optional quiet paper texture. Text colour follows automatically; a warning
 * shows when no text colour reads well enough on the choice.
 */
export default function PagePicker({ page, onChange }) {
  const color = page?.color ?? null;
  const texture = page?.texture ?? null;
  const [hex, setHex] = useState(color ?? "");
  useEffect(() => setHex(color ?? ""), [color]);
  const shown = color ?? (texture ? PAGE_TEXTURES.find((t) => t.id === texture)?.color : null);
  const { warning } = readability(shown);
  const set = (patch) => onChange({ color, texture, ...patch });
  const isPalette = PAGE_COLOURS.some((c) => c.color === color);

  return (
    <div className="page-picker">
      <span className="details-label" id="page-colour-label">
        Page colour
      </span>
      <div className="swatches" role="radiogroup" aria-labelledby="page-colour-label">
        {PAGE_COLOURS.map((c) => {
          const on = color === c.color;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={c.color ? `${c.label} (${c.color})` : "Default: white, or dark in the dark theme"}
              title={c.label}
              className={`swatch${on ? " is-on" : ""}${c.color ? "" : " is-default"}`}
              style={c.color ? { background: c.color } : undefined}
              onClick={() => set({ color: c.color })}
            >
              {on && <Check size={14} aria-hidden="true" style={{ color: readability(c.color ?? "#ffffff").ink ?? "#1e293b" }} />}
            </button>
          );
        })}
      </div>
      <div className="details-row page-custom">
        <label className="page-custom-swatch" title="Choose any colour">
          <span className="sr-only">Custom page colour</span>
          <input type="color" value={normalizeHex(color) ?? "#ffffff"} onChange={(e) => set({ color: e.target.value })} />
        </label>
        <label className="details-field">
          <span className="sr-only">Page colour code</span>
          <input
            className="details-input"
            value={hex}
            placeholder={isPalette || !color ? "Custom colour, e.g. #f4ead5" : ""}
            onChange={(e) => {
              setHex(e.target.value);
              const v = normalizeHex(e.target.value);
              if (v) set({ color: v });
            }}
          />
        </label>
      </div>
      <p className="details-note">The default page is white, or dark in the dark theme. A colour you choose stays the same in both themes.</p>

      <span className="details-label" id="page-texture-label">
        Paper
      </span>
      <div className="textures" role="radiogroup" aria-labelledby="page-texture-label">
        <button type="button" role="radio" aria-checked={!texture} className={`texture${!texture ? " is-on" : ""}`} onClick={() => set({ texture: null })}>
          <span className="texture-tile" style={{ background: color ?? "var(--bg-elevated)" }} />
          Smooth
        </button>
        {PAGE_TEXTURES.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={texture === t.id} className={`texture${texture === t.id ? " is-on" : ""}`} onClick={() => set({ texture: t.id })}>
            <span className="texture-tile" style={paperBackground({ style: t.id, color: color ?? t.color })} />
            {t.label}
          </button>
        ))}
      </div>
      {warning && (
        <p className="details-problem" role="alert">
          {warning}
        </p>
      )}
    </div>
  );
}
