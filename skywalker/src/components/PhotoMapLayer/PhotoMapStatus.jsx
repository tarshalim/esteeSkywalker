import { LoaderCircle } from "lucide-react";
import "./PhotoMapStatus.css";

/**
 * A quiet chip at the top of the globe while the photo map loads, or if it
 * failed. (Sample data in development is tagged next to the sheet's title.)
 */
export default function PhotoMapStatus({ status }) {
  let content = null;
  if (status === "loading") {
    content = (
      <>
        <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> Loading photos…
      </>
    );
  } else if (status === "error") {
    content = "Couldn’t load the photo map. Pins and stories still work.";
  }
  return (
    <p className="photo-map-status" role="status" aria-live="polite" hidden={!content}>
      {content}
    </p>
  );
}
