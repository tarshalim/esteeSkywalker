import { Link, useLocation, useNavigate } from "react-router-dom";
import { CircleHelp, Moon, Sun } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";
import { useTour } from "../../lib/tour";
import { ACCOUNT_PATH } from "../../lib/routes";
import { MENU_ROW, useSignOut } from "./menus";
import SignOutRow from "./SignOutRow";
import { youLinksFor } from "./navItems";

const divider = <div className="mx-3 my-1 h-px" style={{ background: "var(--border)" }} aria-hidden="true" />;

/**
 * The You list: Stories, Saved drafts, My photos, Account (Settings for
 * admins), then Take the tour, the theme switch and Sign out. One list for
 * the You page and the avatar menu, so both read the same.
 *
 * @param {boolean} menu - rows are `role="menuitem"` (the avatar menu)
 * @param {?function()} onDone - called after a row is used (closes a menu)
 */
export default function YouList({ menu = false, onDone = null }) {
  const { canEdit, isAdmin } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { start: startTour } = useTour();
  const location = useLocation();
  const navigate = useNavigate();
  const role = menu ? "menuitem" : undefined;
  const done = () => onDone?.();
  const signOut = useSignOut(() => {
    done();
    navigate(ACCOUNT_PATH);
  });
  const here = `${location.pathname}${location.search}`;

  return (
    <>
      {youLinksFor({ canEdit, isAdmin }).map(({ id, label, icon: Icon, to }) => {
        const current = here === to || location.pathname === to;
        return (
          <Link
            key={id}
            to={to}
            role={role}
            onClick={done}
            className={MENU_ROW}
            style={current ? { background: "var(--blue)", color: "#ffffff" } : { color: "var(--text)" }}
            aria-current={current ? "page" : undefined}
          >
            <Icon size={18} strokeWidth={2.25} aria-hidden="true" />
            {label}
          </Link>
        );
      })}
      {divider}
      <button
        type="button"
        role={role}
        onClick={() => {
          done();
          startTour();
        }}
        className={MENU_ROW}
        style={{ color: "var(--text)" }}
      >
        <CircleHelp size={18} strokeWidth={2.25} aria-hidden="true" />
        Take the tour
      </button>
      {/* Stays open so the switch is visible. */}
      <button type="button" role={role} onClick={toggleTheme} className={MENU_ROW} style={{ color: "var(--text)" }}>
        {theme === "dark" ? <Sun size={18} strokeWidth={2.25} aria-hidden="true" /> : <Moon size={18} strokeWidth={2.25} aria-hidden="true" />}
        {theme === "dark" ? "Light mode" : "Dark mode"}
      </button>
      {divider}
      <SignOutRow signOut={signOut} role={role} />
    </>
  );
}
