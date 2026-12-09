import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canMakeWebCopies,
  copyPath,
  copyPaths,
  copySizes,
  fittingCopyUrl,
  fittingItemUrl,
  hasWebCopies,
  newPhotoPath,
  responsiveImage,
  smallImage,
  webCopiesEnabled,
  webCopiesOf,
} from "./webCopies";

describe("copySizes", () => {
  it("makes 480, 960 and 1600px wide copies with the photo's shape", () => {
    expect(copySizes(4032, 3024)).toEqual([
      { label: 480, width: 480, height: 360 },
      { label: 960, width: 960, height: 720 },
      { label: 1600, width: 1600, height: 1200 },
    ]);
  });

  it("keeps a portrait photo upright: the width is the limit", () => {
    expect(copySizes(3024, 4032).at(-1)).toEqual({ label: 1600, width: 1600, height: 2133 });
  });

  it("never enlarges a small photo, but still makes every copy", () => {
    expect(copySizes(800, 600)).toEqual([
      { label: 480, width: 480, height: 360 },
      { label: 960, width: 800, height: 600 },
      { label: 1600, width: 800, height: 600 },
    ]);
  });

  it("keeps a very wide panorama at least 1px tall", () => {
    expect(copySizes(20000, 10)[0]).toEqual({ label: 480, width: 480, height: 1 });
  });

  it("refuses a photo with no size", () => {
    expect(() => copySizes(0, 0)).toThrow(/no size/);
  });
});

describe("copy paths", () => {
  it("puts the 1600 copy at the photo's own path and the others beside it", () => {
    expect(copyPath("2026-12-09/a.jpg", 1600)).toBe("2026-12-09/a.jpg");
    expect(copyPath("2026-12-09/a.jpg", 480)).toBe("2026-12-09/a.jpg.w480");
    expect(copyPaths("x.webp")).toEqual(["x.webp.w480", "x.webp.w960", "x.webp"]);
  });

  it("names a new photo by day and a random id, as WebP", () => {
    expect(newPhotoPath(new Date("2026-12-09T10:00:00Z"), "abc")).toBe("2026-12-09/abc.webp");
  });
});

describe("canMakeWebCopies", () => {
  it.each([
    ["image/jpeg", "a.jpg", true],
    ["image/png", "a.png", true],
    ["image/webp", "a.webp", true],
    ["", "IMG_0001.HEIC", true],
    ["image/gif", "a.gif", false],
    ["image/svg+xml", "a.svg", false],
    ["video/mp4", "a.mp4", false],
    ["audio/mpeg", "a.mp3", false],
  ])("%s %s -> %s", (type, name, expected) => {
    expect(canMakeWebCopies(new File(["x"], name, { type }))).toBe(expected);
  });
});

describe("webCopiesEnabled", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless VITE_WEB_COPIES is exactly 'on'", () => {
    vi.stubEnv("VITE_WEB_COPIES", "");
    expect(webCopiesEnabled()).toBe(false);
    vi.stubEnv("VITE_WEB_COPIES", "true");
    expect(webCopiesEnabled()).toBe(false);
    vi.stubEnv("VITE_WEB_COPIES", "on");
    expect(webCopiesEnabled()).toBe(true);
  });
});

describe("showing photos", () => {
  const photo = "https://x.supabase.co/storage/v1/object/public/media/2026-10-28/abc.jpg";
  afterEach(() => vi.unstubAllEnvs());

  it("with web copies off, everything loads the saved address as today", () => {
    expect(responsiveImage(photo, "50vw")).toEqual({ src: photo });
    expect(smallImage(photo)).toBe(photo);
    expect(webCopiesOf(photo)).toBeNull();
  });

  it("with them on, offers the three copies and starts from the 960", () => {
    vi.stubEnv("VITE_WEB_COPIES", "on");
    expect(responsiveImage(photo, "(max-width: 640px) 50vw, 360px")).toEqual({
      src: `${photo}.w960`,
      srcSet: `${photo}.w480 480w, ${photo}.w960 960w, ${photo} 1600w`,
      sizes: "(max-width: 640px) 50vw, 360px",
    });
    expect(smallImage(photo)).toBe(`${photo}.w480`);
    expect(webCopiesOf(photo)).toEqual({ w480: `${photo}.w480`, w960: `${photo}.w960` });
  });

  it.each([
    ["a pasted link", "https://example.com/photo.jpg"],
    ["a data URL", "data:image/png;base64,AAAA"],
    ["an uploaded GIF", "https://x.supabase.co/storage/v1/object/public/media/a/loop.gif"],
    ["an uploaded video", "https://x.supabase.co/storage/v1/object/public/media/a/clip.mp4"],
    ["another bucket", "https://x.supabase.co/storage/v1/object/public/avatars/a.jpg"],
    ["nothing", null],
  ])("leaves %s alone", (_label, url) => {
    vi.stubEnv("VITE_WEB_COPIES", "on");
    expect(hasWebCopies(url)).toBe(false);
    expect(responsiveImage(url)).toEqual({ src: url });
    expect(smallImage(url)).toBe(url);
  });
});

describe("fittingCopyUrl", () => {
  const photo = "https://x.supabase.co/storage/v1/object/public/media/2026-10-28/abc.jpg";
  afterEach(() => vi.unstubAllEnvs());

  it("picks the smallest copy with enough device pixels", () => {
    vi.stubEnv("VITE_WEB_COPIES", "on");
    expect(fittingCopyUrl(photo, 300, 1)).toBe(`${photo}.w480`);
    expect(fittingCopyUrl(photo, 390, 2)).toBe(`${photo}.w960`);
    expect(fittingCopyUrl(photo, 390, 3)).toBe(photo);
    expect(fittingCopyUrl(photo, 2560, 2)).toBe(photo);
  });

  it("is the saved address while copies are off", () => {
    expect(fittingCopyUrl(photo, 300, 1)).toBe(photo);
  });
});

describe("fittingItemUrl", () => {
  it("uses a photo-map photo's own copies, whatever the web copies switch says", () => {
    const item = { url: "/photo-map/img/a.webp", webCopies: { w480: "/photo-map/img/a.w480.webp", w960: "/photo-map/img/a.w960.webp" } };
    expect(fittingItemUrl(item, 390, 1)).toBe(item.webCopies.w480);
    expect(fittingItemUrl(item, 390, 2)).toBe(item.webCopies.w960);
    expect(fittingItemUrl(item, 1280, 2)).toBe(item.url);
  });

  it("falls back to the address rule for other photos", () => {
    expect(fittingItemUrl({ url: "https://example.com/a.jpg" }, 300, 1)).toBe("https://example.com/a.jpg");
  });
});
