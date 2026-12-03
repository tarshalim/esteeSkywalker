import { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Ellipsis } from "lucide-react";

/**
 * The globe's "…" menu. Items: { id, label, icon?, onSelect } or, for a
 * toggle, { id, label, icon?, checked, onSelect }. Keyboard: ↑/↓ move,
 * Enter/Space pick, Esc closes and returns focus to the button.
 */
export default function GlobeMenu({ items }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();

  // Close on a click elsewhere; focus the first item on open.
  useEffect(() => {
    if (!open) return undefined;
    menuRef.current?.querySelector("[role^='menuitem']")?.focus();
    const onDown = (e) => {
      if (!menuRef.current?.contains(e.target) && !buttonRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onKeyDown = (e) => {
    const entries = [...(menuRef.current?.querySelectorAll("[role^='menuitem']") ?? [])];
    const i = entries.indexOf(document.activeElement);
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      entries[(i + 1) % entries.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      entries[(i - 1 + entries.length) % entries.length]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className="globe-menu">
      <button
        ref={buttonRef}
        type="button"
        className="globe-control"
        aria-label="Map options"
        title="Map options"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <Ellipsis size={22} strokeWidth={2.25} aria-hidden="true" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label="Map options"
            className="globe-menu-list"
            onKeyDown={onKeyDown}
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.15 }}
          >
            {items.map(({ id, label, icon: Icon, checked, onSelect }) => {
              const isToggle = typeof checked === "boolean";
              return (
                <li key={id} role="none">
                  <button
                    type="button"
                    role={isToggle ? "menuitemcheckbox" : "menuitem"}
                    aria-checked={isToggle ? checked : undefined}
                    className="globe-menu-item"
                    onClick={() => {
                      onSelect();
                      // Toggles stay open so several can be flipped.
                      if (!isToggle) close();
                    }}
                  >
                    {Icon ? <Icon size={17} aria-hidden="true" /> : <span className="globe-menu-icon-gap" />}
                    <span className="globe-menu-label">{label}</span>
                    {isToggle && checked && <Check size={16} aria-hidden="true" className="globe-menu-check" />}
                  </button>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
