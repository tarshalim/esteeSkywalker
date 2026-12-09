import { useEffect, useRef, useState } from "react";
import { ImagePlus, LoaderCircle, Trash2, X } from "lucide-react";
import Select from "../Select/Select";
import PlaceField from "./PlaceField";
import WeatherField from "../../pages/BlogEditor/WeatherField";
import VibesField from "../../pages/BlogEditor/VibesField";
import BackgroundMusicField from "../../pages/BlogEditor/BackgroundMusicField";
import { fileToUrl } from "../../lib/files";
import { errorMessage } from "../../lib/errors";
import { searchPlaces } from "../../lib/geocode";
import { centroidForCountryCode } from "../../lib/geo";
import { formatDateRange } from "../../lib/dateFilters";
import { countryCodeToFlagEmoji } from "../../lib/countries";
import { tripStops, withPlace, withStop, withTrip } from "../../lib/story/storyDetails";

function Section({ title, children }) {
  return (
    <section className="details-section">
      <h3 className="details-heading">{title}</h3>
      {children}
    </section>
  );
}

function CoverField({ value, onChange, onError }) {
  const inputRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const upload = async (file) => {
    if (!file?.type?.startsWith("image/")) return;
    setUploading(true);
    try {
      // Stored without its metadata (GPS, camera, dates): lib/files.js.
      onChange(await fileToUrl(file));
    } catch (err) {
      onError(`Couldn't upload the cover: ${errorMessage(err)}`);
    } finally {
      setUploading(false);
    }
  };
  return (
    <div className="details-field">
      <div className="cover-field" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), upload(e.dataTransfer.files?.[0]))}>
        {value ? <img src={value} alt="Cover" /> : <span className="cover-field-empty">No cover yet</span>}
        {uploading && (
          <span className="cover-field-busy" role="status">
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> Uploading…
          </span>
        )}
      </div>
      <div className="details-row">
        <button type="button" className="details-chip" onClick={() => inputRef.current?.click()} disabled={uploading}>
          <ImagePlus size={14} aria-hidden="true" /> {value ? "Change cover" : "Add cover"}
        </button>
        {value && (
          <button type="button" className="details-chip" onClick={() => onChange("")} disabled={uploading}>
            <Trash2 size={14} aria-hidden="true" /> Remove
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

/**
 * The story's details: a panel beside the page on desktop, a sheet on phones.
 * `extra` adds later sections (page colour, starter layout, layers).
 */
export default function DetailsPanel({
  details,
  onChange,
  trips,
  countries,
  problem,
  onError,
  onMusicChange,
  onTrimErrorChange,
  musicMuted,
  weatherSynced,
  extra = null,
  sheet = false,
  onClose,
}) {
  const panelRef = useRef(null);
  const set = (patch) => onChange({ ...details, ...patch });
  const trip = trips.find((t) => t.id === details.tripId) ?? null;
  const stops = tripStops(trip);
  const isRange = Boolean(details.endDate);

  // A sheet takes focus when it opens and gives it back on close (Escape closes it).
  useEffect(() => {
    if (!sheet) return;
    const previous = document.activeElement;
    panelRef.current?.querySelector("button, input, select, textarea")?.focus();
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [sheet, onClose]);

  const coords = details.place.coords;
  const weatherKey = JSON.stringify([coords, details.city.trim(), details.place.name.trim(), details.countryCode]);
  const resolveWeatherPoint = async (signal) => {
    if (coords) return coords;
    const name = details.city.trim() || details.place.name.trim();
    if (name) {
      const [hit] = await searchPlaces([name, details.countryName].filter(Boolean).join(", "), { signal });
      if (hit) return { lat: hit.lat, lng: hit.lng };
    }
    return details.countryCode ? centroidForCountryCode(details.countryCode, countries) : null;
  };

  const body = (
    <>
      <div className="details-top">
        <h2 className="details-title" id="story-details-title">
          Story details
        </h2>
        <button type="button" className="details-close" onClick={onClose} aria-label="Close details">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {problem && (
        <p className="details-problem" role="alert">
          {problem}
        </p>
      )}

      <Section title="Where">
        <PlaceField
          place={details.place}
          onNameChange={(name) => set({ place: { ...details.place, name } })}
          onPick={(place) => onChange(withPlace(details, place, countries))}
          onError={onError}
        />
        {details.countryCode && (
          <p className="details-note">
            <span aria-hidden="true">{countryCodeToFlagEmoji(details.countryCode)}</span> {[details.city, details.countryName].filter(Boolean).join(", ")}
          </p>
        )}
      </Section>

      <Section title="Trip">
        <div className="details-field">
          <label className="details-label" htmlFor="story-trip">
            Part of a trip
          </label>
          <Select id="story-trip" variant="field" value={details.tripId} onChange={(e) => onChange(withTrip(details, trips.find((t) => t.id === e.target.value) ?? null))}>
            <option value="">Not part of a trip</option>
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} · {formatDateRange(t.startDate, t.endDate)}
              </option>
            ))}
          </Select>
        </div>
        {stops.length > 0 && (
          <div className="details-field">
            <label className="details-label" htmlFor="story-stop">
              Where on the trip
            </label>
            <Select id="story-stop" variant="field" value={details.stopId} onChange={(e) => onChange(withStop(details, trip, e.target.value))}>
              <option value="">Anywhere on the trip</option>
              {stops.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {i + 1}. {[s.locationName, s.country].filter(Boolean).join(", ")} · {formatDateRange(s.startDate, s.endDate)}
                </option>
              ))}
            </Select>
          </div>
        )}
      </Section>

      <Section title="When">
        <div className="details-row">
          <div className="details-field">
            <label className="details-label" htmlFor="story-start">
              {isRange ? "From" : "Date"}
            </label>
            <input id="story-start" type="date" className="details-input" value={details.startDate} onChange={(e) => set({ startDate: e.target.value })} />
          </div>
          {isRange && (
            <div className="details-field">
              <label className="details-label" htmlFor="story-end">
                To
              </label>
              <input id="story-end" type="date" className="details-input" min={details.startDate} value={details.endDate} onChange={(e) => set({ endDate: e.target.value })} />
            </div>
          )}
        </div>
        <label className="details-check">
          <input type="checkbox" checked={isRange} onChange={(e) => set({ endDate: e.target.checked ? details.startDate : "" })} />
          More than one day
        </label>
      </Section>

      <Section title="Card">
        <div className="details-field">
          <label className="details-label" htmlFor="story-summary">
            Summary
          </label>
          <textarea
            id="story-summary"
            className="details-input"
            rows={2}
            maxLength={200}
            placeholder="One line for the story's card (optional)"
            value={details.excerpt}
            onChange={(e) => set({ excerpt: e.target.value })}
          />
        </div>
        <span className="details-label">Cover image</span>
        <CoverField value={details.coverImage} onChange={(coverImage) => set({ coverImage })} onError={onError} />
      </Section>

      <Section title="Mood">
        <WeatherField
          value={details.weather}
          onChange={(weather) => set({ weather })}
          date={details.startDate}
          placeKey={weatherKey}
          resolvePoint={resolveWeatherPoint}
          syncedOnMount={weatherSynced}
        />
        <VibesField value={details.vibes} onChange={(vibes) => set({ vibes })} />
        <BackgroundMusicField value={details.music} onChange={onMusicChange} onError={onError} onTrimErrorChange={onTrimErrorChange} muted={musicMuted} />
      </Section>

      {extra}
    </>
  );

  if (!sheet) {
    return (
      <aside ref={panelRef} className="details-panel" aria-labelledby="story-details-title">
        {body}
      </aside>
    );
  }
  return (
    <div className="details-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panelRef} className="details-sheet" role="dialog" aria-modal="true" aria-labelledby="story-details-title">
        {body}
      </div>
    </div>
  );
}
