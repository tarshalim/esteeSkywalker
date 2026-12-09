import { describe, expect, it } from "vitest";
import { BUILT_IN_TEMPLATES } from "../templates";
import { reportEntry, reportJson, reportTotals } from "./conversionReport";

const story = (id, status, elements) => ({
  id,
  title: `Story ${id}`,
  status,
  canvas: { version: 2, size: { width: 794, height: 1123 }, theme: { paper: { style: "clean", color: "#ffffff" } }, elements },
});
const text = (id, html, y) => ({ id, kind: "text", html, x: 64, y, width: 600, height: 60, rotation: 0, zIndex: 1, fontSize: 18, fontFamily: "sans" });

describe("conversion report", () => {
  it("builds an entry with checks, grouped changes and counts", () => {
    const entry = reportEntry(story("a", "published", [text("t", "Hello", 0), text("e", "", 100)]), { group: "published" });
    expect(entry).toMatchObject({ id: "a", title: "Story a", group: "published", status: "published", source: "canvas", ok: true });
    expect(entry.counts.lost).toBe(1);
    expect(entry.changes[0]).toMatchObject({ severity: "lost", text: "Empty text box removed", ids: ["e"] });
  });

  it("marks a story that already uses the new format as done", () => {
    const saved = { version: 3, page: { color: null, texture: null }, doc: { type: "doc", content: [] }, decorations: [] };
    expect(reportEntry({ id: "s", title: "S", status: "draft", story: saved }, { group: "drafts" })).toMatchObject({ source: "story", ok: true, status: "draft" });
  });

  it("reports templates by name and totals per group", () => {
    const entries = [
      reportEntry(BUILT_IN_TEMPLATES[0], { group: "templates" }),
      reportEntry(story("p", "published", [text("t", "Hi", 0)]), { group: "published" }),
      reportEntry(story("d", "draft", [text("t", "Hi", 0)]), { group: "drafts" }),
    ];
    expect(entries[0].title).toBe(BUILT_IN_TEMPLATES[0].name);
    expect(reportTotals(entries)).toEqual({
      published: { total: 1, passing: 1, withLosses: 0 },
      drafts: { total: 1, passing: 1, withLosses: 0 },
      templates: { total: 1, passing: 1, withLosses: entries[0].counts.lost > 0 ? 1 : 0 },
    });
    const json = reportJson(entries, "2026-12-09T00:00:00Z");
    expect(json.entries[1]).not.toHaveProperty("story");
    expect(json.entries[1].blocks).toBe(1);
  });
});
