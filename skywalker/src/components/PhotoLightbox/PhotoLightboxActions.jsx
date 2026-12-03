import { useState } from "react";
import { Download, ImageDown, Info, LoaderCircle } from "lucide-react";
import { canSaveToPhotos, downloadMedia, isSavable, saveToPhotos } from "../../lib/photoActions";

/**
 * The viewer's action bar: Info (toggles the details panel), Download (the
 * original file), and on phones Save to Photos (the system share sheet).
 * Keyed by photo in the parent, so status resets on every photo.
 */
export default function PhotoLightboxActions({ photo, infoOpen, onToggleInfo, infoId }) {
  const [busy, setBusy] = useState(null); // "download" | "save" | null
  const [status, setStatus] = useState("");
  const [showSave] = useState(canSaveToPhotos);
  const savable = isSavable(photo);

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

  const spinner = <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />;

  return (
    <div className="photo-lightbox-actions">
      <button
        type="button"
        className={`photo-lightbox-action${infoOpen ? " is-active" : ""}`}
        onClick={onToggleInfo}
        aria-expanded={infoOpen}
        aria-controls={infoId}
      >
        <Info size={16} aria-hidden="true" />
        Info
      </button>
      {savable && (
        <button
          type="button"
          className="photo-lightbox-action"
          disabled={busy !== null}
          onClick={() =>
            run("download", async () => {
              await downloadMedia(photo);
              return "Download started.";
            })
          }
        >
          {busy === "download" ? spinner : <Download size={16} aria-hidden="true" />}
          Download
        </button>
      )}
      {savable && showSave && (
        <button
          type="button"
          className="photo-lightbox-action"
          disabled={busy !== null}
          onClick={() => run("save", async () => ((await saveToPhotos(photo)) ? "Shared. Pick “Save Image” to add it to Photos." : ""))}
        >
          {busy === "save" ? spinner : <ImageDown size={16} aria-hidden="true" />}
          Save to Photos
        </button>
      )}
      <p className="photo-lightbox-status" role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
}
