// Calls `callback` when the user comes back to the tab: the window regains
// focus, or the page becomes visible again. Switching tabs usually fires both,
// so calls closer together than `minGapMs` are merged into one. Returns an
// unsubscribe function. Used to pick up server-side changes made while the user
// was away (an account approved or a role changed by a super admin, new
// sign-ups waiting for approval).
export function onWindowReturn(callback, { win = globalThis.window, doc = globalThis.document, minGapMs = 1000, now = Date.now } = {}) {
  if (!win || !doc) return () => {};
  let last = -Infinity;
  const fire = () => {
    const t = now();
    if (t - last < minGapMs) return;
    last = t;
    callback();
  };
  const onVisibility = () => {
    if (doc.visibilityState === "visible") fire();
  };
  win.addEventListener("focus", fire);
  doc.addEventListener("visibilitychange", onVisibility);
  return () => {
    win.removeEventListener("focus", fire);
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}
