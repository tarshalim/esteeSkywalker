// Putting photos, galleries, videos and maps into a story. Uploads go through
// lib/files.js fileToUrl, which stores photos without their metadata (GPS,
// camera, dates) and videos without their location. A photo's date and place
// are read from the original file first and kept on the photo (rounded to
// ~1 km, lib/mediaMeta.js), as the classic editor does.

import { extractPhotoMetadata } from "../../lib/exif";
import { fileToUrl } from "../../lib/files";
import { metaFromExtraction } from "../../lib/mediaMeta";
import { errorMessage } from "../../lib/errors";
import { findBlock, patchBlockTr, removeBlockTr } from "../../lib/story/editorCommands";

const uid = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`);

const isImage = (f) => f?.type?.startsWith("image/") || /\.(heic|heif)$/i.test(f?.name ?? "");
const isVideo = (f) => f?.type?.startsWith("video/") || /\.(mp4|m4v|mov|webm)$/i.test(f?.name ?? "");

/** Height/width of an image, read from its local preview; 0.66 if it can't be read. */
function measure(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth ? Math.round((img.naturalHeight / img.naturalWidth) * 1000) / 1000 : 0.66);
    img.onerror = () => resolve(0.66);
    img.src = url;
  });
}

const dispatch = (editor, tr) => tr && !editor.isDestroyed && editor.view.dispatch(tr);

/** Uploads one photo file; resolves to { url, aspect, mediaMeta, extracted }. */
async function uploadPhoto(file, preview) {
  const [extracted, aspect] = await Promise.all([extractPhotoMetadata(file).catch(() => null), measure(preview)]);
  const url = await fileToUrl(file);
  const mediaMeta = extracted ? { ...metaFromExtraction(extracted, "image"), src: url } : null;
  return { url, aspect, mediaMeta, extracted };
}

/**
 * Inserts one photo block per file at the cursor and uploads them. Each shows
 * its local preview with "Uploading…" until it's stored; a failed upload is
 * removed with a message. `onDetected(extracted)` gets each photo's metadata
 * (to fill an empty date or place), `onProgress(done, total)` the count.
 */
export async function insertPhotos(editor, files, { onError, onDetected, onProgress } = {}) {
  const images = [...(files ?? [])].filter(isImage);
  if (!images.length) return;
  const entries = images.map((file) => ({ file, id: uid(), preview: URL.createObjectURL(file) }));
  editor
    .chain()
    .focus()
    .insertContent(entries.map((e) => ({ type: "photo", attrs: { id: e.id, src: e.preview, alt: "", caption: "", size: "column", align: "center", aspect: 0.66, uploading: true } })))
    .run();
  let done = 0;
  onProgress?.(0, entries.length);
  await Promise.all(
    entries.map(async (e) => {
      try {
        const { url, aspect, mediaMeta, extracted } = await uploadPhoto(e.file, e.preview);
        dispatch(editor, patchBlockTr(editor.state, e.id, { src: url, aspect, mediaMeta, uploading: null }));
        if (extracted) onDetected?.(extracted);
      } catch (err) {
        dispatch(editor, removeBlockTr(editor.state, e.id));
        onError?.(`Couldn't upload ${e.file.name}: ${errorMessage(err)}`);
      } finally {
        URL.revokeObjectURL(e.preview);
        onProgress?.(++done, entries.length);
      }
    })
  );
}

/** Replaces a photo block's picture (keeping its size, caption and alt text). */
export async function replacePhoto(editor, id, file, { onError } = {}) {
  if (!isImage(file)) return;
  const preview = URL.createObjectURL(file);
  dispatch(editor, patchBlockTr(editor.state, id, { uploading: true }));
  try {
    const { url, aspect, mediaMeta } = await uploadPhoto(file, preview);
    dispatch(editor, patchBlockTr(editor.state, id, { src: url, aspect, mediaMeta, uploading: null }, { history: true }));
  } catch (err) {
    dispatch(editor, patchBlockTr(editor.state, id, { uploading: null }));
    onError?.(`Couldn't upload ${file.name}: ${errorMessage(err)}`);
  } finally {
    URL.revokeObjectURL(preview);
  }
}

const newCollage = (items) => ({
  version: 1,
  template: null,
  layout: { mode: "grid", columns: Math.min(Math.max(items.length, 1), 3), gap: 8, radius: 12, cellAspect: 0.75 },
  items,
});

/**
 * Adds photos to the gallery with `galleryId`, or inserts a new gallery at the
 * cursor when `galleryId` is null. Photos upload as above.
 */
export async function addGalleryPhotos(editor, galleryId, files, { onError, onDetected, onProgress } = {}) {
  const images = [...(files ?? [])].filter(isImage);
  if (!images.length) return;
  const entries = images.map((file) => ({ file, id: uid(), preview: URL.createObjectURL(file) }));
  const newItems = entries.map((e) => ({ id: e.id, src: e.preview, alt: "", caption: "", aspect: 1, span: { col: 1, row: 1 }, uploading: true }));
  let id = galleryId;
  if (id && findBlock(editor.state.doc, id)) {
    dispatch(editor, patchBlockTr(editor.state, id, (a) => ({ collage: { ...a.collage, items: [...(a.collage?.items ?? []), ...newItems] } }), { history: true }));
  } else {
    id = uid();
    editor.chain().focus().insertContent({ type: "gallery", attrs: { id, origin: "editor", collage: newCollage(newItems) } }).run();
  }
  const patchItem = (itemId, patch) =>
    dispatch(
      editor,
      patchBlockTr(editor.state, id, (a) => ({
        collage: { ...a.collage, items: (a.collage?.items ?? []).flatMap((it) => (it.id !== itemId ? [it] : patch === null ? [] : [{ ...it, ...patch }])) },
      }))
    );
  let done = 0;
  onProgress?.(0, entries.length);
  await Promise.all(
    entries.map(async (e) => {
      try {
        const { url, aspect, mediaMeta, extracted } = await uploadPhoto(e.file, e.preview);
        patchItem(e.id, { src: url, aspect: Math.round((1 / aspect) * 1000) / 1000, mediaMeta, uploading: null });
        if (extracted) onDetected?.(extracted);
      } catch (err) {
        patchItem(e.id, null);
        onError?.(`Couldn't upload ${e.file.name}: ${errorMessage(err)}`);
      } finally {
        URL.revokeObjectURL(e.preview);
        onProgress?.(++done, entries.length);
      }
    })
  );
}

/** Inserts a video block for a link (YouTube, Vimeo, Loom or a video file's address). */
export function insertVideoLink(editor, url) {
  editor.chain().focus().insertContent({ type: "video", attrs: { id: uid(), url, caption: "" } }).run();
}

/** Uploads a video file (its location is removed first, lib/files.js) into a new video block. */
export async function insertVideoFile(editor, file, { onError } = {}) {
  if (!isVideo(file)) return;
  const id = uid();
  editor.chain().focus().insertContent({ type: "video", attrs: { id, url: "", caption: "", uploading: true } }).run();
  try {
    const url = await fileToUrl(file);
    dispatch(editor, patchBlockTr(editor.state, id, { url, uploading: null }));
  } catch (err) {
    dispatch(editor, removeBlockTr(editor.state, id));
    onError?.(`Couldn't upload ${file.name}: ${errorMessage(err)}`);
  }
}

/** Inserts an empty map block; its place is chosen in the block. */
export function insertMap(editor) {
  editor.chain().focus().insertContent({ type: "map", attrs: { id: uid(), place: null, caption: "" } }).run();
}
