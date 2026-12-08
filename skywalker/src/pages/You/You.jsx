import { Navigate } from "react-router-dom";
import Avatar from "../../components/Avatar/Avatar";
import LoadingSpinner from "../../components/LoadingSpinner/LoadingSpinner";
import YouList from "../../components/Nav/YouList";
import { ROLE_LABELS, accountDisplayName, useAuth } from "../../lib/auth";
import { ACCOUNT_PATH } from "../../lib/routes";
import { YOU_PATH } from "../../components/Nav/navItems";

/**
 * The You tab: who's signed in, then Stories, Saved drafts, My photos,
 * Account, the tour, the theme switch and Sign out (the same list as the
 * avatar menu on larger screens). Signed-out visitors go to sign in.
 */
export default function You() {
  const { user, username, role, loading } = useAuth();

  if (loading) return <LoadingSpinner size="lg" label="Loading…" />;
  if (!user) return <Navigate to={ACCOUNT_PATH} replace state={{ from: YOU_PATH }} />;

  const displayName = accountDisplayName(user, username) || "Signed in";

  return (
    <div className="min-h-dvh px-4 pt-[calc(var(--nav-bottom)+1.5rem)] pb-12" style={{ background: "var(--bg)" }}>
      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        <h1 className="sr-only">You</h1>
        <div className="flex items-center gap-3 px-1">
          <Avatar user={user} size={56} className="shrink-0" />
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold" style={{ color: "var(--text)" }}>
              {displayName}
            </p>
            {username && (
              <p className="truncate text-sm" style={{ color: "var(--text-muted)" }}>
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
        <nav
          aria-label="You"
          className="flex flex-col gap-0.5 rounded-2xl border p-1.5"
          style={{ borderColor: "var(--border)", background: "var(--bg-elevated)" }}
        >
          <YouList />
        </nav>
      </div>
    </div>
  );
}
