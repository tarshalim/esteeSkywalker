import { describe, expect, it } from "vitest";
import { AA_BODY, contrastRatio } from "./contrast";
import { SECTION_COLOURS, SECTION_GRADIENTS, SECTION_TINTS, backgroundCssText, backgroundToStyle, mixHex } from "./backgrounds";

describe("section backgrounds", () => {
  it("mixes colours", () => {
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mixHex("#3b82f6", "#ffffff", 0)).toBe("#ffffff");
  });

  it("keeps text readable on every offered colour, tint and gradient", () => {
    const all = [...SECTION_COLOURS.map((c) => ({ color: c.color })), ...SECTION_TINTS.map((t) => ({ tint: t.color })), ...SECTION_GRADIENTS.map((g) => ({ gradient: g.gradient }))];
    for (const bg of all) {
      const { ink, baseColor, warning } = backgroundToStyle(bg);
      expect(warning, JSON.stringify(bg)).toBeNull();
      expect(contrastRatio(ink, baseColor)).toBeGreaterThanOrEqual(AA_BODY);
    }
  });

  it("textures a colour, and draws a gradient", () => {
    expect(backgroundToStyle({ color: "#fbf5e6", texture: "canvas" }).style.backgroundImage).toContain("data:image/svg+xml");
    expect(backgroundToStyle({ gradient: { from: "#fde2cf", to: "#f9c5d1", angle: 90 } }).style.backgroundImage).toBe("linear-gradient(90deg, #fde2cf, #f9c5d1)");
  });

  it("puts an image behind a scrim, waits to load it, and warns on a busy mid-tone photo", () => {
    const img = "https://example.supabase.co/storage/v1/object/public/media/bg.webp";
    expect(backgroundToStyle({ image: img, imageLuminance: 0.5 }, { imageReady: false }).style.backgroundImage).toBeUndefined();
    const plain = backgroundToStyle({ image: img, imageLuminance: 0.5 });
    expect(plain.style.backgroundImage).toBe(`url("${img}")`);
    expect(plain.warning).toMatch(/Darken the photo/);
    expect(backgroundToStyle({ image: img, imageLuminance: 0.9 }).warning).toBeNull();
    const scrim = backgroundToStyle({ image: img, imageLuminance: 0.5, scrim: true });
    expect(scrim.style.backgroundImage).toMatch(/^linear-gradient\(rgba/);
    expect(scrim.warning).toBeNull();
    expect(scrim.ink).toBe("#f8fafc");
  });

  it("refuses image addresses that aren't https or inline", () => {
    expect(backgroundToStyle({ image: 'javascript:alert(1)")' }).style.backgroundImage).toBeUndefined();
    expect(backgroundToStyle({ image: "http://insecure.example/a.jpg" }).style.backgroundImage).toBeUndefined();
  });

  it("writes CSS text for the editor", () => {
    expect(backgroundCssText({ color: "#1e2229" })).toBe("background-color:#1e2229;color:#f8fafc;--story-ink:#f8fafc");
    expect(backgroundCssText(null)).toBe("");
  });
});
