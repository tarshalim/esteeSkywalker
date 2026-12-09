import { Fragment, useEffect, useRef, useState } from "react";
import { backgroundToStyle } from "../../lib/story/backgrounds";
import { CONTENT_BY_KIND } from "../Editor/Canvas/elementRegistry";
import MediaFill from "../Editor/Canvas/elements/MediaFill";
import AudioElementContent from "../Editor/Canvas/elements/AudioElementContent";
import StoryMap from "./StoryMap";
import { filledView, packGrid, masonryColumns, backgroundCss } from "../../lib/collage";
import { findFont } from "../../lib/canvasFonts";
import { storyPageStyle } from "../../lib/story/pageStyle";
import { hiddenOnPhones } from "../../lib/story/decorations";
import "./StoryView.css";

// Read-only rendering of a story (lib/story/storyFormat.js): the reading
// page, the editor's Preview and the conversion report all use it. It never
// injects HTML: every node is rendered from the stored structure, and links
// are limited to web and email addresses.

const SAFE_HREF = /^(https?:|mailto:)/i;

function Inline({ content }) {
  return (content ?? []).map((node, i) => {
    if (node.type === "hardBreak") return <br key={i} />;
    if (node.type !== "text") return null;
    let out = node.text;
    for (const mark of node.marks ?? []) {
      if (mark.type === "bold") out = <strong>{out}</strong>;
      else if (mark.type === "italic") out = <em>{out}</em>;
      else if (mark.type === "underline") out = <u>{out}</u>;
      else if (mark.type === "link" && SAFE_HREF.test(mark.attrs?.href ?? ""))
        out = (
          <a href={mark.attrs.href} target="_blank" rel="noopener noreferrer nofollow">
            {out}
          </a>
        );
    }
    return <Fragment key={i}>{out}</Fragment>;
  });
}

