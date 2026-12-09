import { useState } from "react";
import { NodeViewContent, NodeViewWrapper, useEditorState } from "@tiptap/react";
import { ArrowDown, ArrowUp, Copy, Paintbrush, Trash2, Ungroup } from "lucide-react";
import { backgroundToStyle } from "../../lib/story/backgrounds";
import { moveBlockTr } from "../../lib/story/editorCommands";
import { duplicateTr, unwrapTr } from "../../lib/story/containerCommands";
import BackgroundPicker from "./BackgroundPicker";
import { useStoryEditorContext } from "./StoryEditorContext";

const SHAPES = [
  { id: "rect", label: "Rectangle" },
  { id: "rounded", label: "Rounded" },
  { id: "pill", label: "Pill" },
];
const PADDINGS = [
  { id: "sm", label: "Small" },
  { id: "md", label: "Medium" },
  { id: "lg", label: "Large" },
];

function Btn({ label, onClick, active, children }) {
  return (
    <button type="button" className={`block-bar-btn${active ? " is-active" : ""}`} aria-label={label} aria-pressed={active} title={label} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {children}
    </button>
  );
}

/**
 * A section (full width) or highlight box (in the column) in the editor. Its
 * tools show while the cursor is inside it or it's selected: background,
 * shape and padding (boxes), move, duplicate, unwrap, delete.
 */
export default function ContainerView({ node, editor, getPos, updateAttributes, deleteNode, selected }) {
  const { onError } = useStoryEditorContext();
  const isSection = node.type.name === "section";
  const label = isSection ? "Section" : "Highlight box";
  const a = node.attrs;
  const [picking, setPicking] = useState(false);
  const inside = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const pos = typeof getPos === "function" ? getPos() : null;
      if (typeof pos !== "number" || !e) return false;
      const { from, to } = e.state.selection;
      return from > pos && to < pos + e.state.doc.nodeAt(pos)?.nodeSize;
    },
  });
  const active = editor.isEditable && (inside || selected || picking);
  const run = (makeTr) => {
    const tr = makeTr(editor.state, getPos());
    if (tr) editor.view.dispatch(tr);
  };
  const { style, ink } = backgroundToStyle(a.background);
  const shapeClass = isSection ? "story-section story-editor-section" : `story-highlight story-shape-${a.shape ?? "rounded"} story-pad-${a.padding ?? "md"}`;

  return (
    <NodeViewWrapper
      className={`story-container ${shapeClass}${active ? " is-active" : ""}`}
      data-type={node.type.name}
      style={{ ...style, ...(ink ? { color: ink, "--story-ink": ink } : null), ...(!isSection && a.border ? { border: `2px solid ${a.border}` } : null) }}
    >
      {active && (
        <div className="block-bar container-bar" contentEditable={false} role="toolbar" aria-label={`${label} tools`}>
          <span className="container-bar-label">{label}</span>
          <Btn label="Background" active={picking} onClick={() => setPicking((v) => !v)}>
            <Paintbrush size={16} aria-hidden="true" />
            <span className="block-bar-text">Background</span>
          </Btn>
          {!isSection && (
            <>
              <span className="block-bar-sep" aria-hidden="true" />
              <div className="block-bar-group" role="group" aria-label="Shape">
                {SHAPES.map((s) => (
                  <Btn key={s.id} label={`Shape: ${s.label}`} active={(a.shape ?? "rounded") === s.id} onClick={() => updateAttributes({ shape: s.id })}>
                    <span className="block-bar-text">{s.label}</span>
                  </Btn>
                ))}
              </div>
              <div className="block-bar-group" role="group" aria-label="Padding">
                {PADDINGS.map((p) => (
                  <Btn key={p.id} label={`Padding: ${p.label}`} active={(a.padding ?? "md") === p.id} onClick={() => updateAttributes({ padding: p.id })}>
                    <span className="block-bar-text">{p.label[0]}</span>
                  </Btn>
                ))}
              </div>
              <Btn label={a.border ? "Remove border" : "Add border"} active={Boolean(a.border)} onClick={() => updateAttributes({ border: a.border ? null : ink ?? "#1e293b" })}>
                <span className="block-bar-text">Border</span>
              </Btn>
            </>
          )}
          <span className="block-bar-sep" aria-hidden="true" />
          <Btn label="Move up" onClick={() => run((s, p) => moveBlockTr(s, p, -1))}>
            <ArrowUp size={16} aria-hidden="true" />
          </Btn>
          <Btn label="Move down" onClick={() => run((s, p) => moveBlockTr(s, p, 1))}>
            <ArrowDown size={16} aria-hidden="true" />
          </Btn>
          <Btn label={`Duplicate ${label.toLowerCase()}`} onClick={() => run(duplicateTr)}>
            <Copy size={16} aria-hidden="true" />
          </Btn>
          <Btn label={`Unwrap: keep the content, remove the ${label.toLowerCase()}`} onClick={() => run(unwrapTr)}>
            <Ungroup size={16} aria-hidden="true" />
          </Btn>
          <Btn label={`Delete ${label.toLowerCase()} and its content`} onClick={deleteNode}>
            <Trash2 size={16} aria-hidden="true" />
          </Btn>
          {picking && <BackgroundPicker value={a.background} onChange={(background) => updateAttributes({ background })} onClose={() => setPicking(false)} onError={onError} />}
        </div>
      )}
      <NodeViewContent className={isSection ? "story-section-inner" : "story-highlight-inner"} />
    </NodeViewWrapper>
  );
}
