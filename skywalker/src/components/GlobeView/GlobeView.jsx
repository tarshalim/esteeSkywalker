import { lazy, Suspense, useEffect, useRef, useState } from "react";
import LoadingSpinner from "../LoadingSpinner/LoadingSpinner";

// Its own chunk (with MapLibre): pages without a globe never download it.
const GlobeMap = lazy(() => import("../GlobeMap/GlobeMap"));

// Start loading about a screen before the globe scrolls into view.
const NEAR_VIEW_MARGIN = "100% 0px";

/** True once `ref`'s element has come near the viewport (or always, if not deferring). */
function useNearViewport(ref, enabled) {
  const [near, setNear] = useState(!enabled);
  useEffect(() => {
    if (near || !ref.current) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: NEAR_VIEW_MARGIN }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near, ref]);
  return near;
}

/**
 * The globe (GlobeMap), loaded on demand; props and ref pass straight
 * through. `deferUntilVisible` (the homepage, where the globe sits below
 * the stories) waits until it's about to scroll into view before
 * downloading the map at all; until then the ref is null.
 */
export default function GlobeView({ deferUntilVisible = false, ...props }) {
  const holderRef = useRef(null);
  const near = useNearViewport(holderRef, deferUntilVisible);
  if (!near) return <div ref={holderRef} style={{ width: "100%", height: "100%" }} aria-hidden="true" />;
  return (
    <Suspense fallback={<LoadingSpinner overlay size="lg" label="Loading globe…" />}>
      <GlobeMap {...props} />
    </Suspense>
  );
}
