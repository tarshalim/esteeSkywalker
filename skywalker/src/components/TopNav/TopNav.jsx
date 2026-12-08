import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Sun,
  Moon,
  CircleHelp,
  BookOpen,
  Search,
  X,
  House,
  Signpost,
  MapPin,
  MapPinPlus,
  Flag,
  Image as ImageIcon,
  Luggage,
  Plus,
} from "lucide-react";
import { useTheme } from "../../lib/theme";
import { ROLE_LABELS, accountDisplayName, useAuth } from "../../lib/auth";
import { useTour } from "../../lib/tour";
import { useSearch } from "../../lib/search";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import Avatar from "../Avatar/Avatar";
import CreateMenu from "../Nav/CreateMenu";
import YouList from "../Nav/YouList";
import { MENU_PANEL, MENU_PANEL_STYLE, menuKeyHandler, useDismiss } from "../Nav/menus";
import { PHOTOS_PATH, TABS, activeTabId, tabsFor } from "../Nav/navItems";

// Phones (under 768px) get this bar plus the bottom tab bar (BottomTabBar);
// from 768px this bar carries the same tabs, in the same order, by itself.
const DESKTOP_QUERY = "(min-width: 768px)";

// 44px hit areas on any touch screen; mouse users keep the compact 36px bar.
// (Tailwind 4.0 has no `pointer-coarse:` variant yet.)
const TAP_SQUARE = "[@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11";
const TAP_PILL = "[@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-11";
// Phones' own buttons are always 44px.
const PHONE_BUTTON = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors";

/**
 * A tab on the larger screens' bar: icon-only until lg, where the label joins
 * it. Only the fill tells primary / active / idle apart.
 */
function NavPill({ to, icon: Icon, label, active, primary, tour, as: As = Link, ...rest }) {
  const style = primary
    ? { background: "linear-gradient(135deg, var(--yellow-bright), var(--yellow))", color: "var(--blue-deep)", borderColor: "var(--border)" }
    : active
      ? { background: "var(--blue)", color: "#ffffff", borderColor: "var(--blue)" }
      : { background: "var(--bg-panel)", color: "var(--text)", borderColor: "var(--border)" };
  return (
    <As
      {...(As === Link ? { to } : { type: "button" })}
      data-tour={tour}
      aria-label={As === Link ? label : undefined}
      title={label}
      aria-current={active ? "page" : undefined}
      className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue)]"
      {...rest}
    >
      <motion.span
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.97 }}
        className={`inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-full border text-sm transition-colors lg:px-4 ${TAP_PILL} ${
          primary ? "font-semibold" : "font-medium"
        }`}
        style={style}
      >
        <Icon size={17} strokeWidth={2.25} className="shrink-0" aria-hidden="true" />
        <span className="hidden lg:inline">{label}</span>
      </motion.span>
    </As>
  );
}

const SEARCH_LABEL = "Search destinations, dates, moments";

const RESULT_ICON = {
  signpost: { icon: Signpost, color: "var(--yellow)" },
  photo: { icon: ImageIcon, color: "var(--blue)" },
  pin: { icon: MapPin, color: "#dc2626" },
  customPin: { icon: MapPin, color: "#dc2626" },
  blog: { icon: BookOpen, color: "var(--blue)" },
  country: { icon: Flag, color: "var(--text-muted)" },
  place: { icon: MapPinPlus, color: "#dc2626" },
  trip: { icon: Luggage, color: "var(--yellow)" },
};

const RESULT_KIND_LABEL = { blog: "Story", signpost: "Signpost", trip: "Trip", customPin: "Place", photo: "Photo" };
const NO_RESULTS = [];

/**
 * Live hits under the search field, from the page's usePageSearch. Rows keep
 * focus in the input (mousedown is swallowed) so arrow keys keep working.
 * `fullScreen`: the phone's search screen, where the list fills the rest of
 * the screen instead of dropping down.
 */
