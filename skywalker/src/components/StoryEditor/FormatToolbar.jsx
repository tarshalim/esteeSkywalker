import { useEffect, useRef, useState } from "react";
import { useEditorState } from "@tiptap/react";
import { Bold, Italic, Link2, List, ListOrdered, Minus, Quote, Redo2, Underline, Undo2 } from "lucide-react";
import { SAFE_LINK } from "../../lib/story/editorSchema";

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? "⌘" : "Ctrl+";

const BLOCK_TYPES = [
  { value: "p", label: "Normal text" },
  { value: "1", label: "Heading 1" },
  { value: "2", label: "Heading 2" },
  { value: "3", label: "Heading 3" },
];

function ToolButton({ label, shortcut, active, disabled, onClick, children }) {
  return (
    <button
      type="button"
      className={`format-btn${active ? " is-active" : ""}`}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      title={shortcut ? `${label} (${shortcut})` : label}
      disabled={disabled}
      // Keep the text selection: the editor must not lose focus on click.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** Asks for a link address under the toolbar; web and email addresses only. */
function LinkPopover({ editor, onClose }) {
  const current = editor.getAttributes("link").href ?? "";
  const [href, setHref] = useState(current);
  const [error, setError] = useState(null);
  const inputRef = useRef(null);
  useEffect(() => inputRef.current?.focus(), []);

  const apply = (e) => {
    e.preventDefault();
    let url = href.trim();
    if (!url) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return onClose();
    }
    if (!/^[a-z]+:/i.test(url)) url = url.includes("@") && !url.includes("/") ? `mailto:${url}` : `https://${url}`;
    if (!SAFE_LINK.test(url)) return setError("Use a web address (https://…) or an email address.");
    const chain = editor.chain().focus().extendMarkRange("link");
    // With no text selected, the address itself becomes the link text.
    if (editor.state.selection.empty && !current) chain.insertContent({ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }).run();
    else chain.setLink({ href: url }).run();
    onClose();
  };

  return (
    <form className="link-popover" onSubmit={apply} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), onClose(), editor.commands.focus())}>
      <label className="sr-only" htmlFor="story-link-input">
        Link address
      </label>
      <input
        id="story-link-input"
        ref={inputRef}
        type="text"
        inputMode="url"
        placeholder="Paste or type a link"
        value={href}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "story-link-error" : undefined}
        onChange={(e) => {
          setHref(e.target.value);
          setError(null);
        }}
      />
      <button type="submit" className="link-popover-apply">
        {current ? "Update" : "Apply"}
      </button>
      {current && (
        <button
          type="button"
          className="link-popover-remove"
          onClick={() => {
            editor.chain().focus().extendMarkRange("link").unsetLink().run();
            onClose();
          }}
        >
          Remove
        </button>
      )}
      {error && (
        <p id="story-link-error" className="link-popover-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/**
 * The formatting toolbar. `extra` adds buttons after the text tools (photo,
 * background, decorate…); `linkOpen`/`onLinkOpenChange` let the editor open the
 * link box from its Ctrl+K shortcut.
 */
export default function FormatToolbar({ editor, extra = null, linkOpen, onLinkOpenChange, className = "" }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      block: e.isActive("heading", { level: 1 }) ? "1" : e.isActive("heading", { level: 2 }) ? "2" : e.isActive("heading", { level: 3 }) ? "3" : "p",
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      link: e.isActive("link"),
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      quote: e.isActive("blockquote"),
    }),
  });
  const chain = () => editor.chain().focus();

  return (
    <div className={`format-toolbar ${className}`} role="toolbar" aria-label="Formatting">
      <ToolButton label="Undo" shortcut={`${MOD}Z`} disabled={!s.canUndo} onClick={() => chain().undo().run()}>
        <Undo2 size={18} aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Redo" shortcut={IS_MAC ? "⌘⇧Z" : "Ctrl+Y"} disabled={!s.canRedo} onClick={() => chain().redo().run()}>
        <Redo2 size={18} aria-hidden="true" />
      </ToolButton>
      <span className="format-sep" aria-hidden="true" />
      <label className="sr-only" htmlFor="story-block-type">
        Text style
      </label>
      <select
        id="story-block-type"
        className="format-select"
        value={s.block}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "p") chain().setParagraph().run();
          else chain().setHeading({ level: Number(v) }).run();
        }}
      >
        {BLOCK_TYPES.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
      <span className="format-sep" aria-hidden="true" />
      <ToolButton label="Bold" shortcut={`${MOD}B`} active={s.bold} onClick={() => chain().toggleBold().run()}>
        <Bold size={18} aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Italic" shortcut={`${MOD}I`} active={s.italic} onClick={() => chain().toggleItalic().run()}>
        <Italic size={18} aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Underline" shortcut={`${MOD}U`} active={s.underline} onClick={() => chain().toggleUnderline().run()}>
        <Underline size={18} aria-hidden="true" />
      </ToolButton>
      <div className="format-link-wrap">
        <ToolButton label="Link" shortcut={`${MOD}K`} active={s.link || linkOpen} onClick={() => onLinkOpenChange(!linkOpen)}>
          <Link2 size={18} aria-hidden="true" />
        </ToolButton>
        {linkOpen && <LinkPopover editor={editor} onClose={() => onLinkOpenChange(false)} />}
      </div>
      <span className="format-sep" aria-hidden="true" />
      <ToolButton label="Bulleted list" shortcut={`${MOD}${IS_MAC ? "⇧" : "Shift+"}8`} active={s.bullet} onClick={() => chain().toggleBulletList().run()}>
        <List size={18} aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Numbered list" shortcut={`${MOD}${IS_MAC ? "⇧" : "Shift+"}7`} active={s.ordered} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered size={18} aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Quote" shortcut={`${MOD}${IS_MAC ? "⇧" : "Shift+"}B`} active={s.quote} onClick={() => chain().toggleBlockquote().run()}>
        <Quote size={18} aria-hidden="true" />
      </ToolButton>
      <ToolButton label="Divider" onClick={() => chain().setHorizontalRule().run()}>
        <Minus size={18} aria-hidden="true" />
      </ToolButton>
      {extra && <span className="format-sep" aria-hidden="true" />}
      {extra}
    </div>
  );
}
