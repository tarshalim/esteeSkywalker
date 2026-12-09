import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, FileQuestion, Film, Image as ImageIcon, Lock, Music, PenTool, Trash2 } from "lucide-react";
import {
  KIND_NAME,
  REF_LABEL,
  formatBytes,
  isUnused,
  originalFileUrl,
  previewPart,
  publicFileUrl,
  summarizeFiles,
} from "../../lib/storageUsage";
import { PHOTOS_PATH } from "../../components/Nav/navItems";

const KIND_META = {
  photo: { one: KIND_NAME.photo, icon: ImageIcon },
  video: { one: KIND_NAME.video, icon: Film },
  audio: { one: KIND_NAME.audio, icon: Music },
  drawing: { one: KIND_NAME.drawing, icon: PenTool },
  other: { one: KIND_NAME.other, icon: FileQuestion },
};
const KIND_ORDER = ["photo", "video", "audio", "drawing", "other"];

const REF_LINK = {
  blog: (id) => `/blogs/edit/${id}`,
  trip: (id) => `/trips/${id}`,
  gallery: () => PHOTOS_PATH,
  location: () => "/globe",
  template: (id) => `/blogs/new?template=${encodeURIComponent(id)}`,
};
const BTN =
  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-opacity hover:opacity-80 disabled:opacity-50";

const plural = (n, kind) => `${n} ${KIND_META[kind].one}${n === 1 ? "" : "s"}`;

/** "12 photos · 3 videos · 1 audio file" chips, sized. Click to filter when `onSelect` is given. */
export function KindSummary({ files, selected, onSelect }) {
  const sums = summarizeFiles(files);
  const kinds = KIND_ORDER.filter((k) => sums[k]);
  if (kinds.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {kinds.map((k) => {
        const Icon = KIND_META[k].icon;
        const active = selected === k;
        const chip = (
          <>
            <Icon size={13} aria-hidden="true" />
            {plural(sums[k].count, k)} · {formatBytes(sums[k].bytes)}
          </>
        );
        const style = {
          background: active ? "var(--blue)" : "var(--bg-panel)",
          color: active ? "#fff" : "var(--text)",
        };
        return onSelect ? (
          <button key={k} type="button" aria-pressed={active} onClick={() => onSelect(active ? "all" : k)} className={`${BTN} h-7`} style={style}>
            {chip}
          </button>
        ) : (
          <span key={k} className="inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-semibold" style={style}>
            {chip}
          </span>
        );
      })}
    </div>
  );
}

function Thumb({ file }) {
  // A grouped photo previews from its 480 copy, not the 1600 one.
  const url = publicFileUrl(previewPart(file));
  const Icon = KIND_META[file.kind].icon;
  const box = "h-11 w-11 shrink-0 overflow-hidden rounded-lg";
  if ((file.kind === "photo" || file.kind === "drawing") && url) {
    return <img src={url} alt="" loading="lazy" className={`${box} object-cover`} style={{ background: "var(--bg-panel)" }} />;
  }
  if (file.kind === "video" && url) {
    return <video src={`${url}#t=0.5`} preload="metadata" muted playsInline className={`${box} object-cover`} style={{ background: "#000" }} />;
  }
  return (
    <span className={`${box} grid place-items-center`} style={{ background: "var(--bg-panel)", color: "var(--text-muted)" }}>
      <Icon size={18} aria-hidden="true" />
    </span>
  );
}

/** "480px and 960px copies and the private original" for a grouped photo's row. */
function partsText(parts) {
  const copies = parts.filter((p) => p.label !== "original").map((p) => p.label.replace(" copy", ""));
  const hasOriginal = parts.some((p) => p.label === "original");
  const copyText = copies.length ? `${copies.join(" and ")} ${copies.length === 1 ? "copy" : "copies"}` : "";
  return [copyText, hasOriginal ? "the private original" : ""].filter(Boolean).join(" and ");
}

/** Opens a private original through a one-minute signed link (a tab opened first, so it isn't blocked). */
async function openOriginal(name) {
  const tab = window.open("", "_blank", "noopener");
  try {
    const url = await originalFileUrl(name);
    if (tab) tab.location.href = url;
    else window.open(url, "_blank", "noopener");
  } catch (err) {
    tab?.close();
    alert(`Couldn't open the original: ${err?.message ?? err}`);
  }
}

/** One uploaded file: preview, size, where it's used (each an edit link), open and delete. */
function FileRow({ file, onDelete, busy, hideRef }) {
  const refs = file.refs.filter((r) => !(hideRef && r.kind === hideRef.kind && r.id === hideRef.id));
  const original = file.privateOriginal ? file : file.parts?.find((p) => p.label === "original");
  return (
    <li className="flex items-center gap-3 py-2">
      <Thumb file={file} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm" style={{ color: "var(--text)" }} title={`${file.bucket}/${file.name}`}>
          <span className="font-semibold">{formatBytes(file.bytes)}</span>{" "}
          <span style={{ color: "var(--text-muted)" }}>
            {KIND_META[file.kind].one} · {file.name.split("/").pop()}
          </span>
        </p>
        {file.parts?.length > 0 && (
          <p className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
            With its {partsText(file.parts)}
          </p>
        )}
        <p className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
          {file.privateOriginal ? (
            <span className="font-semibold" style={{ color: "#d97706" }}>
              Private original of a photo that&rsquo;s no longer stored
            </span>
          ) : file.refs.length === 0 ? (
            <span className="font-semibold" style={{ color: "#d97706" }}>Not used anywhere</span>
          ) : refs.length === 0 ? (
            "Only used here"
          ) : (
            <>
              {hideRef ? "Also used by " : "Used by "}
              {refs.map((r, i) => (
                <span key={`${r.kind}:${r.id}`}>
                  {i > 0 && ", "}
                  <Link to={REF_LINK[r.kind](r.id)} className="hover:underline" style={{ color: "var(--text)" }}>
                    {REF_LABEL[r.kind]} “{r.title}”
                  </Link>
                </span>
              ))}
            </>
          )}
        </p>
      </div>
      {original && (
        <button
          type="button"
          onClick={() => openOriginal(original.name)}
          className={BTN}
          style={{ background: "var(--bg-panel)", color: "var(--text)" }}
          title="Only you can open it: the link works for a minute"
        >
          <Lock size={13} aria-hidden="true" />
          Original
        </button>
      )}
      {!file.privateOriginal && (
        <a
          href={publicFileUrl(file)}
          target="_blank"
          rel="noreferrer"
          className={BTN}
          style={{ background: "var(--bg-panel)", color: "var(--text)" }}
          aria-label="Open file in a new tab"
        >
          <ExternalLink size={13} aria-hidden="true" />
        </a>
      )}
      <button
        type="button"
        onClick={() => onDelete([file])}
        disabled={busy}
        className={BTN}
        style={{ background: "#fee2e2", color: "#b91c1c" }}
        aria-label={`Delete ${KIND_META[file.kind].one}`}
      >
        <Trash2 size={13} aria-hidden="true" />
      </button>
    </li>
  );
}

