import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import LibraryGrid from "../Editor/Canvas/LibraryGrid";
import { DECORATION_LIBRARY } from "../../lib/scrapbookLibrary";

/**
 * The decoration library (stickers, tape, stamps, badges) in a popover under
 * the toolbar. A pick is placed on the block the cursor is in.
 */
export default function DecoratePicker({ onPick, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    const onKey = (e) => e.key === "Escape" && onClose();
    const onDown = (e) => !ref.current?.contains(e.target) && onClose();
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="decorate-picker" role="dialog" aria-label="Add a decoration">
      <div className="bg-picker-top">
        <strong>Decorate</strong>
        <span className="details-note">Goes on the block your cursor is in. Move it, resize it and change its layer there.</span>
        <button type="button" className="bg-close" aria-label="Close" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <LibraryGrid sections={DECORATION_LIBRARY} onPick={onPick} maxHeight="min(50vh,380px)" />
    </div>
  );
}
