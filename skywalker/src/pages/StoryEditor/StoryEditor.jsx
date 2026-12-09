import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useParams } from "react-router-dom";
import { AnimatePresence } from "framer-motion";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { Placeholder } from "@tiptap/extensions";
import { ArrowLeft, Eye, LoaderCircle, MoreHorizontal, PanelRight, Send, Upload } from "lucide-react";
import { deleteBlog, getBlogById, isPublished, setBlogVisibility, upsertBlog } from "../../lib/blogStore";
import { createPin, getPins } from "../../lib/pinStore";
import { getTrips } from "../../lib/tripStore";
import { deleteBlogAudio } from "../../lib/music";
import { formatCoords } from "../../lib/geo";
import { useCountriesGeoJson } from "../../hooks/useCountriesGeoJson";
import { detailsFromBlog, detailsPayload, detailsProblem, placeChanged, resolvePin } from "../../lib/story/storyDetails";
import DetailsPanel from "../../components/StoryEditor/DetailsPanel";
import { StoryEditorContext } from "../../components/StoryEditor/StoryEditorContext";
import { addGalleryPhotos, insertMap, insertPhotos, insertVideoLink } from "../../components/StoryEditor/mediaInsert";
import { findBlock, hasPendingUploads } from "../../lib/story/editorCommands";
import { addDecoration, newDecoration } from "../../lib/story/decorations";
import DecorationLayer from "../../components/StoryEditor/DecorationLayer";
import DecoratePicker from "../../components/StoryEditor/DecoratePicker";
import LayersPanel from "../../components/StoryEditor/LayersPanel";
import { AUTOSAVE_DELAY_MS, JOURNAL_DELAY_MS, changedElsewhere, clearJournal, isOffline, journalKey, readJournal, restoreOffer, writeJournal } from "../../lib/story/autosave";
import { reverseGeocode } from "../../lib/geocode";
import { withPlace } from "../../lib/story/storyDetails";
import { Film, ImagePlus, Images, MapPinned, RectangleHorizontal, Sparkles, SquareDashed } from "lucide-react";
import "../BlogEditor/BlogEditor.css";
import { errorMessage } from "../../lib/errors";
import { shouldBlockLeave, weatherForDirtyCheck } from "../../lib/unsavedChanges";
import { storyExtensions } from "../../lib/story/editorSchema";
import { storyForBlog } from "../../lib/story/convertStory";
import { createEmptyStory, isStory } from "../../lib/story/storyFormat";
import { groupChanges } from "../../lib/story/conversionChecks";
import { storyPageStyle } from "../../lib/story/pageStyle";
import { UNTITLED, canRestoreClassic, cleanEditorDoc, editorDocFromStory, restoreClassicPayload, storyFromEditor, storySavePayload } from "../../lib/story/storySave";
import PagePicker from "../../components/StoryEditor/PagePicker";
import { useKeyboardInset } from "../../hooks/useKeyboardInset";
import FormatToolbar from "../../components/StoryEditor/FormatToolbar";
import { TEXT_ITEMS, createSlashCommand } from "../../components/StoryEditor/slashCommand";
import { containerNodeViews, mediaNodeViews } from "../../components/StoryEditor/nodeViews";
import VisibilityToggle from "../../components/VisibilityToggle/VisibilityToggle";
import LoadingSpinner from "../../components/LoadingSpinner/LoadingSpinner";
import UnsavedChangesDialog from "../BlogEditor/UnsavedChangesDialog";
import DeletePostDialog from "../BlogEditor/DeletePostDialog";
import PostPreview from "../BlogEditor/PostPreview";
import "../../components/StoryView/StoryView.css";
import "./StoryEditor.css";

const EMPTY = [];

// States that typing doesn't replace: a save under way, no connection, a conflict to resolve.
const STICKY_STATES = new Set(["saving", "offline", "conflict"]);

/** The document as the device copy keeps it: its blocks plus its page and decorations. */
const journalDoc = (editor) => ({ ...cleanEditorDoc(editor.getJSON()), attrs: editor.state.doc.attrs });

const SAVE_LABEL = {
  saved: "Saved",
  unsaved: "Unsaved changes",
  local: "Not live yet: press Update",
  saving: "Saving…",
  error: "Not saved",
  offline: "Offline: kept on this device",
  conflict: "Changed elsewhere",
};

/** The More menu: actions that aren't everyday (classic layout, delete). */
function MoreMenu({ items, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const first = ref.current?.querySelector("button, a");
    first?.focus();
    const onDown = (e) => !ref.current?.contains(e.target) && onClose();
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="story-menu" role="menu">
      {items.map((item) =>
        item.to ? (
          <Link key={item.label} role="menuitem" to={item.to} className="story-menu-item" onClick={onClose}>
            {item.label}
          </Link>
        ) : (
          <button
            key={item.label}
            role="menuitem"
            type="button"
            className={`story-menu-item${item.danger ? " is-danger" : ""}${item.smOnly ? " story-menu-sm-only" : ""}`}
            onClick={() => {
              onClose();
              item.onSelect();
            }}
          >
            {item.label}
          </button>
        )
      )}
    </div>
  );
}

