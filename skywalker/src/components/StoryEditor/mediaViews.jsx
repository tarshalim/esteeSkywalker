import { useEffect, useId, useRef, useState } from "react";
import { fileToUrl } from "../../lib/files";
import { NodeViewWrapper } from "@tiptap/react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Film, GripVertical, ImagePlus, Map, Music, Replace, Search, Trash2, Upload } from "lucide-react";
import { COLLAGE_TEMPLATES, applyTemplate, filledView } from "../../lib/collage";
import { searchPlaces } from "../../lib/geocode";
import { roundPublicCoord } from "../../lib/geo";
import { moveBlockTr } from "../../lib/story/editorCommands";
import MediaFill from "../Editor/Canvas/elements/MediaFill";
import StoryMap from "../StoryView/StoryMap";
import { useStoryEditorContext } from "./StoryEditorContext";
import { addGalleryPhotos, replacePhoto } from "./mediaInsert";

// How media blocks look and are edited inside the story editor. A block is
// one piece: click it to select it (its tools appear), drag the handle or use
// Move up/down to reorder, Backspace/Delete or the bin to remove it.

const SIZES = [
  { id: "small", label: "Small" },
  { id: "medium", label: "Medium" },
  { id: "column", label: "Column" },
  { id: "wide", label: "Wide" },
  { id: "full", label: "Full width" },
];
const ALIGNS = [
  { id: "left", label: "Left" },
  { id: "center", label: "Centre" },
  { id: "right", label: "Right" },
];

export function Handle() {
  return (
    <span className="story-node-handle" data-drag-handle contentEditable={false} aria-hidden="true" title="Drag to move">
      <GripVertical size={16} />
    </span>
  );
}

