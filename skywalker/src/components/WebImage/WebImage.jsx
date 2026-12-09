import { forwardRef, useCallback, useLayoutEffect, useRef, useState } from "react";
import { hasWebCopies, responsiveImage, webCopiesEnabled, webCopyUrl } from "../../lib/webCopies";

// sizes="measure": the image's width isn't known ahead (a photo placed
// anywhere on a scaled scrapbook page), so it's measured first, then the
// copy that fits is loaded.
const MEASURE = "measure";

/**
 * An <img> for an uploaded photo that loads the smallest web copy that fits
 * (lib/webCopies.js): pass the address the story or photo saved as `src`
 * and how wide it shows as `sizes` (CSS sizes syntax, or "measure").
 * Anything that isn't an uploaded photo (a pasted link, a data URL, a
 * sticker) renders as a plain <img>.
 *
 * `copies` ({ w480, w960 }) gives the smaller copies directly, for photos
 * whose copies don't follow from the address (the photo map's); `src` is
 * then the 1600px image.
 *
 * `only` (480 or 960) always loads that one copy, whatever the screen: for
 * small thumbnails where the next size up would be wasted.
 *
 * If a copy is missing (a photo the W3 script hasn't reached yet), it falls
 * back to the saved address, which always works.
 */
const WebImage = forwardRef(function WebImage({ src, sizes, copies = null, only = null, alt = "", onError, ...rest }, forwardedRef) {
  // Remembered per address, so a new src gets its copies tried again.
  const [failedSrc, setFailedSrc] = useState(null);
  const measuring = sizes === MEASURE && webCopiesEnabled() && hasWebCopies(src);
  const [measured, setMeasured] = useState(null);
  const ownRef = useRef(null);
  const ref = useCallback(
    (el) => {
      ownRef.current = el;
      if (typeof forwardedRef === "function") forwardedRef(el);
      else if (forwardedRef) forwardedRef.current = el;
    },
    [forwardedRef]
  );

  useLayoutEffect(() => {
    if (!measuring) return;
    // getBoundingClientRect includes the page's scale transform: what the screen shows.
    const width = Math.round(ownRef.current?.getBoundingClientRect().width ?? 0);
    setMeasured(width > 0 ? `${width}px` : "100vw");
  }, [measuring, src]);

  const waiting = measuring && !measured;
  const given = copies?.w480 && copies?.w960 && sizes !== MEASURE;
  const image =
    failedSrc === src
      ? { src }
      : only
        ? { src: copies?.[`w${only}`] ?? (webCopiesEnabled() ? webCopyUrl(src, only) : src) }
        : waiting
          ? { src: null }
          : given
            ? { src: copies.w960, srcSet: `${copies.w480} 480w, ${copies.w960} 960w, ${src} 1600w`, sizes }
            : responsiveImage(src, measuring ? measured : sizes);
  return (
    <img
      ref={ref}
      {...rest}
      alt={alt}
      src={image.src ?? undefined}
      srcSet={image.srcSet}
      sizes={image.sizes}
      onError={(e) => {
        // A copy failed (not the saved address itself): use the saved address.
        if (image.src !== src && failedSrc !== src) setFailedSrc(src);
        else onError?.(e);
      }}
    />
  );
});

export default WebImage;

