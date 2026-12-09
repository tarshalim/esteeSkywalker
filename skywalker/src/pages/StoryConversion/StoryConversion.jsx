import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, Download, Eye, EyeOff } from "lucide-react";
import { useAsync } from "../../hooks/useAsync";
import { errorMessage } from "../../lib/errors";
import { getBlogs, getTemplates, isPublished } from "../../lib/blogStore";
import { getSectionComments, getSectionReactions } from "../../lib/commentStore";
import { BUILT_IN_TEMPLATES } from "../../lib/templates";
import { importCanvasLayout } from "../../lib/canvasLayout";
import { REPORT_GROUPS, reportEntry, reportJson, reportTotals } from "../../lib/story/conversionReport";
import CanvasReadOnlyView from "../../components/Editor/Canvas/CanvasReadOnlyView";
import BlockView from "../../components/Editor/BlockView";
import StoryView from "../../components/StoryView/StoryView";
import LoadingSpinner from "../../components/LoadingSpinner/LoadingSpinner";

// Admin-only, read-only dry run of converting every story and template to
// the story format. Nothing on this page writes anything.

const CARD = "rounded-2xl border-2";
const CARD_STYLE = { borderColor: "var(--border)", background: "var(--bg-elevated)" };
const SEVERITY = {
  lost: { label: "Lost", color: "#dc2626" },
  changed: { label: "Changed", color: "#d97706" },
  info: { label: "Note", color: "var(--text-muted)" },
};

/** Ids of the pieces of a story that have comments or reactions. */
async function threadIdsFor(blogId) {
  const [comments, reactions] = await Promise.all([getSectionComments(blogId).catch(() => []), getSectionReactions(blogId).catch(() => ({}))]);
  return [...new Set([...comments.map((c) => c.sectionId), ...Object.keys(reactions)])];
}

async function loadReport() {
  const [blogs, saved] = await Promise.all([getBlogs(), getTemplates()]);
  const stories = await Promise.all(
    blogs.map(async (blog) => reportEntry(blog, { group: isPublished(blog) ? "published" : "drafts", threadIds: await threadIdsFor(blog.id) }))
  );
  const templates = [...BUILT_IN_TEMPLATES, ...saved].map((tpl) => reportEntry(tpl, { group: "templates" }));
  const records = new Map([...blogs, ...BUILT_IN_TEMPLATES, ...saved].map((r) => [r.id, r]));
  return { entries: [...stories, ...templates], records };
}

function ClassicPreview({ record }) {
  const canvas = useMemo(() => importCanvasLayout(record.canvas), [record.canvas]);
  if (canvas) return <CanvasReadOnlyView doc={canvas} />;
  return (record.blocks ?? []).map((block) => <BlockView key={block.id} block={block} editable={false} />);
}