/** Files grouped by kind (photos first) unless `byKind` is false, each with its own row actions. */
export function FileList({ files, onDelete, busy, hideRef, byKind = true }) {
  if (files.length === 0) {
    return (
      <p className="py-3 text-center text-xs" style={{ color: "var(--text-muted)" }}>
        No uploaded files.
      </p>
    );
  }
  const sorted = byKind
    ? [...files].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || b.bytes - a.bytes)
    : files;
  return (
    <ul className="divide-y" style={{ borderColor: "var(--border)" }}>
      {sorted.map((f) => (
        <FileRow key={f.key} file={f} onDelete={onDelete} busy={busy} hideRef={hideRef} />
      ))}
    </ul>
  );
}

const SHOWN_STEP = 20;

/** Every uploaded file, filterable by kind or "unused", with cleanup suggestions. */
export function AllFiles({ files, onDelete, busy }) {
  const [kind, setKind] = useState("all");
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [shown, setShown] = useState(SHOWN_STEP);

  const unused = useMemo(() => files.filter(isUnused), [files]);
  const unusedBytes = unused.reduce((s, f) => s + f.bytes, 0);
  const largestVideo = files.find((f) => f.kind === "video");

  const visible = files.filter((f) => (kind === "all" || f.kind === kind) && (!unusedOnly || isUnused(f)));

  return (
    <section className="rounded-2xl border-2 p-5" style={{ borderColor: "var(--border)", background: "var(--bg-elevated)" }}>
      <h2 className="text-sm font-semibold tracking-wide uppercase" style={{ color: "var(--text-muted)" }}>
        All files
      </h2>
      <p className="mt-1 mb-3 text-xs" style={{ color: "var(--text-muted)" }}>
        Largest first. Deleting a file that is still used leaves a missing image or clip where it was; edit that item
        instead to swap or remove it.
      </p>

      {(unused.length > 0 || largestVideo) && (
        <div className="mb-3 flex flex-col gap-2 rounded-xl p-3 text-xs" style={{ background: "var(--bg-panel)" }}>
          <p className="font-semibold" style={{ color: "var(--text)" }}>
            Suggestions
          </p>
          {unused.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span style={{ color: "var(--text-muted)" }}>
                <strong style={{ color: "var(--text)" }}>{unused.length}</strong> {unused.length === 1 ? "file isn't" : "files aren't"} used by any
                post, gallery item, trip, pin or template ({formatBytes(unusedBytes)}).
              </span>
              <span className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setUnusedOnly(true);
                    setKind("all");
                  }}
                  className={BTN}
                  style={{ background: "var(--bg-elevated)", color: "var(--text)" }}
                >
                  Review
                </button>
                <button type="button" onClick={() => onDelete(unused)} disabled={busy} className={BTN} style={{ background: "#dc2626", color: "#fff" }}>
                  <Trash2 size={13} aria-hidden="true" />
                  Delete all unused
                </button>
              </span>
            </div>
          )}
          {largestVideo && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span style={{ color: "var(--text-muted)" }}>
                Videos take the most room; the largest is <strong style={{ color: "var(--text)" }}>{formatBytes(largestVideo.bytes)}</strong>.
              </span>
              <button
                type="button"
                onClick={() => {
                  setKind("video");
                  setUnusedOnly(false);
                }}
                className={BTN}
                style={{ background: "var(--bg-elevated)", color: "var(--text)" }}
              >
                Show videos
              </button>
            </div>
          )}
        </div>
      )}

      <div className="mb-2 flex flex-wrap items-center gap-2">
        <KindSummary files={files} selected={kind} onSelect={setKind} />
        <label className="ml-auto inline-flex items-center gap-1.5 text-xs" style={{ color: "var(--text)" }}>
          <input type="checkbox" checked={unusedOnly} onChange={(e) => setUnusedOnly(e.target.checked)} />
          Unused only
        </label>
      </div>

      <FileList files={visible.slice(0, shown)} onDelete={onDelete} busy={busy} byKind={false} />
      {visible.length > shown && (
        <button
          type="button"
          onClick={() => setShown((n) => n + SHOWN_STEP)}
          className={`${BTN} mt-2 w-full justify-center`}
          style={{ background: "var(--bg-panel)", color: "var(--text)" }}
        >
          Show {Math.min(SHOWN_STEP, visible.length - shown)} more
        </button>
      )}
    </section>
  );
}
