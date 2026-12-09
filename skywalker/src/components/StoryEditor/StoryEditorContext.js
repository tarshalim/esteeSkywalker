import { createContext, useContext } from "react";

/**
 * What block views inside the editor need from the editor page: report an
 * error, pass on a photo's metadata (to fill an empty date or place), report
 * upload progress. Node views render inside the editor's React tree, so they
 * can read it.
 */
export const StoryEditorContext = createContext({ onError: () => {}, onDetected: () => {}, onProgress: () => {} });

export const useStoryEditorContext = () => useContext(StoryEditorContext);
