import { ReactNodeViewRenderer } from "@tiptap/react";
import { Audio, Gallery, HighlightBox, MapBlock, Photo, Section, Video } from "../../lib/story/editorSchema";
import { AudioView, GalleryView, MapView, PhotoView, VideoView } from "./mediaViews";
import ContainerView from "./ContainerView";

/** The media nodes with their editor views (same schema); `views` lets later steps swap in richer ones. */
export function mediaNodeViews(views = {}) {
  const pick = (name, fallback) => ReactNodeViewRenderer(views[name] ?? fallback);
  return [
    Photo.extend({ addNodeView: () => pick("photo", PhotoView) }),
    Gallery.extend({ addNodeView: () => pick("gallery", GalleryView) }),
    Video.extend({ addNodeView: () => pick("video", VideoView) }),
    Audio.extend({ addNodeView: () => pick("audio", AudioView) }),
    MapBlock.extend({ addNodeView: () => pick("map", MapView) }),
  ];
}

/** Sections and highlight boxes with their editor view (background, shape, move, duplicate, unwrap). */
export function containerNodeViews() {
  return [Section.extend({ addNodeView: () => ReactNodeViewRenderer(ContainerView) }), HighlightBox.extend({ addNodeView: () => ReactNodeViewRenderer(ContainerView) })];
}
