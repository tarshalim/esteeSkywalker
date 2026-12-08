import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

const TAB = "flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--blue)]";
const tabColor = (active) => ({ color: active ? "var(--blue)" : "var(--text-muted)" });

/**
 * Phones (under 768px): the app's main sections as labelled icons along the
 * bottom (navItems.js). Hidden in the editor (App doesn't mount it), a
 * trip's playthrough, the photo viewer and while the keyboard is up.
 * Publishes its height as --tabbar-height, which full-height pages subtract
 * and fixed corner buttons ride above; 0px when there's no bar.
 */
export default function BottomTabBar() {
  const location = useLocation();
  const { user, canEdit } = useAuth();
  const signedIn = Boolean(user);
  const hiddenByView = useTabBarHiddenByView();
  const keyboardOpen = useKeyboardOpen();
  const ref = useRef(null);
  // No bar at all here: the page gets the whole screen.
  const absent = hidesTabBar(location) || hiddenByView;

  useLayoutEffect(() => {
    const el = ref.current;
    const root = document.documentElement;
    if (!el) return undefined;
    const publish = () => root.style.setProperty("--tabbar-height", `${el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    window.addEventListener("resize", publish);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
      root.style.setProperty("--tabbar-height", "0px");
    };
  }, [absent]);

  if (absent) return null;

  const activeId = activeTabId(location, { signedIn });
  const tabs = tabsFor({ signedIn, canEdit });

  return (
    <nav
      ref={ref}
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-(--z-nav) border-t px-1 pb-[env(safe-area-inset-bottom,0px)] transition-transform duration-150 md:hidden"
      style={{
        background: "var(--bg-elevated)",
        borderColor: "var(--border)",
        // Keyboard up: slide away but keep the space, so the page doesn't jump.
        transform: keyboardOpen ? "translateY(110%)" : undefined,
        visibility: keyboardOpen ? "hidden" : undefined,
      }}
    >
      <ul className="mx-auto flex max-w-lg items-stretch">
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
