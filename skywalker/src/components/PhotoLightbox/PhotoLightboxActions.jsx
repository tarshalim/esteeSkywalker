import { useEffect, useState } from "react";
import { Download, ImageDown, Info, LoaderCircle } from "lucide-react";
import { canSaveToPhotos, downloadMedia, isSavable, saveToPhotos } from "../../lib/photoActions";

/**
 * The viewer's top-right icons: Save to Photos (phones: the system share
 * sheet), Download (the original file) and Info (toggles the details
 * panel). Keyed by photo in the parent, so status resets on every photo.
 */
export default function PhotoLightboxActions({ photo, infoOpen, onToggleInfo, infoId }) {
  const [busy, setBusy] = useState(null); // "download" | "save" | null
  const [status, setStatus] = useState("");
  const [showSave] = useState(canSaveToPhotos);
  const savable = isSavable(photo);

  // The status is a brief note over the photo, not a permanent row.
  useEffect(() => {
    if (!status) return undefined;
    const t = setTimeout(() => setStatus(""), 4000);
    return () => clearTimeout(t);
  }, [status]);

  const run = async (kind, action) => {
    setBusy(kind);
    setStatus("");
    try {
      setStatus((await action()) ?? "");
    } catch (err) {
      console.error(err);
      setStatus(kind === "save" ? "Couldn't open Save to Photos. Try Download instead." : "Couldn't download this file.");
    } finally {
      setBusy(null);
    }
  };

  const spinner = <LoaderCircle size={20} className="animate-spin" aria-hidden="true" />;

  return (
    <div className="photo-viewer-actions">
      {savable && showSave && (
        <button
          type="button"
          className="photo-viewer-icon photo-viewer-chrome"
          disabled={busy !== null}
          aria-label="Save to Photos"
          title="Save to Photos"
          onClick={() => run("save", async () => ((await saveToPhotos(photo)) ? "Shared. Pick “Save Image” to add it to Photos." : ""))}
        >
          {busy === "save" ? spinner : <ImageDown size={20} aria-hidden="true" />}
        </button>
      )}
      {savable && (
        <button
          type="button"
          className="photo-viewer-icon photo-viewer-chrome"
          disabled={busy !== null}
          aria-label="Download"
          title="Download"
          onClick={() =>
            run("download", async () => {
              await downloadMedia(photo);
              return "Download started.";
            })
          }
        >
          {busy === "download" ? spinner : <Download size={20} aria-hidden="true" />}
        </button>
      )}
      <button
        type="button"
        className={`photo-viewer-icon photo-viewer-chrome${infoOpen ? " is-active" : ""}`}
        onClick={onToggleInfo}
        aria-expanded={infoOpen}
        aria-controls={infoOpen ? infoId : undefined}
        aria-label="Info"
        title="Info"
      >
        <Info size={20} aria-hidden="true" />
      </button>
      <p className="photo-viewer-status" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
