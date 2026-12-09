import { useEffect, useId, useState } from "react";
import { LoaderCircle, LocateFixed, MapPin, Search, X } from "lucide-react";
import { reverseGeocode, searchPlaces } from "../../lib/geocode";

const SEARCH_DEBOUNCE_MS = 300;
const SEARCH_MIN_CHARS = 2;
const GEOLOCATION_ERRORS = { 1: "Location permission was denied.", 2: "Couldn't determine your location.", 3: "Finding your location timed out." };

/**
 * The story's Place: one field. Typing searches places; picking one sets the
 * spot (and, in the panel, the country and city). A typed name with no spot
 * is just a name readers see.
 */
export default function PlaceField({ place, onNameChange, onPick, onError }) {
  const id = useId();
  const listId = `${id}-list`;
  const [focused, setFocused] = useState(false);
  const [results, setResults] = useState({ query: "", items: [] });
  const [active, setActive] = useState(-1);
  const [locating, setLocating] = useState(false);

  const query = place.name.trim();
  useEffect(() => {
    if (!focused || query.length < SEARCH_MIN_CHARS) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      searchPlaces(query, { signal: controller.signal }).then(
        (items) => {
          setResults({ query, items });
          setActive(-1);
        },
        () => {}
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [query, focused]);

  const suggestions = focused && results.query === query ? results.items : [];
  const pick = (p) => {
    setFocused(false);
    onPick(p);
  };

  const locate = () => {
    if (!("geolocation" in navigator)) return onError("This browser can't share your location.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        const point = { lat: coords.latitude, lng: coords.longitude };
        const placeName = await reverseGeocode(point.lat, point.lng).catch(() => null);
        setLocating(false);
        pick({ ...point, placeName, label: placeName?.split(", ")[0] });
      },
      (err) => {
        setLocating(false);
        onError(GEOLOCATION_ERRORS[err.code] ?? "Couldn't determine your location.");
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 }
    );
  };

  const onKeyDown = (e) => {
    if (!suggestions.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      pick(suggestions[active]);
    } else if (e.key === "Escape") {
      setFocused(false);
    }
  };

  return (
    <div className="details-field">
      <label className="details-label" htmlFor={`${id}-input`}>
        Place
      </label>
      <div className="place-input-wrap">
        <MapPin size={16} aria-hidden="true" className="place-input-icon" />
        <input
          id={`${id}-input`}
          className="details-input place-input"
          role="combobox"
          aria-expanded={suggestions.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-describedby={`${id}-note`}
          placeholder="Search a place, e.g. Gion, Kyoto"
          value={place.name}
          onChange={(e) => onNameChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={onKeyDown}
        />
        {place.coords && (
          <button type="button" className="place-clear" onClick={() => onPick(null)} aria-label="Clear the place's spot" title="Clear the place's spot">
            <X size={14} aria-hidden="true" />
          </button>
        )}
        {suggestions.length > 0 && (
          <ul id={listId} role="listbox" className="place-results">
            {suggestions.map((p, i) => (
              <li key={`${p.lat}:${p.lng}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                <button type="button" className={i === active ? "is-active" : ""} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
                  <Search size={14} aria-hidden="true" />
                  <span>
                    <strong>{p.label}</strong>
                    {p.sublabel && <small>{p.sublabel}</small>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p id={`${id}-note`} className="details-note">
        This story will appear on the globe at this place once published.
        {place.name.trim() && !place.coords && " Pick a suggestion so it has a spot on the globe."}
      </p>
      <button type="button" className="details-chip" onClick={locate} disabled={locating}>
        {locating ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <LocateFixed size={14} aria-hidden="true" />}
        {locating ? "Locating…" : "Use my current location"}
      </button>
    </div>
  );
}
