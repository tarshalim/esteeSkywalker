import { useSyncExternalStore } from "react";
import { FORMATION } from "../components/CyclistGroup/formation";

const STORAGE_KEY = "skywalker-rider-count";
export const MAX_RIDERS = FORMATION.length;

/** Keeps a stored value to a whole number of riders between 1 and MAX_RIDERS; anything else means all. */
export function parseRiderCount(raw) {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= MAX_RIDERS ? n : MAX_RIDERS;
}

/** The count after `count` on the toggle: 1 → 2 → … → MAX_RIDERS → 1. */
export function nextRiderCount(count) {
  return (count % MAX_RIDERS) + 1;
}

function read() {
  try {
    return parseRiderCount(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return MAX_RIDERS;
  }
}

let current = typeof window === "undefined" ? MAX_RIDERS : read();
const listeners = new Set();

function subscribe(listener) {
  listeners.add(listener);
  // Another tab changing the setting updates this one too.
  const onStorage = (e) => {
    if (e.key !== STORAGE_KEY) return;
    current = read();
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function setRiderCount(count) {
  current = parseRiderCount(count);
  try {
    window.localStorage.setItem(STORAGE_KEY, String(current));
  } catch {
    // Storage blocked (private mode etc.): the choice just lasts this visit.
  }
  listeners.forEach((l) => l());
}

/** How many riders the group ride shows (Mum first, then Isaac, then Tarsha), remembered per browser. */
export function useRiderCount() {
  return useSyncExternalStore(subscribe, () => current, () => MAX_RIDERS);
}
