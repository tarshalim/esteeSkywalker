import { describe, expect, it } from "vitest";
import { blogPreview } from "../blogPreview";
import { draftChecklist } from "../blogTaxonomy";
import { canvasToBlocks } from "../canvasConvert";
import { collectMedia } from "../media";
import { sitePhotoPoints } from "../sitePhotos";
import { convertedRecord } from "./conversionChecks";
import { convertCanvas } from "./convertStory";

// Everything that reads a post's content gives the same answer for a post
// saved in the story format as for its classic original.

const U = (name) => `https://example.supabase.co/storage/v1/object/public/media/${name}.jpg`;
const el = (over) => ({ rotation: 0, zIndex: 1, fontSize: 18, fontFamily: "sans", ...over });
const canvas = {
  version: 2,
  size: { width: 794, height: 1123 },
  theme: { paper: { style: "clean", color: "#ffffff" } },
  elements: [
    el({ id: "t", kind: "text", html: "Morning at the lake<div>Then the pass</div>", x: 64, y: 40, width: 660, height: 80 }),
    el({ id: "a", kind: "image", src: U("a"), x: 20, y: 160, width: 360, height: 240, mediaMeta: { src: U("a"), lat: 27.7, lng: 85.3, dateTaken: "2026-12-07" } }),
    el({ id: "b", kind: "image", src: U("b"), x: 410, y: 160, width: 360, height: 240 }),
    el({ id: "stamp", kind: "decor", decorId: "stamp-postage", html: "Par avion", x: 600, y: 20, width: 130, height: 160, zIndex: 9 }),
  ],
};
const classic = { id: "lake", title: "Lake", status: "published", startDate: "2026-12-07", location: { name: "Gokyo", lat: 27.95, lng: 86.69 }, canvas, blocks: canvasToBlocks(canvas) };
const converted = convertedRecord(classic, convertCanvas(canvas).story);

describe("readers of a story-format post", () => {
  it("card preview: same opening text and thumbnail, no stamp lettering", () => {
    expect(blogPreview(converted)).toEqual(blogPreview(classic));
    expect(blogPreview(converted).text).not.toContain("Par avion");
  });

  it("draft checklist: has story content", () => {
    expect(draftChecklist(converted).find((c) => c.label === "Story content").done).toBe(true);
    const empty = { ...converted, story: { ...converted.story, doc: { type: "doc", content: [] } } };
    expect(draftChecklist(empty).find((c) => c.label === "Story content").done).toBe(false);
  });

  it("photo map and Gallery: same points and items", () => {
    const key = (p) => `${p.imageUrl}|${p.lat}|${p.lng}|${p.takenAt}`;
    expect(sitePhotoPoints({ blogs: [converted] }).map(key).sort()).toEqual(sitePhotoPoints({ blogs: [classic] }).map(key).sort());
    expect(collectMedia([], [converted]).map((m) => m.id).sort()).toEqual(collectMedia([], [classic]).map((m) => m.id).sort());
  });

  it("reads the story, not the classic canvas kept as its backup", () => {
    const edited = { ...converted, story: { ...converted.story, doc: { type: "doc", content: [{ type: "paragraph", attrs: { id: "new" }, content: [{ type: "text", text: "Rewritten opening" }] }] } } };
    expect(blogPreview(edited).text).toBe("Rewritten opening");
  });
});
