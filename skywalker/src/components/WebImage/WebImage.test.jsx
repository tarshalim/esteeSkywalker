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
