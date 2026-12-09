import { useEffect, useState } from "react";
import { fittingCopyUrl } from "../../lib/webCopies";

/**
 * For a CSS background showing an uploaded photo `cssPx` wide: the copy that
 * fits, or the saved address if that copy can't be loaded.
 */
export function useWebCopyBackground(url, cssPx) {
  const copy = fittingCopyUrl(url, cssPx);
  const [failed, setFailed] = useState(null);
  useEffect(() => {
    if (!copy || copy === url) return undefined;
    let live = true;
    const probe = new Image();
    probe.onerror = () => live && setFailed(copy);
    probe.src = copy;
    return () => {
      live = false;
    };
  }, [copy, url]);
  return failed === copy ? url : copy;
}
