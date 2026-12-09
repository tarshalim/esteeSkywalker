import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebImage from "./WebImage";

const photo = "https://x.supabase.co/storage/v1/object/public/media/2026-10-28/abc.jpg";

describe("WebImage", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("renders a plain img while web copies are off", () => {
    const html = renderToStaticMarkup(<WebImage src={photo} sizes="50vw" alt="Yading" loading="lazy" />);
    expect(html).toBe(`<img loading="lazy" alt="Yading" src="${photo}"/>`);
  });

  it("offers the copies with sizes once they're on", () => {
    vi.stubEnv("VITE_WEB_COPIES", "on");
    const html = renderToStaticMarkup(<WebImage src={photo} sizes="50vw" />);
    expect(html).toContain(`src="${photo}.w960"`);
    expect(html).toContain(`srcSet="${photo}.w480 480w, ${photo}.w960 960w, ${photo} 1600w"`);
    expect(html).toContain('sizes="50vw"');
  });
});

describe("WebImage with given copies (photo map)", () => {
  it("uses them even with web copies off: the import made them", () => {
    const copies = { w480: "/photo-map/img/a.w480.webp", w960: "/photo-map/img/a.w960.webp" };
    const html = renderToStaticMarkup(<WebImage src="/photo-map/img/a.webp" copies={copies} sizes="100vw" />);
    expect(html).toContain('src="/photo-map/img/a.w960.webp"');
    expect(html).toContain('srcSet="/photo-map/img/a.w480.webp 480w, /photo-map/img/a.w960.webp 960w, /photo-map/img/a.webp 1600w"');
  });
});

describe("WebImage only={480}", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("loads just the 480 copy with copies on, and the saved address with them off", () => {
    expect(renderToStaticMarkup(<WebImage src={photo} only={480} />)).toContain(`<img alt="" src="${photo}"/>`);
    vi.stubEnv("VITE_WEB_COPIES", "on");
    expect(renderToStaticMarkup(<WebImage src={photo} only={480} />)).toContain(`<img alt="" src="${photo}.w480"/>`);
  });

  it("leaves a pasted link alone", () => {
    vi.stubEnv("VITE_WEB_COPIES", "on");
    expect(renderToStaticMarkup(<WebImage src="https://example.com/a.jpg" only={480} />)).toContain('<img alt="" src="https://example.com/a.jpg"/>');
  });
});
