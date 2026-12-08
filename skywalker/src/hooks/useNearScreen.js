import { useEffect, useRef, useState } from "react";

/**
 * True once the returned ref's element comes within `margin` of the
 * viewport, and stays true. Browsers without IntersectionObserver get true
 * straight away.
 * @param {string} [margin] - IntersectionObserver rootMargin
 */
export function useNearScreen(margin = "600px 0px") {
  const ref = useRef(null);
  const [near, setNear] = useState(() => typeof IntersectionObserver === "undefined");

  useEffect(() => {
    if (near) return undefined;
    const el = ref.current;
    if (!el) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: margin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [near, margin]);

  return [ref, near];
}
