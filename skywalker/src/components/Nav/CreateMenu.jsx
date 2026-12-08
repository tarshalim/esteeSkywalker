import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { MENU_PANEL, MENU_PANEL_STYLE, MENU_ROW, menuKeyHandler, useDismiss } from "./menus";
import { CREATE_ITEMS, TABS } from "./navItems";

/**
 * The Create button and its menu (New story, New trip): the "+" tab on
 * phones, the "+ Create" pill on larger screens. A menu button: opening
 * focuses the first item, arrows move, Escape returns to the button.
 *
 * @param {(props: object) => JSX.Element} renderTrigger - draws the button;
 *   gets the ref, aria props and onClick to spread on it
 * @param {"above"|"below"} placement - the tab bar opens it above, the top bar below
 * @param {string} className - for the wrapper (the tab bar stretches it)
 */
export default function CreateMenu({ renderTrigger, placement = "below", className = "" }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();
  useDismiss(open, setOpen, rootRef, triggerRef);

  useEffect(() => {
    if (open) menuRef.current?.querySelector('[role="menuitem"]')?.focus();
  }, [open]);

  const close = () => setOpen(false);
  const position =
    placement === "above"
      ? "bottom-[calc(100%+10px)] left-1/2 -translate-x-1/2"
      : "top-[calc(100%+8px)] right-0";

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {renderTrigger({
        ref: triggerRef,
        onClick: () => setOpen((o) => !o),
        onKeyDown: (e) => {
          if (e.key === "ArrowDown" && !open && placement === "below") {
            e.preventDefault();
            setOpen(true);
          }
        },
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": open ? menuId : undefined,
        "aria-label": TABS.create.label,
        open,
      })}
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={TABS.create.label}
          onKeyDown={menuKeyHandler(menuRef, close)}
          className={`absolute ${position} z-(--z-modal) flex w-56 flex-col gap-0.5 ${MENU_PANEL}`}
          style={MENU_PANEL_STYLE}
        >
          {CREATE_ITEMS.map(({ id, label, icon: Icon, to }) => (
            <Link key={id} to={to} role="menuitem" onClick={close} className={MENU_ROW} style={{ color: "var(--text)" }}>
              <Icon size={18} strokeWidth={2.25} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
