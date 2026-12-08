import { useEffect } from "react";

// Keeps each page's scroll position, so switching tabs (BottomTabBar) brings
// you back to where you were. Only tab switches restore: links and the
// browser's Back keep their usual behaviour.
//
// Most pages scroll the window; the homepage scrolls inside its own box
// (.landing-page, for its scroll-snap). Pages change with a short fade
// (App's PageTransition), and their content often loads after that, so a
// restore waits for the right page to be on screen and tall enough.

const BOX = ".landing-page";
const GIVE_UP_MS = 3000;
// Matches PageTransition's fade, after which the next page is mounted.
const FADE_MS = 380;

/** @type {Map<string, { top: number, inBox: boolean }>} */
const positions = new Map();
let restoreNext = false;

/** Call when a tab is tapped: the page it opens gets its old scroll back. */
export function markTabSwitch() {
  restoreNext = true;
}

const box = () => document.querySelector(BOX);

/** The tab you're already on, tapped again: back to the top. */
export function scrollPageToTop() {
  (box() ?? window).scrollTo({ top: 0, behavior: "smooth" });
}

/**
 * Records the current page's scroll and restores it on a tab switch.
 * @param {{ pathname: string, search: string }} location
 */
export function useScrollMemory(location) {
  const key = `${location.pathname}${location.search}`;

  useEffect(() => {
    const onScroll = (e) => {
      const t = e.target;
      if (t === document || t === document.documentElement) positions.set(key, { top: window.scrollY, inBox: false });
      else if (t instanceof Element && t.matches(BOX)) positions.set(key, { top: t.scrollTop, inBox: true });
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, [key]);

  useEffect(() => {
    if (!restoreNext) return undefined;
    restoreNext = false;
    const saved = positions.get(key);

    // Never been here: start at the top once the page has changed.
    if (!saved) {
      const timer = setTimeout(() => (box() ?? window).scrollTo({ top: 0, behavior: "instant" }), FADE_MS);
      return () => clearTimeout(timer);
    }

    let frame = 0;
    let stopped = false;
    const stop = () => {
      stopped = true;
    };
    // The reader scrolling first wins.
    window.addEventListener("wheel", stop, { passive: true, once: true });
    window.addEventListener("touchstart", stop, { passive: true, once: true });
    const started = performance.now();
    const attempt = () => {
      const elapsed = performance.now() - started;
      if (stopped || elapsed > GIVE_UP_MS) return;
      // The old page is still fading out: scrolling now would scroll it.
      if (elapsed < FADE_MS) {
        frame = requestAnimationFrame(attempt);
        return;
      }
      const el = box();
      // Wait for the page that owns this position (box or window) to be up.
      if (Boolean(el) === saved.inBox) {
        const scroller = el ?? document.scrollingElement;
        const max = scroller.scrollHeight - scroller.clientHeight;
        (el ?? window).scrollTo({ top: Math.min(saved.top, max), behavior: "instant" });
        if (max >= saved.top) return;
      }
      frame = requestAnimationFrame(attempt);
    };
    frame = requestAnimationFrame(attempt);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    };
  }, [key]);
}
