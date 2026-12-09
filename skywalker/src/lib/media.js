import { detailsShownFor } from "./photoDetails";
import { BLOCK_KIND, isEmbedUrl, toEmbedUrl } from "./blocks";
import { parseSpotifyItem, parseYouTubeId, spotifyEmbedUrl, youTubeEmbedUrl } from "./mediaUrl";
import { hasTrim, readTrim } from "./mediaTrim";
import { formatDate } from "./dateFilters";
import { photoArea } from "./photoPlace";

// Stock cover older posts were published with when none was picked. New posts
// keep an empty cover instead; this is only kept to recognise the legacy value.
const PLACEHOLDER_COVER = "https://picsum.photos/seed/new-post/1600/900";

/** A post's own cover image URL, or "" when it has none (legacy stock placeholder included). */
export function realCover(url) {
  return url && url !== PLACEHOLDER_COVER ? url : "";
}

const DIRECT_VIDEO = /^data:video\/|\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i;
const TRIMMABLE_SPOTIFY_KINDS = new Set(["track", "episode"]);

export function isDirectVideo(url) {
  return DIRECT_VIDEO.test(url ?? "");
}

/**
 * iOS Safari won't paint a frame for `preload="metadata"` until playback
 * starts; a media fragment makes it decode the first frame as a poster.
 */
export function withFirstFramePoster(src) {
  return src && !src.startsWith("data:") && !src.includes("#") ? `${src}#t=0.001` : src;
}

/** True when a canvas video can be held to a start/end time: uploads, direct files and YouTube (not Vimeo/Loom). */
export function canTrimVideo(url) {
  return Boolean(url) && (isDirectVideo(url) || Boolean(parseYouTubeId(url)) || !isEmbedUrl(toEmbedUrl(url)));
}

/** Poster image for a video, when one can be derived (YouTube only). */
export function videoPoster(url) {
  const id = parseYouTubeId(url, { allowBareId: false });
  return id ? `https://img.youtube.com/vi/${id}/hqdefault.jpg` : null;
}

/** Embeddable player URL for a canvas audio element's Spotify/YouTube link, else "". */
export function audioEmbedSrc(element) {
  if (element.sourceType === "youtube") {
    const id = parseYouTubeId(element.src);
    return id ? `${youTubeEmbedUrl(id)}?autoplay=0` : "";
  }
  if (element.sourceType === "spotify") {
    const item = parseSpotifyItem(element.src);
    return item ? spotifyEmbedUrl(item) : "";
  }
  return "";
}

/** True when a canvas audio element's link can be limited to a start/end time (not Spotify albums/playlists). */
export function canTrimAudioSource(sourceType, src) {
  if (sourceType === "spotify") return TRIMMABLE_SPOTIFY_KINDS.has(parseSpotifyItem(src)?.kind);
  if (sourceType === "youtube") return Boolean(parseYouTubeId(src));
  return Boolean(sourceType);
}

/**
 * Engine-ready music object for a trimmed YouTube/Spotify canvas audio element,
 * for <TrimmedEmbed>; null when it isn't trimmed (a plain iframe will do).
 */
export function trimmedAudioEmbed(element) {
  if (!hasTrim(readTrim(element)) || !canTrimAudioSource(element.sourceType, element.src)) return null;
  const trim = { startSec: element.startSec, endSec: element.endSec, loop: element.loop ?? false };
  if (element.sourceType === "youtube") return { type: "youtube", id: parseYouTubeId(element.src), ...trim };
  if (element.sourceType === "spotify") {
    const { kind, id } = parseSpotifyItem(element.src);
    return { type: "spotify", id, uri: `spotify:${kind}:${id}`, ...trim };
  }
  return null;
}

/**
 * What a grid tile says to a screen reader, now that tiles have no caption:
 * "Open photo from Kyoto, 23 Apr 2025".
 */
export function openMediaLabel(item) {
  const kind = item.type === "video" ? "video" : "photo";
  const date = item.timestamp ? formatDate(item.timestamp, "short") : "";
  const place = photoArea(item);
  return [`Open ${kind}${place ? ` from ${place}` : ""}`, date].filter(Boolean).join(", ");
}

function blogMediaBase(blog) {
  return {
    blogId: blog.id,
    // Embedded media is "blog-attached" and inherits the post's place in the hierarchy.
    tripId: blog.tripId ?? null,
    pinId: blog.pinId ?? null,
    tags: blog.tags ?? [],
    // Area-level only (lib/photoPlace), never the waypoint name.
    city: blog.city ?? "",
    locationName: blog.city || blog.countryName || "",
    placeLevel: "area",
    countryCode: blog.countryCode ?? "",
    countryName: blog.countryName ?? "",
    continent: blog.continent ?? "",
    timestamp: blog.postDate ?? blog.date,
    lat: blog.location?.lat ?? null,
    lng: blog.location?.lng ?? null,
  };
}

/**
 * Flattens uploads + every image/video embedded in published posts into one
 * normalized media list: { id, type: "image"|"video", url, thumbUrl, ...geo/date }.
 * Text blocks, titles and excerpts are never carried over, so the Gallery
 * can't accidentally render post content. Duplicate URLs (e.g. a photo that's
 * also a post's cover) collapse to the first occurrence — uploads win.
 */
export function collectMedia(photos, blogs) {
  const items = photos.map((p) => ({
    ...p,
    type: p.type ?? "image",
    thumbUrl: p.thumbUrl || p.url,
    // Camera and time, when the database allowed them (lib/photoDetails).
    details: detailsShownFor({ galleryItemId: p.id }, p),
  }));

  for (const blog of blogs) {
    if (blog.status !== "published") continue;
    const base = blogMediaBase(blog);
    if (realCover(blog.coverImage)) {
      items.push({ ...base, id: `${blog.id}:cover`, type: "image", url: blog.coverImage, thumbUrl: blog.coverImage });
    }
    for (const block of blog.blocks ?? []) {
      if (block.kind === BLOCK_KIND.IMAGE && block.src) {
        items.push({ ...base, id: `${blog.id}:${block.id}`, type: "image", url: block.src, thumbUrl: block.src });
      } else if (block.kind === BLOCK_KIND.VIDEO && block.url) {
        items.push({ ...base, id: `${blog.id}:${block.id}`, type: "video", url: block.url, thumbUrl: videoPoster(block.url) });
      }
    }
  }

  const seen = new Set();
  return items.filter((item) => {
    if (!item.url || seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  });
}
