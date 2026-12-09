import { useState } from "react";
import { GripVertical, Trash2 } from "lucide-react";
import { LAYER_ACTIONS } from "../Editor/Canvas/layerActions";
import { CONTENT_LAYER, canMoveLayer, decorationLabel, hiddenOnPhones, layerList, moveLayer, moveLayerTo, removeDecoration } from "../../lib/story/decorations";

/**
 * Every decoration in layer order, top first, with the story's own text and
 * photos as one fixed row between "in front" and "behind". Drag a row (or use
 * its four buttons) to reorder; click it to select the decoration on the page.
 * `anchorInfo(deco)` says what it's on: { label, type, aspect } or null if
 * its block was deleted.
 */
export default function LayersPanel({ decorations, selectedId, onSelect, onChange, anchorInfo }) {
  const [dragId, setDragId] = useState(null);
  const [overIndex, setOverIndex] = useState(null);
  const rows = layerList(decorations ?? []);
  if (!decorations?.length) {
    return <p className="details-note">No decorations yet. Use Decorate in the toolbar to add stickers, tape and stamps.</p>;
  }
  return (
    <ol className="layers" aria-label="Layers, top first">
      {rows.map((row, index) => {
        if (row === CONTENT_LAYER) {
          return (
            <li
              key="content"
              className={`layer is-content${overIndex === index ? " is-over" : ""}`}
              onDragOver={(e) => (e.preventDefault(), setOverIndex(index))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId) onChange(moveLayerTo(decorations, dragId, index));
                setDragId(null);
                setOverIndex(null);
              }}
            >
              Story text and photos
            </li>
          );
        }
        const info = anchorInfo(row);
        const phone = info && hiddenOnPhones(row, info.type, info.aspect);
        return (
          <li
            key={row.id}
            className={`layer${selectedId === row.id ? " is-selected" : ""}${overIndex === index ? " is-over" : ""}`}
            draggable
            onDragStart={(e) => {
              setDragId(row.id);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", row.id);
            }}
            onDragOver={(e) => (e.preventDefault(), setOverIndex(index))}
            onDragEnd={() => (setDragId(null), setOverIndex(null))}
            onDrop={(e) => {
              e.preventDefault();
              if (dragId && dragId !== row.id) onChange(moveLayerTo(decorations, dragId, index));
              setDragId(null);
              setOverIndex(null);
            }}
          >
            <span className="layer-grip" aria-hidden="true">
              <GripVertical size={14} />
            </span>
            <button type="button" className="layer-name" onClick={() => onSelect(row.id)} aria-pressed={selectedId === row.id}>
              <span>{decorationLabel(row)}</span>
              <small>{info ? `on ${info.label}` : "its block was deleted"}</small>
              {phone && <span className="deco-badge">Hidden on phones</span>}
            </button>
            <span className="layer-actions">
              {LAYER_ACTIONS.map((a) => (
                <button
                  key={a.direction}
                  type="button"
                  className="block-bar-btn"
                  aria-label={`${a.label}: ${decorationLabel(row)}`}
                  title={`${a.label} (${a.shortcut})`}
                  disabled={!canMoveLayer(decorations, row.id, a.direction)}
                  onClick={() => onChange(moveLayer(decorations, row.id, a.direction))}
                >
                  <a.Icon size={14} aria-hidden="true" />
                </button>
              ))}
              <button type="button" className="block-bar-btn" aria-label={`Delete ${decorationLabel(row)}`} title="Delete" onClick={() => onChange(removeDecoration(decorations, row.id))}>
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
