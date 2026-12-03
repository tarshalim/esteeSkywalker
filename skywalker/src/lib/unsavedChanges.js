/**
 * Rules for the editor's "Leave this story?" guard (BlogEditor +
 * UnsavedChangesDialog), kept pure so they can be unit-tested.
 */

/**
 * Whether a router navigation away from the editor should be held for the
 * unsaved-changes dialog. Only a change of page counts: a query or hash change
 * on the same path (`/blogs/new?template=…`) keeps the editor mounted.
 * `leaving` is set by the editor's own exits (publish, save-and-exit, discard,
 * delete), which have already dealt with the edits.
 *
 * @param {{ currentLocation: { pathname: string }, nextLocation: { pathname: string } }} nav
 * @param {{ leaving: boolean, isDirty: () => boolean }} state
 */
export function shouldBlockLeave({ currentLocation, nextLocation }, { leaving, isDirty }) {
  if (leaving) return false;
  if (currentLocation.pathname === nextLocation.pathname) return false;
  return isDirty();
}

/**
 * The weather as the dirty check sees it. Auto-filled weather is derived from
 * the post's date and place, which the check already compares, so its arrival
 * (or a refresh) isn't an edit of its own; only a hand-set value is.
 *
 * @param {?{ source?: string }} weather
 */
export function weatherForDirtyCheck(weather) {
  return weather?.source === "manual" ? weather : null;
}
