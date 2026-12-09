import { describe, expect, it } from "vitest";
import { downloadFileName, photoDetails } from "./photoInfo";

describe("photoDetails", () => {
  const photo = {
    type: "image",
    url: "https://x/y.jpg",
    timestamp: "2025-04-23T00:00:00.000Z",
    timeTaken: "09:41",
    locationName: "Danga Bay jetty", // free text typed at upload: never shown
    city: "Johor Bahru",
    countryName: "Malaysia",
    lat: 1.492659,
    lng: 103.741359,
    locationSource: "exif",
    camera: "Apple iPhone 15 Pro",
    width: 4032,
    height: 3024,
    fileSize: 3.2 * 1024 * 1024,
    caption: " Before the rain ",
    tags: ["hike", "rain"],
    blogId: "post-1",
    blog: { id: "post-1", title: "Rainy walk" },
  };

  it("keeps title, post, date, place, rounded point, source, caption and tags", () => {
    const d = photoDetails(photo);
    expect(d).toEqual({
      title: "Rainy walk",
      blogId: "post-1",
      date: d.date,
      place: "Johor Bahru, Malaysia",
      point: { lat: 1.49, lng: 103.74 },
      source: "Uploaded to Skywalker",
      caption: "Before the rain",
      tags: ["hike", "rain"],
      time: null,
      camera: "",
    });
    expect(d.date).toMatch(/2025/);
  });

  it("shows time and camera only from details the database allowed (photo.details)", () => {
    const d = photoDetails({ ...photo, details: { timeTaken: "09:41", camera: " iPhone 16 Pro " } });
    expect(d.time).toBe("09:41");
    expect(d.camera).toBe("iPhone 16 Pro");
  });

  it("never carries time or camera from the photo itself, nor size, file, exact coordinates or free-text place", () => {
    const text = JSON.stringify(photoDetails(photo));
    for (const leak of ["09:41", "iPhone", "4032", "MB", "1.492659", "103.741359", "Danga"]) expect(text).not.toContain(leak);
  });

  it("shows only city/area and country: no park or street name, even as the title", () => {
    const d = photoDetails({ type: "image", locationName: "Botanic Gardens, Cluny Road", countryName: "Singapore" });
    expect(d.place).toBe("Singapore");
    expect(d.title).toBe("Singapore");
    // Cleaned items (photoStore.getPhotos / imported) carry their area in locationName.
    expect(photoDetails({ type: "image", placeLevel: "area", locationName: "Kyoto", countryName: "Japan" }).place).toBe("Kyoto, Japan");
  });

  it("links the post from a bare blogId too", () => {
    expect(photoDetails({ type: "image", blogId: "p9" }).blogId).toBe("p9");
  });

  it("falls back to the place name, and has no point without a location", () => {
    const d = photoDetails({ type: "image", lat: null, lng: null, locationName: "Singapore", countryName: "Singapore" });
    expect(d.title).toBe("Singapore");
    expect(d.place).toBe("Singapore");
    expect(d.point).toBeNull();
    expect(d.blogId).toBeNull();
  });

  it("shows where an imported photo came from", () => {
    expect(photoDetails({ type: "image", source: "Google Photos" }).source).toBe("Google Photos");
  });
});

describe("downloadFileName", () => {
  it("names the file by place and day, with the right extension", () => {
    expect(downloadFileName({ url: "https://cdn/a/b.JPG?token=1", city: "Ürümqi", locationName: "Grand Bazaar gate 3", timestamp: "2025-04-23T10:00:00Z" })).toBe(
      "urumqi-2025-04-23.jpg"
    );
    expect(downloadFileName({ url: "https://cdn/a/b", placeLevel: "area", locationName: "Kyoto" }, "image/webp")).toBe("kyoto.webp");
    expect(downloadFileName({ url: "https://cdn/a/b.jpg", locationName: "Home, 12 Some Street", countryName: "Japan" })).toBe("japan.jpg");
    expect(downloadFileName({ url: "https://cdn/a/b", type: "video" })).toBe("photo.mp4");
  });
});
