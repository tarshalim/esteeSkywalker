import { useEffect, useLayoutEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../../lib/auth";
import { useTabBarHiddenByView } from "../../lib/tabBar";
import { markTabSwitch, scrollPageToTop } from "../../lib/scrollMemory";
import CreateMenu from "../Nav/CreateMenu";
import { activeTabId, hidesTabBar, tabsFor } from "../Nav/navItems";

// Fields that raise the on-screen keyboard. The bar steps aside while one has
// focus: a fixed bottom bar would otherwise ride up on top of the keyboard.
const TEXT_ENTRY = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]):not([type="file"]):not([type="color"]), textarea, select, [contenteditable=""], [contenteditable="true"]';

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const update = () => setOpen(Boolean(document.activeElement?.matches?.(TEXT_ENTRY)));
    // focusout fires before focus lands on the next field: read it a tick later.
    const onFocusOut = () => setTimeout(update, 0);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);
  return open;
}

const ICON_SIZE = 22;

// Create wears the same yellow as the "+ Create" pill on larger screens.
const PRIMARY_ICON = { background: "linear-gradient(135deg, var(--yellow-bright), var(--yellow))", color: "var(--blue-deep)" };
const ACTIVE_ICON = { background: "color-mix(in srgb, var(--blue) 16%, transparent)" };

function TabInner({ icon: Icon, label, active, primary = false }) {
  return (
    <>
      <span
        className="inline-flex h-7 w-12 items-center justify-center rounded-full transition-colors"
        style={primary ? PRIMARY_ICON : active ? ACTIVE_ICON : undefined}
        aria-hidden="true"
      >
        <Icon size={ICON_SIZE} strokeWidth={active ? 2.5 : 2} />
      </span>
      <span className={`text-[11px] leading-none ${active ? "font-semibold" : "font-medium"}`}>{label}</span>
    </>
  );
}

const TAB = "flex h-full w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--blue)]";
const tabColor = (active) => ({ color: active ? "var(--blue)" : "var(--text-muted)" });

/**
 * Phones (under 768px): the app's main sections as labelled icons along the
 * bottom (navItems.js). Hidden in the editor (App doesn't mount it), a
 * trip's playthrough, the photo viewer and while the keyboard is up.
 * While it shows, it sets data-tabbar="shown" on <html>, and index.css makes
 * --tabbar-height 56px plus the home indicator (0px otherwise): full-height
 * pages subtract it and fixed corner buttons ride above it.
 */
export default function BottomTabBar() {
  const location = useLocation();
  const { user, canEdit } = useAuth();
  const signedIn = Boolean(user);
  const hiddenByView = useTabBarHiddenByView();
  const keyboardOpen = useKeyboardOpen();
  // No bar at all here: the page gets the whole screen.
  const absent = hidesTabBar(location) || hiddenByView;
  const shown = !absent && !keyboardOpen;

  // index.css turns this into --tabbar-height (under 768px only).
  useLayoutEffect(() => {
    if (!shown) return undefined;
    const root = document.documentElement;
    root.dataset.tabbar = "shown";
    return () => {
      delete root.dataset.tabbar;
    };
  }, [shown]);

  if (absent) return null;

  const activeId = activeTabId(location, { signedIn });
  const tabs = tabsFor({ signedIn, canEdit });

  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-(--z-nav) px-1 pb-[env(safe-area-inset-bottom,0px)] transition-transform duration-150 md:hidden"
      style={{
        // Exactly what --tabbar-height promises: 56px plus the home indicator
        // (the top rule is a shadow, so it adds no height).
        height: "calc(56px + env(safe-area-inset-bottom, 0px))",
        background: "var(--bg-elevated)",
        boxShadow: "inset 0 1px 0 var(--border)",
        // Keyboard up: slide away; --tabbar-height drops to 0 meanwhile.
        transform: keyboardOpen ? "translateY(110%)" : undefined,
        visibility: keyboardOpen ? "hidden" : undefined,
      }}
    >
      <ul className="mx-auto flex h-14 max-w-lg items-stretch">
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <li key={tab.id} className="flex flex-1 justify-center">
              {tab.to ? (
                <Link
                  to={tab.to}
                  className={TAB}
                  style={tabColor(active)}
                  aria-current={active ? "page" : undefined}
                  data-tour={`tab-${tab.id}`}
                  onClick={(e) => {
                    // The tab you're on: back to the top instead of a reload.
                    if (active && location.pathname === tab.to) {
                      e.preventDefault();
                      scrollPageToTop();
                    } else {
                      markTabSwitch();
                    }
                  }}
                >
                  <TabInner icon={tab.icon} label={tab.label} active={active} />
                </Link>
              ) : (
                <CreateMenu
                  placement="above"
                  className="w-full"
                  renderTrigger={({ ref: triggerRef, open, ...props }) => (
                    <button ref={triggerRef} type="button" className={TAB} style={tabColor(open)} data-tour="create-tab" {...props}>
                      <TabInner icon={tab.icon} label={tab.label} active={open} primary />
                    </button>
                  )}
                />
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
