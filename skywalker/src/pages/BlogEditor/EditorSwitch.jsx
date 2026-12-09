import { lazy } from "react";
import { useSearchParams } from "react-router-dom";
import BlogEditor from "./BlogEditor";

// The story editor (new layout) loads only when it's asked for, so the classic
// editor's page doesn't download it.
const StoryEditor = lazy(() => import("../StoryEditor/StoryEditor"));

/** ?editor=new opens the story editor; otherwise the classic editor. */
export default function EditorSwitch() {
  const [params] = useSearchParams();
  return params.get("editor") === "new" ? <StoryEditor /> : <BlogEditor />;
}
