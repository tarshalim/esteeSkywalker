import { describe, expect, it } from "vitest";
import { detailsShownFor, mergeBlogDetails, mergeGalleryDetails } from "./photoDetails";

const story = (id, metas) => ({ id, canvas: { elements: metas.map((m, i) => ({ id: `e${i}`, mediaMeta: m })) } });

describe("mergeBlogDetails", () => {
  it("puts the allowed details back into each photo's mediaMeta, by photo", () => {
    const rows = [
      { blog_id: "sichuan", src: "a.jpg", details: { camera: "iPhone 16 Pro", timeTaken: "14:32", fileSize: 4 } },
      { blog_id: "other", src: "a.jpg", details: { camera: "Pixel" } },
    ];
    const merged = mergeBlogDetails(story("sichuan", [{ src: "a.jpg", dateTaken: "2026-10-28" }, { src: "b.jpg" }]), rows);
    expect(merged.canvas.elements[0].mediaMeta).toEqual({ src: "a.jpg", dateTaken: "2026-10-28", camera: "iPhone 16 Pro", timeTaken: "14:32", fileSize: 4 });
    expect(merged.canvas.elements[1].mediaMeta).toEqual({ src: "b.jpg" });
  });

  it("returns a story with nothing allowed unchanged", () => {
    const blog = story("nepal", [{ src: "n.jpg" }]);
    expect(mergeBlogDetails(blog, [])).toBe(blog);
  });
});

describe("detailsShownFor", () => {
  it("shows camera and time only for photos the database returned", () => {
    // The row still carries them (before the migration moves them), but nothing came back.
    const leftover = { src: "x.jpg", camera: "iPhone", timeTaken: "09:00" };
    mergeBlogDetails(story("ongoing", [leftover]), []);
    expect(detailsShownFor({ blogId: "ongoing", src: "x.jpg" }, leftover)).toBeNull();

    const merged = mergeBlogDetails(story("ended", [{ src: "y.jpg" }]), [{ blog_id: "ended", src: "y.jpg", details: { camera: "Fuji", timeTaken: "18:05", fileSize: 9 } }]);
    expect(detailsShownFor({ blogId: "ended", src: "y.jpg" }, merged.canvas.elements[0].mediaMeta)).toEqual({ camera: "Fuji", timeTaken: "18:05" });
  });

  it("works the same for gallery photos", () => {
    const item = mergeGalleryDetails({ id: "g1", url: "g.jpg" }, [{ gallery_item_id: "g1", src: "", details: { camera: "Pixel 9" } }]);
    expect(item.camera).toBe("Pixel 9");
    expect(detailsShownFor({ galleryItemId: "g1" }, item)).toEqual({ camera: "Pixel 9" });
    expect(detailsShownFor({ galleryItemId: "g2" }, { camera: "Pixel 9" })).toBeNull();
  });
});