function BarButton({ label, onClick, active, children, disabled }) {
  return (
    <button type="button" className={`block-bar-btn${active ? " is-active" : ""}`} aria-label={label} aria-pressed={active} title={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

/** The selected block's tools: its own controls, then Move up / Move down / Delete. */
function BlockBar({ editor, getPos, deleteNode, label, children }) {
  const move = (dir) => {
    const tr = moveBlockTr(editor.state, getPos(), dir);
    if (tr) editor.view.dispatch(tr);
  };
  return (
    <div className="block-bar" contentEditable={false} role="toolbar" aria-label={`${label} tools`}>
      {children}
      {children && <span className="block-bar-sep" aria-hidden="true" />}
      <BarButton label="Move up" onClick={() => move(-1)}>
        <ArrowUp size={16} aria-hidden="true" />
      </BarButton>
      <BarButton label="Move down" onClick={() => move(1)}>
        <ArrowDown size={16} aria-hidden="true" />
      </BarButton>
      <BarButton label={`Delete ${label.toLowerCase()}`} onClick={deleteNode}>
        <Trash2 size={16} aria-hidden="true" />
      </BarButton>
    </div>
  );
}

/** A plain text field inside a block (caption, alt text) that never loses what's typed. */
function BlockInput({ label, value, onChange, placeholder, multiline = false }) {
  const Tag = multiline ? "textarea" : "input";
  return (
    <label className="block-input" contentEditable={false}>
      <span className="sr-only">{label}</span>
      <Tag value={value ?? ""} placeholder={placeholder} rows={multiline ? 2 : undefined} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function FilePicker({ accept, multiple, onFiles, children, className = "block-bar-btn", label }) {
  const ref = useRef(null);
  return (
    <>
      <button type="button" className={className} aria-label={label} title={label} onClick={() => ref.current?.click()}>
        {children}
      </button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

export function PhotoView({ node, selected, editor, getPos, deleteNode, updateAttributes }) {
  const a = node.attrs;
  const { onError } = useStoryEditorContext();
  const size = a.size ?? "column";
  const narrow = size === "small" || size === "medium";
  return (
    <NodeViewWrapper className={`story-node${selected ? " is-selected" : ""}`} data-type="photo">
      <Handle />
      {selected && editor.isEditable && (
        <BlockBar editor={editor} getPos={getPos} deleteNode={deleteNode} label="Photo">
          <div className="block-bar-group" role="group" aria-label="Size">
            {SIZES.map((s) => (
              <BarButton key={s.id} label={`Size: ${s.label}`} active={size === s.id} onClick={() => updateAttributes({ size: s.id })}>
                <span className="block-bar-text">{s.label}</span>
              </BarButton>
            ))}
          </div>
          {narrow && (
            <div className="block-bar-group" role="group" aria-label="Alignment">
              {ALIGNS.map((al) => (
                <BarButton key={al.id} label={`Align ${al.label.toLowerCase()}`} active={(a.align ?? "center") === al.id} onClick={() => updateAttributes({ align: al.id })}>
                  <span className="block-bar-text">{al.label}</span>
                </BarButton>
              ))}
            </div>
          )}
          <FilePicker accept="image/*" label="Replace photo" onFiles={(files) => replacePhoto(editor, a.id, files?.[0], { onError })}>
            <Replace size={16} aria-hidden="true" />
          </FilePicker>
        </BlockBar>
      )}
      <figure className={`story-photo story-size-${size} story-align-${a.align ?? "center"}${a.frame === "print" ? " story-photo-print" : ""}`}>
        <div className="story-anchor" style={{ aspectRatio: `1 / ${a.aspect || 0.66}` }}>
          {a.src ? <img src={a.src} alt={a.alt ?? ""} loading="lazy" decoding="async" draggable={false} /> : <div className="story-empty-slot">Photo slot</div>}
          {a.uploading && (
            <div className="story-node-progress" role="status">
              Uploading…
            </div>
          )}
        </div>
        {selected && editor.isEditable ? (
          <div className="block-fields">
            <BlockInput label="Caption" value={a.caption} placeholder="Add a caption (optional)" onChange={(caption) => updateAttributes({ caption })} />
            <BlockInput label="Alt text" value={a.alt} placeholder="Describe the photo for people who can't see it" onChange={(alt) => updateAttributes({ alt })} />
          </div>
        ) : (
          a.caption && <figcaption>{a.caption}</figcaption>
        )}
      </figure>
    </NodeViewWrapper>
  );
}

const LAYOUTS = [{ id: "", label: "Simple grid" }, ...COLLAGE_TEMPLATES.map((t) => ({ id: t.id, label: t.label }))];

export function GalleryView({ node, selected, editor, getPos, deleteNode, updateAttributes }) {
  const a = node.attrs;
  const ctx = useStoryEditorContext();
  const collage = a.collage ?? { items: [], layout: {} };
  const shown = selected ? collage : filledView(collage);
  const columns = Math.min(4, Math.max(1, shown.layout?.columns ?? 2));
  const tileAspect = `1 / ${shown.layout?.cellAspect || 1}`;
  const items = collage.items ?? [];
  const setItems = (next) => updateAttributes({ collage: { ...collage, items: next } });
  const moveItem = (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
  };
  const setLayout = (id) => {
    if (!id) return updateAttributes({ collage: { ...collage, template: null, layout: { mode: "grid", columns: Math.min(Math.max(items.length, 1), 3), gap: 8, radius: 12, cellAspect: 0.75 }, items: items.map((it) => ({ ...it, span: { col: 1, row: 1 } })) } });
    updateAttributes({ collage: applyTemplate(collage, id) });
  };
  return (
    <NodeViewWrapper className={`story-node${selected ? " is-selected" : ""}`} data-type="gallery">
      <Handle />
      {selected && editor.isEditable && (
        <BlockBar editor={editor} getPos={getPos} deleteNode={deleteNode} label="Gallery">
          <label className="block-bar-select">
            <span className="sr-only">Gallery layout</span>
            <select value={collage.template ?? ""} onChange={(e) => setLayout(e.target.value)}>
              {LAYOUTS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <FilePicker accept="image/*" multiple label="Add photos" onFiles={(files) => addGalleryPhotos(editor, a.id, files, ctx)}>
            <ImagePlus size={16} aria-hidden="true" />
          </FilePicker>
        </BlockBar>
      )}
      <div className="story-node-gallery" style={{ gridTemplateColumns: `repeat(${Math.min(columns, shown.items.length || 1)}, minmax(0, 1fr))` }}>
        {shown.items.length === 0 && <div className="story-empty-slot">Gallery: add photos</div>}
        {shown.items.map((item) =>
          item.src ? (
            <img key={item.id} src={item.src} alt={item.alt ?? ""} loading="lazy" decoding="async" draggable={false} style={{ aspectRatio: tileAspect, opacity: item.uploading ? 0.6 : 1 }} />
          ) : (
            <div key={item.id} className="story-empty-slot" style={{ aspectRatio: tileAspect }}>
              Photo slot
            </div>
          )
        )}
      </div>
      {selected && editor.isEditable && items.length > 0 && (
        <ol className="gallery-list" contentEditable={false} aria-label="Photos in this gallery">
          {items.map((item, i) => (
            <li key={item.id}>
              {item.src ? <img src={item.src} alt="" /> : <span className="gallery-list-empty" />}
              <BlockInput
                label={`Alt text for photo ${i + 1}`}
                value={item.alt}
                placeholder={item.uploading ? "Uploading…" : "Describe this photo"}
                onChange={(alt) => setItems(items.map((it) => (it.id === item.id ? { ...it, alt } : it)))}
              />
              <BarButton label={`Move photo ${i + 1} earlier`} onClick={() => moveItem(i, -1)} disabled={i === 0}>
                <ArrowLeft size={14} aria-hidden="true" />
              </BarButton>
              <BarButton label={`Move photo ${i + 1} later`} onClick={() => moveItem(i, 1)} disabled={i === items.length - 1}>
                <ArrowRight size={14} aria-hidden="true" />
              </BarButton>
              <BarButton label={`Remove photo ${i + 1}`} onClick={() => setItems(items.filter((it) => it.id !== item.id))}>
                <Trash2 size={14} aria-hidden="true" />
              </BarButton>
            </li>
          ))}
        </ol>
      )}
    </NodeViewWrapper>
  );
}

const VIDEO_LINK = /^https?:\/\/\S+$/i;

export function VideoView({ node, selected, editor, getPos, deleteNode, updateAttributes }) {
  const a = node.attrs;
  const { onError } = useStoryEditorContext();
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState(null);
  const upload = async (file) => {
    if (!file) return;
    updateAttributes({ uploading: true });
    try {
      // Stored without its location (lib/files.js).
      updateAttributes({ url: await fileToUrl(file), uploading: null });
    } catch (err) {
      updateAttributes({ uploading: null });
      onError(`Couldn't upload ${file.name}: ${err?.message ?? err}`);
    }
  };
  return (
    <NodeViewWrapper className={`story-node${selected ? " is-selected" : ""}`} data-type="video">
      <Handle />
      {selected && editor.isEditable && <BlockBar editor={editor} getPos={getPos} deleteNode={deleteNode} label="Video" />}
      {a.url ? (
        <div className="story-video-frame">
          <MediaFill src={a.url} type="video" editable={false} trim={a} />
        </div>
      ) : (
        <div className="story-node-media" contentEditable={false}>
          <Film size={20} aria-hidden="true" />
          {a.uploading ? (
            <span role="status">Uploading the video…</span>
          ) : (
            <form
              className="video-link-form"
              onSubmit={(e) => {
                e.preventDefault();
                const url = link.trim();
                if (!VIDEO_LINK.test(url)) return setLinkError("Paste a link that starts with https://");
                updateAttributes({ url });
              }}
            >
              <label className="sr-only" htmlFor={`video-link-${a.id}`}>
                Video link
              </label>
              <input id={`video-link-${a.id}`} value={link} placeholder="Paste a YouTube, Vimeo or Loom link" onChange={(e) => (setLink(e.target.value), setLinkError(null))} />
              <button type="submit">Add</button>
              <FilePicker accept="video/mp4,video/webm,video/quicktime,video/x-m4v" label="Upload a video" className="video-upload-btn" onFiles={(files) => upload(files?.[0])}>
                <Upload size={14} aria-hidden="true" /> Upload
              </FilePicker>
              {linkError && (
                <p className="video-link-error" role="alert">
                  {linkError}
                </p>
              )}
            </form>
          )}
        </div>
      )}
      {selected && editor.isEditable ? (
        <div className="block-fields">
          <BlockInput label="Caption" value={a.caption} placeholder="Add a caption (optional)" onChange={(caption) => updateAttributes({ caption })} />
        </div>
      ) : (
        a.caption && <p className="story-node-caption">{a.caption}</p>
      )}
    </NodeViewWrapper>
  );
}

export function AudioView({ node, selected, editor, getPos, deleteNode }) {
  const el = node.attrs.element ?? {};
  return (
    <NodeViewWrapper className={`story-node${selected ? " is-selected" : ""}`} data-type="audio">
      <Handle />
      {selected && editor.isEditable && <BlockBar editor={editor} getPos={getPos} deleteNode={deleteNode} label="Audio" />}
      <div className="story-node-media">
        <Music size={20} aria-hidden="true" />
        <span>{[el.title, el.artist].filter(Boolean).join(" · ") || "Audio"}</span>
      </div>
    </NodeViewWrapper>
  );
}

function MapPlaceSearch({ onPick }) {
  const inputId = useId();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState([]);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return setItems([]);
    const controller = new AbortController();
    const t = setTimeout(() => searchPlaces(q, { signal: controller.signal }).then(setItems, () => {}), 300);
    return () => {
      clearTimeout(t);
      controller.abort();
    };
  }, [query]);
  return (
    <div className="map-search" contentEditable={false}>
      <Search size={16} aria-hidden="true" />
      <label className="sr-only" htmlFor={inputId}>
        Search a place for the map
      </label>
      <input id={inputId} value={query} placeholder="Search a place for the map" onChange={(e) => setQuery(e.target.value)} />
      {items.length > 0 && (
        <ul className="place-results" role="listbox">
          {items.map((p) => (
            <li key={`${p.lat}:${p.lng}`} role="option" aria-selected="false">
              <button
                type="button"
                onClick={() => {
                  // Public with the story: rounded to ~1 km, like every place we publish.
                  onPick({ name: p.label, lat: roundPublicCoord(p.lat), lng: roundPublicCoord(p.lng) });
                  setQuery("");
                  setItems([]);
                }}
              >
                <strong>{p.label}</strong>
                {p.sublabel && <small>{p.sublabel}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MapView({ node, selected, editor, getPos, deleteNode, updateAttributes }) {
  const { place, caption } = node.attrs;
  return (
    <NodeViewWrapper className={`story-node${selected ? " is-selected" : ""}`} data-type="map">
      <Handle />
      {selected && editor.isEditable && <BlockBar editor={editor} getPos={getPos} deleteNode={deleteNode} label="Map" />}
      {place ? (
        <StoryMap place={place} />
      ) : (
        <div className="story-node-media">
          <Map size={20} aria-hidden="true" />
          <span>Map: choose a place below</span>
        </div>
      )}
      {(selected || !place) && editor.isEditable && <MapPlaceSearch onPick={(p) => updateAttributes({ place: p })} />}
      {selected && editor.isEditable ? (
        <div className="block-fields">
          <BlockInput label="Caption" value={caption} placeholder="Add a caption (optional)" onChange={(c) => updateAttributes({ caption: c })} />
        </div>
      ) : (
        caption && <p className="story-node-caption">{caption}</p>
      )}
    </NodeViewWrapper>
  );
}