function SearchResults({ id, results, pending, highlight, onHighlight, onSelect, fullScreen = false }) {
  return (
    <ul
      id={id}
      role="listbox"
      className={
        fullScreen
          ? "min-h-0 flex-1 overflow-y-auto px-1 pt-2 pb-[env(safe-area-inset-bottom,0px)]"
          : `absolute top-full right-0 left-0 mt-2 max-h-[min(60vh,420px)] overflow-y-auto ${MENU_PANEL}`
      }
      style={fullScreen ? undefined : MENU_PANEL_STYLE}
      onMouseDown={(e) => e.preventDefault()}
    >
      {results.map((r, i) => {
        const { icon: Icon, color } = RESULT_ICON[r.kind] ?? RESULT_ICON.pin;
        const active = i === highlight;
        return (
          <li key={`${r.kind}-${r.id}`} role="presentation">
            {r.group && r.group !== results[i - 1]?.group && (
              <div
                className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide uppercase"
                style={{ color: "var(--text-muted)" }}
              >
                {r.group}
              </div>
            )}
            <div
              id={`${id}-${i}`}
              role="option"
              aria-selected={active}
              onMouseEnter={() => onHighlight(i)}
              onClick={() => onSelect(r)}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-colors"
              style={{ background: active ? "color-mix(in srgb, var(--blue) 12%, transparent)" : undefined }}
            >
              <span
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                style={{ color, background: `color-mix(in srgb, ${color} 14%, transparent)` }}
                aria-hidden="true"
              >
                <Icon size={16} strokeWidth={2.25} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium" style={{ color: "var(--text)" }}>
                  {r.label}
                </span>
                <span className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
                  {[RESULT_KIND_LABEL[r.kind], r.sublabel].filter(Boolean).join(" · ")}
                </span>
              </span>
            </div>
          </li>
        );
      })}
      {results.length === 0 && (
        <li className="px-3 py-2.5 text-sm" style={{ color: "var(--text-muted)" }}>
          {pending ? "Searching…" : "No matches"}
        </li>
      )}
    </ul>
  );
}

/**
 * Signed in, 768px and up: the avatar opens the You menu, the same list as
 * the phone's You page. WAI-ARIA menu button: opening focuses the first
 * item, arrows/Home/End move, Escape returns to the avatar, Tab closes.
 */
