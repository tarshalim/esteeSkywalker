import { Extension } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import Suggestion from "@tiptap/suggestion";
import { PluginKey } from "@tiptap/pm/state";
import { Heading1, Heading2, Heading3, List, ListOrdered, Minus, Pilcrow, Quote } from "lucide-react";
import SlashMenu from "./SlashMenu";

// Type "/" to insert a block. The list is filtered as you type; ↑/↓ move,
// Enter picks, Esc closes.

/** The text blocks every story editor offers; the editor adds photos, sections… to these. */
export const TEXT_ITEMS = [
  { id: "text", label: "Text", keywords: "paragraph normal", Icon: Pilcrow, run: (chain) => chain.setParagraph() },
  { id: "h1", label: "Heading 1", keywords: "title big", Icon: Heading1, run: (chain) => chain.setHeading({ level: 1 }) },
  { id: "h2", label: "Heading 2", keywords: "subtitle", Icon: Heading2, run: (chain) => chain.setHeading({ level: 2 }) },
  { id: "h3", label: "Heading 3", keywords: "small", Icon: Heading3, run: (chain) => chain.setHeading({ level: 3 }) },
  { id: "bullets", label: "Bulleted list", keywords: "ul unordered", Icon: List, run: (chain) => chain.toggleBulletList() },
  { id: "numbers", label: "Numbered list", keywords: "ol ordered", Icon: ListOrdered, run: (chain) => chain.toggleOrderedList() },
  { id: "quote", label: "Quote", keywords: "blockquote", Icon: Quote, run: (chain) => chain.toggleBlockquote() },
  { id: "divider", label: "Divider", keywords: "line rule hr", Icon: Minus, run: (chain) => chain.setHorizontalRule() },
];

export function filterItems(items, query) {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => `${item.label} ${item.keywords ?? ""}`.toLowerCase().includes(q));
}

const slashKey = new PluginKey("storySlash");

/**
 * The "/" menu. `getItems()` returns the blocks offered. An item's
 * `run(chain, editor)` runs after the typed "/query" is removed; it returns a
 * chain to run, or nothing when it does its own thing (opens a picker).
 */
export function createSlashCommand(getItems) {
  return Extension.create({
    name: "storySlash",
    addProseMirrorPlugins() {
      return [
        Suggestion({
          editor: this.editor,
          pluginKey: slashKey,
          char: "/",
          startOfLine: false,
          allowSpaces: false,
          items: ({ query }) => filterItems(getItems(), query),
          command: ({ editor, range, props: item }) => {
            // Remove the typed "/query" first, then run the item on a fresh chain.
            editor.chain().focus().deleteRange(range).run();
            const result = item.run(editor.chain().focus(), editor);
            if (result && typeof result.run === "function") result.run();
          },
          render: () => {
            let renderer = null;
            return {
              onStart: (props) => {
                renderer = new ReactRenderer(SlashMenu, { props, editor: props.editor });
              },
              onUpdate: (props) => renderer?.updateProps(props),
              onKeyDown: ({ event }) => {
                if (event.key === "Escape") {
                  renderer?.destroy();
                  renderer = null;
                  return true;
                }
                return renderer?.ref?.onKeyDown(event) ?? false;
              },
              onExit: () => {
                renderer?.destroy();
                renderer = null;
              },
            };
          },
        }),
      ];
    },
  });
}
