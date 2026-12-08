import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Crop, ImagePlus, MapPin, Maximize } from "lucide-react";
import { deleteOrphanedMedia, fileToUrl } from "../../lib/files";
import { START_RECT, cropImageFile, isCroppable, isFullRect } from "../../lib/cropRect";
import PhotoCropper from "../PhotoCropper/PhotoCropper";
import { extractPhotoMetadata, formatFileSize, isUploadableMedia, isVideoFile } from "../../lib/exif";
import { cityFromPlaceName, reverseGeocode } from "../../lib/geocode";
import { useCountriesGeoJson } from "../../hooks/useCountriesGeoJson";
import { findCountryForPoint, continentForCountryCode, centroidForCountryCode, distanceKm } from "../../lib/geo";
import { COUNTRY_TO_CONTINENT, countryCodeToFlagEmoji } from "../../lib/countries";
import { createPin, pinsNear } from "../../lib/pinStore";
import { saveTrip } from "../../lib/tripStore";
import { NEW_TRIP, emptyTripDraft, isWithinTrip, parseTags, tripCovering, validateTrip } from "../../lib/hierarchy";
import { formatDate, formatDateRange } from "../../lib/dateFilters";
import CountrySelect from "../CountrySelect/CountrySelect";
import MediaView from "../MediaView/MediaView";
import TripSelect from "../TripPicker/TripSelect";
import Select from "../Select/Select";
import { errorMessage } from "../../lib/errors";
import "./PhotoUploadModal.css";

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

/** Location select value for "create a location at the photo's GPS spot". */
const NEW_LOCATION = "new";

/**
 * Field-label marker for a value pre-filled from the file: "from photo" (+ Clear)
 * while untouched, or a Restore button once the user has changed it.
 */
function AutoFillHint({ value, auto, source, onClear, onRestore }) {
  if (auto == null || auto === "") return null;
  if (value === auto) {
    return (
      <span className="upload-modal-auto">
        <em>✨ from {source}</em>
        {onClear && (
          <button type="button" onClick={onClear}>
            Clear
          </button>
        )}
      </span>
    );
  }
  return (
    <span className="upload-modal-auto">
      <button type="button" onClick={onRestore} title={`Restore the value from the ${source}`}>
        ↺ Restore
      </button>
    </span>
  );
}

/** A blob: URL for `file` while it's set, revoked when it changes or on unmount. */
function useObjectUrl(file) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return undefined;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

/**
 * "Add Photos" flow for the globe's Grid: picks (or drops) a file, extracts EXIF
 * date/time, GPS and camera client-side (src/lib/exif.js), resolves GPS to a
 * country via point-in-polygon against countries.geojson (src/lib/geo.js)
 * and to a "City, Country" name via Photon (src/lib/geocode.js), and falls
 * back to manual Country/Date input when EXIF/GPS is missing or absent.
 *
 * Then files it in the hierarchy: Location -> Trip -> standalone in the trip's
 * gallery, or attached to one of the trip's posts. GPS + capture date pick the
 * nearest location and the trip covering that day; with no such trip, a
 * quick-create prompt offers one. A photo can also stay unfiled. New
 * locations/trips are created on submit.
 *
 * Several files can be picked or dropped at once: they queue up and are
 * reviewed one by one, each with its own EXIF, while the filing choices
 * (location, trip, post, tags) carry over to the next.
 *
 * A still photo can optionally be cropped before it's added: the crop is
 * cut from the original file in the browser (lib/cropRect) and uploaded in
 * place of the full image, whose earlier upload is then removed. Full
 * image stays the default.
 *
 * @param {{
 *   pins: import("../../types/hierarchy").Location[],
 *   trips: import("../../types/hierarchy").Trip[],
 *   blogs: import("../../types/hierarchy").BlogPost[],
 *   initialPinId?: ?string,
 *   initialTripId?: ?string,
 *   onClose: () => void,
 *   // Throws to keep the modal open. `more`: files are still queued, so stay open;
 *   // `added`: photos added in this session, this one included.
 *   onSubmit: (photo: object, batch: { more: boolean, added: number }) => Promise<void>,
 * }} props
 */
