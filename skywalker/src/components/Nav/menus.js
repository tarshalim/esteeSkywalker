import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../../lib/auth";

// Pieces shared by the navigation's menus: the top bar's Create and avatar
// menus, the tab bar's Create menu and the You page.

export const MENU_ROW =
  "flex min-h-11 w-full items-center gap-3 rounded-(--menu-item-radius) px-3 text-left text-sm font-medium transition-colors hover:bg-(--menu-hover) focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--blue)] disabled:cursor-wait disabled:opacity-60";
export const DANGER_ROW_STYLE = { color: "#dc2626" };

/** A solid menu panel (no glass), from the --menu-* tokens in index.css. */
export const MENU_PANEL = "rounded-(--menu-radius) border p-(--menu-pad)";
export const MENU_PANEL_STYLE = { borderColor: "var(--menu-border)", background: "var(--menu-bg)", boxShadow: "var(--menu-shadow)" };

/**
 * Closes a dropdown on an outside press, on Escape (returning focus to the
 * trigger) and on route changes (browser back/forward while open).
 */
export function useDismiss(open, setOpen, rootRef, triggerRef) {
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname, location.search, setOpen]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, setOpen, rootRef, triggerRef]);
}

/**
 * WAI-ARIA menu keys for a `role="menu"` list: arrows, Home and End move
 * between its `role="menuitem"` rows; Tab closes it.
 */
export function menuKeyHandler(menuRef, close) {
  return (e) => {
    const list = [...(menuRef.current?.querySelectorAll('[role="menuitem"]') ?? [])];
    const i = list.indexOf(document.activeElement);
    const focusAt = (n) => list[(n + list.length) % list.length]?.focus();
    if (e.key === "ArrowDown") focusAt(i + 1);
    else if (e.key === "ArrowUp") focusAt(i - 1);
    else if (e.key === "Home") focusAt(0);
    else if (e.key === "End") focusAt(list.length - 1);
    else if (e.key === "Tab") return close();
    else return;
    e.preventDefault();
  };
}

/** Signs out via the auth context, tracking the in-flight call and any error. */
export function useSignOut(onDone) {
  const { signOut } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const run = async () => {
    setPending(true);
    setError(null);
    const message = await signOut();
    setPending(false);
    if (message) setError(message);
    else onDone();
  };
  return { run, pending, error };
}
