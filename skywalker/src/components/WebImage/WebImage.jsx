import { forwardRef, useState } from "react";
import { responsiveImage } from "../../lib/webCopies";

/**
 * An <img> for an uploaded photo that loads the smallest web copy that fits
 * (lib/webCopies.js): pass the address the story or photo saved as `src`
 * and how wide it shows as `sizes`. Anything that isn't an uploaded photo
 * (a pasted link, a data URL, a sticker) renders as a plain <img>.
 *
 * If a copy is missing (a photo the W3 script hasn't reached yet), it falls
 * back to the saved address, which always works.
 */
const WebImage = forwardRef(function WebImage({ src, sizes, alt = "", onError, ...rest }, ref) {
  // Remembered per address, so a new src gets its copies tried again.
  const [failedSrc, setFailedSrc] = useState(null);
  const image = failedSrc === src ? { src } : responsiveImage(src, sizes);
  return (
    <img
      ref={ref}
      {...rest}
      alt={alt}
      src={image.src ?? undefined}
      srcSet={image.srcSet}
      sizes={image.sizes}
      onError={(e) => {
        if (image.srcSet && failedSrc !== src) setFailedSrc(src);
        else onError?.(e);
      }}
    />
  );
});

export default WebImage;
