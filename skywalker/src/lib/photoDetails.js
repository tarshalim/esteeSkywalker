import { supabase } from "./supabase";

// Full photo details: camera, time taken and file size. The database keeps
// them in `photo_details` (migration 20261209010000_photo_details.sql) and
// lets visitors read a photo's row only once its trip has ended; admins
// always. Whatever it returns is merged back into the stories and gallery
// photos as they load, so the editor and the viewer read them as before.
//
// The viewer shows camera and time only for photos the database returned
// here (detailsShownFor), never from what a row may still carry from before
// the migration, so nothing shows early.

export const PRIVATE_DETAIL_FIELDS = ["camera", "timeTaken", "fileSize"];

// Keys of photos whose details came from photo_details: "blog:<id>:<src>" or
// "gallery:<id>". Held in memory only, never saved with a story.
const shown = new Set();
const blogKey = (blogId, src) => `blog:${blogId}:${src ?? ""}`;
const galleryKey = (id) => `gallery:${id}`;

/**
 * Every details row this visitor may read; [] without Supabase, or when the
 * table isn't there yet (the migration hasn't been run) or can't be read.
 * @returns {Promise<{ blog_id: ?string, gallery_item_id: ?string, src: string, details: object }[]>}
 */
export async function fetchPhotoDetails() {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase.from("photo_details").select("blog_id, gallery_item_id, src, details");
    if (error) return [];
    return data ?? [];
  } catch {
    return [];
  }
}

const pickDetails = (details) =>
  Object.fromEntries(PRIVATE_DETAIL_FIELDS.filter((k) => details?.[k] != null).map((k) => [k, details[k]]));

/** A story with its allowed details merged into each photo's mediaMeta. */
export function mergeBlogDetails(blog, rows) {
  const elements = blog?.canvas?.elements;
  if (!Array.isArray(elements)) return blog;
  const bySrc = new Map(rows.filter((r) => r.blog_id === blog.id).map((r) => [r.src ?? "", pickDetails(r.details)]));
  if (bySrc.size === 0) return blog;
  return {
    ...blog,
    canvas: {
      ...blog.canvas,
      elements: elements.map((el) => {
        const meta = el?.mediaMeta;
        const details = meta && bySrc.get(meta.src ?? "");
        if (!details) return el;
        shown.add(blogKey(blog.id, meta.src));
        return { ...el, mediaMeta: { ...meta, ...details } };
      }),
    },
  };
}

/** A gallery photo with its allowed details merged in. */
export function mergeGalleryDetails(item, rows) {
  const row = rows.find((r) => r.gallery_item_id === item.id);
  if (!row) return item;
  shown.add(galleryKey(item.id));
  return { ...item, ...pickDetails(row.details) };
}

/**
 * The camera and time the viewer may show for a photo, or null: only for
 * photos whose details the database returned (see the top of this file).
 * @param {{ blogId?: string, src?: string } | { galleryItemId: string }} who
 * @param {{ camera?: ?string, timeTaken?: ?string }} source - mediaMeta or a gallery photo
 */
export function detailsShownFor(who, source) {
  const key = who.galleryItemId ? galleryKey(who.galleryItemId) : blogKey(who.blogId, who.src);
  if (!shown.has(key) || !source) return null;
  const out = {};
  if (source.camera) out.camera = source.camera;
  if (source.timeTaken) out.timeTaken = source.timeTaken;
  return Object.keys(out).length ? out : null;
}
