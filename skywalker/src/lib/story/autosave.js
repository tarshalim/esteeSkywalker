// Keeping a story's unsaved work safe in the story editor.
//
// Every change is copied to this browser (a "journal" in localStorage), so a
// dropped connection, a crash or a closed tab never loses text; the editor
// offers it back next time. Drafts also save to the server on their own a
// moment after typing stops; a published story waits for "Update", so readers
// never see half-made changes. Storage can be full or blocked (private
// windows): every access is guarded and the editor says so.

export const AUTOSAVE_DELAY_MS = 1500;
export const JOURNAL_DELAY_MS = 400;
const PREFIX = "skywalker.storyJournal.";

/** The journal key for a story ("new" before its first save). */
export const journalKey = (id) => `${PREFIX}${id || "new"}`;

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Saves the unsaved work; false when this browser won't keep it. */
export function writeJournal(key, entry, store = storage()) {
  try {
    store.setItem(key, JSON.stringify({ ...entry, keptAt: new Date().toISOString() }));
    return true;
  } catch {
    return false;
  }
}

/** The unsaved work kept for `key`, or null. */
export function readJournal(key, store = storage()) {
  try {
    const raw = store?.getItem(key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    return entry && entry.doc?.type === "doc" ? entry : null;
  } catch {
    return null;
  }
}

export function clearJournal(key, store = storage()) {
  try {
    store?.removeItem(key);
  } catch {
    // Nothing to clear when storage is blocked.
  }
}

/** Moves a new story's journal to its own key once it has an id. */
export function moveJournal(from, to, store = storage()) {
  const entry = readJournal(from, store);
  if (!entry) return;
  if (writeJournal(to, entry, store)) clearJournal(from, store);
}

/**
 * Whether to offer kept work back when a story opens: only when it differs
 * from what's stored. `stale` means the story was saved elsewhere after the
 * kept work began, so restoring and saving would replace that newer version.
 * @param {{ title: string, details: object, doc: object, baseUpdatedAt: string|null }|null} entry
 * @param {{ title: string, details: object, doc: object }} current what the editor opened with
 */
export function restoreOffer(entry, current, storedUpdatedAt = null) {
  if (!entry) return null;
  const same = JSON.stringify([entry.title, entry.details, entry.doc]) === JSON.stringify([current.title, current.details, current.doc]);
  if (same) return null;
  return { keptAt: entry.keptAt, stale: Boolean(storedUpdatedAt && entry.baseUpdatedAt && storedUpdatedAt !== entry.baseUpdatedAt) };
}

/** True for failures that mean "no connection" rather than "the server said no". */
export function isOffline(err) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const msg = String(err?.message ?? err ?? "");
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(msg);
}

/** True when the stored story changed since this editor last loaded or saved it. */
export function changedElsewhere(stored, mine) {
  return Boolean(stored?.updatedAt && mine?.updatedAt && stored.updatedAt !== mine.updatedAt);
}