export default function PhotoUploadModal({ pins = [], trips = [], blogs = [], initialPinId = null, initialTripId = null, onClose, onSubmit }) {
  const countries = useCountriesGeoJson();
  const fileInputRef = useRef(null);

  const [previewUrl, setPreviewUrl] = useState(null);
  const [mediaType, setMediaType] = useState("image"); // "image" | "video"
  const [error, setError] = useState(null);
  const [coords, setCoords] = useState(null); // { lat, lng } | null
  const [country, setCountry] = useState(null); // { code, name } | null
  const [locationName, setLocationName] = useState("");
  // Refs, not state: read inside the async EXIF/geocode callbacks after the user may have typed.
  const locationTouchedRef = useRef(false);
  const pickTokenRef = useRef(0); // ignores results from a file that was since replaced
  const [date, setDate] = useState(() => trips.find((t) => t.id === initialTripId)?.startDate ?? todayISO());
  const [time, setTime] = useState(""); // "HH:MM" | "" (unknown)
  const [camera, setCamera] = useState("");
  const [placeName, setPlaceName] = useState(null); // reverse-geocoded "Kyoto, Japan"
  const [exifFound, setExifFound] = useState(null); // { date, location } once a file is read
  const [fileInfo, setFileInfo] = useState(null); // { width, height, fileSize, gps, dateSource } of the picked file
  // Values pre-filled from the file, so each field can show "from photo" / Restore.
  const [autoFilled, setAutoFilled] = useState({});
  const [suggestDismissed, setSuggestDismissed] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [detectedNote, setDetectedNote] = useState(null);
  const [saving, setSaving] = useState(false);
  const [caption, setCaption] = useState("");
  const [tagsText, setTagsText] = useState("");
  // Multi-select: files waiting after the current one, and how many were added so far.
  const [queue, setQueue] = useState([]);
  const [addedCount, setAddedCount] = useState(0);
  // Loaded from an effect, so loadFile sees the state the previous submit left (new pin/trip ids).
  const [nextFile, setNextFile] = useState(null);
  // Cropping: the picked original (cropped locally, never from the uploaded copy), the
  // applied crop { rect, file, width, height } (null = full image), and the box being edited.
  const [sourceFile, setSourceFile] = useState(null);
  const [crop, setCrop] = useState(null);
  const [cropDraft, setCropDraft] = useState(null); // rect while the cropper is open
  const [cropBusy, setCropBusy] = useState(false);
  const croppedUploadRef = useRef(null); // { crop, url }: a retried submit reuses the upload
  const sourceUrl = useObjectUrl(cropDraft ? sourceFile : null);
  const croppedUrl = useObjectUrl(crop?.file ?? null);
  const cropping = cropDraft != null;

  // The cascade: location ("" unfiled | pin id | NEW_LOCATION) -> trip -> post.
  const [pinChoice, setPinChoice] = useState(initialPinId ?? trips.find((t) => t.id === initialTripId)?.locationId ?? "");
  const [pinTouched, setPinTouched] = useState(Boolean(initialPinId || initialTripId));
  const [tripChoice, setTripChoice] = useState(initialTripId ?? "");
  const [tripDraft, setTripDraft] = useState(() => emptyTripDraft());
  const [blogChoice, setBlogChoice] = useState(""); // "" = standalone in the trip gallery

  const continent = useMemo(
    () => (country ? continentForCountryCode(country.code, countries, COUNTRY_TO_CONTINENT) : ""),
    [country, countries]
  );

  // Nearest locations first once the photo's GPS is known.
  const pinOptions = useMemo(() => {
    if (!coords) return [...pins].sort((a, b) => a.title.localeCompare(b.title));
    return [...pins]
      .map((p) => ({ ...p, distanceKm: distanceKm(p, coords) }))
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [pins, coords]);

  const selectedTrip = trips.find((t) => t.id === tripChoice) ?? null;
  const tripPosts = useMemo(
    () => (selectedTrip ? blogs.filter((b) => b.tripId === selectedTrip.id) : []),
    [blogs, selectedTrip]
  );

  const choosePin = (value) => {
    setPinChoice(value);
    setPinTouched(true);
    setTripChoice("");
    setBlogChoice("");
  };

  const chooseTrip = (value) => {
    setTripChoice(value);
    setBlogChoice("");
    const trip = trips.find((t) => t.id === value);
    // A trip lives at one location, so a trip from elsewhere takes the photo there.
    if (trip && trip.locationId !== pinChoice) {
      setPinChoice(trip.locationId);
      setPinTouched(true);
    }
    // Photos belong to their trip's dates; an undated (EXIF-less) photo lands on its first day.
    if (trip && !isWithinTrip(trip, date)) setDate(trip.startDate);
    if (value === NEW_TRIP && !tripDraft.title) setTripDraft(emptyTripDraft(date));
  };

  const loadFile = async (file) => {
    if (!file) return;
    // Some OS pickers leave `type` empty for .mov/.m4v; lib/files and lib/exif go by the extension then.
    if (!isUploadableMedia(file)) {
      setError("That file isn't an image or video.");
      return;
    }
    const token = ++pickTokenRef.current;
    setExtracting(true);
    setDetectedNote(null);
    setError(null);
    let dataUrl, metadata;
    try {
      [dataUrl, metadata] = await Promise.all([fileToUrl(file), extractPhotoMetadata(file)]);
    } catch (err) {
      if (token !== pickTokenRef.current) return;
      // Upload rejected (RLS, size, network) — previously left "Reading…" up forever.
      setError(`Upload failed: ${errorMessage(err)}`);
      setExtracting(false);
      return;
    }
    if (token !== pickTokenRef.current) return;
    setPreviewUrl(dataUrl);
    setMediaType(isVideoFile(file) ? "video" : "image");
    setSourceFile(file);
    setCrop(null);
    setCropDraft(null);
    setCamera(metadata.camera ?? "");
    setPlaceName(null);
    setSuggestDismissed(false);

    const point = metadata.lat != null && metadata.lng != null ? { lat: metadata.lat, lng: metadata.lng } : null;
    const exifDate = metadata.dateSource === "exif";
    setFileInfo({
      width: metadata.width,
      height: metadata.height,
      fileSize: metadata.fileSize,
      gps: point,
      dateSource: metadata.dateSource,
    });
    setAutoFilled({
      date: metadata.dateTaken,
      time: metadata.timeTaken,
      dateSource: exifDate ? "photo" : "file date",
      camera: metadata.camera,
    });

    const notes = [];
    if (metadata.dateTaken) {
      setDate(metadata.dateTaken);
      setTime(metadata.timeTaken ?? "");
      notes.push(
        formatDate(metadata.dateTaken) + (metadata.timeTaken ? ` ${metadata.timeTaken}` : "") + (exifDate ? "" : " (file date)")
      );
    }

    setCoords(point);
    // Suggest the location the photo was taken at, unless one was already chosen.
    let targetPin = pinChoice;
    if (point && !pinTouched) {
      const near = pinsNear(pins, point)[0];
      targetPin = near ? near.id : NEW_LOCATION;
      if (near) notes.push(`near ${near.title}`);
    } else if (!point && pinChoice === NEW_LOCATION) {
      targetPin = ""; // "new location at this photo's spot" needs GPS
    }
    if (targetPin !== pinChoice) {
      setPinChoice(targetPin);
      setTripChoice("");
      setBlogChoice("");
    }
    // ...and the trip covering the day it was taken, unless one is already chosen there.
    // A file's modified date is often just when it was downloaded, so only a real capture date counts.
    if (exifDate && !(tripChoice && targetPin === pinChoice)) {
      const trip = tripCovering(trips, targetPin, metadata.dateTaken);
      if (trip) {
        setTripChoice(trip.id);
        notes.push(`trip “${trip.title}”`);
      }
    }

    if (point) {
      const match = countries.length > 0 ? findCountryForPoint(point.lat, point.lng, countries) : null;
      if (match) {
        const found = { code: match.code, name: match.name };
        setCountry(found);
        setAutoFilled((prev) => ({ ...prev, country: found, locationName: match.name }));
        if (!locationTouchedRef.current) setLocationName(match.name);
        notes.push(match.name);
      }
      // Refine the country to "City, Country" once Photon answers; best-effort.
      reverseGeocode(point.lat, point.lng).then((name) => {
        if (token !== pickTokenRef.current || !name) return;
        setPlaceName(name);
        setAutoFilled((prev) => ({ ...prev, locationName: name }));
        if (!locationTouchedRef.current) setLocationName(name);
      });
    }
    if (metadata.camera) notes.push(`📷 ${metadata.camera}`);

    setExifFound({ date: exifDate, location: Boolean(point) });
    const hasExif = exifDate || point || metadata.camera;
    setDetectedNote(
      hasExif
        ? `Detected from photo: ${notes.join(", ")}`
        : notes.length > 0
        ? `No EXIF metadata found — using the file's date (${notes.join(", ")}). Check the details below.`
        : "No EXIF metadata found — fill in the details below."
    );
    setExtracting(false);
  };

  // Ignore (or re-apply) the photo's GPS — e.g. it was taken somewhere other than where it belongs.
  const toggleGps = () => {
    const next = coords ? null : fileInfo?.gps ?? null;
    setCoords(next);
    setExifFound((prev) => ({ ...prev, location: Boolean(next) }));
    if (!next && pinChoice === NEW_LOCATION) choosePin("");
  };

  const canCrop = Boolean(previewUrl) && mediaType === "image" && isCroppable(sourceFile) && !extracting;

  // Opens the cropper on the current crop, or a fresh inset box.
  const startCrop = () => {
    setError(null);
    setCropDraft(crop?.rect ?? START_RECT);
  };

  // Closes the cropper; the crop applied before (or the full image) stays.
  const cancelCrop = () => setCropDraft(null);

  const resetToFullImage = () => {
    setCrop(null);
    setCropDraft(null);
  };

  const applyCrop = async () => {
    if (!cropDraft || cropBusy) return;
    if (isFullRect(cropDraft)) {
      resetToFullImage();
      return;
    }
    const token = pickTokenRef.current;
    const rect = cropDraft;
    setCropBusy(true);
    try {
      const result = await cropImageFile(sourceFile, rect);
      if (token !== pickTokenRef.current) return; // another photo was picked meanwhile
      setCrop({ rect, ...result });
      setCropDraft(null);
    } catch (err) {
      if (token === pickTokenRef.current) setError(`Couldn't crop: ${errorMessage(err)}`);
    } finally {
      setCropBusy(false);
    }
  };

  // The first picked file replaces the current one; the rest join the queue.
  const loadFiles = (fileList) => {
    const files = Array.from(fileList ?? []);
    if (files.length === 0) return;
    const media = files.filter(isUploadableMedia);
    if (media.length === 0) {
      setError(files.length === 1 ? "That file isn't an image or video." : "None of those files are images or videos.");
      return;
    }
    loadFile(media[0]);
    if (media.length > 1) setQueue((prev) => [...prev, ...media.slice(1)]);
    if (media.length < files.length) {
      const skipped = files.length - media.length;
      setError(`Skipped ${skipped} file${skipped === 1 ? "" : "s"} that ${skipped === 1 ? "isn't an image or video" : "aren't images or videos"}.`);
    }
  };

  useEffect(() => {
    if (!nextFile) return;
    setNextFile(null);
    locationTouchedRef.current = false;
    setCaption("");
    loadFile(nextFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per queued file
  }, [nextFile]);

  // Move on to the next queued file; false when the queue is empty.
  const advance = () => {
    if (queue.length === 0) return false;
    setNextFile(queue[0]);
    setQueue(queue.slice(1));
    return true;
  };

  const handleFilePick = (e) => {
    loadFiles(e.target.files);
    e.target.value = ""; // so re-picking the same file fires onChange again
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    loadFiles(e.dataTransfer.files);
  };

  // "We found photos from Kyoto taken on May 12, 2026. Create a trip?"
  const suggestedCity = cityFromPlaceName(placeName) ?? placeName ?? country?.name ?? null;
  const showTripSuggestion =
    Boolean(exifFound?.location && exifFound?.date && suggestedCity && pinChoice) && tripChoice === "" && !suggestDismissed;

  const createSuggestedTrip = () => {
    setTripChoice(NEW_TRIP);
    setBlogChoice("");
    setTripDraft({ ...emptyTripDraft(date), title: `${suggestedCity} trip` });
  };

  const tripBounds = selectedTrip ?? (tripChoice === NEW_TRIP ? tripDraft : null);
  const tripDraftError = tripChoice === NEW_TRIP ? validateTrip(tripDraft) : null;
  const dateError =
    tripBounds && !tripDraftError && date && !isWithinTrip(tripBounds, date)
      ? `The date taken must fall within the trip (${formatDateRange(tripBounds.startDate, tripBounds.endDate)})`
      : null;

  const handleSubmit = async () => {
    if (!previewUrl || !country || !date || tripDraftError || dateError || cropping) return;
    // No GPS: pin it at the country's centroid so it still shows on the globe.
    const point = coords ?? centroidForCountryCode(country.code, countries);
    setSaving(true);
    setError(null);
    try {
      let pinId = pinChoice || null;
      if (pinChoice === NEW_LOCATION) {
        const pin = await createPin({
          lat: point.lat,
          lng: point.lng,
          title: locationName.trim() || country.name,
          placeName,
          countryCode: country.code,
          countryName: country.name,
          city: cityFromPlaceName(placeName) ?? "",
        });
        pinId = pin.id;
        setPinChoice(pin.id); // a retry reuses it
      }
      let tripId = pinId && tripChoice ? tripChoice : null;
      if (tripId === NEW_TRIP) {
        const trip = await saveTrip({ ...tripDraft, locationId: pinId });
        tripId = trip.id;
        setTripChoice(trip.id);
      }
      // A crop is uploaded now, in place of the full image picked earlier.
      let url = previewUrl;
      if (crop) {
        if (croppedUploadRef.current?.crop !== crop) {
          croppedUploadRef.current = { crop, url: await fileToUrl(crop.file) };
        }
        url = croppedUploadRef.current.url;
      }
      await onSubmit({
        type: mediaType,
        url,
        thumbUrl: mediaType === "image" ? url : null,
        lat: point?.lat ?? null,
        lng: point?.lng ?? null,
        countryCode: country.code,
        countryName: country.name,
        continent,
        locationName: locationName.trim() || country.name,
        // What visitors see (lib/photoPlace): the reverse-geocoded locality, never the typed Location.
        city: cityFromPlaceName(placeName) ?? "",
        timestamp: new Date(date).toISOString(),
        timeTaken: time || null,
        camera: camera.trim() || null,
        locationSource: exifFound?.location ? "exif" : "manual",
        width: crop?.width ?? fileInfo?.width ?? null,
        height: crop?.height ?? fileInfo?.height ?? null,
        fileSize: crop?.file.size ?? fileInfo?.fileSize ?? null,
        pinId,
        tripId,
        blogId: tripId && blogChoice ? blogChoice : null,
        caption: caption.trim(),
        tags: parseTags(tagsText),
      }, { more: queue.length > 0, added: addedCount + 1 });
      // The uncropped upload is unused now (and may show what the crop cut out); only removed if nothing references it.
      if (crop) deleteOrphanedMedia({ url: previewUrl }, "uncropped photo");
      setAddedCount((n) => n + 1);
      advance();
    } catch (err) {
      setError(`Couldn't save: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const canSubmit = Boolean(previewUrl && country && date) && !tripDraftError && !dateError && !saving && !cropping;
  const isNewLocation = pinChoice === NEW_LOCATION;

  // Portaled to <body> so the dialog layers above TopNav.
  return createPortal(
    <motion.div
      className="upload-modal-scrim"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        className="upload-modal glass-panel"
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3>
          Add photos or videos
          {queue.length + addedCount > 0 && (
            <span className="upload-modal-count">
              {" "}
              · {addedCount + 1} of {addedCount + 1 + queue.length}
            </span>
          )}
        </h3>

        <div
          className={`upload-modal-picker ${dragging ? "is-dragging" : ""} ${cropping ? "is-cropping" : ""}`}
          onClick={cropping ? undefined : () => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
        >
          {cropping && sourceUrl ? (
            <PhotoCropper
              src={sourceUrl}
              rect={cropDraft}
              onChange={setCropDraft}
              onApply={applyCrop}
              onCancel={cancelCrop}
              onError={() => {
                setCropDraft(null);
                setError("This photo can't be cropped in this browser — it will be added as the full image.");
              }}
            />
          ) : previewUrl ? (
            <MediaView item={{ type: mediaType, url: crop && croppedUrl ? croppedUrl : previewUrl }} alt="Selected upload preview" />
          ) : (
            <span>{dragging ? "Drop them here" : "Click or drop images or videos"}</span>
          )}
          {crop && !cropping && <span className="upload-modal-cropped-tag">✂ Cropped</span>}
          {previewUrl && exifFound && !extracting && !cropping && (
            <div className="upload-modal-badges">
              <span className={`upload-modal-badge ${exifFound.location ? "is-auto" : country ? "" : "is-needed"}`}>
                {exifFound.location
                  ? "📍 Location auto-detected from EXIF"
                  : country
                  ? "✎ Location set manually"
                  : "Manual location required"}
              </span>
              <span className={`upload-modal-badge ${exifFound.date ? "is-auto" : ""}`}>
                {exifFound.date
                  ? "🕒 Date & time from EXIF"
                  : fileInfo?.dateSource === "file"
                  ? "🗂 Date from file — check it"
                  : "✎ Set the date manually"}
              </span>
            </div>
          )}
          <input ref={fileInputRef} type="file" accept="image/*,video/*" multiple hidden onChange={handleFilePick} />
        </div>

        {/* One native picker: on phones it already offers Take Photo / Photo Library / Browse. */}
        {cropping ? (
          <div className="upload-modal-crop-bar" role="toolbar" aria-label="Crop">
            <p className="upload-modal-crop-hint">Drag the corners or edges to resize, drag inside to move.</p>
            <div className="upload-modal-crop-actions">
              <button type="button" onClick={resetToFullImage} disabled={cropBusy}>
                <Maximize size={15} aria-hidden="true" /> Full image
              </button>
              <button type="button" onClick={cancelCrop} disabled={cropBusy}>
                Cancel
              </button>
              <button type="button" className="upload-modal-primary" onClick={applyCrop} disabled={cropBusy}>
                <Crop size={15} aria-hidden="true" /> {cropBusy ? "Cropping…" : "Apply crop"}
              </button>
            </div>
          </div>
        ) : (
          <div className="upload-modal-sources">
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={extracting}>
              <ImagePlus size={16} aria-hidden="true" /> {previewUrl ? "Add more photos or videos" : "Choose photos or videos"}
            </button>
            {canCrop && (
              <button type="button" onClick={startCrop} disabled={saving}>
                <Crop size={16} aria-hidden="true" /> {crop ? "Edit crop" : "Crop"}
              </button>
            )}
            {canCrop && crop && (
              <button type="button" onClick={resetToFullImage} disabled={saving}>
                <Maximize size={16} aria-hidden="true" /> Full image
              </button>
            )}
          </div>
        )}

        {queue.length > 0 && (
          <p className="upload-modal-status upload-modal-queue">
            {queue.length} more queued after this one. Location, trip and tags carry over.
            <button type="button" onClick={advance} disabled={extracting || saving}>
              Skip this one
            </button>
          </p>
        )}

        {extracting && <p className="upload-modal-status">Reading photo metadata…</p>}
        {!extracting && detectedNote && <p className="upload-modal-status">{detectedNote}</p>}
        {!extracting && previewUrl && fileInfo && (
          <ul className="upload-modal-meta" aria-label="File details">
            {crop ? (
              <li>
                ✂ {crop.width} × {crop.height}
                {fileInfo.width && ` (from ${fileInfo.width} × ${fileInfo.height})`}
              </li>
            ) : (
              fileInfo.width && (
                <li>
                  📐 {fileInfo.width} × {fileInfo.height}
                </li>
              )
            )}
            {(crop?.file.size ?? fileInfo.fileSize) && <li>💾 {formatFileSize(crop?.file.size ?? fileInfo.fileSize)}</li>}
            {fileInfo.gps && (
              <li className={coords ? "" : "is-off"}>
                📍 {fileInfo.gps.lat.toFixed(4)}, {fileInfo.gps.lng.toFixed(4)}
                <button type="button" onClick={toggleGps}>
                  {coords ? "Ignore GPS" : "Use GPS"}
                </button>
              </li>
            )}
          </ul>
        )}
        {error && <p className="upload-modal-status" role="alert">{error}</p>}

        {showTripSuggestion && (
          <div className="upload-modal-suggest" role="status">
            <p>
              We found a photo from <strong>{suggestedCity}</strong> taken on <strong>{formatDate(date, "long")}</strong>.
              Create a trip?
            </p>
            <div>
              <button type="button" className="upload-modal-primary" onClick={createSuggestedTrip}>
                Create trip
              </button>
              <button type="button" onClick={() => setSuggestDismissed(true)}>
                Not now
              </button>
            </div>
          </div>
        )}

        <section className="upload-modal-cascade" aria-label="Where this belongs">
          <label className="upload-modal-field">
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={14} aria-hidden="true" />
              Location
            </span>
            <Select value={pinChoice} onChange={(e) => choosePin(e.target.value)}>
              <option value="">Unfiled (no location)</option>
              {pinOptions.map((pin) => (
                <option key={pin.id} value={pin.id}>
                  {pin.title}
                  {pin.distanceKm != null && ` · ${pin.distanceKm < 1 ? "here" : `${Math.round(pin.distanceKm)} km`}`}
                </option>
              ))}
              {coords && <option value={NEW_LOCATION}>+ New location at this photo&rsquo;s spot</option>}
            </Select>
          </label>

          {pinChoice && (
            <TripSelect
              trips={trips}
              locationId={isNewLocation ? null : pinChoice}
              value={tripChoice}
              onChange={chooseTrip}
              draft={tripDraft}
              onDraftChange={setTripDraft}
              draftError={tripDraftError}
              noneLabel="Not part of a trip"
            />
          )}

          {selectedTrip && (
            <label className="upload-modal-field">
              <span>Attach to</span>
              <Select value={blogChoice} onChange={(e) => setBlogChoice(e.target.value)}>
                <option value="">Not in a story (just the trip&rsquo;s photos)</option>
                {tripPosts.map((post) => (
                  <option key={post.id} value={post.id}>
                    Story: {post.title}
                    {post.status === "draft" ? " (draft)" : ""}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </section>

        <label className="upload-modal-field">
          <span>
            Country {!country && <em>(required)</em>}
            <AutoFillHint
              value={country?.code}
              auto={autoFilled.country?.code}
              source="photo GPS"
              onRestore={() => {
                setCountry(autoFilled.country);
                if (!locationTouchedRef.current) setLocationName(autoFilled.locationName ?? autoFilled.country.name);
              }}
            />
          </span>
          <CountrySelect
            value={country}
            onChange={(next) => {
              setCountry(next);
              if (next && !locationTouchedRef.current) setLocationName(next.name);
            }}
          />
        </label>

        <label className="upload-modal-field">
          <span>
            Date taken
            <AutoFillHint
              value={date}
              auto={autoFilled.date}
              source={autoFilled.dateSource}
              onClear={() => setDate("")}
              onRestore={() => setDate(autoFilled.date)}
            />
          </span>
          <input
            type="date"
            value={date}
            min={tripBounds?.startDate}
            max={tripBounds?.endDate}
            onChange={(e) => setDate(e.target.value)}
            className="upload-modal-date"
            aria-invalid={Boolean(dateError)}
          />
          {dateError && (
            <em role="alert" className="text-red-600">
              {dateError}
            </em>
          )}
        </label>

        <label className="upload-modal-field">
          <span>
            Time taken <em>(optional)</em>
            <AutoFillHint
              value={time}
              auto={autoFilled.time}
              source={autoFilled.dateSource}
              onClear={() => setTime("")}
              onRestore={() => setTime(autoFilled.time)}
            />
          </span>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="upload-modal-date" />
        </label>

        <label className="upload-modal-field">
          <span>
            Place name
            <AutoFillHint
              value={locationName}
              auto={autoFilled.locationName}
              source="photo GPS"
              onClear={() => {
                locationTouchedRef.current = true;
                setLocationName("");
              }}
              onRestore={() => {
                locationTouchedRef.current = false;
                setLocationName(autoFilled.locationName);
              }}
            />
          </span>
          <input
            type="text"
            value={locationName}
            placeholder="e.g. Shibuya, Tokyo"
            onChange={(e) => {
              locationTouchedRef.current = true;
              setLocationName(e.target.value);
            }}
          />
        </label>

        <label className="upload-modal-field">
          <span>
            Camera <em>(optional)</em>
            <AutoFillHint
              value={camera}
              auto={autoFilled.camera}
              source="photo"
              onClear={() => setCamera("")}
              onRestore={() => setCamera(autoFilled.camera)}
            />
          </span>
          <input type="text" value={camera} placeholder="e.g. FUJIFILM X100V" onChange={(e) => setCamera(e.target.value)} />
        </label>

        <label className="upload-modal-field">
          <span>Caption</span>
          <input type="text" value={caption} placeholder="e.g. Lantern-lit alley after dinner" onChange={(e) => setCaption(e.target.value)} />
        </label>

        <label className="upload-modal-field">
          <span>Tags</span>
          <input type="text" value={tagsText} placeholder="e.g. street food, night" onChange={(e) => setTagsText(e.target.value)} />
        </label>

        {continent && (
          <p className="upload-modal-continent">
            🌐 {continent} · {countryCodeToFlagEmoji(country.code)} {country.name}
          </p>
        )}

        <div className="upload-modal-actions">
          <button type="button" onClick={onClose}>
            {addedCount > 0 ? "Done" : "Cancel"}
          </button>
          <button type="button" className="upload-modal-primary" disabled={!canSubmit} onClick={handleSubmit}>
            {saving ? "Adding…" : queue.length > 0 ? "Add & next" : "Add to photos"}
          </button>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
}
