// Which layout a story is shown in: the story format, or its classic page.
//
// A post saved in the story format always shows as a story. A classic post
// is converted when it's displayed (nothing is written) once its group is
// switched on below, after the review gates of the build plan: published
// stories at gate A, drafts and templates at gate B. If converting fails, or
// any safety check fails (lib/story/conversionChecks.js), it stays classic.
// Owners can preview a converted story early with ?layout=new.

import { isPublished } from "../blogStore";
import { checkConversion } from "./conversionChecks";
import { storyForBlog } from "./convertStory";
import { isStory } from "./storyFormat";

/**
 * Review gates: switched on one group at a time, after the user has reviewed that group's report.
 * Gate A (published) opened 2026-12-09; gate B (drafts and templates) is still closed.
 */
export const STORY_DISPLAY = { published: true, drafts: false };

/**
 * @param {object} blog
 * @param {{ display?: {published: boolean, drafts: boolean}, preferNew?: boolean, threadIds?: string[] }} [options]
 *   `preferNew`: an owner's ?layout=new preview; `threadIds`: pieces with comments or reactions.
 * @returns {{ mode: "story"|"classic", story: object|null, reason: string }}
 */
export function chooseStoryLayout(blog, { display = STORY_DISPLAY, preferNew = false, threadIds = [] } = {}) {
  if (isStory(blog?.story)) return { mode: "story", story: blog.story, reason: "saved in the new format" };
  const wanted = preferNew || (isPublished(blog) ? display.published : display.drafts);
  if (!wanted) return { mode: "classic", story: null, reason: "new layout not switched on yet" };
  let conversion;
  try {
    conversion = storyForBlog(blog);
  } catch (err) {
    console.error("Story conversion failed; showing the classic page", err);
    return { mode: "classic", story: null, reason: "conversion failed" };
  }
  const { ok, checks } = checkConversion(blog, conversion, { threadIds });
  if (!ok) {
    const failed = checks.filter((c) => !c.ok).map((c) => c.label);
    console.warn(`Story ${blog.id} stays classic; failed checks: ${failed.join(", ")}`);
    return { mode: "classic", story: null, reason: `checks failed: ${failed.join(", ")}` };
  }
  return { mode: "story", story: conversion.story, reason: "converted on display" };
}
