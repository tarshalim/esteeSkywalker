// The conversion dry-run report: for every story and template, what
// converting it to the story format would give, what it loses or changes,
// and whether the safety checks pass. Read-only: nothing here writes.

import { canvasToBlocks } from "../canvasConvert";
import { isPublished } from "../blogStore";
import { checkConversion, groupChanges } from "./conversionChecks";
import { storyForBlog } from "./convertStory";

export const REPORT_GROUPS = [
  { id: "published", label: "Published stories" },
  { id: "drafts", label: "Drafts" },
  { id: "templates", label: "Templates" },
];

/**
 * One report entry.
 * @param {object} record a stored post, or a template (normalized)
 * @param {{ group: "published"|"drafts"|"templates", threadIds?: string[] }} options
 */
export function reportEntry(record, { group, threadIds = [] }) {
  // Templates have no stored block list of their own to compare against; give
  // them the one a classic save would have derived.
  const source = group === "templates" ? { ...record, status: "published", blocks: record.blocks ?? canvasToBlocks(record.canvas ?? { elements: [] }) } : record;
  let conversion;
  try {
    conversion = storyForBlog(source);
  } catch (err) {
    return {
      id: record.id,
      title: record.title || record.name || "Untitled",
      group,
      builtIn: Boolean(record.builtIn),
      source: "error",
      ok: false,
      error: String(err?.message ?? err),
      checks: [],
      changes: [],
      counts: { lost: 0, changed: 0, info: 0 },
      story: null,
    };
  }
  const { ok, checks } = conversion.source === "story" ? { ok: true, checks: [] } : checkConversion(source, conversion, { threadIds });
  const changes = groupChanges(conversion.changes);
  const counts = { lost: 0, changed: 0, info: 0 };
  for (const c of changes) counts[c.severity] += c.count;
  return {
    id: record.id,
    title: (group === "templates" ? record.name : record.title)?.trim() || "Untitled",
    group,
    builtIn: Boolean(record.builtIn),
    status: group === "templates" ? null : isPublished(record) ? "published" : "draft",
    source: conversion.source,
    threadCount: new Set(threadIds).size,
    ok,
    checks,
    changes,
    counts,
    story: conversion.story,
  };
}

/** Per-group totals for the report's summary line. */
export function reportTotals(entries) {
  return Object.fromEntries(
    REPORT_GROUPS.map(({ id }) => {
      const list = entries.filter((e) => e.group === id);
      return [id, { total: list.length, passing: list.filter((e) => e.ok).length, withLosses: list.filter((e) => e.counts.lost > 0).length }];
    })
  );
}

/** The report as a downloadable JSON document (stories without their converted bodies). */
export function reportJson(entries, generatedAt = new Date().toISOString()) {
  return {
    generatedAt,
    note: "Dry run: nothing was written. One entry per story or template.",
    totals: reportTotals(entries),
    entries: entries.map(({ story, ...rest }) => ({
      ...rest,
      blocks: story ? story.doc.content.length : 0,
      decorations: story ? story.decorations.length : 0,
    })),
  };
}
