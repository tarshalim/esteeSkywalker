import { lazy } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import BlogEditor from "./BlogEditor";
import { chooseEditor } from "../../lib/story/editorChoice";
import { useTour } from "../../lib/tour";

// The story editor (new layout) loads only when it's used, so the classic
// editor's page doesn't download it.
const StoryEditor = lazy(() => import("../StoryEditor/StoryEditor"));

/** A new story opens the story editor; see chooseEditor for when the classic one stays. */
export default function EditorSwitch() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { isActive } = useTour();
  return chooseEditor({ isNew: !id, params, tourActive: isActive }) === "new" ? <StoryEditor /> : <BlogEditor />;
}
