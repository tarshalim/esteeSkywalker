import { describe, expect, it } from "vitest";
import { canvasToBlocks } from "../canvasConvert";
import { BUILT_IN_TEMPLATES } from "../templates";
import { checkConversion, groupChanges } from "./conversionChecks";
import { convertCanvas } from "./convertStory";
import { postMediaPoints, postPhotoSources, storyToBlocks } from "./storyMedia";

const U = (name) => `https://example.supabase.co/storage/v1/object/public/media/${name}.jpg`;
const meta = (name, lat, lng) => ({ src: U(name), mediaType: "image", lat, lng, dateTaken: "2026-12-07", dateSource: "exif" });

// Shaped like the published "Gearing for our trekking trip": text, a photo
// pair, text, a wide photo, text, a pair; photos carry rounded GPS.
function trekPost(extra = {}) {
  const elements = [
    { id: "i1", kind: "image", src: U("i1"), x: 391, y: 294, width: 350, height: 207, mediaMeta: meta("i1", 27.71, 85.31) },
    { id: "i2", kind: "image", src: U("i2"), x: 32, y: 1569, width: 383, height: 500, mediaMeta: meta("i2", 27.7, 85.3) },
    { id: "i3", kind: "image", src: U("i3"), x: 443, y: 1593, width: 320, height: 220, mediaMeta: meta("i3", 27.7, 85.3) },
    { id: "i4", kind: "image", src: U("i4"), x: 17, y: 299, width: 344, height: 230, mediaMeta: meta("i4", 27.7, 85.3) },
    { id: "t1", kind: "text", html: "We went to the Nepal Tourism Service Center…", x: 17, y: 193, width: 782, height: 93, fontSize: 18, fontFamily: "sans", color: "#1e293b" },
    { id: "t2", kind: "text", html: "Salleri &gt; Lukla &gt; Namche<div>Shopping for gear</div>", x: 21, y: 1292, width: 745, height: 245, fontSize: 18, fontFamily: "sans", color: "#1e293b" },
    { id: "i5", kind: "image", src: U("i5"), x: 18, y: 677, width: 757, height: 573, mediaMeta: meta("i5", 27.7, 85.3) },
    { id: "t3", kind: "text", html: "Applied a 90 day visa &amp; more", x: 21, y: 564, width: 780, height: 114, fontSize: 18, fontFamily: "sans", color: "#1e293b" },
  ].map((el, i) => ({ rotation: 0, zIndex: i + 1, ...el }));
  const canvas = { version: 2, size: { width: 794, height: 1123 }, theme: { paper: { style: "clean", color: "#ffffff" } }, elements };
  return {
    id: "gearing",
    status: "published",
    title: "Gearing for our trekking trip",
    startDate: "2026-12-07",
    city: "Kathmandu",
    countryName: "Nepal",
    location: { name: "Kathmandu", lat: 27.71, lng: 85.32 },
    coverImage: U("cover"),
    canvas,
    blocks: canvasToBlocks(canvas),
    ...extra,
  };
}

describe("checkConversion", () => {
  it("passes every check for a typical published story", () => {
    const blog = trekPost();
    const result = checkConversion(blog, convertCanvas(blog.canvas));
    expect(result.checks.filter((c) => !c.ok)).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("fails when a piece with comments would lose its id", () => {
    const blog = trekPost();
    const conversion = convertCanvas(blog.canvas);
    conversion.story = { ...conversion.story, doc: { ...conversion.story.doc, content: conversion.story.doc.content.filter((b) => b.attrs.id !== "t3") } };
    const result = checkConversion(blog, conversion, { threadIds: ["t3"] });
    expect(result.checks.find((c) => c.key === "comments")).toMatchObject({ ok: false });
    expect(result.checks.find((c) => c.key === "words").ok).toBe(false);
  });

  it("fails the Gallery check when a photo goes missing", () => {
    const blog = trekPost();
    const conversion = convertCanvas(blog.canvas);
    conversion.story = { ...conversion.story, doc: { ...conversion.story.doc, content: conversion.story.doc.content.filter((b) => b.attrs.id !== "i5") } };
    const result = checkConversion(blog, conversion);
    expect(result.checks.find((c) => c.key === "gallery").ok).toBe(false);
    expect(result.checks.find((c) => c.key === "photoMap").ok).toBe(false);
  });

  it.each(BUILT_IN_TEMPLATES.map((t) => [t.id, t]))("converts built-in template %s keeping ids, words and layer order", (_id, tpl) => {
    const record = { id: tpl.id, status: "published", canvas: tpl.canvas, blocks: canvasToBlocks(tpl.canvas) };
    const result = checkConversion(record, convertCanvas(tpl.canvas));
    expect(result.checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.detail}`)).toEqual([]);
  });
});

describe("storyMedia", () => {
  it("derives the same Gallery block ids as the classic canvas", () => {
    const blog = trekPost();
    const { story } = convertCanvas(blog.canvas);
    const ids = (blocks) => blocks.filter((b) => b.kind === "image").map((b) => b.id).sort();
    expect(ids(storyToBlocks(story))).toEqual(ids(blog.blocks));
  });

  it("reads photos and GPS points from the story when there is one", () => {
    const blog = trekPost();
    const { story } = convertCanvas(blog.canvas);
    const converted = { ...blog, story, blocks: storyToBlocks(story), canvas: { elements: [] } };
    expect(postPhotoSources(converted).filter((p) => p.meta).map((p) => p.src).sort()).toEqual(["i1", "i2", "i3", "i4", "i5"].map(U).sort());
    expect(postMediaPoints(converted)).toHaveLength(5);
  });

  it("reads the classic canvas exactly as before when there is no story", () => {
    const blog = trekPost();
    expect(postMediaPoints(blog)).toHaveLength(5);
    expect(postPhotoSources(blog)[0]).toEqual({ src: U("cover"), meta: null });
  });
});

describe("groupChanges", () => {
  it("groups by wording, lost first", () => {
    const grouped = groupChanges([
      { severity: "info", text: "Kept", ids: ["a"] },
      { severity: "lost", text: "Gone", ids: ["b"] },
      { severity: "info", text: "Kept", ids: ["c"] },
    ]);
    expect(grouped).toEqual([
      { severity: "lost", text: "Gone", count: 1, ids: ["b"] },
      { severity: "info", text: "Kept", count: 2, ids: ["a", "c"] },
    ]);
  });
});
