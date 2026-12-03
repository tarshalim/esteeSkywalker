import { describe, expect, it } from "vitest";
import { cameraSettingRows, downloadFileName, formatExposure, storedInfoRows } from "./photoInfo";

describe("formatExposure", () => {
  it("formats fast shutters as fractions and slow ones in seconds", () => {
    expect(formatExposure(1 / 250)).toBe("1/250 s");
    expect(formatExposure(0.004)).toBe("1/250 s");
    expect(formatExposure(2)).toBe("2 s");
    expect(formatExposure(0.3)).toBe("0.3 s");
    expect(formatExposure(0)).toBeNull();
    expect(formatExposure(undefined)).toBeNull();
  });
});

describe("cameraSettingRows", () => {
  it("summarises lens and exposure, never location", () => {
    const rows = cameraSettingRows({
      LensModel: "iPhone 15 Pro back camera 6.86mm f/1.78",
      FNumber: 1.78,
      ExposureTime: 1 / 120,
      ISO: 64,
      FocalLength: 6.86,
      latitude: 1.3521,
      longitude: 103.8198,
    });
    expect(rows).toEqual([
      { label: "Lens", value: "iPhone 15 Pro back camera 6.86mm f/1.78" },
      { label: "Settings", value: "ƒ/1.8 · 1/120 s · ISO 64 · 6.9 mm" },
    ]);
    expect(JSON.stringify(rows)).not.toContain("103.8198");
  });

  it("is empty with no EXIF", () => {
    expect(cameraSettingRows(null)).toEqual([]);
    expect(cameraSettingRows({})).toEqual([]);
  });
});

describe("storedInfoRows", () => {
  const photo = {
    type: "image",
    url: "https://x/y.jpg",
    timestamp: "2025-04-23T00:00:00.000Z",
    timeTaken: "09:41",
    locationName: "Johor Bahru",
    countryName: "Malaysia",
    lat: 1.492659,
    lng: 103.741359,
    locationSource: "exif",
    camera: "Apple iPhone 15 Pro",
    width: 4032,
    height: 3024,
    fileSize: 3.2 * 1024 * 1024,
    tags: ["hike", "rain"],
    blog: { title: "Rainy walk" },
  };

  it("lists stored details in order, coordinates rounded", () => {
    const rows = storedInfoRows(photo);
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r.value]));
    expect(rows.map((r) => r.label)).toEqual(["Date", "Time", "Place", "Location", "Source", "Camera", "Size", "File", "Type", "Tags", "Story"]);
    expect(byLabel.Source).toBe("Uploaded to Skywalker");
    expect(byLabel.Place).toBe("Johor Bahru, Malaysia");
    expect(byLabel.Location).toBe("1.49, 103.74 (from the photo's GPS, rounded)");
    expect(byLabel.Size).toBe("4032 × 3024 · 12.2 MP");
    expect(byLabel.File).toBe("3.2 MB");
    expect(JSON.stringify(rows)).not.toContain("1.492659");
  });

  it("skips what isn't known", () => {
    const rows = storedInfoRows({ type: "image", lat: null, lng: null, locationName: "Singapore", countryName: "Singapore" });
    expect(rows).toEqual([
      { label: "Place", value: "Singapore" },
      { label: "Source", value: "Uploaded to Skywalker" },
      { label: "Type", value: "Photo" },
    ]);
  });

  it("shows where an imported photo came from", () => {
    const rows = storedInfoRows({ type: "image", source: "Google Photos" });
    expect(rows.find((r) => r.label === "Source").value).toBe("Google Photos");
  });
});

describe("downloadFileName", () => {
  it("names the file by place and day, with the right extension", () => {
    expect(downloadFileName({ url: "https://cdn/a/b.JPG?token=1", locationName: "Ürümqi", timestamp: "2025-04-23T10:00:00Z" })).toBe(
      "urumqi-2025-04-23.jpg"
    );
    expect(downloadFileName({ url: "https://cdn/a/b", locationName: "Kyoto, Japan" }, "image/webp")).toBe("kyoto-japan.webp");
    expect(downloadFileName({ url: "https://cdn/a/b", type: "video" })).toBe("photo.mp4");
  });
});
