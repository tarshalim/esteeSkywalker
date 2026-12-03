import { useEffect, useMemo, useState } from "react";
import { cameraSettingRows, storedInfoRows } from "../../lib/photoInfo";
import { readMediaExif } from "../../lib/photoActions";

/**
 * Details of one photo: what was stored at upload (date, time, place,
 * camera, size…), then camera settings read from the file's own EXIF,
 * fetched only once the panel is open.
 */
export default function PhotoInfoPanel({ photo, id }) {
  const stored = useMemo(() => storedInfoRows(photo), [photo]);
  // { url, rows } so a late answer for the previous photo is ignored.
  const [exif, setExif] = useState({ url: null, rows: [] });
  const loading = photo.type !== "video" && exif.url !== photo.url;

  // Keyed on the file, not the object: callers rebuild `photo` on re-render.
  const { url, type } = photo;
  useEffect(() => {
    let cancelled = false;
    readMediaExif({ url, type }).then((raw) => {
      if (!cancelled) setExif({ url, rows: cameraSettingRows(raw) });
    });
    return () => {
      cancelled = true;
    };
  }, [url, type]);

  const rows = [...stored, ...(loading ? [] : exif.rows)];

  return (
    <section id={id} className="photo-lightbox-info" aria-label="Photo details">
      {rows.length > 0 ? (
        <dl>
          {rows.map((row) => (
            <div key={row.label} className="photo-lightbox-info-row">
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        !loading && <p className="photo-lightbox-info-empty">No details saved for this photo.</p>
      )}
      {loading && <p className="photo-lightbox-info-empty">Reading camera settings…</p>}
    </section>
  );
}
