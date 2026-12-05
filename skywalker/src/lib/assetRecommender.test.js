import { describe, expect, it } from "vitest";
import { canvasStoryText, recommendAssets } from "./assetRecommender";
import { BUILT_IN_TEMPLATES } from "./templates";

describe("recommendAssets", () => {
  it("fills every slot with the default spread when the story says nothing", () => {
    const { suggestions, keywords } = recommendAssets({});
    expect(suggestions).toHaveLength(6);
    expect(suggestions.every((s) => s.reason === "default")).toBe(true);
    expect(keywords).toEqual([]);
    // The spread mixes kinds instead of showing six of one.
    expect(new Set(suggestions.map((s) => s.asset.kind)).size).toBeGreaterThan(1);
  });

  it("puts story-word matches first and names the words that matched", () => {
    const { suggestions, keywords } = recommendAssets({ title: "Beach day", text: "<p>Swimming at the beach, then the ocean at sunset.</p>" });
    expect(suggestions[0].reason).toBe("keyword");
    expect(keywords).toContain("beach");
    expect(suggestions).toHaveLength(6);
    expect(new Set(suggestions.map((s) => s.asset.id)).size).toBe(6);
  });

  it("respects the limit", () => {
    expect(recommendAssets({ title: "Beach", limit: 3 }).suggestions).toHaveLength(3);
  });

  it("gives every suggestion exactly one way to be applied", () => {
    const { suggestions } = recommendAssets({ title: "Mountain hike", text: "forest trail" });
    for (const { asset } of suggestions) {
      expect([asset.item, asset.paperStyle, asset.template].filter(Boolean)).toHaveLength(1);
    }
  });

  it("can suggest a built-in template", () => {
    const tpl = BUILT_IN_TEMPLATES[0];
    const { suggestions } = recommendAssets({ title: tpl.name, limit: 20 });
    expect(suggestions.some((s) => s.asset.template?.id === tpl.id)).toBe(true);
  });
});

describe("canvasStoryText", () => {
  it("joins the HTML of the canvas's text elements and skips the rest", () => {
    const canvas = {
      elements: [
        { id: "a", kind: "text", html: "<p>Kyoto temples</p>" },
        { id: "b", kind: "image", src: "x.jpg" },
        { id: "c", kind: "text", html: "" },
      ],
    };
    expect(canvasStoryText(canvas)).toBe("<p>Kyoto temples</p>");
    expect(canvasStoryText(null)).toBe("");
  });
});
