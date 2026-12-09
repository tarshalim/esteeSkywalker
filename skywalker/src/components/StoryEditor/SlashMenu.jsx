import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { createPortal } from "react-dom";

/** The "/" menu's list, under the caret (above it near the bottom of the screen). ↑/↓ move, Enter or Tab picks. */
const SlashMenu = forwardRef(function SlashMenu({ items, command, clientRect }, ref) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [items]);

  useImperativeHandle(ref, () => ({
    onKeyDown: (event) => {
      if (!items.length) return false;
      if (event.key === "ArrowDown") {
        setActive((i) => (i + 1) % items.length);
        return true;
      }
      if (event.key === "ArrowUp") {
        setActive((i) => (i - 1 + items.length) % items.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        command(items[active]);
        return true;
      }
      return false;
    },
  }));

  const rect = clientRect?.();
  if (!rect) return null;
  const below = rect.bottom + 6;
  const top = below + 320 > window.innerHeight ? Math.max(8, rect.top - 326) : below;
  const left = Math.min(Math.max(8, rect.left), window.innerWidth - 268);

  return createPortal(
    <div className="slash-menu" role="listbox" aria-label="Insert a block" style={{ top, left }}>
      {items.length === 0 ? (
        <p className="slash-menu-empty">No matching blocks</p>
      ) : (
        items.map((item, i) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={i === active}
            className={`slash-menu-item${i === active ? " is-active" : ""}`}
            onMouseEnter={() => setActive(i)}
            onMouseDown={(e) => {
              e.preventDefault();
              command(item);
            }}
          >
            <item.Icon size={18} aria-hidden="true" />
            <span>{item.label}</span>
          </button>
        ))
      )}
    </div>,
    document.body
  );
});

export default SlashMenu;