function YouMenu({ user, username, role, active }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();
  useDismiss(open, setOpen, rootRef, triggerRef);

  useEffect(() => {
    if (open) menuRef.current?.querySelector('[role="menuitem"]')?.focus();
  }, [open]);

  const displayName = accountDisplayName(user, username) || "Signed in";

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-tour="nav-you"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`theme-toggle overflow-hidden p-0 ${TAP_SQUARE}`}
        aria-label={`${TABS.you.label} (${username ?? "signed in"})`}
        title={TABS.you.label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        style={active || open ? { boxShadow: "0 0 0 2px var(--blue)" } : undefined}
      >
        <Avatar user={user} className="h-full! w-full!" />
      </button>

      {open && (
        <div className={`absolute top-full right-0 mt-2 w-64 ${MENU_PANEL}`} style={MENU_PANEL_STYLE}>
          <div className="flex items-center gap-3 px-3 pt-2 pb-2.5">
            <Avatar user={user} size={40} className="shrink-0" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold" style={{ color: "var(--text)" }}>
                {displayName}
              </p>
              {username && (
                <p className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
                  @{username}
                </p>
              )}
              {role && (
                <p className="mt-0.5 text-[11px] font-semibold tracking-wide uppercase" style={{ color: "var(--blue)" }}>
                  {ROLE_LABELS[role]}
                </p>
              )}
            </div>
          </div>
          <div className="mx-3 mb-1 h-px" style={{ background: "var(--border)" }} aria-hidden="true" />
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={TABS.you.label}
            onKeyDown={menuKeyHandler(menuRef, () => setOpen(false))}
            className="flex flex-col gap-0.5"
          >
            <YouList menu onDone={() => setOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}

/** Signed out: the tour and the theme switch (signed in, they're under You). */
function GuestButtons({ className, buttonClass }) {
  const { theme, toggleTheme } = useTheme();
  const { start: startTour } = useTour();
  const themeLabel = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <div className={`flex shrink-0 items-center gap-1.5 ${className}`}>
      <button type="button" onClick={startTour} className={buttonClass} aria-label="Take the tour" title="Take the tour">
        <CircleHelp size={18} strokeWidth={2.25} aria-hidden="true" />
      </button>
      <button type="button" onClick={toggleTheme} className={buttonClass} aria-label={themeLabel} title={themeLabel}>
        {theme === "dark" ? <Moon size={18} strokeWidth={2.25} aria-hidden="true" /> : <Sun size={18} strokeWidth={2.25} aria-hidden="true" />}
      </button>
    </div>
  );
}

export default function TopNav() {
  // The query lives in context so the page on screen can filter by it live;
  // the page also supplies the placeholder and dropdown results (usePageSearch).
  const { query, setQuery, page } = useSearch();
  const [searchActive, setSearchActive] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const listId = useId();
  // Phones: search is its own full screen, opened from the search button.
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  const inputRef = useRef(null);
  const searchButtonRef = useRef(null);
  const headerRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, username, role, canEdit } = useAuth();
  const signedIn = Boolean(user);

  // Publishes the nav's bottom edge as --nav-bottom, the top safe area every
  // page offsets by. offsetTop + offsetHeight: the bar is inset from the top
  // on larger screens, and offsetTop ignores the entrance slide's transform.
  // The inset changes at 768px without a height change, hence the resize
  // listener alongside the ResizeObserver.
  useLayoutEffect(() => {
    const el = headerRef.current;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--nav-bottom", `${el.offsetTop + el.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    window.addEventListener("resize", publish);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", publish);
      // Unmounted on editor routes: no bar left to clear.
      root.style.setProperty("--nav-bottom", "0px");
    };
  }, []);

  // Rotating to a wider screen puts the field back in the bar.
  useEffect(() => {
    if (isDesktop) setMobileSearchOpen(false);
  }, [isDesktop]);

  const results = page?.results ?? NO_RESULTS;
  const showDropdown = Boolean(page) && searchActive && query.trim().length > 0;
  const placeholder = page?.placeholder ?? "Search destinations, dates, moments…";

  // A fresh result list starts from the top hit.
  useEffect(() => setHighlight(0), [results]);

  const closeMobileSearch = () => {
    setMobileSearchOpen(false);
    searchButtonRef.current?.focus();
  };

  const selectResult = (result) => {
    page.onSelect(result);
    setSearchActive(false);
    setMobileSearchOpen(false);
    inputRef.current?.blur();
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (page) {
      // Pages filter as you type; Enter picks the highlighted hit.
      if (results[highlight]) selectResult(results[highlight]);
      else inputRef.current?.blur();
      return;
    }
    // A page with no search of its own: look through the photos.
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    setMobileSearchOpen(false);
    navigate(`${PHOTOS_PATH}${params.toString() ? `&${params.toString()}` : ""}`);
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === "Escape") {
      if (showDropdown && !mobileSearchOpen) setSearchActive(false);
      else if (mobileSearchOpen) closeMobileSearch();
    } else if (showDropdown && results.length > 0 && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setHighlight((h) => (h + step + results.length) % results.length);
    }
  };

  // Render the screen synchronously, then focus inside the same tap so iOS
  // actually raises the keyboard.
  const openMobileSearch = () => {
    flushSync(() => setMobileSearchOpen(true));
    inputRef.current?.focus();
  };

  const activeId = activeTabId(location, { signedIn });
  const barTabs = tabsFor({ signedIn, canEdit }).filter((t) => t.to && t.id !== "you" && t.id !== "signIn");

  const searchForm = (fullScreen) => (
    <form
      onSubmit={handleSearchSubmit}
      role="search"
      data-tour={fullScreen ? undefined : "nav-search"}
      className={
        fullScreen
          ? "flex shrink-0 items-center gap-1 border-b px-2 py-2"
          : "group relative hidden min-w-0 flex-1 items-center rounded-full border-2 transition-all duration-300 ease-out md:flex"
      }
      style={
        fullScreen
          ? { borderColor: "var(--border)" }
          : {
              borderColor: searchActive ? "var(--border-strong)" : "var(--border)",
              background: searchActive ? "var(--bg-elevated)" : "var(--bg-panel)",
              boxShadow: searchActive ? "0 0 0 3px color-mix(in srgb, var(--yellow) 35%, transparent)" : "none",
            }
      }
      onKeyDown={handleSearchKeyDown}
    >
      {fullScreen ? (
        <button type="button" onClick={closeMobileSearch} className={PHONE_BUTTON} style={{ color: "var(--text)" }} aria-label="Close search">
          <ArrowLeft size={20} strokeWidth={2.25} aria-hidden="true" />
        </button>
      ) : (
        <Search size={16} strokeWidth={2} className="ml-3.5 shrink-0" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
      )}
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setSearchActive(true);
        }}
        onFocus={() => setSearchActive(true)}
        onBlur={() => setSearchActive(false)}
        placeholder={placeholder}
        aria-label={page?.placeholder.replace(/…$/, "") ?? SEARCH_LABEL}
        role="combobox"
        aria-expanded={fullScreen ? Boolean(page) && query.trim().length > 0 : showDropdown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={(fullScreen || showDropdown) && results[highlight] ? `${listId}-${highlight}` : undefined}
        className={`w-full min-w-0 bg-transparent px-3 outline-none [&::-webkit-search-cancel-button]:hidden ${fullScreen ? "h-11 text-base" : "py-1.5 text-sm md:py-2"}`}
        style={{ color: "var(--text)" }}
      />
      {query && (
        <button
          type="button"
          // Keep focus in the field so the results stay open.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setQuery("")}
          className={fullScreen ? PHONE_BUTTON : "touch-hit mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full"}
          style={{ color: "var(--text-muted)" }}
          aria-label="Clear search"
        >
          <X size={fullScreen ? 18 : 15} strokeWidth={2.25} aria-hidden="true" />
        </button>
      )}

      {!fullScreen && showDropdown && (
        <SearchResults
          id={listId}
          results={results}
          pending={page.pending}
          highlight={highlight}
          onHighlight={setHighlight}
          onSelect={selectResult}
        />
      )}
    </form>
  );

  return (
    <>
      <motion.header
        id="top-nav"
        ref={headerRef}
        initial={{ y: -40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.6, ease: "easeOut" }}
        className="fixed inset-x-0 top-0 z-(--z-nav) md:top-4 md:right-auto md:left-1/2 md:w-[min(1100px,94vw)] md:-translate-x-1/2"
      >
        <div
          className="relative flex min-w-0 items-center gap-1.5 px-2 pt-[calc(env(safe-area-inset-top,0px)+0.25rem)] pb-1 shadow-[0_1px_0_var(--border)] md:gap-3 md:rounded-2xl md:px-4 md:py-2 md:shadow-[0_8px_32px_var(--shadow-color)]"
          style={{ background: "var(--bg-elevated)" }}
        >
          <Link
            to="/"
            aria-label="Skywalker, home"
            title={TABS.home.label}
            className="mr-auto inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-2 focus-visible:outline-2 focus-visible:outline-[var(--blue)] md:mr-0 md:min-h-9"
            style={{ color: "var(--blue)" }}
          >
            <House size={18} strokeWidth={2.25} aria-hidden="true" />
            <span className="text-sm font-semibold tracking-[0.14em] uppercase md:tracking-[0.2em]">Skywalker</span>
          </Link>

          {/* 768px and up: the tabs, in the phone's order. */}
          <nav aria-label="Main" className="hidden shrink-0 items-center gap-2 md:flex">
            {barTabs.map((tab) => (
              <NavPill key={tab.id} to={tab.to} icon={tab.icon} label={tab.label} active={tab.id === activeId} tour={`nav-${tab.id}`} />
            ))}
          </nav>

          {!mobileSearchOpen && searchForm(false)}

          {/* Phones: search opens its own screen. */}
          <button
            ref={searchButtonRef}
            type="button"
            onClick={openMobileSearch}
            data-tour="nav-search-button"
            className={`${PHONE_BUTTON} md:hidden`}
            style={{ color: "var(--text)", background: "var(--bg-panel)" }}
            aria-label={SEARCH_LABEL}
            title="Search"
          >
            <Search size={19} strokeWidth={2.25} aria-hidden="true" />
          </button>

          {!signedIn && (
            <>
              <GuestButtons className="md:hidden" buttonClass={PHONE_BUTTON} />
              <GuestButtons className="max-md:hidden" buttonClass={`theme-toggle ${TAP_SQUARE}`} />
            </>
          )}

          <div className="hidden shrink-0 items-center gap-2 md:flex">
            {signedIn && canEdit && (
              <CreateMenu
                renderTrigger={({ ref, open, ...props }) => (
                  <NavPill as="button" ref={ref} icon={Plus} label={TABS.create.label} primary active={open} tour="create" {...props} />
                )}
              />
            )}
            {signedIn ? (
              <YouMenu user={user} username={username} role={role} active={activeId === "you"} />
            ) : (
              <NavPill to={TABS.signIn.to} icon={TABS.signIn.icon} label={TABS.signIn.label} active={activeId === "signIn"} tour="nav-signIn" />
            )}
          </div>
        </div>
      </motion.header>

      {/* Phones: full-screen search. Portaled: the header's transform would
          otherwise trap a fixed layer inside it. */}
      {mobileSearchOpen &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            className="fixed inset-0 z-(--z-modal) flex flex-col pt-[env(safe-area-inset-top,0px)] md:hidden"
            style={{ background: "var(--bg-elevated)" }}
          >
            {searchForm(true)}
            {page && query.trim() ? (
              <SearchResults
                id={listId}
                results={results}
                pending={page.pending}
                highlight={highlight}
                onHighlight={setHighlight}
                onSelect={selectResult}
                fullScreen
              />
            ) : (
              <p id={listId} className="px-5 pt-4 text-sm" style={{ color: "var(--text-muted)" }}>
                {page ? "Start typing to search this page." : "Type and press search to look through the photos."}
              </p>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