function Entry({ entry, record }) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const failed = entry.checks.filter((c) => !c.ok);
  return (
    <li className={`${CARD} overflow-hidden`} style={CARD_STYLE}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        {entry.ok ? (
          <CheckCircle2 size={20} className="shrink-0 text-emerald-600" aria-label="All checks pass" />
        ) : (
          <AlertTriangle size={20} className="shrink-0 text-red-600" aria-label="Needs a look" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{entry.title}</span>
          <span className="block truncate text-xs" style={{ color: "var(--text-muted)" }}>
            {entry.id}
            {entry.builtIn ? " · built in" : ""}
            {entry.source === "story" ? " · already in the new format" : entry.source === "blocks" ? " · older block list" : ""}
            {entry.threadCount ? ` · comments on ${entry.threadCount}` : ""}
          </span>
        </span>
        <span className="hidden shrink-0 gap-2 text-xs font-semibold sm:flex">
          {entry.counts.lost > 0 && <span style={{ color: SEVERITY.lost.color }}>{entry.counts.lost} lost</span>}
          {entry.counts.changed > 0 && <span style={{ color: SEVERITY.changed.color }}>{entry.counts.changed} changed</span>}
        </span>
        <ChevronDown size={18} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      {open && (
        <div className="border-t-2 px-4 py-4" style={{ borderColor: "var(--border)" }}>
          {entry.error && (
            <p role="alert" className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              Conversion failed: {entry.error}. This one stays classic.
            </p>
          )}
          {entry.checks.length > 0 && (
            <>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                Checks {failed.length ? `(${failed.length} failed)` : "(all pass)"}
              </h3>
              <ul className="mb-4 space-y-1 text-sm">
                {entry.checks.map((c) => (
                  <li key={c.key} className="flex gap-2">
                    <span className={c.ok ? "text-emerald-600" : "text-red-600"} aria-hidden="true">
                      {c.ok ? "✓" : "✗"}
                    </span>
                    <span>
                      <strong>{c.label}:</strong> {c.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
            Lost or changed
          </h3>
          {entry.changes.length === 0 ? (
            <p className="mb-4 text-sm">Nothing: it converts as it is.</p>
          ) : (
            <ul className="mb-4 space-y-1 text-sm">
              {entry.changes.map((c) => (
                <li key={`${c.severity}${c.text}`} className="flex gap-2">
                  <span className="w-16 shrink-0 text-xs font-bold uppercase" style={{ color: SEVERITY[c.severity].color }}>
                    {SEVERITY[c.severity].label}
                  </span>
                  <span>
                    {c.text}
                    {c.count > 1 ? ` (×${c.count})` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {entry.story && record && (
            <button
              type="button"
              onClick={() => setPreview((v) => !v)}
              className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
              style={{ background: "var(--bg-panel)", color: "var(--text)" }}
            >
              {preview ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              {preview ? "Hide preview" : "Compare classic and new"}
            </button>
          )}
          {preview && (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <figure className="min-w-0">
                <figcaption className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  Classic (today)
                </figcaption>
                <div className="overflow-hidden rounded-xl border" style={{ borderColor: "var(--border)" }}>
                  <ClassicPreview record={record} />
                </div>
              </figure>
              <figure className="min-w-0">
                <figcaption className="mb-2 text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  New format
                </figcaption>
                <div className="overflow-hidden rounded-xl border" style={{ borderColor: "var(--border)", containerType: "inline-size" }}>
                  <StoryView story={entry.story} showEmpty={entry.group === "templates"} />
                </div>
              </figure>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export default function StoryConversion() {
  const { data, loading, error } = useAsync(loadReport, []);
  const [group, setGroup] = useState("published");
  const totals = useMemo(() => (data ? reportTotals(data.entries) : null), [data]);
  const shown = data?.entries.filter((e) => e.group === group) ?? [];

  const download = () => {
    const blob = new Blob([JSON.stringify(reportJson(data.entries), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `story-conversion-report-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-dvh px-4 pt-[calc(var(--nav-bottom)+3rem)] pb-16 sm:pt-[calc(var(--nav-bottom)+4.5rem)]" style={{ background: "var(--bg)" }}>
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        <Link to="/settings" className="inline-flex w-fit items-center gap-1.5 text-sm font-semibold" style={{ color: "var(--text-muted)" }}>
          <ArrowLeft size={16} aria-hidden="true" /> Settings
        </Link>
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-black tracking-tight sm:text-4xl" style={{ color: "var(--text-strong, var(--text))" }}>
              Story conversion report
            </h1>
            <p className="mt-1 text-sm" style={{ color: "var(--text-muted)" }}>
              What each story and template would look like in the new format, what it loses or changes, and whether its comment threads, Gallery
              photos, photo-map points, decoration layers and words all survive. This is a dry run: nothing is saved.
            </p>
          </div>
          {data && (
            <button
              type="button"
              onClick={download}
              className="inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
              style={{ background: "var(--bg-panel)", color: "var(--text)" }}
            >
              <Download size={15} aria-hidden="true" /> Download report
            </button>
          )}
        </header>

        {loading ? (
          <LoadingSpinner label="Converting stories (nothing is saved)…" />
        ) : error ? (
          <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
            Couldn&apos;t build the report: {errorMessage(error)}
          </p>
        ) : (
          <>
            <div role="tablist" aria-label="Report groups" className="flex flex-wrap gap-2">
              {REPORT_GROUPS.map((g) => {
                const t = totals[g.id];
                return (
                  <button
                    key={g.id}
                    role="tab"
                    type="button"
                    aria-selected={group === g.id}
                    onClick={() => setGroup(g.id)}
                    className="inline-flex h-10 items-center gap-2 rounded-full border-2 px-4 text-sm font-semibold"
                    style={{
                      borderColor: group === g.id ? "var(--border-strong)" : "var(--border)",
                      background: group === g.id ? "var(--bg-elevated)" : "transparent",
                      color: "var(--text)",
                    }}
                  >
                    {g.label}
                    <span className="text-xs" style={{ color: t.passing === t.total ? "#059669" : "#dc2626" }}>
                      {t.passing}/{t.total} pass
                    </span>
                  </button>
                );
              })}
            </div>
            {shown.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--text-muted)" }}>
                Nothing in this group.
              </p>
            ) : (
              <ul className="flex flex-col gap-3">
                {shown.map((entry) => (
                  <Entry key={`${entry.group}:${entry.id}`} entry={entry} record={data.records.get(entry.id)} />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