/** True once the element nears the screen (background photos load then). */
function useNearScreen(ref, enabled) {
  const [near, setNear] = useState(!enabled);
  useEffect(() => {
    if (near || !ref.current) return undefined;
    if (typeof IntersectionObserver === "undefined") return setNear(true);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "50% 0px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near, ref]);
  return near;
}

/** Background style and ink for a section or highlight box; a background photo waits until it's near the screen. */
function useSurface(ref, background) {
  const near = useNearScreen(ref, Boolean(background?.image));
  const { style, ink } = backgroundToStyle(background, { imageReady: near });
  return { style: ink ? { ...style, color: ink, "--story-ink": ink } : style };
}

function SectionBlock({ node, ctx, decos }) {
  const ref = useRef(null);
  const a = node.attrs ?? {};
  const { style } = useSurface(ref, a.background);
  return (
    <section ref={ref} className="story-section story-anchor" data-section-id={a.id} style={style}>
      <div className="story-section-inner">
        <Blocks nodes={node.content} ctx={ctx} />
      </div>
      <Decorations list={decos} anchorType="section" />
    </section>
  );
}

function HighlightBlock({ node, ctx }) {
  const ref = useRef(null);
  const a = node.attrs ?? {};
  const { style } = useSurface(ref, a.background);
  return (
    <div
      ref={ref}
      className={`story-highlight story-shape-${a.shape ?? "rounded"} story-pad-${a.padding ?? "md"}`}
      style={{ ...style, ...(a.border ? { border: `2px solid ${a.border}` } : null) }}
    >
      <Blocks nodes={node.content} ctx={ctx} />
    </div>
  );
}

/** One decoration, placed on its anchor's box by fractions of that box. */
function Decoration({ deco, index, behindCount, anchorType, anchorAspect }) {
  const Content = CONTENT_BY_KIND[deco.element?.kind];
  if (!Content) return null;
  // Inside the anchor's own stacking context: "behind" ones under the
  // content (negative z), "front" ones over it, each in its layer order.
  const zIndex = deco.plane === "behind" ? -(behindCount - index) : index + 1;
  return (
    <div
      className={`story-deco${hiddenOnPhones(deco, anchorType, anchorAspect) ? " story-deco--phone-hidden" : ""}`}
      aria-hidden="true"
      data-deco-id={deco.id}
      style={{
        left: `${deco.x * 100}%`,
        top: `${deco.y * 100}%`,
        width: `${deco.w * 100}%`,
        aspectRatio: `${1} / ${Math.max(0.01, deco.aspect)}`,
        transform: deco.rotation ? `rotate(${deco.rotation}deg)` : undefined,
        zIndex,
        mixBlendMode: deco.element.blend ? "multiply" : undefined,
      }}
    >
      <Content element={{ ...deco.element, id: deco.id }} editable={false} zoom={1} />
    </div>
  );
}

/** `anchorType`/`anchorAspect` describe the block they sit on, for the phone rule (lib/story/decorations.js). */
function Decorations({ list, anchorType = null, anchorAspect = null }) {
  if (!list?.length) return null;
  const behind = list.filter((d) => d.plane === "behind");
  const front = list.filter((d) => d.plane !== "behind");
  const shared = { anchorType, anchorAspect };
  return (
    <>
      {behind.map((d, i) => (
        <Decoration key={d.id} deco={d} index={i} behindCount={behind.length} {...shared} />
      ))}
      {front.map((d, i) => (
        <Decoration key={d.id} deco={d} index={i} behindCount={0} {...shared} />
      ))}
    </>
  );
}

function EmptySlot({ label }) {
  return <div className="story-empty-slot">{label}</div>;
}

function Photo({ attrs, decos, showEmpty }) {
  if (!attrs.src && !showEmpty) return null;
  return (
    <figure className={`story-photo story-size-${attrs.size ?? "column"} story-align-${attrs.align ?? "center"}${attrs.frame === "print" ? " story-photo-print" : ""}`}>
      <div className="story-anchor" style={{ aspectRatio: `1 / ${attrs.aspect || 0.66}` }}>
        {attrs.src ? <img src={attrs.src} alt={attrs.alt ?? ""} loading="lazy" decoding="async" /> : <EmptySlot label="Photo slot" />}
        <Decorations list={decos} anchorType="photo" anchorAspect={attrs.aspect || 0.66} />
      </div>
      {attrs.caption && <figcaption>{attrs.caption}</figcaption>}
    </figure>
  );
}

function Gallery({ attrs, decosByItem, decos, showEmpty, ctx }) {
  const collage = showEmpty ? attrs.collage : filledView(attrs.collage);
  if (!collage?.items?.length) return null;
  const { mode, columns, gap = 8, radius = 12, cellAspect = 0.75 } = collage.layout ?? {};
  const tile = (item) => (
    <div key={item.id} className="story-gallery-tile story-anchor" data-section-id={item.id} style={{ borderRadius: radius }}>
      {item.src ? <img src={item.src} alt={item.alt ?? ""} loading="lazy" decoding="async" style={{ borderRadius: radius }} /> : <EmptySlot label="Photo slot" />}
      <Decorations list={decosByItem.get(item.id)} anchorType="photo" anchorAspect={cellAspect} />
      <CommentAnchors ctx={ctx} id={item.id} kind="image" />
    </div>
  );
  const background = collage.background ? { background: backgroundCss(collage.background), padding: gap } : {};
  if (mode === "masonry") {
    return (
      <div className="story-gallery story-anchor" style={{ ...background, display: "flex", gap }}>
        {masonryColumns(collage.items, columns).map((col, c) => (
          <div key={c} style={{ flex: 1, display: "flex", flexDirection: "column", gap }}>
            {col.tiles.map(({ item }) => (
              <div key={item.id} style={{ aspectRatio: `${item.aspect || 1}` }}>
                {tile(item)}
              </div>
            ))}
          </div>
        ))}
        <Decorations list={decos} anchorType="gallery" />
      </div>
    );
  }
  const { cells, rows } = packGrid(collage.items, columns);
  return (
    <div
      className="story-gallery story-anchor"
      style={{
        ...background,
        display: "grid",
        gap,
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
        aspectRatio: `${columns} / ${rows * cellAspect}`,
      }}
    >
      {cells.map((cell) => (
        <div key={collage.items[cell.index].id} style={{ gridColumn: `${cell.col + 1} / span ${cell.w}`, gridRow: `${cell.row + 1} / span ${cell.h}`, minHeight: 0 }}>
          {tile(collage.items[cell.index])}
        </div>
      ))}
      <Decorations list={decos} anchorType="gallery" />
    </div>
  );
}

function Blocks({ nodes, ctx }) {
  return (nodes ?? []).map((node, i) => <Block key={node.attrs?.id ?? i} node={node} ctx={ctx} />);
}

// The classic piece kind each block stands for, so comment labels ("this
// passage", "this photo") read the same as on the classic page.
const COMMENT_KIND = {
  paragraph: "text",
  heading: "text",
  blockquote: "text",
  bulletList: "text",
  orderedList: "text",
  photo: "image",
  video: "video",
  audio: "audio",
  highlightBox: "note",
};

/** Comment widgets for a block: its own, then any ids it took over (a merged caption), stacked. */
function CommentAnchors({ ctx, id, kind, aliasIds }) {
  if (!ctx.renderAnchor || ctx.noAnchor || !id || !kind) return null;
  // Blocks saved from the editor store missing attributes as null.
  const anchors = [ctx.renderAnchor({ id, kind }), ...(aliasIds ?? []).map((alias) => ctx.renderAnchor({ id: alias, kind: "text", alias: true }))];
  return anchors.map((anchor, i) =>
    anchor ? (
      <div key={i} className="story-comment-anchor" style={i ? { top: `${i * 2.5}rem` } : undefined}>
        {anchor}
      </div>
    ) : null
  );
}

function Block({ node, ctx }) {
  const a = node.attrs ?? {};
  const decos = ctx.decosByAnchor.get(a.id);
  const anchors = <CommentAnchors ctx={ctx} id={a.id} kind={COMMENT_KIND[node.type]} aliasIds={a.aliasIds} />;
  // A quote's or list's own paragraphs share its one comment widget.
  const inner = node.type === "blockquote" || node.type === "bulletList" || node.type === "orderedList" ? { ...ctx, noAnchor: true } : ctx;
  const wrap = (children, className = "") => (
    <div className={`story-block story-anchor ${className}`} data-section-id={ctx.noAnchor ? undefined : a.id}>
      {children}
      <Decorations list={decos} anchorType={node.type} />
      {anchors}
    </div>
  );
  const align = a.textAlign ? { textAlign: a.textAlign } : undefined;

  switch (node.type) {
    case "paragraph":
      return wrap(
        <p style={align}>
          <Inline content={node.content} />
        </p>
      );
    case "heading": {
      const Tag = `h${Math.min(4, (a.level ?? 1) + 1)}`;
      return wrap(
        <Tag className={`story-h${a.level ?? 1}`} style={{ ...align, fontFamily: a.font ? findFont(a.font).family : undefined }}>
          <Inline content={node.content} />
        </Tag>
      );
    }
    case "blockquote":
      return wrap(
        <blockquote>
          <Blocks nodes={node.content} ctx={inner} />
        </blockquote>
      );
    case "bulletList":
    case "orderedList": {
      const List = node.type === "bulletList" ? "ul" : "ol";
      return wrap(
        <List>
          {(node.content ?? []).map((item, i) => (
            <li key={i}>
              <Blocks nodes={item.content} ctx={inner} />
            </li>
          ))}
        </List>
      );
    }
    case "horizontalRule":
      return wrap(<hr />);
    case "photo":
      if (!a.src && !ctx.showEmpty) return null;
      return (
        <div className="story-block" data-section-id={a.id}>
          <Photo attrs={a} decos={decos} showEmpty={ctx.showEmpty} />
          {anchors}
        </div>
      );
    case "gallery":
      // Each photo of a gallery is its own comment section, like the photos it was made from.
      return (
        <div className="story-block">
          <Gallery attrs={a} decos={decos} decosByItem={ctx.decosByItem} showEmpty={ctx.showEmpty} ctx={ctx} />
        </div>
      );
    case "video":
      if (!a.url) return ctx.showEmpty ? wrap(<EmptySlot label="Video slot" />) : null;
      return wrap(
        <figure className="story-video">
          <div className="story-video-frame">
            <MediaFill src={a.url} type="video" editable={false} trim={a} />
          </div>
          {a.caption && <figcaption>{a.caption}</figcaption>}
        </figure>
      );
    case "map":
      if (!a.place) return ctx.showEmpty ? wrap(<EmptySlot label="Map: no place chosen" />) : null;
      return wrap(
        <figure className="story-map-figure">
          <StoryMap place={a.place} />
          {a.caption && <figcaption>{a.caption}</figcaption>}
        </figure>
      );
    case "audio":
      return wrap(
        <div className="story-audio" style={{ height: a.element?.height ?? 120, maxWidth: a.element?.width ?? 360 }}>
          <AudioElementContent element={{ ...a.element, id: a.id }} editable={false} />
        </div>
      );
    case "section":
      return <SectionBlock node={node} ctx={ctx} decos={decos} />;
    case "highlightBox":
      return wrap(<HighlightBlock node={node} ctx={ctx} />);
    default:
      return null;
  }
}

/**
 * @param {{ story: object, renderAnchor?: (block: {id, kind, alias?}) => any, showEmpty?: boolean, className?: string }} props
 *   `renderAnchor` adds a widget (comments) to a block or gallery photo; `kind` is the classic
 *   piece kind it stands for, and `alias` marks an id the block took over (a merged caption).
 *   `showEmpty` shows open photo slots (previews).
 */
export default function StoryView({ story, renderAnchor = null, showEmpty = false, bare = false, className = "" }) {
  const decosByAnchor = new Map();
  const decosByItem = new Map();
  for (const deco of story?.decorations ?? []) {
    const map = deco.item ? decosByItem : decosByAnchor;
    const key = deco.item ?? deco.anchor;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(deco);
  }
  // `bare`: the page around it already paints the story's page (the reading page fills the screen with it).
  const { style } = storyPageStyle(story?.page);
  return (
    <div className={`story-view${bare ? " story-view--bare" : ""} ${className}`} style={bare ? undefined : style}>
      <div className="story-column">
        <Blocks nodes={story?.doc?.content} ctx={{ decosByAnchor, decosByItem, renderAnchor, showEmpty }} />
      </div>
    </div>
  );
}
