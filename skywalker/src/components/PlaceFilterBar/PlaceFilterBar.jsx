import { useEffect, useId, useRef, useState } from "react";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, CalendarDays, Check, ChevronDown, Earth, Flag, LayoutGrid, MapPin, X } from "lucide-react";
import { countryCodeToFlagEmoji } from "../../lib/countries";
import { ALL_YEARS } from "../../hooks/usePlaceFilter";
import Select from "../Select/Select";
import "./PlaceFilterBar.css";

/**
 * "All" + one pill per continent, each with its count. Clicking the active
 * continent again goes back to All. Used inside PlaceFilterBar, and on its
 * own where a page already has country/city controls (the blog trail).
 *
 * @param {{
 *   continents: { name: string, count: number }[],
 *   active: string,                       // "" = All
 *   onSelect: (name: string) => void,     // "" = All
 *   className?: string,
 * }} props
 */
export function ContinentTabs({ continents, active, onSelect, className = "" }) {
  return (
    <div className={`place-filter-tab-group ${className}`} role="group" aria-label="Continent">
      <button
        type="button"
        aria-pressed={!active}
        className={`place-filter-tab${!active ? " is-active" : ""}`}
        onClick={() => onSelect("")}
      >
        <LayoutGrid size={12} aria-hidden="true" /> All
      </button>
      {continents.map((c) => {
        const isActive = active === c.name;
        return (
          <button
            key={c.name}
            type="button"
            aria-pressed={isActive}
            className={`place-filter-tab${isActive ? " is-active" : ""}`}
            onClick={() => onSelect(isActive ? "" : c.name)}
          >
            <Earth size={12} aria-hidden="true" /> {c.name}
            <span className="place-filter-count">{c.count}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Multi-select City / Region dropdown for the chosen country, as a trigger
 * `button` and its `panel`. They're returned separately because the button
 * sits in the horizontally scrolling filter row, which would clip a popover;
 * the panel renders outside that row, at `panelLeft` px from the left edge of
 * `containerRef` (lined up under the button).
 */
function useCityPicker({ cities, selected, onToggle, onClear, containerRef }) {
  const [open, setOpen] = useState(false);
  const [panelLeft, setPanelLeft] = useState(0);
  const anchorRef = useRef(null);
  const panelRef = useRef(null);
  const panelId = useId();
  const names = selected.map((key) => cities.find((c) => c.key === key)?.name).filter(Boolean);
  const label = names.length === 0 ? "City / Region" : names.length === 1 ? names[0] : `${names[0]} +${names.length - 1}`;

  // The country changed (or lost its cities): nothing left to pick from.
  useEffect(() => {
    if (cities.length === 0) setOpen(false);
  }, [cities.length]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (!panelRef.current?.contains(e.target) && !anchorRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    // The row scrolling sideways would leave the panel under the wrong button.
    const row = anchorRef.current?.closest(".place-filter-tabs");
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    row?.addEventListener("scroll", close, { passive: true });
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      row?.removeEventListener("scroll", close);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const toggleOpen = () => {
    const anchor = anchorRef.current?.getBoundingClientRect();
    const box = containerRef.current?.getBoundingClientRect();
    if (anchor && box) setPanelLeft(Math.max(0, anchor.left - box.left));
    setOpen((o) => !o);
  };

  return {
    button: (
      <button
        ref={anchorRef}
        type="button"
        className={`place-filter-sort place-filter-city-btn${names.length > 0 ? " is-active" : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={toggleOpen}
      >
        <MapPin size={12} aria-hidden="true" />
        <span className="place-filter-city-label">{label}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
    ),
    panel: open && (
      <div
        ref={panelRef}
        id={panelId}
        className="place-filter-city-panel glass-panel"
        style={{ "--panel-left": `${panelLeft}px` }}
        role="group"
        aria-label="Filter by city or region"
      >
        <ul>
          {cities.map((city) => {
            const checked = selected.includes(city.key);
            return (
              <li key={city.key}>
                <label className={`place-filter-city-option${checked ? " is-checked" : ""}`}>
                  <input type="checkbox" checked={checked} onChange={() => onToggle(city.key)} />
                  <span className="place-filter-city-check" aria-hidden="true">
                    {checked && <Check size={11} />}
                  </span>
                  <span className="place-filter-city-name">{city.name}</span>
                  <span className="place-filter-count">{city.count}</span>
                </label>
              </li>
            );
          })}
        </ul>
        <div className="place-filter-city-actions">
          <button type="button" onClick={onClear} disabled={selected.length === 0}>
            Any city
          </button>
          <button type="button" className="is-primary" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      </div>
    ),
  };
}

/**
 * The shared Continent -> Country -> City/Region (+ year, + sort) filter row,
 * with an active-filters row under it: breadcrumb chip, "Clear filters" and
 * a result count. All state comes from usePlaceFilter. Used by the
 * homepage's "My Blogs" and "My Trips" sections and over the globe, so the
 * options, look and behaviour match everywhere.
 *
 * The row scrolls sideways when it's wider than the screen; the city panel
 * and active row sit outside it so they're never clipped.
 *
 * @param {{
 *   filter: ReturnType<typeof import("../../hooks/usePlaceFilter").usePlaceFilter>,
 *   label: string,                          // e.g. "Filter stories"
 *   noun: [string, string],                 // ["story", "stories"], for the count
 *   resultCount: number,
 *   extraChips?: import("react").ReactNode, // more active-filter chips (e.g. a globe selection)
 *   extraActive?: boolean,                  // whether those chips count as active filters
 *   onClearAll?: () => void,                // also clears whatever `extraChips` show
 *   className?: string,
 *   style?: object,
 * }} props
 */
export default function PlaceFilterBar({
  filter,
  label,
  noun,
  resultCount,
  extraChips = null,
  extraActive = false,
  onClearAll,
  className = "",
  style,
}) {
  const containerRef = useRef(null);
  const { place, options, countryOptions, cityOptions, crumbs, placeActive, years, activeYear, sortable, sortOrder } = filter;
  const city = useCityPicker({
    cities: cityOptions,
    selected: place.cities,
    onToggle: filter.toggleCity,
    onClear: filter.clearCities,
    containerRef,
  });

  const showActive = filter.hasActiveFilters || extraActive;
  const clearAll = () => {
    filter.clearFilters();
    onClearAll?.();
  };
  const SortIcon = sortOrder === "newest" ? ArrowDownWideNarrow : ArrowUpNarrowWide;
  const hasYears = years.length > 1;

  return (
    <div ref={containerRef} className={`place-filter ${className}`} style={style}>
      <div className="place-filter-tabs glass-panel" role="group" aria-label={label}>
        <ContinentTabs continents={options.continents} active={place.continent} onSelect={filter.selectContinent} />

        {countryOptions.length > 0 && (
          <>
            <span className="place-filter-divider" aria-hidden="true" />
            <Select
              variant="pill"
              icon={Flag}
              active={Boolean(place.country)}
              className="place-filter-select place-filter-select--country"
              value={place.country}
              onChange={(e) => filter.selectCountry(e.target.value)}
              aria-label={`${label} by country`}
            >
              <option value="">{place.continent ? `All of ${place.continent}` : "All countries"}</option>
              {countryOptions.map((c) => (
                <option key={c.code} value={c.code}>
                  {countryCodeToFlagEmoji(c.code)} {c.name} ({c.count})
                </option>
              ))}
            </Select>
          </>
        )}

        {cityOptions.length > 0 && city.button}

        {(hasYears || sortable) && <span className="place-filter-divider" aria-hidden="true" />}

        {hasYears && (
          <Select
            variant="pill"
            icon={CalendarDays}
            active={activeYear !== ALL_YEARS}
            className="place-filter-select"
            value={activeYear}
            onChange={(e) => filter.setActiveYear(e.target.value)}
            aria-label={`${label} by year`}
          >
            <option value={ALL_YEARS}>All years</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
        )}

        {sortable && (
          <button
            type="button"
            className="place-filter-sort"
            onClick={filter.toggleSortOrder}
            aria-label={`Sorted ${sortOrder} first — switch to ${sortOrder === "newest" ? "oldest" : "newest"} first`}
            title={`Sorted ${sortOrder} first`}
          >
            <SortIcon size={12} aria-hidden="true" /> {sortOrder === "newest" ? "Newest" : "Oldest"}
          </button>
        )}
      </div>

      {cityOptions.length > 0 && city.panel}

      {showActive && (
        <div className="place-filter-active" aria-label="Active filters">
          {placeActive && (
            <button
              type="button"
              className="place-filter-chip"
              onClick={filter.clearPlace}
              aria-label={`Clear place filter: ${crumbs.join(", ")}`}
            >
              <MapPin size={13} className="shrink-0" aria-hidden="true" />
              <span className="place-filter-chip-label">{crumbs.join(" › ")}</span>
              <X size={13} className="shrink-0" aria-hidden="true" />
            </button>
          )}
          {activeYear !== ALL_YEARS && (
            <button type="button" className="place-filter-chip" onClick={() => filter.setActiveYear(ALL_YEARS)} aria-label={`Clear year filter: ${activeYear}`}>
              <CalendarDays size={13} className="shrink-0" aria-hidden="true" />
              <span className="place-filter-chip-label">{activeYear}</span>
              <X size={13} className="shrink-0" aria-hidden="true" />
            </button>
          )}
          {extraChips}
          <button type="button" className="place-filter-clear" onClick={clearAll}>
            <X size={12} aria-hidden="true" /> Clear filters
          </button>
          <span className="place-filter-result-count" aria-live="polite">
            {resultCount} {resultCount === 1 ? noun[0] : noun[1]}
          </span>
        </div>
      )}
    </div>
  );
}

/** A yellow removable chip for the active row, matching PlaceFilterBar's own. */
export function PlaceFilterChip({ icon: Icon = Earth, label, onClear, clearLabel }) {
  return (
    <button type="button" className="place-filter-chip" onClick={onClear} aria-label={clearLabel ?? `Clear ${label}`}>
      <Icon size={13} className="shrink-0" aria-hidden="true" />
      <span className="place-filter-chip-label">{label}</span>
      <X size={13} className="shrink-0" aria-hidden="true" />
    </button>
  );
}