/** Shown on a story still in its classic layout: what opening it here changed, and that saving keeps a backup. */
function ConversionNotice({ changes, onDismiss }) {
  const grouped = groupChanges(changes).filter((c) => c.severity !== "info");
  return (
    <div className="story-notice" role="note">
      <p>
        Made in the classic editor. You&apos;re editing it in the new layout; saving keeps its classic page as a backup, and you can restore it from
        the ⋯ menu.
      </p>
      {grouped.length > 0 && (
        <details>
          <summary>
            {grouped.length} {grouped.length === 1 ? "thing looks" : "things look"} different
          </summary>
          <ul>
            {grouped.map((c) => (
              <li key={`${c.severity}${c.text}`}>
                {c.text}
                {c.count > 1 ? ` (×${c.count})` : ""}
              </li>
            ))}
          </ul>
        </details>
      )}
      <button type="button" className="story-notice-close" onClick={onDismiss} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}

function StoryEditorScreen({ blog: loaded, initial, conversion }) {
  const navigate = useNavigate();
  const [blog, setBlog] = useState(loaded);
  const [title, setTitle] = useState(loaded?.title && loaded.title !== UNTITLED ? loaded.title : "");
  const [saveState, setSaveState] = useState("saved");
  const [notice, setNotice] = useState(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [showConversion, setShowConversion] = useState(conversion.source === "canvas" || conversion.source === "blocks");
  const [exitOpen, setExitOpen] = useState(false);
  const [exitError, setExitError] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const storyBase = useRef(initial);
  const baseline = useRef(null);
  const titleRef = useRef(title);
  titleRef.current = title;
  const leavingRef = useRef(false);
  const keyboardInset = useKeyboardInset();

  // Details (Place, trip, dates, card, mood): a panel on desktop, a sheet on phones; closed by default.
  const [details, setDetails] = useState(() => detailsFromBlog(loaded));
  const loadedDetails = useRef(details);
  const detailsRef = useRef(details);
  detailsRef.current = details;
  // ?panel=details opens Details straight away (links that say "choose a place first").
  const [detailsOpen, setDetailsOpen] = useState(() => new URLSearchParams(window.location.search).get("panel") === "details");
  const [isPhone, setIsPhone] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const sync = () => setIsPhone(mq.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const countries = useCountriesGeoJson();
  const [pins, setPins] = useState([]);
  const [trips, setTrips] = useState([]);
  useEffect(() => {
    getPins().then(setPins, (err) => console.error("Failed to load pins", err));
    getTrips().then(setTrips, (err) => console.error("Failed to load trips", err));
  }, []);
  const trip = trips.find((t) => t.id === details.tripId) ?? null;
  const problem = detailsProblem(details, { trip });
  const [musicTrimError, setMusicTrimError] = useState(null);
  // The track as last saved: its file must survive until a save replaces it.
  const savedMusicRef = useRef(details.music);
  const discardUnsavedUpload = (m) => {
    if (m?.storagePath && m.storagePath !== savedMusicRef.current?.storagePath) deleteBlogAudio(m.storagePath);
  };
  const handleMusicChange = (next) => {
    if (next?.storagePath !== details.music?.storagePath) discardUnsavedUpload(details.music);
    setDetails((d) => ({ ...d, music: next }));
  };

  // Autosave: drafts save on their own; every change is also kept on this device (lib/story/autosave.js).
  const [changeTick, setChangeTick] = useState(0);
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  const [saveError, setSaveError] = useState(null);
  const [restore, setRestore] = useState(null); // { entry, keptAt, stale } | null
  const [conflict, setConflict] = useState(null); // the newer stored story | null
  const savingRef = useRef(false);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  const photoInputRef = useRef(null);
  const galleryInputRef = useRef(null);
  const editorRef = useRef(null);
  // Callbacks uploads report to (set each render below, once showNotice exists).
  const mediaCallbacksRef = useRef({});
  // Blocks the "/" menu offers beyond text: photo and gallery open a file picker; video and map insert a block to fill in.
  const slashItemsRef = useRef([
    ...TEXT_ITEMS,
    { id: "photo", label: "Photo", keywords: "image picture upload", Icon: ImagePlus, run: () => photoInputRef.current?.click() },
    { id: "gallery", label: "Gallery", keywords: "photos collage grid album", Icon: Images, run: () => galleryInputRef.current?.click() },
    { id: "video", label: "Video", keywords: "youtube vimeo loom clip", Icon: Film, run: (_chain, ed) => insertVideoLink(ed, "") },
    { id: "map", label: "Map", keywords: "place location globe", Icon: MapPinned, run: (_chain, ed) => insertMap(ed) },
    { id: "section", label: "Section", keywords: "background band colour full width", Icon: RectangleHorizontal, run: (chain) => chain.wrapIn("section", { background: { color: "#fbf5e6" } }) },
    { id: "box", label: "Highlight box", keywords: "callout note box card", Icon: SquareDashed, run: (chain) => chain.wrapIn("highlightBox", { shape: "rounded", padding: "md", background: { tint: "#facc15" } }) },
  ]);
  const extensions = useMemo(
    () =>
      storyExtensions({
        mediaNodes: mediaNodeViews(),
        containerNodes: containerNodeViews(),
        extra: [
          createSlashCommand(() => slashItemsRef.current),
          Placeholder.configure({ placeholder: "Start writing, or type / to add a photo, gallery, map, video, section or divider", showOnlyCurrent: true }),
        ],
      }),
    []
  );

  const editor = useEditor({
    extensions,
    // The page and decorations ride on the document (undoable); an empty story starts with one empty line.
    content: initial.doc.content.length ? editorDocFromStory(initial) : { ...editorDocFromStory(initial), content: [{ type: "paragraph" }] },
    editorProps: {
      attributes: { class: "story-editor-doc", "aria-label": "Story text", spellcheck: "true" },
      // Photo files dropped or pasted into the story become photo blocks there.
      handleDrop: (view, event, _slice, moved) => {
        const files = [...(event.dataTransfer?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (moved || !files.length || !editorRef.current) return false;
        event.preventDefault();
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (at) editorRef.current.commands.setTextSelection(at.pos);
        insertPhotos(editorRef.current, files, mediaCallbacksRef.current);
        return true;
      },
      handlePaste: (_view, event) => {
        const files = [...(event.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
        if (!files.length || !editorRef.current) return false;
        insertPhotos(editorRef.current, files, mediaCallbacksRef.current);
        return true;
      },
    },
  });
  editorRef.current = editor;

  // The page (colour, paper) lives on the document, so changing it is undoable like any edit.
  const pageAttrs = useEditorState({ editor, selector: ({ editor: e }) => e?.state.doc.attrs.page ?? null });
  const setPage = (next) => editor?.chain().focus().command(({ tr }) => (tr.setDocAttribute("page", next), true)).run();

  // Decorations live on the document too: every move, resize, layer change or delete is one undo step.
  const decorations = useEditorState({ editor, selector: ({ editor: e }) => e?.state.doc.attrs.decorations ?? EMPTY });
  const setDecorations = (next) => editor?.chain().command(({ tr }) => (tr.setDocAttribute("decorations", next), true)).run();
  const [selectedDeco, setSelectedDeco] = useState(null);
  const [decorateOpen, setDecorateOpen] = useState(false);
  const [mainEl, setMainEl] = useState(null);
  useEffect(() => {
    if (!editor) return undefined;
    const clear = () => setSelectedDeco(null);
    editor.on("focus", clear);
    return () => editor.off("focus", clear);
  }, [editor]);

  /** The innermost block (with an id) the cursor is in: where a new decoration goes. */
  const anchorAtCursor = () => {
    const { selection, doc } = editor.state;
    if (selection.node?.attrs?.id) return selection.node.attrs.id;
    const { $from } = selection;
    for (let d = $from.depth; d >= 1; d--) {
      const id = $from.node(d).attrs?.id;
      if (id) return id;
    }
    return doc.firstChild?.attrs?.id ?? null;
  };
  const addDecorationFrom = (item) => {
    const anchor = anchorAtCursor();
    if (!anchor) return showNotice("Write something first, then decorate it.");
    const deco = newDecoration(item.create(), anchor);
    setDecorations(addDecoration(decorations, deco));
    setSelectedDeco(deco.id);
    setDecorateOpen(false);
  };
  const TYPE_NAMES = { paragraph: "text", heading: "heading", blockquote: "quote", bulletList: "list", orderedList: "list", photo: "photo", gallery: "gallery", video: "video", map: "map", audio: "audio", section: "section", highlightBox: "box", horizontalRule: "divider" };
  /** What a decoration sits on, for the Layers list (null when its block was deleted). */
  const anchorInfo = (deco) => {
    const hit = editor && findBlock(editor.state.doc, deco.anchor);
    if (!hit) return null;
    const text = hit.node.textContent.trim();
    const name = deco.item ? "a gallery photo" : `the ${TYPE_NAMES[hit.node.type.name] ?? "block"}`;
    return {
      label: text ? `${name} “${text.length > 24 ? `${text.slice(0, 24)}…` : text}”` : name,
      type: deco.item ? "photo" : hit.node.type.name,
      aspect: hit.node.type.name === "photo" ? hit.node.attrs.aspect || 0.66 : deco.item ? hit.node.attrs.collage?.layout?.cellAspect ?? 1 : null,
    };
  };

  // Auto-filled weather follows the date and place (already compared), so only a hand-set value counts as an edit.
  const snapshot = useCallback(
    () =>
      editor
        ? JSON.stringify([
            titleRef.current.trim(),
            { ...detailsRef.current, weather: weatherForDirtyCheck(detailsRef.current.weather) },
            editor.state.doc.attrs,
            cleanEditorDoc(editor.getJSON()),
          ])
        : null,
    [editor]
  );
  const isDirty = useCallback(() => baseline.current !== null && snapshot() !== baseline.current, [snapshot]);

  // The baseline is taken once the editor has settled (block ids filled in on load);
  // then any work kept on this device that differs from the stored story is offered back.
  useEffect(() => {
    if (!editor) return;
    const t = setTimeout(() => {
      baseline.current = snapshot();
      const entry = readJournal(journalKey(loaded?.id));
      const offer = restoreOffer(entry, { title: titleRef.current, details: detailsRef.current, doc: journalDoc(editor) }, loaded?.updatedAt ?? null);
      if (offer) setRestore({ entry, ...offer });
    }, 0);
    const onUpdate = () => {
      setSaveState((s) => (STICKY_STATES.has(s) ? s : isDirty() ? "unsaved" : "saved"));
      setChangeTick((n) => n + 1);
    };
    editor.on("update", onUpdate);
    return () => {
      clearTimeout(t);
      editor.off("update", onUpdate);
    };
  }, [editor, snapshot, isDirty, loaded?.id, loaded?.updatedAt]);

  useEffect(() => {
    setSaveState((s) => (STICKY_STATES.has(s) ? s : isDirty() ? "unsaved" : "saved"));
  }, [title, details, isDirty]);
  // Back online: try again.
  useEffect(() => {
    if (online) setSaveState((s) => (s === "offline" ? "unsaved" : s));
  }, [online]);

  // Leaving with unsaved work: the browser's own prompt on close/reload, our dialog otherwise.
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  useEffect(() => {
    const onBeforeUnload = (e) => {
      if (!isDirtyRef.current()) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);
  const blocker = useBlocker(useCallback((nav) => shouldBlockLeave(nav, { leaving: leavingRef.current, isDirty: () => isDirtyRef.current() }), []));
  const leaveBlocked = blocker.state === "blocked";
  const leave = (to, options) => {
    leavingRef.current = true;
    navigate(to, options);
  };

  const noticeTimer = useRef(null);
  const showNotice = (text) => {
    setNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 4000);
  };
  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  // A photo's own date and place fill a story that has none yet (as the classic editor does); never overwrite what's set.
  const onDetected = (extracted) => {
    const d = detailsRef.current;
    const fresh = !blog?.id && d.startDate === loadedDetails.current.startDate;
    if (fresh && extracted.dateSource === "exif" && extracted.dateTaken) setDetails((prev) => ({ ...prev, startDate: extracted.dateTaken }));
    if (!d.place.coords && extracted.lat != null && extracted.lng != null) {
      reverseGeocode(extracted.lat, extracted.lng)
        .catch(() => null)
        .then((placeName) => {
          setDetails((prev) => (prev.place.coords ? prev : withPlace(prev, { lat: extracted.lat, lng: extracted.lng, placeName, label: prev.place.name || placeName?.split(", ")[0] }, countries)));
          showNotice(`Place set from the photo${placeName ? `: ${placeName}` : ""}. Change it in Details.`);
        });
    }
  };
  const onProgress = (done, total) => {
    if (total > 1) showNotice(done < total ? `Uploading photos: ${done} of ${total} done…` : `${total} photos uploaded.`);
  };
  mediaCallbacksRef.current = { onError: showNotice, onDetected, onProgress };

  const currentStory = () => storyFromEditor(storyBase.current, editor.getJSON());
  const published = isPublished(blog);

  /**
   * Saves title, story and details. `status` only when publishing; `live`
   * (Publish, or Update of a published story) files it under a globe pin,
   * creating one if its place has none. A draft never creates a pin.
   * Returns the stored post, or null.
   */
  const persist = async (status, onError = showNotice, { live = false, auto = false, force = false } = {}) => {
    if (!editor || savingRef.current) return null;
    // An autosave fails quietly: the status says why; a save you asked for says it out loud.
    const fail = (message, state = "error") => {
      setSaveError(message);
      setSaveState(state);
      if (!auto) onError(message);
      return null;
    };
    if (hasPendingUploads(editor.state.doc)) {
      if (auto) return null;
      return fail("Photos are still uploading. Save again once they're done.", isDirty() ? "unsaved" : "saved");
    }
    const d = detailsRef.current;
    const currentTrip = trips.find((t) => t.id === d.tripId) ?? null;
    const issue = detailsProblem(d, { trip: currentTrip, forPublish: live }) ?? (musicTrimError ? `Background music: ${musicTrimError}` : null);
    if (issue) {
      if (!auto && !isPhone) setDetailsOpen(true);
      return fail(issue);
    }
    savingRef.current = true;
    setSaveState("saving");
    try {
      // Never overwrite a version saved in another tab or device without asking.
      if (blog?.id && !force) {
        const stored = await getBlogById(blog.id);
        if (changedElsewhere(stored, blog)) {
          setConflict(stored);
          return fail("This story was changed somewhere else since you opened it.", "conflict");
        }
      }
      const story = currentStory();
      // What this save sends: typing that happens while it's on its way stays unsaved.
      const sent = snapshot();
      const changedPlace = placeChanged(d, loadedDetails.current);
      let { pinId, needsNewPin } = resolvePin(d, { pins, trip: currentTrip, prevPinId: blog?.pinId ?? null, placeChanged: changedPlace, pinPending: Boolean(blog?.pinPending) });
      if (needsNewPin && live) {
        const pin = await createPin({
          countryCode: d.countryCode,
          countryName: d.countryName,
          city: d.city.trim(),
          lat: d.place.coords.lat,
          lng: d.place.coords.lng,
          title: d.place.label || d.place.name.trim() || [d.city.trim(), d.countryName].filter(Boolean).join(", ") || formatCoords(d.place.coords.lat, d.place.coords.lng),
          placeName: d.place.label,
        });
        setPins((prev) => [...prev, pin]);
        pinId = pin.id;
        needsNewPin = false;
      }
      const saved = await upsertBlog({
        ...storySavePayload(blog, { title, story, status }),
        ...detailsPayload(d, countries),
        pinId,
        pinPending: needsNewPin,
        tripId: currentTrip ? currentTrip.id : null,
        stopId: currentTrip && d.stopId ? d.stopId : null,
      });
      const firstSave = !blog?.id;
      setBlog(saved);
      storyBase.current = saved.story ?? story;
      loadedDetails.current = d;
      baseline.current = sent;
      setSaveError(null);
      setConflict(null);
      setSaveState(isDirty() ? (isPublished(saved) ? "local" : "unsaved") : "saved");
      setShowConversion(false);
      // Saved: the copy kept on this device is no longer needed (unless more was typed meanwhile).
      if (!isDirty()) {
        clearJournal(journalKey(saved.id));
        clearJournal(journalKey(null));
      }
      // The saved post no longer points at the previous music upload, so its file can go.
      const previousMusic = savedMusicRef.current;
      savedMusicRef.current = d.music;
      if (previousMusic?.storagePath && previousMusic.storagePath !== d.music?.storagePath) deleteBlogAudio(previousMusic.storagePath);
      // A new story now has an address; switch to it without reloading the editor.
      if (firstSave) window.history.replaceState(window.history.state, "", `/blogs/edit/${saved.id}?editor=new`);
      return saved;
    } catch (err) {
      console.error(err);
      if (isOffline(err)) return fail("You're offline. Your changes are kept on this device and will save when you're back online.", "offline");
      return fail(`Couldn't save: ${errorMessage(err)}`);
    } finally {
      savingRef.current = false;
    }
  };

  // Every change is kept on this device a moment after it's made; a draft
  // also saves itself (never a published story: that waits for Update).
  useEffect(() => {
    if (!editor || baseline.current === null || restore) return;
    if (!isDirty()) return;
    const key = journalKey(blog?.id);
    const keep = setTimeout(() => {
      const kept = writeJournal(key, { title: titleRef.current, details: detailsRef.current, doc: journalDoc(editor), baseUpdatedAt: blog?.updatedAt ?? null });
      if (!kept) setSaveError("This browser isn't keeping a backup copy (private window or storage full). Save often.");
      if (published) setSaveState((s) => (s === "saving" || s === "conflict" ? s : "local"));
    }, JOURNAL_DELAY_MS);
    let save;
    const empty = !titleRef.current.trim() && cleanEditorDoc(editor.getJSON()).content.length === 0;
    if (!published && online && !empty && !conflict) save = setTimeout(() => persist(undefined, showNotice, { auto: true }), AUTOSAVE_DELAY_MS);
    return () => {
      clearTimeout(keep);
      clearTimeout(save);
    };
    // persist/showNotice change every render; the timers only need the latest values when they fire.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeTick, title, details, online, editor, restore, conflict, published, blog?.id]);

  const handlePublish = async () => {
    const saved = await persist("published", showNotice, { live: true });
    if (saved) leave(`/blogs/${saved.id}`);
  };

  const handleUpdate = async () => {
    const saved = await persist(undefined, showNotice, { live: true });
    if (saved) showNotice("Updated: readers see your changes now.");
  };

  const handleRestoreClassic = async () => {
    if (isDirty()) {
      showNotice("Save or undo your changes first.");
      return;
    }
    if (
      !window.confirm(
        "Go back to this story's classic page? The new-layout version is kept as a backup, so this can be undone later. Edits you made in the new layout won't show on the classic page."
      )
    )
      return;
    try {
      const saved = await upsertBlog(restoreClassicPayload(blog));
      leave(`/blogs/edit/${saved.id}`, { replace: true });
    } catch (err) {
      showNotice(`Couldn't restore the classic page: ${errorMessage(err)}`);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteBlog(blog.id);
    } catch (err) {
      setDeleteError(`Couldn't delete this story: ${errorMessage(err)}`);
      setDeleting(false);
      return;
    }
    discardUnsavedUpload(detailsRef.current.music);
    leave(published ? "/blogs" : "/blogs/drafts", { replace: true, state: { flash: `Deleted “${title.trim() || UNTITLED}”` } });
  };

  const handleBack = (e) => {
    if (!isDirty()) return;
    e.preventDefault();
    setExitOpen(true);
  };
  const handleExitSave = async () => {
    setExitError(null);
    const saved = await persist(undefined, setExitError, { live: published });
    if (!saved) return;
    if (leaveBlocked) {
      leavingRef.current = true;
      blocker.proceed();
    } else leave(published ? `/blogs/${saved.id}` : "/blogs/drafts");
  };
  const handleExitDiscard = () => {
    discardUnsavedUpload(detailsRef.current.music);
    setExitOpen(false);
    if (leaveBlocked) {
      leavingRef.current = true;
      blocker.proceed();
    } else leave(blog?.id && published ? `/blogs/${blog.id}` : "/blogs");
  };
  const closeExit = useCallback(() => {
    setExitOpen(false);
    setExitError(null);
    if (blocker.state === "blocked") blocker.reset();
  }, [blocker]);

  const openPreview = () => {
    const story = currentStory();
    setPreview({
      blog: { ...(blog ?? { id: "preview", status: "draft" }), ...detailsPayload(detailsRef.current, countries), title: title.trim() || UNTITLED, story },
      trip,
    });
  };

  // Docs-style shortcuts on top of the editor's own: save, link, Details.
  // Listened for on the whole page, so they work wherever focus is (a closed
  // popover leaves it on the page body).
  const shortcutRef = useRef(null);
  shortcutRef.current = (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      published ? handleUpdate() : persist();
    } else if (mod && e.altKey && e.key.toLowerCase() === "d") {
      // Ctrl+Alt+D: open or close Details.
      e.preventDefault();
      setDetailsOpen((v) => !v);
    } else if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      setLinkOpen(true);
    }
  };
  useEffect(() => {
    const onKey = (e) => shortcutRef.current?.(e);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleVisibility = async () => {
    try {
      setBlog(await setBlogVisibility(blog.id, false));
      showNotice("Now private: only you can see this story.");
    } catch (err) {
      showNotice(`Couldn't make this story private: ${errorMessage(err)}`);
    }
  };

  const menuItems = [
    // On phones the Public/Private switch lives here (the bar has no room for it).
    published && { label: "Make private", smOnly: true, onSelect: toggleVisibility },
    !published && blog?.id && { label: "Save draft", onSelect: () => persist() },
    canRestoreClassic(blog) && { label: "Restore classic layout", onSelect: handleRestoreClassic },
    blog?.id && !isStory(blog.story) && { label: "Open in the classic editor", to: `/blogs/edit/${blog.id}` },
    blog?.id && { label: "Delete story", danger: true, onSelect: () => setDeleteOpen(true) },
  ].filter(Boolean);

  const page = storyPageStyle(pageAttrs);
  const saving = saveState === "saving";
  const shownState = saveState === "unsaved" && published ? "local" : saveState;

  const applyRestore = () => {
    const { entry } = restore;
    setTitle(entry.title ?? "");
    setDetails(entry.details ?? detailsRef.current);
    editor.commands.setContent(entry.doc);
    setRestore(null);
    showNotice(published ? "Restored. Press Update when you're ready to publish the changes." : "Restored. It saves in a moment.");
  };
  const discardRestore = () => {
    clearJournal(journalKey(blog?.id));
    setRestore(null);
  };
  const toolButton = (label, title, Icon, onClick) => (
    <button key={label} type="button" className="format-btn" aria-label={title} title={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      <Icon size={18} aria-hidden="true" />
      <span className="format-btn-text">{label}</span>
    </button>
  );
  const insertButtons = [
    toolButton("Photo", "Insert photos (or drop them into the story)", ImagePlus, () => photoInputRef.current?.click()),
    toolButton("Section", "Put the selected blocks in a full-width section with its own background", RectangleHorizontal, () =>
      editor.chain().focus().wrapIn("section", { background: { color: "#fbf5e6" } }).run()
    ),
    toolButton("Box", "Put the selected blocks in a highlight box", SquareDashed, () =>
      editor.chain().focus().wrapIn("highlightBox", { shape: "rounded", padding: "md", background: { tint: "#facc15" } }).run()
    ),
    toolButton("Decorate", "Add a sticker, tape or stamp to the block the cursor is in", Sparkles, () => setDecorateOpen((v) => !v)),
  ];

  return (
    <StoryEditorContext.Provider value={mediaCallbacksRef.current}>
    <div className="story-editor" style={page.style}>
      <header className="story-editor-bar">
        <div className="story-editor-bar-row">
          <Link to={blog?.id && published ? `/blogs/${blog.id}` : "/blogs"} onClick={handleBack} className="story-bar-btn story-bar-back" aria-label="Back">
            <ArrowLeft size={18} aria-hidden="true" />
            <span className="story-bar-label">Back</span>
          </Link>
          <label className="sr-only" htmlFor="story-title">
            Title
          </label>
          <input id="story-title" className="story-title-input" placeholder="Untitled story" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
          <span className={`story-save-state is-${shownState}`} role="status" aria-live="polite" title={saveError ?? SAVE_LABEL[shownState]}>
            {saving ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <span className="story-save-dot" aria-hidden="true" />}
            <span className="story-save-text">{SAVE_LABEL[shownState]}</span>
          </span>
          <button type="button" className="story-bar-btn story-bar-hide-sm" onClick={openPreview}>
            <Eye size={16} aria-hidden="true" />
            <span>Preview</span>
          </button>
          {published && (
            <span className="story-bar-hide-sm">
              <VisibilityToggle blog={blog} onChange={setBlog} />
            </span>
          )}
          <button
            type="button"
            className={`story-bar-btn${detailsOpen ? " is-on" : ""}${problem ? " has-problem" : ""}`}
            aria-expanded={detailsOpen}
            aria-controls={isPhone ? undefined : "story-details"}
            onClick={() => setDetailsOpen((v) => !v)}
            title={problem ?? "Place, trip, dates, cover, weather, vibes, music"}
          >
            <PanelRight size={16} aria-hidden="true" />
            <span className="story-bar-label">Details</span>
          </button>
          <div className="story-menu-wrap">
            <button type="button" className="story-bar-btn" aria-haspopup="menu" aria-expanded={menuOpen} aria-label="More" onClick={() => setMenuOpen((v) => !v)}>
              <MoreHorizontal size={18} aria-hidden="true" />
            </button>
            {menuOpen && (
              <MoreMenu
                items={[{ label: "Preview", onSelect: openPreview, smOnly: true }, ...menuItems]}
                onClose={() => setMenuOpen(false)}
              />
            )}
          </div>
          {published ? (
            <button type="button" className="story-bar-btn story-bar-primary" onClick={handleUpdate} disabled={saving || deleting}>
              <Upload size={16} aria-hidden="true" />
              <span>Update</span>
            </button>
          ) : (
            <button type="button" className="story-bar-btn story-bar-primary" onClick={handlePublish} disabled={saving || deleting}>
              <Send size={16} aria-hidden="true" />
              <span>Publish</span>
            </button>
          )}
        </div>
        {editor && <FormatToolbar editor={editor} linkOpen={linkOpen} onLinkOpenChange={setLinkOpen} className="story-toolbar-top" extra={insertButtons} />}
        {decorateOpen && <DecoratePicker onPick={addDecorationFrom} onClose={() => setDecorateOpen(false)} />}
      </header>

      {restore && (
        <div className="story-notice is-warning" role="alert">
          <p>
            You have changes from {new Date(restore.keptAt).toLocaleString()} kept on this device that were never saved.
            {restore.stale && " The story has been saved somewhere else since then; restoring and saving would replace that version."}
          </p>
          <div className="story-notice-actions">
            <button type="button" className="story-bar-btn story-bar-primary" onClick={applyRestore}>
              Restore them
            </button>
            <button type="button" className="story-bar-btn" onClick={discardRestore}>
              Discard
            </button>
          </div>
        </div>
      )}
      {conflict && (
        <div className="story-notice is-warning" role="alert">
          <p>
            This story was changed somewhere else (another tab or device) since you opened it. Your version is kept on this device.
          </p>
          <div className="story-notice-actions">
            <button type="button" className="story-bar-btn" onClick={() => window.location.reload()}>
              Open the newer version
            </button>
            <button
              type="button"
              className="story-bar-btn"
              onClick={() => {
                setConflict(null);
                setSaveState("unsaved");
                persist(undefined, showNotice, { live: published, force: true });
              }}
            >
              Replace it with mine
            </button>
          </div>
        </div>
      )}
      {showConversion && <ConversionNotice changes={conversion.changes} onDismiss={() => setShowConversion(false)} />}

      <div className={`story-editor-body${detailsOpen && !isPhone ? " has-panel" : ""}`}>
        <main className="story-editor-main" ref={setMainEl}>
          <div className="story-view story-view--bare">
            <div className="story-column">
              <EditorContent editor={editor} />
            </div>
          </div>
          {editor && mainEl && (
            <DecorationLayer editor={editor} container={mainEl} decorations={decorations} selectedId={selectedDeco} onSelect={setSelectedDeco} onChange={setDecorations} />
          )}
        </main>
        {detailsOpen && (
          <div id="story-details" className="story-details-slot">
            <DetailsPanel
              details={details}
              onChange={setDetails}
              trips={trips}
              countries={countries}
              problem={problem}
              onError={showNotice}
              onMusicChange={handleMusicChange}
              onTrimErrorChange={setMusicTrimError}
              musicMuted={Boolean(preview)}
              weatherSynced={blog?.weather !== undefined}
              sheet={isPhone}
              onClose={() => setDetailsOpen(false)}
              extra={
                <>
                  <section className="details-section">
                    <h3 className="details-heading">Page</h3>
                    <PagePicker page={pageAttrs} onChange={setPage} />
                  </section>
                  <section className="details-section">
                    <h3 className="details-heading">Layers</h3>
                    <LayersPanel decorations={decorations} selectedId={selectedDeco} onSelect={setSelectedDeco} onChange={setDecorations} anchorInfo={anchorInfo} />
                  </section>
                </>
              }
            />
          </div>
        )}
      </div>

      {editor && (
        <div className="story-toolbar-bottom" style={{ bottom: keyboardInset }}>
          <FormatToolbar editor={editor} linkOpen={false} onLinkOpenChange={setLinkOpen} extra={insertButtons} />
        </div>
      )}

      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          insertPhotos(editor, e.target.files, mediaCallbacksRef.current);
          e.target.value = "";
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          addGalleryPhotos(editor, null, e.target.files, mediaCallbacksRef.current);
          e.target.value = "";
        }}
      />

      <div className="story-editor-toast" role="status" aria-live="polite">
        {notice && <p>{notice}</p>}
      </div>

      <AnimatePresence>
        {(exitOpen || leaveBlocked) && (
          <UnsavedChangesDialog
            saveLabel={published ? "Update" : "Save draft"}
            saving={saving}
            error={exitError}
            onSave={handleExitSave}
            onDiscard={handleExitDiscard}
            onCancel={closeExit}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {deleteOpen && (
          <DeletePostDialog
            title={title.trim() || UNTITLED}
            isPublished={published}
            deleting={deleting}
            error={deleteError}
            onConfirm={handleDelete}
            onCancel={() => {
              setDeleteOpen(false);
              setDeleteError(null);
            }}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>{preview && <PostPreview blog={preview.blog} trip={preview.trip} onClose={() => setPreview(null)} />}</AnimatePresence>
    </div>
    </StoryEditorContext.Provider>
  );
}

/** The story editor (new layout). Loads the story, converting a classic one on the spot (nothing is written until you save). */
export default function StoryEditor() {
  const { id } = useParams();
  const [state, setState] = useState(() => (id ? { status: "loading" } : { status: "ready", blog: null, initial: createEmptyStory(), conversion: { source: "empty", changes: [] } }));

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    getBlogById(id)
      .then((blog) => {
        if (cancelled) return;
        if (!blog) return setState({ status: "missing" });
        const { story, changes, source } = storyForBlog(blog);
        setState({ status: "ready", blog, initial: story, conversion: { source, changes } });
      })
      .catch((err) => {
        console.error(err);
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state.status === "loading") return <LoadingSpinner fullPage size="lg" label="Loading story…" />;
  if (state.status !== "ready") {
    return (
      <div className="story-editor-status">
        <p>{state.status === "missing" ? "That story doesn't exist." : "Couldn't load this story."}</p>
        <Link to="/blogs">← Back to all stories</Link>
      </div>
    );
  }
  return <StoryEditorScreen key={state.blog?.id ?? "new"} blog={state.blog} initial={state.initial} conversion={state.conversion} />;
}
