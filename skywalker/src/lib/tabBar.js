import { useEffect, useSyncExternalStore } from "react";

// Full-screen views (the photo viewer) hide the phone's bottom tab bar while
// they're open: they call useHideTabBar() and BottomTabBar reads
// useTabBarHiddenByView(). A counter, so overlapping views each count.

let hiders = 0;
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Hides the tab bar while the calling component is mounted (and `active`). */
export function useHideTabBar(active = true) {
  useEffect(() => {
    if (!active) return undefined;
    hiders += 1;
    emit();
    return () => {
      hiders -= 1;
      emit();
    };
  }, [active]);
}

/** Whether a full-screen view has asked for the tab bar to hide. */
export function useTabBarHiddenByView() {
  return useSyncExternalStore(
    subscribe,
    () => hiders > 0,
    () => false
  );
}
